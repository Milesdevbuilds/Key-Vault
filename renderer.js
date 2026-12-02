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

const $ = (i) => document.getElementById(i);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let items = [], revealed = {}, activeTag = '', exists = false;

function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 1400); }

async function boot() {
  const s = await vault.status();
  exists = s.exists;
  if (s.unlocked) return showApp();
  $('lockView').classList.remove('hidden'); $('appView').classList.add('hidden');
  $('lockSub').textContent = exists ? 'Enter your master password' : 'Create a master password to protect your keys';
  $('lockBtn').textContent = exists ? 'Unlock' : 'Create vault';
  $('pw2').classList.toggle('hidden', exists);
  $('lockHint').classList.toggle('hidden', exists);
  $('pw').value = $('pw2').value = ''; $('pw').focus();
}

async function submitLock() {
  const pw = $('pw').value;
  if (!exists && pw !== $('pw2').value) { $('lockErr').textContent = 'Passwords don’t match.'; return; }
  $('lockErr').textContent = 'Working…';
  const r = exists ? await vault.unlock(pw) : await vault.create(pw);
  if (!r.ok) { $('lockErr').textContent = r.error; return; }
  $('lockErr').textContent = ''; showApp();
}

async function showApp() {
  $('lockView').classList.add('hidden'); $('appView').classList.remove('hidden');
  revealed = {}; await refresh();
}
async function refresh() { items = await vault.list(); render(); }

function render() {
  const q = $('q').value.trim().toLowerCase();
  const tags = [...new Set(items.map((k) => k.tag).filter(Boolean))];
  $('tags').innerHTML = '<button class="chip' + (activeTag ? '' : ' on') + '" data-tag="">All</button>' +
    tags.map((t) => '<button class="chip' + (activeTag === t ? ' on' : '') + '" data-tag="' + esc(t) + '">' + esc(t) + '</button>').join('');
  const shown = items.filter((k) => (!q || k.name.toLowerCase().includes(q) || (k.tag || '').toLowerCase().includes(q)) && (!activeTag || k.tag === activeTag));
  $('count').textContent = items.length + ' key' + (items.length === 1 ? '' : 's') + ' stored · encrypted';
  $('list').innerHTML = shown.length ? shown.map((k) =>
    '<div class="item"><div class="top"><span class="name">' + esc(k.name) + '</span>' + (k.tag ? '<span class="tag">' + esc(k.tag) + '</span>' : '') + '</div>' +
    '<div class="val">' + (revealed[k.id] ? esc(revealed[k.id]) : '••••••••••••••••') + '</div>' +
    '<div class="row"><button class="primary" data-a="copy" data-id="' + k.id + '">Copy</button>' +
    '<button data-a="show" data-id="' + k.id + '">' + (revealed[k.id] ? 'Hide' : 'Show') + '</button>' +
    '<button data-a="env" data-id="' + k.id + '">Copy as export</button>' +
    '<button class="del" data-a="del" data-id="' + k.id + '">Delete</button></div></div>').join('')
    : '<div class="empty">' + (items.length ? 'No keys found.' : 'No keys yet. Tap “+ Add key”.') + '</div>';
}

$('tags').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; activeTag = b.dataset.tag; render(); });
$('list').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const id = b.dataset.id, a = b.dataset.a;
  if (a === 'copy') { await vault.copy(id, false); toast('Copied (clears in 30s)'); }
  if (a === 'env') { await vault.copy(id, true); toast('Copied export line'); }
  if (a === 'show') { if (revealed[id]) delete revealed[id]; else revealed[id] = await vault.reveal(id); render(); }
  if (a === 'del' && confirm('Delete this key?')) { await vault.remove(id); delete revealed[id]; refresh(); }
});
$('q').addEventListener('input', render);
$('addBtn').addEventListener('click', () => { $('form').classList.toggle('open'); $('fName').focus(); });
$('cancelBtn').addEventListener('click', () => $('form').classList.remove('open'));
$('saveBtn').addEventListener('click', async () => {
  const name = $('fName').value.trim(), value = $('fVal').value;
  if (!name || !value) return toast('Name and value needed');
  await vault.add({ name, tag: $('fTag').value.trim(), value });
  $('fName').value = $('fTag').value = $('fVal').value = '';
  $('form').classList.remove('open'); refresh(); toast('Key saved');
});
$('lockNow').addEventListener('click', async () => { await vault.lock(); items = []; boot(); });
$('lockBtn').addEventListener('click', submitLock);
['pw', 'pw2'].forEach((id) => $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') submitLock(); }));
boot();
