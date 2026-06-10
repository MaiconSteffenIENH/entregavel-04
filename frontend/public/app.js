/* ── Config ──────────────────────────────────────────────────────────────── */
const API   = `${location.protocol}//${location.hostname}:3001/api`;
const WS_URL = `ws://${location.hostname}:3001`;

/* ── State ───────────────────────────────────────────────────────────────── */
let ws            = null;
let pushSub       = null;
let msgSent       = 0;
let msgRecv       = 0;
let reconnectTimer = null;

/* ── DOM refs ─────────────────────────────────────────────────────────────── */
const $  = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

/* ── Toast ───────────────────────────────────────────────────────────────── */
let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ── Logger ──────────────────────────────────────────────────────────────── */
function log(type, msg) {
  const log  = $('#event-log');
  const now  = new Date().toLocaleTimeString('pt-BR', { hour12: false });
  const entry = document.createElement('div');
  entry.className = `log-entry ${type}`;
  entry.innerHTML = `<span class="log-time">${now}</span><span class="log-type">${type.toUpperCase()}</span><span>${msg}</span>`;
  log.prepend(entry);
  if (log.children.length > 60) log.lastElementChild.remove();
}

/* ── Tab switching ───────────────────────────────────────────────────────── */
$$('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    $$('.tab-btn').forEach((b) => b.classList.remove('active'));
    $$('.panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    $(`#panel-${btn.dataset.tab}`).classList.add('active');
  });
});

/* ── WebSocket ───────────────────────────────────────────────────────────── */
function connectWS() {
  updateDot('syncing', 'Conectando…');
  ws = new WebSocket(WS_URL);

  ws.addEventListener('open', () => {
    log('ws', 'Conexão estabelecida');
    updateDot('online', 'Conectado');
    clearTimeout(reconnectTimer);
    startPing();
  });

  ws.addEventListener('message', ({ data }) => {
    msgRecv++;
    updateWSStats();
    const { event, data: payload } = JSON.parse(data);

    if (event === 'init') {
      payload.forEach(addNoteToDOM);
      log('ws', `Estado inicial: ${payload.length} nota(s)`);
    }
    if (event === 'note:added') {
      addNoteToDOM(payload);
      log('ws', `Nova nota recebida: "${payload.text.slice(0, 40)}"`);
      toast('📝 Nova nota recebida');
    }
    if (event === 'note:deleted') {
      removeNoteFromDOM(payload.id);
      log('ws', `Nota removida: ${payload.id.slice(0, 8)}`);
    }
    if (event === 'pong') {
      log('ws', 'pong ← heartbeat');
    }
  });

  ws.addEventListener('close', () => {
    log('ws', 'Conexão fechada — reconectando em 3s…');
    updateDot('offline', 'Desconectado');
    clearInterval(window._pingInterval);
    reconnectTimer = setTimeout(connectWS, 3000);
  });

  ws.addEventListener('error', () => {
    log('error', 'Erro no WebSocket');
  });
}

function startPing() {
  clearInterval(window._pingInterval);
  window._pingInterval = setInterval(() => {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ event: 'ping' }));
      msgSent++;
      updateWSStats();
    }
  }, 10000);
}

function sendWS(event, data) {
  if (ws?.readyState !== WebSocket.OPEN) {
    toast('Sem conexão — usando REST como fallback');
    return false;
  }
  ws.send(JSON.stringify({ event, data }));
  msgSent++;
  updateWSStats();
  return true;
}

function updateWSStats() {
  $('#ws-sent').textContent = msgSent;
  $('#ws-recv').textContent = msgRecv;
}

/* ── Status dot ──────────────────────────────────────────────────────────── */
function updateDot(state, label) {
  const dot = $('#status-dot');
  dot.className = `dot ${state}`;
  $('#status-label').textContent = label;
}

/* ── Notes DOM ───────────────────────────────────────────────────────────── */
function addNoteToDOM(note) {
  if ($(`[data-id="${note.id}"]`)) return; // dedupe
  const list = $('#notes-list');
  const empty = $('#notes-empty');
  if (empty) empty.remove();

  const el = document.createElement('div');
  el.className = 'note-item';
  el.dataset.id = note.id;
  el.innerHTML = `
    <div class="note-body">
      <div class="note-text">${escHtml(note.text)}</div>
      <div class="note-meta">${new Date(note.ts).toLocaleString('pt-BR')}</div>
    </div>
    <button class="btn-danger" onclick="deleteNote('${note.id}')">✕</button>`;
  list.prepend(el);
}

function removeNoteFromDOM(id) {
  const el = $(`[data-id="${id}"]`);
  if (!el) return;
  el.classList.add('deleting');
  el.addEventListener('animationend', () => {
    el.remove();
    if (!$('#notes-list').children.length) renderEmptyState();
  }, { once: true });
}

function renderEmptyState() {
  const el = document.createElement('div');
  el.id = 'notes-empty';
  el.className = 'empty';
  el.innerHTML = '<div class="empty-icon">📭</div>Nenhuma nota ainda. Adicione a primeira!';
  $('#notes-list').appendChild(el);
}

function escHtml(s) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/* ── Add note ────────────────────────────────────────────────────────────── */
async function addNote() {
  const input = $('#note-input');
  const text  = input.value.trim();
  if (!text) return;
  input.value = '';

  const ok = sendWS('note:add', { text });

  if (!ok) {
    // REST fallback
    try {
      const res  = await fetch(`${API}/notes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
      const note = await res.json();
      addNoteToDOM(note);
      log('rest', `POST /api/notes → ${note.id.slice(0,8)}`);
      toast('✅ Nota salva via REST');
    } catch {
      log('error', 'Falha no REST fallback — nota em fila offline');
      queueOffline(text);
    }
  } else {
    log('ws', `note:add enviado: "${text.slice(0,40)}"`);
  }
}

async function deleteNote(id) {
  const ok = sendWS('note:delete', { id });
  if (!ok) {
    await fetch(`${API}/notes/${id}`, { method: 'DELETE' });
    removeNoteFromDOM(id);
    log('rest', `DELETE /api/notes/${id.slice(0,8)}`);
  }
}

/* ── Offline queue ───────────────────────────────────────────────────────── */
async function queueOffline(text) {
  const db = await openDB();
  const tx = db.transaction('queue', 'readwrite');
  tx.objectStore('queue').add({ url: `${API}/notes`, method: 'POST', body: JSON.stringify({ text }) });
  if ('serviceWorker' in navigator && 'SyncManager' in window) {
    const reg = await navigator.serviceWorker.ready;
    await reg.sync.register('sync-notes');
    log('ws', 'Background sync agendado');
  }
}

/* ── Push notifications ──────────────────────────────────────────────────── */
async function subscribePush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    toast('Push não suportado neste navegador');
    return;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    const res = await fetch(`${API}/vapid-public-key`);
    const { key } = await res.json();

    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlB64ToUint8Array(key),
    });

    await fetch(`${API}/push/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sub),
    });

    pushSub = sub;
    updatePushUI(true);
    log('push', 'Inscrito para push notifications');
    toast('🔔 Push ativado!');
  } catch (err) {
    log('error', `Push subscribe falhou: ${err.message}`);
    toast('Erro ao ativar push — verifique permissões');
  }
}

async function unsubscribePush() {
  if (!pushSub) return;
  await fetch(`${API}/push/unsubscribe`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: pushSub.endpoint }),
  });
  await pushSub.unsubscribe();
  pushSub = null;
  updatePushUI(false);
  log('push', 'Desinscrito do push');
  toast('🔕 Push desativado');
}

function updatePushUI(active) {
  $('#push-status-text').textContent = active ? 'Notificações ativas' : 'Notificações desativadas';
  $('#push-status-sub').textContent  = active ? 'Você receberá alertas de novas notas' : 'Ative para receber notificações';
  $('#push-icon').textContent = active ? '🔔' : '🔕';
  $('#btn-push-sub').style.display   = active ? 'none'  : '';
  $('#btn-push-unsub').style.display = active ? ''      : 'none';
  $('#badge-push').textContent = active ? '🔔 Push ON' : '🔕 Push OFF';
  $('#badge-push').className   = active ? 'badge push'  : 'badge';
}

/* ── Test push ───────────────────────────────────────────────────────────── */
async function testPush() {
  await addNote();
  log('push', 'Nota adicionada → push deve disparar');
}

/* ── Service Worker ──────────────────────────────────────────────────────── */
async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    log('rest', `SW registrado — escopo: ${reg.scope}`);
    $('#badge-cache').textContent = '📦 Cache ON';
    $('#badge-cache').className   = 'badge cache';

    // Check existing push subscription
    const sub = await reg.pushManager.getSubscription();
    if (sub) { pushSub = sub; updatePushUI(true); }
  } catch (err) {
    log('error', `SW falhou: ${err.message}`);
  }
}

/* ── Helpers ─────────────────────────────────────────────────────────────── */
function urlB64ToUint8Array(b64) {
  const pad  = '='.repeat((4 - b64.length % 4) % 4);
  const base = (b64 + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin  = atob(base);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function openDB() {
  return new Promise((res, rej) => {
    const req = indexedDB.open('pwa-notes-sync', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('queue', { keyPath: 'id', autoIncrement: true });
    req.onsuccess = () => res(req.result);
    req.onerror   = () => rej(req.error);
  });
}

/* ── Input keyboard shortcut ─────────────────────────────────────────────── */
$('#note-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addNote(); }
});

/* ── Health check ────────────────────────────────────────────────────────── */
async function healthCheck() {
  try {
    const r = await fetch(`${API}/health`);
    const d = await r.json();
    log('rest', `GET /api/health → notas:${d.notes} subs:${d.subscribers}`);
    toast(`Servidor OK — ${d.notes} nota(s), ${d.subscribers} assinante(s)`);
  } catch {
    log('error', 'Health check falhou — servidor offline?');
  }
}

/* ── Init ────────────────────────────────────────────────────────────────── */
registerSW();
connectWS();
renderEmptyState();
log('rest', 'App iniciado');
