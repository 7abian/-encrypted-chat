import { createServer } from 'http'
import { readFileSync, existsSync } from 'fs'
import { join, extname, dirname } from 'path'
import { fileURLToPath } from 'url'
import { WebSocketServer } from 'ws'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PORT = parseInt(process.env.PORT || '3000', 10)
const STATIC_DIR = join(__dirname, '..', 'dist')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

// ====== Room Management ======
const rooms = new Map()

function generateCode() {
  let code = ''
  for (let i = 0; i < 6; i++) code += Math.floor(Math.random() * 10).toString()
  return code
}

function relay(sender, data) {
  const room = findRoom(sender)
  if (!room) return
  for (const peer of room.peers) {
    if (peer !== sender && peer.readyState === 1) {
      peer.send(JSON.stringify(data))
      return
    }
  }
}

function findRoom(ws) {
  for (const [, room] of rooms) {
    if (room.peers.includes(ws)) return room
  }
}

// ====== HTTP Server ======
const server = createServer((req, res) => {
  const url = req.url || '/'
  const filePath = url === '/' || !extname(url)
    ? join(STATIC_DIR, 'index.html')
    : join(STATIC_DIR, url)

  if (!existsSync(filePath)) {
    const index = join(STATIC_DIR, 'index.html')
    if (existsSync(index)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(readFileSync(index))
      return
    }
    res.writeHead(404)
    res.end('Not found')
    return
  }

  const ext = extname(filePath)
  const contentType = MIME[ext] || 'application/octet-stream'
  res.writeHead(200, { 'Content-Type': contentType })
  res.end(readFileSync(filePath))
})

// ====== WebSocket ======
const wss = new WebSocketServer({ noServer: true })

server.on('upgrade', (req, socket, head) => {
  if (req.url === '/ws') {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req)
    })
  } else {
    socket.destroy()
  }
})

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let msg
    try { msg = JSON.parse(raw.toString()) } catch { return }

    switch (msg.type) {
      case 'create_room': {
        let code = generateCode()
        while (rooms.has(code)) code = generateCode()
        rooms.set(code, { code, peers: [ws] })
        ws.send(JSON.stringify({ type: 'room_created', code }))
        break
      }
      case 'join_room': {
        const code = msg.code
        const room = rooms.get(code)
        if (!room) { ws.send(JSON.stringify({ type: 'error', message: '房间不存在' })); return }
        if (room.peers.length >= 2) { ws.send(JSON.stringify({ type: 'error', message: '房间已满' })); return }
        room.peers.push(ws)
        ws.send(JSON.stringify({ type: 'room_joined', code }))
        const other = room.peers.find(p => p !== ws)
        if (other) other.send(JSON.stringify({ type: 'peer_joined' }))
        break
      }
      case 'x3dh_init':
      case 'x3dh_reply':
      case 'data':
        relay(ws, msg)
        break
    }
  })

  ws.on('close', () => {
    const room = findRoom(ws)
    if (room) {
      const other = room.peers.find(p => p !== ws && p.readyState === 1)
      if (other) other.send(JSON.stringify({ type: 'peer_left' }))
      rooms.delete(room.code)
    }
  })
})

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`)
})
