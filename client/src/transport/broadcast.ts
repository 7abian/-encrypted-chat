/**
 * BroadcastChannel 传输层 — 同源 Tab 间通信
 * 信令通道：JSON 消息（X3DH 握手）
 * 数据通道：二进制 ArrayBuffer（加密消息封包）
 */
import type { Transport, SignalMessage } from './types'

const CHANNEL_SIGNAL = 'encrypted-chat-signal-v2'
const CHANNEL_DATA = 'encrypted-chat-data-v2'

export class BroadcastTransport implements Transport {
  private signalChannel: BroadcastChannel
  private dataChannel: BroadcastChannel
  private msgHandlers: Array<(data: Uint8Array) => void> = []

  public onSignal: ((msg: SignalMessage) => void) | null = null

  constructor() {
    this.signalChannel = new BroadcastChannel(CHANNEL_SIGNAL)
    this.dataChannel = new BroadcastChannel(CHANNEL_DATA)

    this.signalChannel.onmessage = (e: MessageEvent) => {
      if (this.onSignal) {
        this.onSignal(e.data as SignalMessage)
      }
    }

    this.dataChannel.onmessage = (e: MessageEvent) => {
      const data = e.data
      // BroadcastChannel 支持 ArrayBuffer 直接传输
      if (data instanceof ArrayBuffer) {
        for (const h of this.msgHandlers) {
          h(new Uint8Array(data))
        }
      } else if (data instanceof Uint8Array) {
        for (const h of this.msgHandlers) {
          h(data)
        }
      }
    }
  }

  /** 发送信令 */
  sendSignal(msg: SignalMessage): void {
    this.signalChannel.postMessage(msg)
  }

  /** 发送二进制数据 */
  send(data: Uint8Array): void {
    // 提取 ArrayBuffer 直接发送（高效）
    const buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
    this.dataChannel.postMessage(buf)
  }

  onMessage(handler: (data: Uint8Array) => void): void {
    this.msgHandlers.push(handler)
  }

  offMessage(handler: (data: Uint8Array) => void): void {
    this.msgHandlers = this.msgHandlers.filter(h => h !== handler)
  }

  destroy(): void {
    this.signalChannel.close()
    this.dataChannel.close()
  }
}
