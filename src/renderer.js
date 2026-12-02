// Bridge to the Rust backend (Tauri exposes invoke on window.__TAURI__)
const { invoke } = window.__TAURI__.core;

const attempt = async (cmd, args) => {
  try { await invoke(cmd, args); return { ok: true }; }
  catch (e) { return { ok: false, error: String(e) }; }
};
const vault = {
  status: () => invoke('vault_status'),
  create: (password) => attempt('create_vault', { password }),
  unlock: (password) => attempt('unlock', { password }),
  lock: () => invoke('lock'),
  list: () => invoke('list_keys'),
  reveal: (id) => invoke('reveal', { id }),
  copy: (id, asExport) => invoke('copy', { id, asExport }),
  add: (i) => invoke('add', { name: i.name, tag: i.tag, value: i.value }),
  remove: (id) => invoke('remove', { id }),
};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const IDLE_LOCK_MS = 5 * 60 * 1000;
let items = [], revealed = {}, activeTag = '', confirming = '', exists = false;
let toastTimer, idleTimer;

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

// Runs a backend call and reports failure instead of leaving a silent rejection.
async function run(fn, failMsg) {
  try { return await fn(); }
  catch (e) { toast(failMsg + ' ' + String(e)); return undefined; }
}

/* ---------- lock screen ---------- */

async function boot() {
  clearTimeout(idleTimer);
  const s = await vault.status();
  exists = s.exists;
  if (s.unlocked) return showApp();
  $('appView').classList.add('hidden');
  $('lockView').classList.remove('hidden');
  $('lockSub').textContent = exists ? 'Enter your master password' : 'Create a master password to protect your keys';
  $('lockBtn').textContent = exists ? 'Unlock' : 'Create vault';
  $('pw2').classList.toggle('hidden', exists);
  $('lockHint').classList.toggle('hidden', exists);
  $('pw').value = $('pw2').value = '';
  $('lockErr').textContent = '';
  $('pw').focus();
}

async function submitLock(e) {
  e.preventDefault();
  const pw = $('pw').value;
  if (!exists && pw !== $('pw2').value) { $('lockErr').textContent = 'The passwords don’t match.'; return; }
  $('lockBtn').disabled = true;
  $('lockErr').textContent = exists ? 'Unlocking…' : 'Creating your vault…';
  const r = exists ? await vault.unlock(pw) : await vault.create(pw);
  $('lockBtn').disabled = false;
  if (!r.ok) { $('lockErr').textContent = r.error; $('pw').select(); return; }
  $('pw').value = $('pw2').value = '';
  $('lockErr').textContent = '';
  showApp();
}

async function lockNow() {
  await vault.lock();
  items = []; revealed = {}; confirming = ''; activeTag = '';
  $('q').value = '';
  boot();
}

function bumpIdle() {
  clearTimeout(idleTimer);
  if (!$('appView').classList.contains('hidden')) idleTimer = setTimeout(lockNow, IDLE_LOCK_MS);
}

/* ---------- key list ---------- */

async function showApp() {
  $('lockView').classList.add('hidden');
  $('appView').classList.remove('hidden');
  revealed = {}; confirming = '';
  await refresh();
  bumpIdle();
}

async function refresh() {
  const list = await run(() => vault.list(), 'Couldn’t load your keys.');
  if (list) { items = list; render(); }
}

function render() {
  const tags = [...new Set(items.map((k) => k.tag).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  if (activeTag && !tags.includes(activeTag)) activeTag = '';

  $('tags').innerHTML = tags.length
    ? ['', ...tags].map((t) =>
        '<button type="button" class="chip' + (activeTag === t ? ' on' : '') + '" data-tag="' + esc(t) + '" aria-pressed="' + (activeTag === t) + '">' + (t ? esc(t) : 'All') + '</button>').join('')
    : '';
  $('tagList').innerHTML = tags.map((t) => '<option value="' + esc(t) + '">').join('');

  const q = $('q').value.trim().toLowerCase();
  const shown = items.filter((k) =>
    (!q || k.name.toLowerCase().includes(q) || (k.tag || '').toLowerCase().includes(q)) &&
    (!activeTag || k.tag === activeTag));

  $('count').textContent = items.length + (items.length === 1 ? ' key' : ' keys') + ', encrypted on this device';

  if (!shown.length) {
    $('list').innerHTML = items.length
      ? '<li class="empty"><strong>No matches</strong>Try a different name or tag.</li>'
      : '<li class="empty"><strong>Your vault is empty</strong>Select “Add key” to store your first one.</li>';
    return;
  }

  $('list').innerHTML = shown.map((k) => {
    const on = revealed[k.id] !== undefined;
    const actions = confirming === k.id
      ? '<span class="confirm-text">Delete this key for good?</span>' +
        '<button type="button" class="btn" data-a="cancel" data-id="' + k.id + '">Keep</button>' +
        '<button type="button" class="btn btn-danger-solid" data-a="del" data-id="' + k.id + '">Delete</button>'
      : '<button type="button" class="btn btn-primary" data-a="copy" data-id="' + k.id + '">Copy</button>' +
        '<button type="button" class="btn" data-a="env" data-id="' + k.id + '">Copy export line</button>' +
        '<button type="button" class="btn" data-a="show" data-id="' + k.id + '">' + (on ? 'Hide' : 'Show') + '</button>' +
        '<span class="spacer"></span>' +
        '<button type="button" class="btn btn-danger" data-a="ask" data-id="' + k.id + '">Delete</button>';
    return '<li class="item"><div class="item-body">' +
      '<div class="item-top"><span class="name">' + esc(k.name) + '</span>' + (k.tag ? '<span class="tag">' + esc(k.tag) + '</span>' : '') + '</div>' +
      '<div class="val' + (on ? ' shown' : '') + '">' + (on ? esc(revealed[k.id]) : '••••••••••••••••') + '</div>' +
      '<div class="row">' + actions + '</div></div></li>';
  }).join('');
}

/* ---------- events ---------- */

$('tags').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  activeTag = b.dataset.tag; render();
});

$('list').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const id = b.dataset.id, a = b.dataset.a;
  if (a === 'copy') { if (await run(() => vault.copy(id, false).then(() => true), 'Couldn’t copy.')) toast('Copied. Your clipboard clears in 30 seconds.'); }
  else if (a === 'env') { if (await run(() => vault.copy(id, true).then(() => true), 'Couldn’t copy.')) toast('Copied the export line. Your clipboard clears in 30 seconds.'); }
  else if (a === 'show') {
    if (revealed[id] !== undefined) delete revealed[id];
    else { const v = await run(() => vault.reveal(id), 'Couldn’t show the key.'); if (v === undefined) return; revealed[id] = v; }
    render();
  }
  else if (a === 'ask') { confirming = id; render(); }
  else if (a === 'cancel') { confirming = ''; render(); }
  else if (a === 'del') {
    confirming = '';
    if (await run(() => vault.remove(id).then(() => true), 'Couldn’t delete the key.')) { delete revealed[id]; toast('Key deleted.'); }
    refresh();
  }
});

$('q').addEventListener('input', render);

$('addBtn').addEventListener('click', () => { $('form').showModal(); $('fName').focus(); });
$('cancelBtn').addEventListener('click', () => $('form').close());
$('addForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('fName').value.trim(), value = $('fVal').value;
  if (!name || !value) return toast('Enter a name and a value.');
  const ok = await run(() => vault.add({ name, tag: $('fTag').value.trim(), value }).then(() => true), 'Couldn’t save the key.');
  if (!ok) return;
  $('fName').value = $('fTag').value = $('fVal').value = '';
  $('form').close();
  refresh(); toast('Key saved.');
});
$('form').addEventListener('close', () => { $('fVal').value = ''; });

$('lockNow').addEventListener('click', lockNow);
$('lockForm').addEventListener('submit', submitLock);

['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, bumpIdle, true));

boot();
