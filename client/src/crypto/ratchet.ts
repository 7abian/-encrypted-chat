/**
 * 完整 Double Ratchet 状态机
 *
 * DH 棘轮（X25519）+ 对称棘轮（HKDF-SHA256）
 * = 后妥协安全（自愈） + 完美前向安全（每条消息独立密钥）
 *
 * 参考：Signal Protocol Double Ratchet Algorithm
 *       https://signal.org/docs/specifications/doubleratchet/
 */
import { x25519 } from '@noble/curves/ed25519.js'
import { ratchetStep, messageKeyStep, aesEncrypt, aesDecrypt } from './hkdf'
import { encodeEnvelope, decodeEnvelope, makeNonce, type EncryptedMessage } from './envelope'
import {
  RATCHET_INTERVAL, MAX_SKIPPED_KEYS, MAX_MSGS_PER_CHAIN,
} from './constants'

export interface RatchetParams {
  rootKey: Uint8Array
  sendChainKey: Uint8Array
  recvChainKey: Uint8Array | null // null = 尚未建立接收链
  dhPriv: Uint8Array
  dhPub: Uint8Array
  remoteDhPub: Uint8Array
  sendGeneration: number
  recvGeneration: number
  sendMsgNum: number
  recvMsgNum: number
  ikPub: Uint8Array
  peerIkPub: Uint8Array
}

interface SkippedKey {
  messageKey: Uint8Array
  generation: number
  msgNum: number
}

export class DoubleRatchet {
  private rootKey: Uint8Array
  private sendChainKey: Uint8Array
  private recvChainKey: Uint8Array | null
  private dhPriv: Uint8Array
  private dhPub: Uint8Array
  private remoteDhPub: Uint8Array
  private sendGeneration: number
  private recvGeneration: number
  private sendMsgNum: number
  private recvMsgNum: number
  private messagesSinceRatchet: number
  readonly ikPub: Uint8Array
  readonly peerIkPub: Uint8Array

  private skippedKeys: Map<string, SkippedKey> = new Map()
  private seenMessages: Set<string> = new Set()

  /** 互斥锁：防止 encrypt/decrypt 并发导致棘轮状态损坏 */
  private lock: Promise<void> = Promise.resolve()
  private async acquire(): Promise<() => void> {
    let release: () => void
    const prev = this.lock
    this.lock = new Promise<void>((resolve) => { release = resolve })
    await prev
    return release!
  }

  constructor(params: RatchetParams) {
    this.rootKey = params.rootKey
    this.sendChainKey = params.sendChainKey
    this.recvChainKey = params.recvChainKey
    this.dhPriv = params.dhPriv
    this.dhPub = params.dhPub
    this.remoteDhPub = params.remoteDhPub
    this.sendGeneration = params.sendGeneration
    this.recvGeneration = params.recvGeneration
    this.sendMsgNum = params.sendMsgNum
    this.recvMsgNum = params.recvMsgNum
    this.messagesSinceRatchet = 0
    this.ikPub = params.ikPub
    this.peerIkPub = params.peerIkPub
  }

  /** 加密明文 → 二进制封包 */
  async encrypt(plaintext: Uint8Array): Promise<EncryptedMessage> {
    const release = await this.acquire()
    try {
    // 决定是否触发 DH 棘轮
    let dhPub: Uint8Array | null = null

    const shouldRatchet =
      this.messagesSinceRatchet >= RATCHET_INTERVAL ||
      this.sendMsgNum >= MAX_MSGS_PER_CHAIN

    if (shouldRatchet) {
      // 生成新 DH 密钥对
      const newPriv = x25519.utils.randomSecretKey()
      const newPub = x25519.getPublicKey(newPriv)

      // DH 计算：新私钥 × 对方公钥
      const dhOutput = x25519.getSharedSecret(newPriv, this.remoteDhPub)

      // 推进根链
      const step = await ratchetStep(dhOutput, this.rootKey)
      this.rootKey = step.rootKey
      this.sendChainKey = step.chainKey
      this.sendGeneration++
      this.sendMsgNum = 0
      this.messagesSinceRatchet = 0

      this.dhPriv = newPriv
      this.dhPub = newPub
      dhPub = newPub
    }

    // 对称棘轮：派生消息密钥
    const { messageKey, nextChainKey } = await messageKeyStep(this.sendChainKey)
    // key erasure: 立即丢弃旧链密钥
    const oldSendChain = this.sendChainKey
    this.sendChainKey = new Uint8Array(nextChainKey)
    // 覆盖旧链密钥的内存（尽力而为 — JS 无显式内存清零）
    oldSendChain.fill(0)

    const currentMsgNum = this.sendMsgNum
    this.sendMsgNum++
    this.messagesSinceRatchet++

    // AES-256-GCM 加密
    const nonce = makeNonce(this.sendGeneration, currentMsgNum)
    const ciphertext = await aesEncrypt(messageKey, nonce, plaintext)

    // 立即丢弃消息密钥
    messageKey.fill(0)

    return {
      version: 0x01,
      dhPub,
      generation: this.sendGeneration,
      messageNumber: currentMsgNum,
      ciphertext,
    }
    } finally {
      release()
    }
  }

  /** 解密密文 → 明文 */
  async decrypt(envelope: EncryptedMessage): Promise<Uint8Array> {
    const release = await this.acquire()
    try {
    const { dhPub, generation, messageNumber, ciphertext } = envelope

    // 重复消息检测
    const seenKey = `${generation}:${messageNumber}`
    if (this.seenMessages.has(seenKey)) {
      throw new Error('Duplicate message')
    }
    this.seenMessages.add(seenKey)
    // 限制缓存大小
    if (this.seenMessages.size > 2000) {
      const iter = this.seenMessages.values()
      for (let i = 0; i < 1000; i++) this.seenMessages.delete(iter.next().value!)
    }

    // 保存状态快照：解密失败时需要回滚
    const snap = {
      recvChainKey: this.recvChainKey ? new Uint8Array(this.recvChainKey) : null,
      recvMsgNum: this.recvMsgNum,
      recvGeneration: this.recvGeneration,
      sendChainKey: new Uint8Array(this.sendChainKey),
      sendMsgNum: this.sendMsgNum,
      sendGeneration: this.sendGeneration,
      messagesSinceRatchet: this.messagesSinceRatchet,
      rootKey: new Uint8Array(this.rootKey),
      dhPriv: new Uint8Array(this.dhPriv),
      dhPub: new Uint8Array(this.dhPub),
      remoteDhPub: new Uint8Array(this.remoteDhPub),
    }

    try {
      // DH 棘轮步进（对方发来了新 DH 公钥）
      if (dhPub) {
        await this.dhRatchetReceive(dhPub, generation)
      }

      // 获取消息密钥
      const messageKey = await this.tryGetMessageKey(generation, messageNumber)

      // AES-256-GCM 解密
      const nonce = makeNonce(generation, messageNumber)
      const plaintext = await aesDecrypt(messageKey, nonce, ciphertext)

      // 立即丢弃消息密钥
      messageKey.fill(0)

      return plaintext
    } catch (e) {
      // 解密失败 → 回滚棘轮状态，避免链永久失配
      this.recvChainKey = snap.recvChainKey
      this.recvMsgNum = snap.recvMsgNum
      this.recvGeneration = snap.recvGeneration
      this.sendChainKey = snap.sendChainKey
      this.sendMsgNum = snap.sendMsgNum
      this.sendGeneration = snap.sendGeneration
      this.messagesSinceRatchet = snap.messagesSinceRatchet
      this.rootKey = snap.rootKey
      this.dhPriv = snap.dhPriv
      this.dhPub = snap.dhPub
      this.remoteDhPub = snap.remoteDhPub
      // 从已见集合中移除（避免拒绝重传的消息）
      this.seenMessages.delete(seenKey)
      throw e
    }
    } finally {
      release()
    }
  }

  /** 接收端 DH 棘轮步进 */
  private async dhRatchetReceive(
    peerNewDhPub: Uint8Array,
    generation: number,
  ): Promise<void> {
    // 跳过旧代际的 DH 公钥
    if (generation <= this.recvGeneration) return

    // DH1：我方当前私钥 × 对方新公钥 → 新接收链
    const dhOutput1 = x25519.getSharedSecret(this.dhPriv, peerNewDhPub)
    const step1 = await ratchetStep(dhOutput1, this.rootKey)
    // rootKey 和 chainKey 都更新
    const afterRecv = step1 // { rootKey, chainKey }

    // 生成我方新 DH 密钥对
    const newPriv = x25519.utils.randomSecretKey()
    const newPub = x25519.getPublicKey(newPriv)

    // DH2：我方新私钥 × 对方新公钥 → 新发送链
    const dhOutput2 = x25519.getSharedSecret(newPriv, peerNewDhPub)
    const step2 = await ratchetStep(dhOutput2, afterRecv.rootKey)

    // 更新状态
    this.rootKey = step2.rootKey
    this.recvChainKey = afterRecv.chainKey
    this.sendChainKey = step2.chainKey

    this.recvGeneration = generation
    this.recvMsgNum = 0
    this.sendGeneration++
    this.sendMsgNum = 0
    this.messagesSinceRatchet = 0

    this.dhPriv = newPriv
    this.dhPub = newPub
    this.remoteDhPub = peerNewDhPub
  }

  /** 尝试获取消息密钥（处理当前链 + 跳过链） */
  private async tryGetMessageKey(
    generation: number,
    msgNum: number,
  ): Promise<Uint8Array> {
    // 当前代际 — 正常解密
    if (generation === this.recvGeneration) {
      if (msgNum < this.recvMsgNum) {
        // 可能存储为跳过密钥
        const stored = this.getSkippedMessageKey(generation, msgNum)
        if (stored) return stored
        throw new Error(`Old message: ${generation}:${msgNum}`)
      }

      if (!this.recvChainKey) {
        throw new Error('No receiving chain')
      }

      // 跳过缺失的消息（乱序）
      while (this.recvMsgNum < msgNum) {
        const { messageKey, nextChainKey } = await messageKeyStep(this.recvChainKey)
        this.storeSkippedKey(generation, this.recvMsgNum, messageKey)
        this.recvChainKey = nextChainKey
        this.recvMsgNum++
      }

      // 到达目标消息
      const { messageKey, nextChainKey } = await messageKeyStep(this.recvChainKey)
      this.recvChainKey = nextChainKey
      this.recvMsgNum++

      return messageKey
    }

    // 旧代际 — 从跳过密钥缓存获取
    if (generation < this.recvGeneration) {
      const stored = this.getSkippedMessageKey(generation, msgNum)
      if (stored) return stored
      throw new Error(`Cannot find message key: gen=${generation} msg=${msgNum}`)
    }

    // 未来代际 — 不应该发生
    if (generation > this.recvGeneration) {
      throw new Error(
        `Future generation: got ${generation}, current is ${this.recvGeneration}. ` +
        'DH ratchet from future — message out of order or tampered.'
      )
    }

    throw new Error(`Unexpected state: gen=${generation} msg=${msgNum}`)
  }

  /** 存储跳过密钥 */
  private storeSkippedKey(generation: number, msgNum: number, messageKey: Uint8Array): void {
    if (this.skippedKeys.size >= MAX_SKIPPED_KEYS) {
      // 删除最旧条目
      const oldest = this.skippedKeys.keys().next().value
      if (oldest) this.skippedKeys.delete(oldest)
    }
    this.skippedKeys.set(`${generation}:${msgNum}`, { messageKey, generation, msgNum })
  }

  /** 获取并删除跳过密钥 */
  private getSkippedMessageKey(generation: number, msgNum: number): Uint8Array | null {
    const key = `${generation}:${msgNum}`
    const entry = this.skippedKeys.get(key)
    if (entry) {
      this.skippedKeys.delete(key)
      return entry.messageKey
    }
    return null
  }

  /** 编码加密消息为二进制 */
  encodeMessage(msg: EncryptedMessage): Uint8Array {
    return encodeEnvelope(msg)
  }

  /** 解码二进制为加密消息 */
  decodeMessage(data: Uint8Array): EncryptedMessage {
    return decodeEnvelope(data)
  }
}
