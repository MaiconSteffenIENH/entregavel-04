import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import webpush from 'web-push';
import cors from 'cors';
import { randomUUID } from 'crypto';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ─── VAPID keys (generate once with: npx web-push generate-vapid-keys) ───────
// Using static keys for demo; in prod load from env vars
const VAPID_PUBLIC  = 'BEqp3HS3vMKJr0wTRYk2z6b9kNnkn0VuvM5sPz8q3VSwkRr-FvfCn7HpwIcKPaXOFIIW0L2I55vCWJQqj2SnpOQ';
const VAPID_PRIVATE = 'y7o7CxBQjhJr9dU5W1LFpS8fUxYnRQaFGXkw3VfUgMQ';

webpush.setVapidDetails('mailto:demo@example.com', VAPID_PUBLIC, VAPID_PRIVATE);

const app    = express();
const server = createServer(app);
const wss    = new WebSocketServer({ server });

app.use(cors());
app.use(express.json());
app.use(express.static(join(__dirname, '../frontend/public')));

// ─── In-memory stores ─────────────────────────────────────────────────────────
const notes = new Map();          // id → note
const pushSubscriptions = new Map(); // endpoint → subscription

// ─── WebSocket broadcast helper ──────────────────────────────────────────────
function broadcast(event, data, skip = null) {
  const msg = JSON.stringify({ event, data });
  for (const client of wss.clients) {
    if (client !== skip && client.readyState === 1) client.send(msg);
  }
}

// ─── WebSocket connection ─────────────────────────────────────────────────────
wss.on('connection', (ws) => {
  const clientId = randomUUID().slice(0, 8);
  console.log(`[WS] client connected: ${clientId}`);

  // Send full state on connect
  ws.send(JSON.stringify({ event: 'init', data: [...notes.values()] }));

  ws.on('message', (raw) => {
    try {
      const { event, data } = JSON.parse(raw);
      if (event === 'ping') return ws.send(JSON.stringify({ event: 'pong' }));

      if (event === 'note:add') {
        const note = { id: randomUUID(), text: data.text, ts: Date.now() };
        notes.set(note.id, note);
        broadcast('note:added', note, ws);
        ws.send(JSON.stringify({ event: 'note:added', data: note }));
        sendPushToAll(`Nova nota: "${note.text.slice(0, 50)}"`);
      }

      if (event === 'note:delete') {
        notes.delete(data.id);
        broadcast('note:deleted', { id: data.id }, ws);
        ws.send(JSON.stringify({ event: 'note:deleted', data: { id: data.id } }));
      }
    } catch (e) {
      console.error('[WS] parse error', e);
    }
  });

  ws.on('close', () => console.log(`[WS] client disconnected: ${clientId}`));
});

// ─── REST – Notes ─────────────────────────────────────────────────────────────
app.get('/api/notes', (_req, res) => {
  res.json([...notes.values()].sort((a, b) => b.ts - a.ts));
});

app.post('/api/notes', (req, res) => {
  const { text } = req.body;
  if (!text?.trim()) return res.status(400).json({ error: 'text required' });
  const note = { id: randomUUID(), text: text.trim(), ts: Date.now() };
  notes.set(note.id, note);
  broadcast('note:added', note);
  sendPushToAll(`Nova nota: "${note.text.slice(0, 50)}"`);
  res.status(201).json(note);
});

app.delete('/api/notes/:id', (req, res) => {
  if (!notes.delete(req.params.id)) return res.status(404).json({ error: 'not found' });
  broadcast('note:deleted', { id: req.params.id });
  res.status(204).end();
});

// ─── REST – Push subscriptions ────────────────────────────────────────────────
app.get('/api/vapid-public-key', (_req, res) => {
  res.json({ key: VAPID_PUBLIC });
});

app.post('/api/push/subscribe', (req, res) => {
  const sub = req.body;
  if (!sub?.endpoint) return res.status(400).json({ error: 'invalid subscription' });
  pushSubscriptions.set(sub.endpoint, sub);
  console.log(`[PUSH] subscribed: ${sub.endpoint.slice(0, 50)}…`);
  res.status(201).json({ ok: true });
});

app.delete('/api/push/unsubscribe', (req, res) => {
  pushSubscriptions.delete(req.body?.endpoint);
  res.status(204).end();
});

// ─── REST – Health ────────────────────────────────────────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', notes: notes.size, subscribers: pushSubscriptions.size });
});

// ─── Push helper ─────────────────────────────────────────────────────────────
async function sendPushToAll(body) {
  const payload = JSON.stringify({ title: 'PWA Notes', body });
  for (const [endpoint, sub] of pushSubscriptions) {
    try {
      await webpush.sendNotification(sub, payload);
    } catch (err) {
      if (err.statusCode === 410) pushSubscriptions.delete(endpoint); // expired
    }
  }
}

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => console.log(`Server listening on http://localhost:${PORT}`));
