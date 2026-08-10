import type { IdentityKeyPair } from './ed25519'
import { loadIdentity } from './ed25519'
import type { X25519KeyPair } from './x25519'
import { generateX25519KeyPair } from './x25519'
import { computeSafetyNumber } from './safetyNumber'
import { DoubleRatchet } from './ratchet'
import { createX3DHInit, processX3DHInit, processX3DHReply, type X3DHInit, type X3DHReply } from './x3dh'
import { base64ToBuf, strToBuf, bufToStr, bufToHex } from './utils'
import type { SignalIO, Transport, SignalMessage } from '../transport/types'

export type SessionState = 'loading' | 'connecting' | 'connected' | 'error'

export interface PeerInfo { identityPubKey: string; safetyNumber: string; verified: boolean }
export interface DecryptedMessage { text: string; from: 'me' | 'peer'; timestamp?: number }

export class Session {
  private signal: SignalIO
  private transport: Transport
  ratchet: DoubleRatchet | null = null
  private identity: IdentityKeyPair | null = null
  private myEkForReply: X25519KeyPair | null = null

  state: SessionState = 'loading'
  peer: PeerInfo | null = null
  safetyNumber = ''
  onStateChange: ((s: SessionState) => void) | null = null
  onMessage: ((msg: DecryptedMessage) => void) | null = null
  onPeerFound: ((peer: PeerInfo) => void) | null = null

  constructor(signal: SignalIO, transport: Transport) {
    this.signal = signal; this.transport = transport
    const orig = signal.onSignal
    signal.onSignal = (msg: Record<string, unknown>) => {
      this.handleSignal(msg as unknown as SignalMessage); orig?.(msg)
    }
  }

  async start(): Promise<void> {
    await this.prepare()
    const ek = generateX25519KeyPair(); this.myEkForReply = ek
    const init = await createX3DHInit(this.identity!, ek)
    this.setState('connecting')
    this.signal.sendSignal(init as unknown as Record<string, unknown>)
  }

  async prepare(): Promise<void> {
    try {
      this.identity = await loadIdentity()
      this.safetyNumber = await computeSafetyNumber(this.identity.publicKey)
    } catch (e) { this.setState('error') }
  }

  private async handleSignal(msg: SignalMessage): Promise<void> {
    if (msg.type === 'x3dh_init') await this.handleX3DHInit(msg as X3DHInit)
    else if (msg.type === 'x3dh_reply') await this.handleX3DHReply(msg as X3DHReply)
  }

  private async handleX3DHInit(msg: X3DHInit): Promise<void> {
    if (this.state === 'connected') return
    if (!this.identity) { await this.prepare(); if (!this.identity) return }
    try {
      const ek = generateX25519KeyPair(); this.myEkForReply = ek
      const { reply, ratchetParams } = await processX3DHInit(msg, this.identity, ek)
      this.ratchet = new DoubleRatchet(ratchetParams)
      this.peer = { identityPubKey: msg.ik, safetyNumber: await computeSafetyNumber(base64ToBuf(msg.ik)), verified: false }
      this.setState('connected'); this.onPeerFound?.(this.peer)
      this.signal.sendSignal(reply as unknown as Record<string, unknown>)
    } catch (e) { this.setState('error') }
  }

  private async handleX3DHReply(msg: X3DHReply): Promise<void> {
    if (this.state === 'connected') return
    if (!this.identity || !this.myEkForReply) return
    try {
      const ratchetParams = await processX3DHReply(msg, this.identity, this.myEkForReply)
      this.ratchet = new DoubleRatchet(ratchetParams)
      this.peer = { identityPubKey: msg.ik, safetyNumber: await computeSafetyNumber(base64ToBuf(msg.ik)), verified: false }
      this.setState('connected'); this.onPeerFound?.(this.peer)
    } catch (e) { this.setState('error') }
  }

  async send(text: string): Promise<string> {
    if (!this.ratchet) throw new Error('Not connected')
    const encoded = this.ratchet.encodeMessage(await this.ratchet.encrypt(strToBuf(text)))
    this.transport.send(encoded)
    return bufToHex(encoded)
  }

  async receive(raw: Uint8Array): Promise<string> {
    if (!this.ratchet) throw new Error('棘轮未初始化')
    const envelope = this.ratchet.decodeMessage(raw)
    return bufToStr(await this.ratchet.decrypt(envelope))
  }

  verifyPeer(): void { if (this.peer) this.peer.verified = true }

  /** 重连后重绑 transport/signal，保留 Ratchet 状态 */
  rebind(signal: SignalIO, transport: Transport): void {
    this.signal = signal
    this.transport = transport
    const orig = signal.onSignal
    signal.onSignal = (msg: Record<string, unknown>) => {
      this.handleSignal(msg as unknown as SignalMessage); orig?.(msg)
    }
  }

  private setState(s: SessionState): void { this.state = s; this.onStateChange?.(s) }
  destroy(): void {}
}
