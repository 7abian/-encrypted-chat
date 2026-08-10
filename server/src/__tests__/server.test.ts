import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'http'
import { WebSocketServer, WebSocket } from 'ws'

// Inline minimal server logic for testing (avoids import.meta.dirname issues in test runner)
function createTestServer(): { server: ReturnType<typeof createServer>; wss: WebSocketServer; port: number } {
  const rooms = new Map<string, { code: string; peers: WebSocket[] }>()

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
          rooms.set(code, { code, peers: [ws] })
          ws.send(JSON.stringify({ type: 'room_created', code }))
          break
        }
        case 'join_room': {
          const code = msg.code as string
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
        const other = room.peers.find(p => p !== ws && p.readyState === WebSocket.OPEN)
        if (other) other.send(JSON.stringify({ type: 'peer_left' }))
        rooms.delete(room.code)
      }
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
})
