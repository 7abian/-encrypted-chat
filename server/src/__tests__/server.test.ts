import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'http'
import { WebSocketServer, WebSocket } from 'ws'

// Inline minimal server logic for testing (avoids import.meta.dirname issues in test runner)
const RECONNECT_GRACE = 200

interface TestRoom {
  code: string
  peers: WebSocket[]
  disconnectedSlot: number | null
  graceTimer: ReturnType<typeof setTimeout> | null
}

function createTestServer(): { server: ReturnType<typeof createServer>; wss: WebSocketServer; port: number } {
  const rooms = new Map<string, TestRoom>()
  const peerClientIds = new WeakMap<WebSocket, string>()

  function generateCode(): string {
    let code = ''
    for (let i = 0; i < 6; i++) code += Math.floor(Math.random() * 10).toString()
    return code
  }

  function findRoom(ws: WebSocket) {
    for (const [, room] of rooms) {
      if (room.peers.includes(ws)) return room
    }
  }

  function pruneClosedPeers(room: TestRoom): void {
    for (let i = room.peers.length - 1; i >= 0; i--) {
      if (room.peers[i].readyState === WebSocket.CLOSED) {
        room.peers.splice(i, 1)
        if (room.disconnectedSlot === i) room.disconnectedSlot = null
        else if (room.disconnectedSlot !== null && room.disconnectedSlot > i) room.disconnectedSlot--
      }
    }
  }

  function relay(sender: WebSocket, data: unknown) {
    const room = findRoom(sender)
    if (!room) return
    for (const peer of room.peers) {
      if (peer !== sender && peer.readyState === WebSocket.OPEN) {
        peer.send(JSON.stringify(data))
        return
      }
    }
  }

  const server = createServer()
  const wss = new WebSocketServer({ noServer: true })

  server.on('upgrade', (req, socket, head) => {
    if (req.url === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
    } else {
      socket.destroy()
    }
  })

  wss.on('connection', (ws: WebSocket) => {
    ws.on('message', (raw) => {
      let msg: { type: string; [key: string]: unknown }
      try { msg = JSON.parse(raw.toString()) } catch { return }

      switch (msg.type) {
        case 'create_room': {
          let code = generateCode()
          while (rooms.has(code)) code = generateCode()
          rooms.set(code, { code, peers: [ws], disconnectedSlot: null, graceTimer: null })
          peerClientIds.set(ws, (msg.clientId as string) || '')
          ws.send(JSON.stringify({ type: 'room_created', code }))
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
          ws.send(JSON.stringify({ type: 'room_joined', code }))
          const other = room.peers.find(p => p !== ws && p.readyState === WebSocket.OPEN)
          if (other) other.send(JSON.stringify({ type: 'peer_joined' }))
          break
        }
        case 'rejoin_room': {
          const code = msg.code as string
          const clientId = (msg.clientId as string) || ''
          const room = rooms.get(code)
          if (!room) { ws.send(JSON.stringify({ type: 'error', message: '房间不存在' })); return }
          pruneClosedPeers(room)
          if (room.graceTimer) { clearTimeout(room.graceTimer); room.graceTimer = null }
          const sameIdx = clientId
            ? room.peers.findIndex(p => p !== ws && peerClientIds.get(p) === clientId)
            : -1
          if (sameIdx !== -1) {
            room.peers[sameIdx] = ws
            room.disconnectedSlot = null
          } else if (room.disconnectedSlot !== null) {
            room.peers[room.disconnectedSlot] = ws
            room.disconnectedSlot = null
          } else if (room.peers.length < 2) {
            room.peers.push(ws)
          } else {
            room.peers[0] = ws
          }
          peerClientIds.set(ws, clientId)
          const other = room.peers.find(p => p !== ws && p.readyState === WebSocket.OPEN)
          ws.send(JSON.stringify({ type: 'room_joined', code, hasPeer: !!other }))
          if (other) other.send(JSON.stringify({ type: msg.fullReset ? 'peer_rejoined' : 'peer_reconnected' }))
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
      if (!room) return
      const idx = room.peers.indexOf(ws)
      if (idx === -1) return
      room.disconnectedSlot = idx
      room.graceTimer = setTimeout(() => {
        const other = room.peers.find(p => p !== ws && p.readyState === WebSocket.OPEN)
        if (other) other.send(JSON.stringify({ type: 'peer_left' }))
        rooms.delete(room.code)
      }, RECONNECT_GRACE)
      const other = room.peers.find(p => p !== ws && p.readyState === WebSocket.OPEN)
      if (other) other.send(JSON.stringify({ type: 'peer_unstable' }))
    })
  })

  return { server, wss, port: 0 }
}

// Helper: connect a WS client and collect messages
function connectClient(url: string): Promise<{ ws: WebSocket; messages: unknown[]; waitFor: (pred: (m: any) => boolean) => Promise<any> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    const messages: unknown[] = []
    ws.on('open', () => {
      const waitFor = (pred: (m: any) => boolean): Promise<any> => {
        const found = messages.find(pred)
        if (found) return Promise.resolve(found)
        return new Promise((res) => {
          const handler = (raw: any) => {
            const msg = JSON.parse(raw.toString())
            if (pred(msg)) { ws.off('message', handler); res(msg) }
          }
          ws.on('message', handler)
        })
      }
      resolve({ ws, messages, waitFor })
    })
    ws.on('message', (raw) => messages.push(JSON.parse(raw.toString())))
    ws.on('error', reject)
  })
}

describe('WebSocket signaling server', () => {
  let server: ReturnType<typeof createServer>
  let wss: WebSocketServer
  let baseUrl: string

  before(async () => {
    const test = createTestServer()
    server = test.server
    wss = test.wss
    await new Promise<void>((resolve) => {
      server.listen(0, () => {
        const addr = server.address() as { port: number }
        baseUrl = `ws://localhost:${addr.port}/ws`
        resolve()
      })
    })
  })

  after(async () => {
    wss.clients.forEach((c) => c.close())
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  it('create room returns a 6-digit code', async () => {
    const { ws, waitFor } = await connectClient(baseUrl)
    ws.send(JSON.stringify({ type: 'create_room' }))
    const msg = await waitFor((m: any) => m.type === 'room_created')
    assert.equal(msg.type, 'room_created')
    assert.match(msg.code, /^\d{6}$/)
    ws.close()
  })

  it('join nonexistent room returns error', async () => {
    const { ws, waitFor } = await connectClient(baseUrl)
    ws.send(JSON.stringify({ type: 'join_room', code: '999999' }))
    const msg = await waitFor((m: any) => m.type === 'error')
    assert.equal(msg.type, 'error')
    assert.ok(msg.message.includes('不存在'))
    ws.close()
  })

  it('join room notifies creator with peer_joined', async () => {
    const c1 = await connectClient(baseUrl)
    c1.ws.send(JSON.stringify({ type: 'create_room' }))
    const created = await c1.waitFor((m: any) => m.type === 'room_created')

    const c2 = await connectClient(baseUrl)
    c2.ws.send(JSON.stringify({ type: 'join_room', code: created.code }))
    await c2.waitFor((m: any) => m.type === 'room_joined')

    const peerJoined = await c1.waitFor((m: any) => m.type === 'peer_joined')
    assert.equal(peerJoined.type, 'peer_joined')

    c1.ws.close()
    c2.ws.close()
  })

  it('room is full after 2 peers', async () => {
    const c1 = await connectClient(baseUrl)
    c1.ws.send(JSON.stringify({ type: 'create_room' }))
    const created = await c1.waitFor((m: any) => m.type === 'room_created')

    const c2 = await connectClient(baseUrl)
    c2.ws.send(JSON.stringify({ type: 'join_room', code: created.code }))
    await c2.waitFor((m: any) => m.type === 'room_joined')

    const c3 = await connectClient(baseUrl)
    c3.ws.send(JSON.stringify({ type: 'join_room', code: created.code }))
    const err = await c3.waitFor((m: any) => m.type === 'error')
    assert.ok(err.message.includes('已满'))

    c1.ws.close(); c2.ws.close(); c3.ws.close()
  })

  it('relay x3dh_init to peer', async () => {
    const c1 = await connectClient(baseUrl)
    c1.ws.send(JSON.stringify({ type: 'create_room' }))
    const created = await c1.waitFor((m: any) => m.type === 'room_created')

    const c2 = await connectClient(baseUrl)
    c2.ws.send(JSON.stringify({ type: 'join_room', code: created.code }))
    await c2.waitFor((m: any) => m.type === 'room_joined')

    c1.ws.send(JSON.stringify({ type: 'x3dh_init', ik: 'aaa', ek: 'bbb', sig: 'ccc' }))
    const relayed = await c2.waitFor((m: any) => m.type === 'x3dh_init')
    assert.equal(relayed.ik, 'aaa')
    assert.equal(relayed.ek, 'bbb')
    assert.equal(relayed.sig, 'ccc')

    c1.ws.close(); c2.ws.close()
  })

  it('relay data messages', async () => {
    const c1 = await connectClient(baseUrl)
    c1.ws.send(JSON.stringify({ type: 'create_room' }))
    const created = await c1.waitFor((m: any) => m.type === 'room_created')

    const c2 = await connectClient(baseUrl)
    c2.ws.send(JSON.stringify({ type: 'join_room', code: created.code }))
    await c2.waitFor((m: any) => m.type === 'room_joined')

    c1.ws.send(JSON.stringify({ type: 'data', payload: 'encrypted_payload_here' }))
    const relayed = await c2.waitFor((m: any) => m.type === 'data')
    assert.equal(relayed.payload, 'encrypted_payload_here')

    c1.ws.close(); c2.ws.close()
  })

  it('peer disconnect notifies other with peer_left', async () => {
    const c1 = await connectClient(baseUrl)
    c1.ws.send(JSON.stringify({ type: 'create_room' }))
    const created = await c1.waitFor((m: any) => m.type === 'room_created')

    const c2 = await connectClient(baseUrl)
    c2.ws.send(JSON.stringify({ type: 'join_room', code: created.code }))
    await c2.waitFor((m: any) => m.type === 'room_joined')

    c2.ws.close()
    const left = await c1.waitFor((m: any) => m.type === 'peer_left')
    assert.equal(left.type, 'peer_left')

    c1.ws.close()
  })

  it('rejoin with fullReset reuses slot and notifies peer_rejoined', async () => {
    const c1 = await connectClient(baseUrl)
    c1.ws.send(JSON.stringify({ type: 'create_room' }))
    const created = await c1.waitFor((m: any) => m.type === 'room_created')

    const c2 = await connectClient(baseUrl)
    c2.ws.send(JSON.stringify({ type: 'join_room', code: created.code }))
    await c2.waitFor((m: any) => m.type === 'room_joined')
    await c1.waitFor((m: any) => m.type === 'peer_joined')

    // c2 刷新：旧连接断开
    c2.ws.close()
    await c1.waitFor((m: any) => m.type === 'peer_unstable')

    // c2 新页面重连（fullReset）
    const c2b = await connectClient(baseUrl)
    c2b.ws.send(JSON.stringify({ type: 'rejoin_room', code: created.code, fullReset: true }))
    const rejoined = await c2b.waitFor((m: any) => m.type === 'room_joined')
    assert.equal(rejoined.hasPeer, true)

    const peerRejoined = await c1.waitFor((m: any) => m.type === 'peer_rejoined')
    assert.equal(peerRejoined.type, 'peer_rejoined')

    c1.ws.close(); c2b.ws.close()
  })

  it('rejoin without fullReset notifies peer_reconnected', async () => {
    const c1 = await connectClient(baseUrl)
    c1.ws.send(JSON.stringify({ type: 'create_room' }))
    const created = await c1.waitFor((m: any) => m.type === 'room_created')

    const c2 = await connectClient(baseUrl)
    c2.ws.send(JSON.stringify({ type: 'join_room', code: created.code }))
    await c2.waitFor((m: any) => m.type === 'room_joined')

    c2.ws.close()
    await c1.waitFor((m: any) => m.type === 'peer_unstable')

    const c2b = await connectClient(baseUrl)
    c2b.ws.send(JSON.stringify({ type: 'rejoin_room', code: created.code }))
    const rejoined = await c2b.waitFor((m: any) => m.type === 'room_joined')
    assert.equal(rejoined.hasPeer, true)

    const peerReconnected = await c1.waitFor((m: any) => m.type === 'peer_reconnected')
    assert.equal(peerReconnected.type, 'peer_reconnected')

    c1.ws.close(); c2b.ws.close()
  })

  it('join_room reuses disconnected slot instead of returning full', async () => {
    const c1 = await connectClient(baseUrl)
    c1.ws.send(JSON.stringify({ type: 'create_room' }))
    const created = await c1.waitFor((m: any) => m.type === 'room_created')

    const c2 = await connectClient(baseUrl)
    c2.ws.send(JSON.stringify({ type: 'join_room', code: created.code }))
    await c2.waitFor((m: any) => m.type === 'room_joined')

    // c2 断开，留下断线槽位
    c2.ws.close()
    await c1.waitFor((m: any) => m.type === 'peer_unstable')

    // c3 用 join_room 加入：应复用槽位，而不是「房间已满」
    const c3 = await connectClient(baseUrl)
    c3.ws.send(JSON.stringify({ type: 'join_room', code: created.code }))
    const joined = await c3.waitFor((m: any) => m.type === 'room_joined')
    assert.equal(joined.code, created.code)

    // 宽限期过后房间不应被销毁（grace 已被清除），消息仍能中继
    await new Promise((r) => setTimeout(r, RECONNECT_GRACE + 50))
    c1.ws.send(JSON.stringify({ type: 'data', payload: 'hello' }))
    const relayed = await c3.waitFor((m: any) => m.type === 'data')
    assert.equal(relayed.payload, 'hello')

    c1.ws.close(); c3.ws.close()
  })

  it('rejoin replaces stale open connection by clientId (delayed close)', async () => {
    const c1 = await connectClient(baseUrl)
    c1.ws.send(JSON.stringify({ type: 'create_room', clientId: 'peer-A' }))
    const created = await c1.waitFor((m: any) => m.type === 'room_created')

    // 模拟隧道延迟断开：旧连接仍 open，直接以相同 clientId 重连
    const c1b = await connectClient(baseUrl)
    c1b.ws.send(JSON.stringify({ type: 'rejoin_room', code: created.code, fullReset: true, clientId: 'peer-A' }))
    const rejoined = await c1b.waitFor((m: any) => m.type === 'room_joined')
    // 旧连接被替换，不应把旧的自己当成 peer
    assert.equal(rejoined.hasPeer, false)

    // 房间未被占满，真实 joiner 仍能加入
    const c2 = await connectClient(baseUrl)
    c2.ws.send(JSON.stringify({ type: 'join_room', code: created.code, clientId: 'peer-B' }))
    await c2.waitFor((m: any) => m.type === 'room_joined')
    const peerJoined = await c1b.waitFor((m: any) => m.type === 'peer_joined')
    assert.equal(peerJoined.type, 'peer_joined')

    c1.ws.close(); c1b.ws.close(); c2.ws.close()
  })
})
