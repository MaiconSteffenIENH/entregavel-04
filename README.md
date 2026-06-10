# 📝 PWA Notes

Progressive Web App de notas com **sincronização em tempo real**, demonstrando os três grandes caminhos de comunicação para aplicações web modernas:

| Caminho | Tecnologia | Papel |
|---|---|---|
| **REST API** | Express (HTTP) | CRUD de notas + fallback confiável |
| **Sincronização** | WebSockets (`ws`) | Propagação em tempo real para todos os clientes |
| **Push** | Web Push + VAPID | Notificações mesmo com o app fechado |

## ✨ Funcionalidades

- ⚡ Sync multicliente instantânea via WebSocket (abra duas abas e veja)
- 🔔 Push notifications com criptografia VAPID
- 📦 Service Worker com cache offline (network-first)
- 🔁 Fallback em cascata: WebSocket → REST → fila offline (IndexedDB + Background Sync)
- 💓 Heartbeat ping/pong e reconexão automática
- 📱 Instalável como app nativo (PWA manifest)
- 📋 Log de eventos em tempo real na própria UI

## 🚀 Como executar

```bash
cd backend
npm install
node server.js
```

Abra **http://localhost:3001** — o frontend é servido pelo próprio Express.

> 💡 Para push notifications, use Chrome ou Edge e clique em "Ativar Notificações" na aba Push.

## 🏗 Estrutura

```
├── backend/
│   └── server.js          # Express + WebSocketServer + web-push
└── frontend/public/
    ├── index.html          # Shell da SPA
    ├── app.js              # Lógica cliente (WS, REST, push, offline)
    ├── sw.js               # Service Worker (cache, push, bg sync)
    ├── style.css           # Design system dark mode
    └── manifest.json       # PWA manifest
```

## 🧪 Testando cada caminho

| Funcionalidade | Como testar |
|---|---|
| WebSocket sync | Duas abas abertas → adicione nota → aparece nas duas |
| REST fallback | Aba WebSocket → "Forçar Desconexão" → adicione nota |
| Push | Aba Push → Ativar → adicione nota → notificação nativa |
| Offline | DevTools → Network → Offline → app continua funcionando |

## ⚠️ Notas de produção

- Gere suas próprias chaves VAPID: `npx web-push generate-vapid-keys` e use variáveis de ambiente
- HTTPS é obrigatório para Service Worker e Push em produção (localhost é exceção)
- Substitua o `Map` em memória por banco persistente (SQLite/PostgreSQL)

---

**Entregável IV** — PWA com REST, WebSocket e Push Notifications
