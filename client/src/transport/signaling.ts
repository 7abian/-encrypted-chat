/**
 * WebSocket 信令 + 数据客户端
 *
 * 功能：
 * - 信令：X3DH 握手消息（JSON）+ WebRTC SDP/ICE 交换
 * - 数据：加密消息中继（hex 编码密文，服务器无法解密）
 * - 心跳：每 25s ping，60s 无 pong 判定断线（隧道宽容）
 * - 自动重连：指数退避（1s, 2s, 4s... 最大 30s）+ 随机抖动
 * - 主动断开：发送 leave 信令后关闭
 * - 5分钟空闲超时：双方无消息自动断开
 * - WebSocket 协议级 ping 作为隧道 keepalive（每 20s）
 */
import type { SignalIO } from './types'

export type SignalingState = 'disconnected' | 'connecting' | 'reconnecting' | 'in_room' | 'error' | 'idle_timeout'

/** 连接质量快照 */
export interface ConnectionQuality {
  rtt: number        // 最近一次 ping/pong 往返时间（ms）
  transport: 'relay' | 'p2p'
}

const HEARTBEAT_INTERVAL = 25_000      // 应用层心跳间隔（隧道环境下不要太频繁）
const HEARTBEAT_TIMEOUT = 60_000       // 心跳超时（隧道延迟高，放宽）
const RECONNECT_MAX_DELAY = 30_000
const RECONNECT_BASE = 1000
const IDLE_TIMEOUT = 5 * 60 * 1000
const WS_PING_INTERVAL = 20_000        // WS 协议级 ping 作为隧道 keepalive

function uint8ToHex(buf: Uint8Array): string {
  return Array.from(buf).map(b => b.toString(16).padStart(2, '0')).join('')
}
function hexToUint8(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < hex.length; i += 2) bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16)
  return bytes
}

/** 每个标签页持久的客户端标识，刷新后保持不变，供服务端匹配旧连接 */
function persistentClientId(): string {
  try {
    let id = sessionStorage.getItem('chat_client_id')
    if (!id) {
      id = Math.random().toString(36).slice(2) + Date.now().toString(36)
      sessionStorage.setItem('chat_client_id', id)
    }
    return id
  } catch {
    return Math.random().toString(36).slice(2)
  }
}

export class SignalingClient implements SignalIO {
  private ws: WebSocket | null = null
  private url: string
  private pending: Array<Record<string, unknown>> = []
  private msgHandlers: Array<(data: Uint8Array) => void> = []

  private heartbeatTimer: ReturnType<typeof setInterval> | null = null
  private pongTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectAttempt = 0
  private intentionalClose = false
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private wsPingTimer: ReturnType<typeof setInterval> | null = null

  /** 连接质量 */
  quality: ConnectionQuality = { rtt: 0, transport: 'relay' }
  private pingSentAt = 0

  onSignal: ((msg: Record<string, unknown>) => void) | null = null
  onStateChange: ((s: SignalingState) => void) | null = null
  onIdleTimeout: (() => void) | null = null
  onReconnecting: (() => void) | null = null
  onReconnected: (() => void) | null = null

  state: SignalingState = 'disconnected'
  roomCode = ''
  /** 刷新后保持不变，服务端据此替换旧连接 */
  readonly clientId: string

  constructor(url: string) {
    this.url = url
    this.clientId = persistentClientId()
  }

  connect(): Promise<void> {
    this.intentionalClose = false
    return this._connect()
  }

  private _connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.setState('connecting')
      try {
        this.ws = new WebSocket(this.url)
      } catch (e) {
        this.setState('error')
        reject(e)
        return
      }

      let settled = false
      const finish = () => { settled = true; clearInterval(check) }

      this.ws.onopen = () => {
        if (settled) return
        this.reconnectAttempt = 0
        this.startHeartbeat()
        this.startWsPing()
        for (const m of this.pending) this.ws!.send(JSON.stringify(m))
        this.pending = []
      }

      this.ws.onmessage = (e) => {
        this.resetIdleTimer()
        try {
          const msg = JSON.parse(e.data as string)
          if (msg.type === 'pong') {
            this.handlePong()
            return
          }
          if (msg.type === 'data') {
            const payload = hexToUint8(msg.payload as string)
            for (const h of this.msgHandlers) h(payload)
            return
          }
          if (msg.type === 'idle_timeout') {
            this.handleIdleTimeout()
            return
          }
          if (msg.type === 'peer_left') {
            this.intentionalClose = true
            this.stopHeartbeat()
            this.stopWsPing()
            this.stopIdleTimer()
            this.roomCode = ''
            this.onSignal?.(msg)
            this.ws?.close()
            this.ws = null
            this.setState('disconnected')
            return
          }
          this.onSignal?.(msg)
        } catch (err) {
          console.error('WS消息处理失败:', err)
        }
      }

      this.ws.onclose = () => {
        this.stopHeartbeat()
        this.stopWsPing()
        if (!this.intentionalClose && this.roomCode) {
          this.attemptReconnect()
        } else {
          this.setState('disconnected')
        }
      }

      this.ws.onerror = () => {
        if (settled) return
        this.setState('error')
        finish()
        reject(new Error('WebSocket connection failed'))
      }

      const check = setInterval(() => {
        if (this.ws?.readyState === WebSocket.OPEN) {
          finish()
          resolve()
        }
      }, 50)
    })
  }

  // ====== 心跳（应用层 ping/pong，验证完整消息管道）======

  private startHeartbeat(): void {
    this.stopHeartbeat()
    this.heartbeatTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.pingSentAt = Date.now()
        this.ws.send(JSON.stringify({ type: 'ping' }))
        // 超时未收到 pong → 断开
        this.pongTimer = setTimeout(() => {
          console.warn('[Signaling] 心跳超时，断开重连')
          this.ws?.close()
        }, HEARTBEAT_TIMEOUT)
      }
    }, HEARTBEAT_INTERVAL)
  }

  private handlePong(): void {
    if (this.pongTimer) { clearTimeout(this.pongTimer); this.pongTimer = null }
    this.quality.rtt = Date.now() - this.pingSentAt
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) { clearInterval(this.heartbeatTimer); this.heartbeatTimer = null }
    if (this.pongTimer) { clearTimeout(this.pongTimer); this.pongTimer = null }
  }

  // ====== WebSocket 协议层 ping（隧道 keepalive）======

  private startWsPing(): void {
    this.stopWsPing()
    // 某些浏览器不支持主动发送 WS ping，但显示调用可以保持隧道活跃
    this.wsPingTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        // 发送一个迷你消息维持隧道活跃
        this.ws.send(JSON.stringify({ type: 'ka' }))
      }
    }, WS_PING_INTERVAL)
  }

  private stopWsPing(): void {
    if (this.wsPingTimer) { clearInterval(this.wsPingTimer); this.wsPingTimer = null }
  }

  // ====== 5分钟空闲超时 ======

  resetIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => {
      this.handleIdleTimeout()
    }, IDLE_TIMEOUT)
  }

  private handleIdleTimeout(): void {
    this.stopIdleTimer()
    this.setState('idle_timeout')
    this.onIdleTimeout?.()
    this.leave()
  }

  private stopIdleTimer(): void {
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null }
  }

  // ====== 自动重连（指数退避 + 随机抖动）======

  private attemptReconnect(): void {
    this.setState('reconnecting')
    this.onReconnecting?.()
    // 添加 ±30% 随机抖动，避免两端同时重连造成服务器压力
    const base = Math.min(RECONNECT_BASE * Math.pow(2, this.reconnectAttempt), RECONNECT_MAX_DELAY)
    const jitter = base * (0.7 + Math.random() * 0.6) // 70%-130%
    this.reconnectAttempt++

    console.log(`[Signaling] ${Math.round(jitter / 1000)}s 后尝试重连（第 ${this.reconnectAttempt} 次）`)
    this.reconnectTimer = setTimeout(async () => {
      try {
        await this._connect()
        if (this.roomCode) {
          this.waitForRejoinResult()
          this._send({ type: 'rejoin_room', code: this.roomCode, clientId: this.clientId })
        } else {
          this.onReconnected?.()
        }
      } catch {
        if (!this.intentionalClose) this.attemptReconnect()
      }
    }, jitter)
  }

  private waitForRejoinResult(): void {
    const origSignal = this.onSignal
    this.onSignal = (msg: Record<string, unknown>) => {
      if (msg.type === 'room_joined') {
        this.setState('in_room')
        this.resetIdleTimer()
        this.onSignal = origSignal
        this.onReconnected?.()
      } else if (msg.type === 'error') {
        this.onSignal = origSignal
        this.intentionalClose = true
        this.roomCode = ''
        this.setState('disconnected')
        this.onStateChange?.('disconnected')
      } else {
        origSignal?.(msg)
      }
    }
  }

  // ====== 房间操作 ======

  createRoom(): Promise<string> {
    return new Promise((resolve) => {
      const handler = (msg: Record<string, unknown>) => {
        if (msg.type === 'room_created') {
          this.roomCode = msg.code as string
          this.setState('in_room')
          this.onSignal = this._originalOnSignal
          this.resetIdleTimer()
          resolve(this.roomCode)
        }
      }
      this._originalOnSignal = this.onSignal
      const origHandler = this.onSignal
      this.onSignal = (msg) => { handler(msg); origHandler?.(msg) }
      this._send({ type: 'create_room', clientId: this.clientId })
    })
  }

  private _originalOnSignal: ((msg: Record<string, unknown>) => void) | null = null

  joinRoom(code: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const handler = (msg: Record<string, unknown>) => {
        if (msg.type === 'room_joined') {
          this.roomCode = code
          this.setState('in_room')
          this.onSignal = this._originalOnSignal
          this.resetIdleTimer()
          resolve()
        } else if (msg.type === 'error') {
          this.onSignal = this._originalOnSignal
          reject(new Error(msg.message as string))
        }
      }
      this._originalOnSignal = this.onSignal
      const origHandler = this.onSignal
      this.onSignal = (msg) => { handler(msg); origHandler?.(msg) }
      this._send({ type: 'join_room', code, clientId: this.clientId })
    })
  }

  /** 刷新后重新加入已有房间（fullReset 通知对方重建加密会话） */
  rejoinRoom(code: string): Promise<{ hasPeer: boolean }> {
    return new Promise((resolve, reject) => {
      const handler = (msg: Record<string, unknown>) => {
        if (msg.type === 'room_joined') {
          this.roomCode = code
          this.setState('in_room')
          this.onSignal = this._originalOnSignal
          this.resetIdleTimer()
          resolve({ hasPeer: Boolean(msg.hasPeer) })
        } else if (msg.type === 'error') {
          this.onSignal = this._originalOnSignal
          reject(new Error(msg.message as string))
        }
      }
      this._originalOnSignal = this.onSignal
      const origHandler = this.onSignal
      this.onSignal = (msg) => { handler(msg); origHandler?.(msg) }
      this._send({ type: 'rejoin_room', code, fullReset: true, clientId: this.clientId })
    })
  }

  /** 主动断开：通知服务器销毁房间，不触发重连 */
  leave(): void {
    this.intentionalClose = true
    this.stopHeartbeat()
    this.stopWsPing()
    this.stopIdleTimer()
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null }
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'leave' }))
    }
    this.ws?.close()
    this.ws = null
    this.roomCode = ''
    this.setState('disconnected')
  }

  // ====== 信令 + 数据 ======

  sendSignal(msg: Record<string, unknown>): void {
    this.resetIdleTimer()
    this._send(msg)
  }

  send(data: Uint8Array): void {
    this.resetIdleTimer()
    this._send({ type: 'data', payload: uint8ToHex(data) })
  }

  onMessage(handler: (data: Uint8Array) => void): void {
    this.msgHandlers.push(handler)
  }

  offMessage(handler: (data: Uint8Array) => void): void {
    this.msgHandlers = this.msgHandlers.filter(h => h !== handler)
  }

  // ====== 内部 ======

  private _send(msg: Record<string, unknown>): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg))
    } else {
      this.pending.push(msg)
    }
  }

  private setState(s: SignalingState): void {
    this.state = s
    this.onStateChange?.(s)
  }

  disconnect(): void {
    this.leave()
  }
}
