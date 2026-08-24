/**
 * 合并服务器 — 静态文件 + WebSocket 信令，单端口
 *
 * - /ws            → WebSocket 信令
 * - 其他路径       → 静态文件 (../client/dist/)
 *
 * 功能：
 * - 房间管理（创建/加入/重连）
 * - ping/pong 心跳
 * - leave 主动断开
 * - 5分钟无消息自动销毁房间
 * - 断线 15s 宽限期等待重连
 */
import { createServer, IncomingMessage, ServerResponse } from 'http'
import { readFileSync, existsSync } from 'fs'
import { join, extname } from 'path'
import { WebSocketServer, WebSocket } from 'ws'

const PORT = parseInt(process.env.PORT || '3000', 10)
const STATIC_DIR = process.env.STATIC_DIR
  || join(import.meta.dirname, '..', '..', 'client', 'dist')

const IDLE_TIMEOUT = 5 * 60 * 1000
const RECONNECT_GRACE = 30_000  // 断线宽限从15s延长到30s（隧道不稳定时更宽容）

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

// ====== 房间管理 ======
interface Room {
  code: string
  peers: WebSocket[]
  idleTimer: ReturnType<typeof setTimeout> | null
  graceTimer: ReturnType<typeof setTimeout> | null
  disconnectedSlot: number | null
}
const rooms = new Map<string, Room>()
// 每个连接携带的客户端标识（用于刷新后按身份替换旧连接，应对隧道延迟断开）
const peerClientIds = new WeakMap<WebSocket, string>()

function generateCode(): string {
  let code = ''
  for (let i = 0; i < 6; i++) code += Math.floor(Math.random() * 10).toString()
  return code
}

function relay(sender: WebSocket, data: unknown): void {
  const room = findRoom(sender)
  if (!room) return
  for (const peer of room.peers) {
    if (peer !== sender && peer.readyState === WebSocket.OPEN) {
      peer.send(JSON.stringify(data))
      return
    }
  }
}

function findRoom(ws: WebSocket): Room | undefined {
  for (const [, room] of rooms) {
    if (room.peers.includes(ws)) return room
  }
}

/** 移除房间中已彻底断开的 peer，并在 join/rejoin 时复用断线槽位 */
function pruneClosedPeers(room: Room): void {
  for (let i = room.peers.length - 1; i >= 0; i--) {
    if (room.peers[i].readyState === WebSocket.CLOSED) {
      room.peers.splice(i, 1)
      if (room.disconnectedSlot === i) room.disconnectedSlot = null
      else if (room.disconnectedSlot !== null && room.disconnectedSlot > i) room.disconnectedSlot--
    }
  }
}

function resetRoomIdle(room: Room): void {
  if (room.idleTimer) clearTimeout(room.idleTimer)
  room.idleTimer = setTimeout(() => {
    for (const peer of room.peers) {
      if (peer.readyState === WebSocket.OPEN) {
        peer.send(JSON.stringify({ type: 'idle_timeout' }))
        peer.close()
      }
    }
    rooms.delete(room.code)
    console.log(`⏰ 房间 ${room.code} 因5分钟无活动已销毁`)
  }, IDLE_TIMEOUT)
}

function destroyRoom(room: Room): void {
  if (room.idleTimer) clearTimeout(room.idleTimer)
  if (room.graceTimer) clearTimeout(room.graceTimer)
  rooms.delete(room.code)
  console.log(`🗑️  房间 ${room.code} 已销毁`)
}

// ====== HTTP 服务器 ======
const server = createServer((req: IncomingMessage, res: ServerResponse) => {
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

// ====== WebSocket（挂在 /ws 路径）======
const wss = new WebSocketServer({ server, path: '/ws' })

wss.on('connection', (ws: WebSocket) => {
  console.log('📡 新 WebSocket 连接')

  ws.on('message', (raw) => {
    let msg: { type: string; [key: string]: unknown }
    try { msg = JSON.parse(raw.toString()) } catch { return }

    switch (msg.type) {
      case 'ping': {
        ws.send(JSON.stringify({ type: 'pong' }))
        break
      }
      case 'ka': {
        // 隧道 keepalive — 回复 ack 并重置空闲计时
        ws.send(JSON.stringify({ type: 'ka_ack' }))
        const room = findRoom(ws)
        if (room) resetRoomIdle(room)
        break
      }
      case 'create_room': {
        let code = generateCode()
        while (rooms.has(code)) code = generateCode()
        const room: Room = { code, peers: [ws], idleTimer: null, graceTimer: null, disconnectedSlot: null }
        rooms.set(code, room)
        peerClientIds.set(ws, (msg.clientId as string) || '')
        resetRoomIdle(room)
        ws.send(JSON.stringify({ type: 'room_created', code }))
        console.log(`🏠 房间 ${code} 已创建`)
        break
      }
      case 'join_room': {
        const code = msg.code as string
        const room = rooms.get(code)
        if (!room) { ws.send(JSON.stringify({ type: 'error', message: '房间不存在' })); return }
        pruneClosedPeers(room)
        if (room.peers.length >= 2 && room.disconnectedSlot === null) {
          ws.send(JSON.stringify({ type: 'error', message: '房间已满' }))
          return
        }
        if (room.graceTimer) { clearTimeout(room.graceTimer); room.graceTimer = null }
        if (room.disconnectedSlot !== null) {
          room.peers[room.disconnectedSlot] = ws
          room.disconnectedSlot = null
        } else {
          room.peers.push(ws)
        }
        peerClientIds.set(ws, (msg.clientId as string) || '')
        resetRoomIdle(room)
        ws.send(JSON.stringify({ type: 'room_joined', code }))
        const other = room.peers.find(p => p !== ws && p.readyState === WebSocket.OPEN)
        if (other) other.send(JSON.stringify({ type: 'peer_joined' }))
        console.log(`🚪 加入房间 ${code}（${room.peers.length}/2）`)
        break
      }
      case 'rejoin_room': {
        const code = msg.code as string
        const clientId = (msg.clientId as string) || ''
        const room = rooms.get(code)
        if (!room) { ws.send(JSON.stringify({ type: 'error', message: '房间不存在' })); return }
        pruneClosedPeers(room)
        if (room.graceTimer) { clearTimeout(room.graceTimer); room.graceTimer = null }
        // 优先按 clientId 替换旧连接（应对隧道延迟断开、旧连接仍 open 的情况）
        const sameIdx = clientId
          ? room.peers.findIndex(p => p !== ws && peerClientIds.get(p) === clientId)
          : -1
        if (sameIdx !== -1) {
          room.peers[sameIdx] = ws
          room.disconnectedSlot = null
        } else if (room.disconnectedSlot !== null) {
          room.peers[room.disconnectedSlot] = ws
          room.disconnectedSlot = null
        } else {
          const closingIdx = room.peers.findIndex(p => p.readyState !== WebSocket.OPEN)
          if (closingIdx !== -1) room.peers[closingIdx] = ws
          else if (room.peers.length < 2) room.peers.push(ws)
          else room.peers[0] = ws
        }
        peerClientIds.set(ws, clientId)
        resetRoomIdle(room)
        const other = room.peers.find(p => p !== ws && p.readyState === WebSocket.OPEN)
        ws.send(JSON.stringify({ type: 'room_joined', code, hasPeer: !!other }))
        if (other) {
          other.send(JSON.stringify({ type: msg.fullReset ? 'peer_rejoined' : 'peer_reconnected' }))
        }
        console.log(`🔄 重连房间 ${code}`)
        break
      }
      case 'leave': {
        const room = findRoom(ws)
        if (room) {
          const other = room.peers.find(p => p !== ws && p.readyState === WebSocket.OPEN)
          if (other) other.send(JSON.stringify({ type: 'peer_left', reason: 'leave' }))
          destroyRoom(room)
        }
        ws.close()
        console.log('👋 用户主动离开')
        break
      }
      case 'x3dh_init':
      case 'x3dh_reply': {
        const room = findRoom(ws)
        if (room) resetRoomIdle(room)
        relay(ws, msg)
        console.log(`  ↪ 转发 ${msg.type}`)
        break
      }
      case 'data': {
        const room = findRoom(ws)
        if (room) resetRoomIdle(room)
        relay(ws, msg)
        break
      }
      default: {
        // 转发未知消息类型（如 typing_start, typing_stop 等）
        const room = findRoom(ws)
        if (room) relay(ws, msg)
        break
      }
    }
  })

  ws.on('close', () => {
    const room = findRoom(ws)
    if (!room) return

    const idx = room.peers.indexOf(ws)
    if (idx === -1) return

    // 宽限期：等待 15s 看是否重连
    room.disconnectedSlot = idx
    room.graceTimer = setTimeout(() => {
      const other = room.peers.find(p => p !== ws && p.readyState === WebSocket.OPEN)
      if (other) other.send(JSON.stringify({ type: 'peer_left', reason: 'disconnect' }))
      destroyRoom(room)
    }, RECONNECT_GRACE)

    const other = room.peers.find(p => p !== ws && p.readyState === WebSocket.OPEN)
    if (other) other.send(JSON.stringify({ type: 'peer_unstable' }))
    console.log(`⚠️  房间 ${room.code} 有用户断线，等待重连...`)
  })
})

// ====== 启动 ======
server.listen(PORT, () => {
  console.log(`\n🔐 加密通讯服务器启动`)
  console.log(`   HTTP + WebSocket: http://localhost:${PORT}`)
  console.log(`   WebSocket 路径:   ws://localhost:${PORT}/ws`)
  console.log(`   静态文件:         ${STATIC_DIR}`)
  console.log(`   空闲超时:         5 分钟`)
  console.log(`   断线宽限:         15 秒`)
  console.log(`   只转发公钥/信令，不接触消息内容\n`)
})
