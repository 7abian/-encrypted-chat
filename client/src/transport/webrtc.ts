/**
 * WebRTC DataChannel 传输层
 *
 * 通过信令服务器交换 SDP/ICE，建立 P2P DataChannel
 * 加密消息直接走 P2P 通道，服务器看不到
 *
 * STUN: Google 免费 STUN（仅用于 NAT 穿透，不涉及加密）
 */
import type { Transport, SignalIO } from './types'

const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    // 免费 TURN 服务器 — 用于对称 NAT 穿透
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
}

export type WebRTCState = 'idle' | 'connecting' | 'connected' | 'failed'

export class WebRTCTransport implements Transport {
  private pc: RTCPeerConnection
  private channel: RTCDataChannel | null = null
  private signal: SignalIO
  private msgHandlers: Array<(data: Uint8Array) => void> = []
  private isInitiator: boolean

  state: WebRTCState = 'idle'
  onStateChange: ((s: WebRTCState) => void) | null = null

  constructor(signal: SignalIO, isInitiator: boolean) {
    this.signal = signal
    this.isInitiator = isInitiator

    this.pc = new RTCPeerConnection(ICE_SERVERS)

    // ICE 候选 → 发给对方
    this.pc.onicecandidate = (e) => {
      if (e.candidate) {
        signal.sendSignal({
          type: 'ice_candidate',
          candidate: JSON.stringify(e.candidate),
        })
      }
    }

    // 收到对方 DataChannel
    this.pc.ondatachannel = (e) => {
      this.setupChannel(e.channel)
    }

    // 信令处理
    const origHandler = signal.onSignal
    signal.onSignal = (msg) => {
      this.handleSignal(msg)
      origHandler?.(msg) // 继续传递给 Session
    }
  }

  /** 发起连接（主动方调用） */
  async connect(): Promise<void> {
    this.state = 'connecting'
    this.onStateChange?.('connecting')

    // 创建 DataChannel（发起方）
    this.channel = this.pc.createDataChannel('encrypted-chat', {
      ordered: true,
    })
    this.setupChannel(this.channel)

    // 创建 Offer
    const offer = await this.pc.createOffer()
    await this.pc.setLocalDescription(offer)

    this.signal.sendSignal({
      type: 'webrtc_offer',
      sdp: JSON.stringify(this.pc.localDescription),
    })
  }

  /** 处理信令消息（WebRTC 部分） */
  private async handleSignal(msg: Record<string, unknown>): Promise<void> {
    switch (msg.type) {
      case 'webrtc_offer': {
        if (this.isInitiator) return // 发起方忽略 offer
        this.state = 'connecting'
        this.onStateChange?.('connecting')

        const desc = JSON.parse(msg.sdp as string) as RTCSessionDescriptionInit
        await this.pc.setRemoteDescription(new RTCSessionDescription(desc))

        const answer = await this.pc.createAnswer()
        await this.pc.setLocalDescription(answer)

        this.signal.sendSignal({
          type: 'webrtc_answer',
          sdp: JSON.stringify(this.pc.localDescription),
        })
        break
      }

      case 'webrtc_answer': {
        if (!this.isInitiator) return
        const desc = JSON.parse(msg.sdp as string) as RTCSessionDescriptionInit
        await this.pc.setRemoteDescription(new RTCSessionDescription(desc))
        break
      }

      case 'ice_candidate': {
        const candidate = JSON.parse(msg.candidate as string) as RTCIceCandidateInit
        await this.pc.addIceCandidate(new RTCIceCandidate(candidate))
        break
      }
    }
  }

  /** 设置 DataChannel */
  private setupChannel(ch: RTCDataChannel): void {
    this.channel = ch

    ch.onopen = () => {
      this.state = 'connected'
      this.onStateChange?.('connected')
    }

    ch.onclose = () => {
      this.state = 'idle'
      this.onStateChange?.('idle')
    }

    ch.onmessage = (e) => {
      const data = e.data
      let buf: Uint8Array
      if (data instanceof ArrayBuffer) {
        buf = new Uint8Array(data)
      } else if (data instanceof Blob) {
        data.arrayBuffer().then(ab => {
          for (const h of this.msgHandlers) h(new Uint8Array(ab))
        })
        return
      } else {
        return
      }
      for (const h of this.msgHandlers) {
        h(buf)
      }
    }
  }

  /** 发送二进制数据（加密消息） */
  send(data: Uint8Array): void {
    if (this.channel?.readyState === 'open') {
      // @ts-ignore - TypeScript 6.0 ArrayBufferLike 类型问题
      this.channel.send(data)
    }
  }

  onMessage(handler: (data: Uint8Array) => void): void {
    this.msgHandlers.push(handler)
  }

  offMessage(handler: (data: Uint8Array) => void): void {
    this.msgHandlers = this.msgHandlers.filter(h => h !== handler)
  }

  destroy(): void {
    this.channel?.close()
    this.pc.close()
  }
}
