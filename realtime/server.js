// Invexa live updates for every screen (sales alerts, subscription/session changes, billing, and the restaurant
// kitchen, delivery, riders, waiters and tables). There is no polling in the app: screens reload when told here.
// A small Socket.IO service next to the app:  node realtime/server.js   (pm2: see ecosystem.config.js)
//  • browsers connect with a 10-minute pass from /api/realtime/token and join only their own rooms:
//    s:<shop> (their shop), t:<tenant> (their account), u:<user> (themselves)
//  • the app POSTs /emit {shop_id | tenant_id | user_id, topics, ticket_id} after a change → those screens reload
//  • it carries no business data — only "something changed", so a screen always shows what the database says
'use strict'
const http = require('http')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { Server } = require('socket.io')

// read ../.env when started without the app's environment (pm2 / systemd)
;(function loadEnv() {
  const f = path.join(__dirname, '..', '.env')
  if (!fs.existsSync(f)) return
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (!m || process.env[m[1]] !== undefined) continue
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
})()

const SECRET = process.env.NEXTAUTH_SECRET
if (!SECRET) { console.error('[realtime] NEXTAUTH_SECRET is not set — refusing to start'); process.exit(1) }
const PORT = Number(process.env.REALTIME_PORT || 3101)
const HOST = process.env.REALTIME_HOST || '127.0.0.1'
const KEY = crypto.createHash('sha256').update('invexa-realtime:' + SECRET).digest()
const EMIT_KEY = crypto.createHash('sha256').update('invexa-realtime-emit:' + SECRET).digest('hex')

function verify(token) {
  const [body, sig] = String(token || '').split('.')
  if (!body || !sig) return null
  const want = crypto.createHmac('sha256', KEY).update(body).digest()
  const got = Buffer.from(sig, 'base64url')
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null
  try {
    const c = JSON.parse(Buffer.from(body, 'base64url').toString())
    if (!c || typeof c.exp !== 'number' || c.exp * 1000 < Date.now() || !Array.isArray(c.s)) return null
    return c
  } catch { return null }
}

const stats = { emits: 0, delivered: 0, started: new Date().toISOString() }
const TOPICS = new Set(['floor', 'kitchen', 'dispatch', 'rider', 'live', 'alerts', 'session', 'billing', 'sales', 'stock'])

const server = http.createServer((req, res) => {
  const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)) }
  if (req.method === 'GET' && req.url === '/health') return send(200, { ok: true, connections: io.engine.clientsCount, ...stats })
  if (req.method === 'POST' && req.url === '/emit') {
    const k = String(req.headers['x-invexa-key'] || '')
    if (k.length !== EMIT_KEY.length || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(EMIT_KEY))) return send(403, { ok: false })
    let raw = ''
    req.on('data', (c) => { raw += c; if (raw.length > 4096) req.destroy() })
    req.on('end', () => {
      let b; try { b = JSON.parse(raw) } catch { return send(400, { ok: false }) }
      const id = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null)
      const shop = id(b.shop_id), tenant = id(b.tenant_id), user = typeof b.user_id === 'string' && /^[\w-]{1,191}$/.test(b.user_id) ? b.user_id : null
      const room = shop ? `s:${shop}` : tenant ? `t:${tenant}` : user ? `u:${user}` : null
      if (!room) return send(400, { ok: false })
      const topics = (Array.isArray(b.topics) ? b.topics : []).filter((t) => TOPICS.has(t))
      const n = io.sockets.adapter.rooms.get(room)?.size || 0
      io.to(room).emit('live', { topics, ticket_id: Number(b.ticket_id) || null, at: Date.now() })
      stats.emits++; stats.delivered += n
      send(200, { ok: true, delivered: n })
    })
    return
  }
  if (!req.url.startsWith('/socket.io')) send(404, { ok: false })
})

const io = new Server(server, {
  path: '/socket.io',
  cors: { origin: true, credentials: false }, // passes are sent in the handshake, not cookies
  maxHttpBufferSize: 1024, // browsers never send us data
  pingInterval: 25000, pingTimeout: 20000,
  transports: ['websocket', 'polling'],
})

io.use((socket, next) => {
  const c = verify(socket.handshake.auth && socket.handshake.auth.token)
  if (!c) return next(new Error('unauthorized'))
  socket.data.claims = c
  next()
})

io.on('connection', (socket) => {
  const c = socket.data.claims
  for (const s of c.s.slice(0, 50)) socket.join(`s:${Number(s)}`)
  if (Number.isInteger(c.t) && c.t > 0) socket.join(`t:${c.t}`)
  if (typeof c.u === 'string' && c.u) socket.join(`u:${c.u}`)
  // the pass expires: drop the socket then, the browser reconnects with a fresh one
  const ms = Math.max(1000, c.exp * 1000 - Date.now())
  const t = setTimeout(() => socket.disconnect(true), ms)
  socket.on('disconnect', () => clearTimeout(t))
  // anything a browser sends is ignored
  socket.onAny(() => {})
})

server.listen(PORT, HOST, () => console.log(`[realtime] listening on ${HOST}:${PORT}`))
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { io.close(); server.close(() => process.exit(0)) })
