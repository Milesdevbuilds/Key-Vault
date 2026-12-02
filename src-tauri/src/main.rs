#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf, sync::Mutex, thread, time::Duration};
use tauri::{AppHandle, Manager, State};

#[derive(Serialize, Deserialize, Clone)]
struct Item {
    id: String,
    name: String,
    tag: String,
    value: String,
}

#[derive(Serialize)]
struct Meta {
    id: String,
    name: String,
    tag: String,
}

#[derive(Serialize)]
struct Status {
    exists: bool,
    unlocked: bool,
}

#[derive(Serialize, Deserialize)]
struct VaultFile {
    v: u8,
    salt: String,
    nonce: String,
    data: String,
}

// Lives in memory only while the vault is unlocked.
struct Vault {
    key: [u8; 32],
    salt: [u8; 16],
    items: Vec<Item>,
}

struct AppState(Mutex<Option<Vault>>);

const DAMAGED: &str = "Vault file is damaged.";

fn vault_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("vault.enc"))
}

// Argon2id: the master password becomes a 32-byte key.
fn derive(pw: &str, salt: &[u8]) -> Result<[u8; 32], String> {
    let params = Params::new(64 * 1024, 3, 1, Some(32)).map_err(|e| e.to_string())?;
    let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut key = [0u8; 32];
    argon
        .hash_password_into(pw.as_bytes(), salt, &mut key)
        .map_err(|e| e.to_string())?;
    Ok(key)
}

// AES-256-GCM with a fresh random nonce on every save.
fn save(path: &PathBuf, v: &Vault) -> Result<(), String> {
    let plain = serde_json::to_vec(&v.items).map_err(|e| e.to_string())?;
    let mut nonce = [0u8; 12];
    OsRng.fill_bytes(&mut nonce);
    let cipher = Aes256Gcm::new_from_slice(&v.key).map_err(|_| "Bad key".to_string())?;
    let data = cipher
        .encrypt(Nonce::from_slice(&nonce), plain.as_ref())
        .map_err(|_| "Encryption failed".to_string())?;
    let file = VaultFile {
        v: 1,
        salt: B64.encode(v.salt),
        nonce: B64.encode(nonce),
        data: B64.encode(data),
    };
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, serde_json::to_vec(&file).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

fn load(path: &PathBuf, pw: &str) -> Result<Vault, String> {
    let raw = fs::read(path).map_err(|e| e.to_string())?;
    let f: VaultFile = serde_json::from_slice(&raw).map_err(|_| DAMAGED.to_string())?;
    let salt_v = B64.decode(&f.salt).map_err(|_| DAMAGED.to_string())?;
    let nonce = B64.decode(&f.nonce).map_err(|_| DAMAGED.to_string())?;
    let data = B64.decode(&f.data).map_err(|_| DAMAGED.to_string())?;
    if salt_v.len() != 16 || nonce.len() != 12 {
        return Err(DAMAGED.to_string());
    }
    let key = derive(pw, &salt_v)?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| "Bad key".to_string())?;
    let plain = cipher
        .decrypt(Nonce::from_slice(&nonce), data.as_ref())
        .map_err(|_| "Wrong master password.".to_string())?;
    let items: Vec<Item> = serde_json::from_slice(&plain).map_err(|_| DAMAGED.to_string())?;
    let mut salt = [0u8; 16];
    salt.copy_from_slice(&salt_v);
    Ok(Vault { key, salt, items })
}

fn with_vault<T>(
    state: &State<AppState>,
    f: impl FnOnce(&mut Vault) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = state.0.lock().map_err(|_| "Internal error".to_string())?;
    match guard.as_mut() {
        Some(v) => f(v),
        None => Err("Vault is locked.".to_string()),
    }
}

#[tauri::command]
fn vault_status(app: AppHandle, state: State<AppState>) -> Result<Status, String> {
    let exists = vault_path(&app)?.exists();
    let unlocked = state.0.lock().map_err(|_| "Internal error".to_string())?.is_some();
    Ok(Status { exists, unlocked })
}

#[tauri::command(async)]
fn create_vault(password: String, app: AppHandle, state: State<AppState>) -> Result<(), String> {
    if password.chars().count() < 8 {
        return Err("Use at least 8 characters.".to_string());
    }
    let path = vault_path(&app)?;
    if path.exists() {
        return Err("A vault already exists. Unlock it instead.".to_string());
    }
    let mut salt = [0u8; 16];
    OsRng.fill_bytes(&mut salt);
    let vault = Vault { key: derive(&password, &salt)?, salt, items: vec![] };
    save(&path, &vault)?;
    *state.0.lock().map_err(|_| "Internal error".to_string())? = Some(vault);
    Ok(())
}

#[tauri::command(async)]
fn unlock(password: String, app: AppHandle, state: State<AppState>) -> Result<(), String> {
    let vault = load(&vault_path(&app)?, &password)?;
    *state.0.lock().map_err(|_| "Internal error".to_string())? = Some(vault);
    Ok(())
}

#[tauri::command]
fn lock(state: State<AppState>) -> Result<(), String> {
    *state.0.lock().map_err(|_| "Internal error".to_string())? = None;
    Ok(())
}

#[tauri::command]
fn list_keys(state: State<AppState>) -> Result<Vec<Meta>, String> {
    with_vault(&state, |v| {
        Ok(v.items
            .iter()
            .map(|i| Meta { id: i.id.clone(), name: i.name.clone(), tag: i.tag.clone() })
            .collect())
    })
}

#[tauri::command]
fn reveal(id: String, state: State<AppState>) -> Result<String, String> {
    with_vault(&state, |v| {
        v.items
            .iter()
            .find(|i| i.id == id)
            .map(|i| i.value.clone())
            .ok_or_else(|| "Not found".to_string())
    })
}

#[tauri::command]
fn copy(id: String, as_export: bool, state: State<AppState>) -> Result<(), String> {
    let text = with_vault(&state, |v| {
        let k = v.items.iter().find(|i| i.id == id).ok_or_else(|| "Not found".to_string())?;
        Ok(if as_export { format!("export {}={}", k.name, k.value) } else { k.value.clone() })
    })?;
    let mut cb = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    cb.set_text(text.clone()).map_err(|e| e.to_string())?;
    // Wipe the clipboard after 30 seconds if it still holds this key.
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(30));
        if let Ok(mut cb) = arboard::Clipboard::new() {
            if cb.get_text().ok().as_deref() == Some(text.as_str()) {
                let _ = cb.clear();
            }
        }
    });
    Ok(())
}

#[tauri::command]
fn add(name: String, tag: String, value: String, app: AppHandle, state: State<AppState>) -> Result<(), String> {
    if name.trim().is_empty() || value.is_empty() {
        return Err("Name and value needed".to_string());
    }
    let path = vault_path(&app)?;
    with_vault(&state, |v| {
        let mut b = [0u8; 8];
        OsRng.fill_bytes(&mut b);
        let id: String = b.iter().map(|x| format!("{:02x}", x)).collect();
        v.items.insert(0, Item { id, name: name.trim().to_string(), tag: tag.trim().to_string(), value });
        save(&path, v)
    })
}

#[tauri::command]
fn remove(id: String, app: AppHandle, state: State<AppState>) -> Result<(), String> {
    let path = vault_path(&app)?;
    with_vault(&state, |v| {
        v.items.retain(|i| i.id != id);
        save(&path, v)
    })
}

fn main() {
    tauri::Builder::default()
        .manage(AppState(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            vault_status, create_vault, unlock, lock, list_keys, reveal, copy, add, remove
        ])
        .run(tauri::generate_context!())
        .expect("error while running Key Vault");
}
