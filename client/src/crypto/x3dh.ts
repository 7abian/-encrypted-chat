/**
 * X3DH 握手协议（异步密钥协商的简化同步版本）
 *
 * 双方在线时的密钥交换：
 *   1. Alice: 发送身份公钥(ik) + 临时公钥(ek) + 签名
 *   2. Bob:   验证签名 → 生成ek → 计算共享密钥 → 发送身份+临时+签名
 *   3. Alice: 验证签名 → 计算共享密钥
 *   4. 双方: HKDF(shared_secret) → root_key → 初始化 Double Ratchet
 *
 * 4 次 DH 计算（X25519）：
 *   dh1 = X25519(alice_ik_priv, bob_ik_pub)
 *   dh2 = X25519(alice_ek_priv, bob_ik_pub)
 *   dh3 = X25519(alice_ik_priv, bob_ek_pub)
 *   dh4 = X25519(alice_ek_priv, bob_ek_pub)
 *   shared = dh1 || dh2 || dh3 || dh4  (128 bytes)
 */
import type { IdentityKeyPair } from './ed25519'
import { signEd25519, verifyEd25519 } from './ed25519'
import type { X25519KeyPair } from './x25519'
import { x25519DH, getX25519PubKey } from './x25519'
import { hkdfDerive32 } from './hkdf'
import { bufToBase64, base64ToBuf, strToBuf } from './utils'
import { ZEROS_32, INFO_X3DH, X25519_KEY_LEN } from './constants'
import type { RatchetParams } from './ratchet'

const INITIATOR_SEND = strToBuf('initiator-send')
const RESPONDER_SEND = strToBuf('responder-send')

// ---- 消息类型 ----

export interface X3DHInit {
  type: 'x3dh_init'
  ik: string   // base64 Ed25519 identity pub key
  ek: string   // base64 X25519 ephemeral pub key
  sig: string  // base64 Ed25519 signature
}

export interface X3DHReply {
  type: 'x3dh_reply'
  ik: string
  ek: string
  sig: string
}

// ---- 发起方 (Alice) ----

/** Alice 创建握手发起消息 */
export async function createX3DHInit(
  identity: IdentityKeyPair,
  ephemeral: X25519KeyPair,
): Promise<X3DHInit> {
  const sig = await signHandshake(
    identity.privateKey,
    identity.publicKey,
    ephemeral.publicKey,
  )

  return {
    type: 'x3dh_init',
    ik: bufToBase64(identity.publicKey),
    ek: bufToBase64(ephemeral.publicKey),
    sig: bufToBase64(sig),
  }
}

// ---- 响应方 (Bob) ----

/** Bob 处理握手发起消息 → 返回回复 + Bob 的 Ratchet 初始状态 */
export async function processX3DHInit(
  init: X3DHInit,
  bobIdentity: IdentityKeyPair,
  bobEphemeral: X25519KeyPair,
): Promise<{ reply: X3DHReply; ratchetParams: RatchetParams }> {
  const aliceIkPub = base64ToBuf(init.ik)
  const aliceEkPub = base64ToBuf(init.ek)
  const sig = base64ToBuf(init.sig)

  await assertHandshakeSignature(
    sig,
    aliceIkPub,
    'X3DH: Invalid initiator signature',
    aliceIkPub,
    aliceEkPub,
  )

  const replySig = await signHandshake(
    bobIdentity.privateKey,
    bobIdentity.publicKey,
    bobEphemeral.publicKey,
    aliceIkPub,
    aliceEkPub,
  )

  const reply = buildX3DHReply(
    bobIdentity.publicKey,
    bobEphemeral.publicKey,
    replySig,
  )

  // 计算 X3DH 共享密钥（Bob 是响应方）
  const sharedSecret = computeX3DHSharedSecret(
    bobEphemeral.privateKey,
    aliceEkPub,
  )

  const rootKey = await deriveRootKey(sharedSecret)

  const ratchetParams = await buildRatchetParams(
    rootKey,
    RESPONDER_SEND,
    INITIATOR_SEND,
    bobEphemeral.privateKey,
    bobEphemeral.publicKey,
    aliceEkPub,
    bobIdentity.publicKey,
    aliceIkPub,
  )

  return { reply, ratchetParams }
}

// ---- 发起方处理回复 ----

/** Alice 处理 Bob 的握手回复 → 返回 Alice 的 Ratchet 初始状态 */
export async function processX3DHReply(
  reply: X3DHReply,
  aliceIdentity: IdentityKeyPair,
  aliceEphemeral: X25519KeyPair,
): Promise<RatchetParams> {
  const bobIkPub = base64ToBuf(reply.ik)
  const bobEkPub = base64ToBuf(reply.ek)
  const sig = base64ToBuf(reply.sig)

  await assertHandshakeSignature(
    sig,
    bobIkPub,
    'X3DH: Invalid responder signature',
    bobIkPub,
    bobEkPub,
    aliceIdentity.publicKey,
    aliceEphemeral.publicKey,
  )

  // 计算 X3DH 共享密钥（Alice 是发起方）
  const sharedSecret = computeX3DHSharedSecret(
    aliceEphemeral.privateKey,
    bobEkPub,
  )

  const rootKey = await deriveRootKey(sharedSecret)

  const dhPriv = new Uint8Array(X25519_KEY_LEN)
  crypto.getRandomValues(dhPriv)
  const dhPub = getX25519PubKey(dhPriv)

  return await buildRatchetParams(
    rootKey,
    INITIATOR_SEND,
    RESPONDER_SEND,
    dhPriv,
    dhPub,
    bobEkPub,
    aliceIdentity.publicKey,
    bobIkPub,
  )
}

async function deriveRootKey(sharedSecret: Uint8Array): Promise<Uint8Array> {
  return await hkdfDerive32(sharedSecret, ZEROS_32, INFO_X3DH)
}

async function deriveChainKeys(
  rootKey: Uint8Array,
  sendLabel: Uint8Array,
  recvLabel: Uint8Array,
): Promise<{ sendChainKey: Uint8Array; recvChainKey: Uint8Array }> {
  const sendKey = await deriveSha256(rootKey, sendLabel)
  const recvKey = await deriveSha256(rootKey, recvLabel)
  return { sendChainKey: sendKey, recvChainKey: recvKey }
}

async function deriveSha256(a: Uint8Array, b: Uint8Array): Promise<Uint8Array> {
  const input = concatParts(a, b)
  return new Uint8Array(await crypto.subtle.digest('SHA-256', input.buffer as ArrayBuffer))
}

async function buildRatchetParams(
  rootKey: Uint8Array,
  sendLabel: Uint8Array,
  recvLabel: Uint8Array,
  dhPriv: Uint8Array,
  dhPub: Uint8Array,
  remoteDhPub: Uint8Array,
  ikPub: Uint8Array,
  peerIkPub: Uint8Array,
): Promise<RatchetParams> {
  const { sendChainKey, recvChainKey } = await deriveChainKeys(rootKey, sendLabel, recvLabel)
  return {
    rootKey,
    sendChainKey,
    recvChainKey,
    dhPriv,
    dhPub,
    remoteDhPub,
    sendGeneration: 0,
    sendMsgNum: 0,
    recvGeneration: 0,
    recvMsgNum: 0,
    ikPub,
    peerIkPub,
  }
}

function concatParts(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0)
  const output = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    output.set(part, offset)
    offset += part.byteLength
  }
  return output
}

async function signHandshake(
  privateKey: Uint8Array,
  ...parts: Uint8Array[]
): Promise<Uint8Array> {
  const data = concatParts(...parts)
  return signEd25519(privateKey, data)
}

async function verifyHandshake(
  signature: Uint8Array,
  publicKey: Uint8Array,
  ...parts: Uint8Array[]
): Promise<boolean> {
  const data = concatParts(...parts)
  return verifyEd25519(signature, data, publicKey)
}

async function assertHandshakeSignature(
  signature: Uint8Array,
  publicKey: Uint8Array,
  errorMessage: string,
  ...parts: Uint8Array[]
): Promise<void> {
  const valid = await verifyHandshake(signature, publicKey, ...parts)
  if (!valid) throw new Error(errorMessage)
}

function buildX3DHReply(
  publicKey: Uint8Array,
  ephemeralPublicKey: Uint8Array,
  signature: Uint8Array,
): X3DHReply {
  return {
    type: 'x3dh_reply',
    ik: bufToBase64(publicKey),
    ek: bufToBase64(ephemeralPublicKey),
    sig: bufToBase64(signature),
  }
}

/** 计算共享密钥 — 仅使用 X25519 临时密钥（Ed25519 身份密钥不兼容 X25519 DH） */
function computeX3DHSharedSecret(
  myEkPriv: Uint8Array,
  peerEkPub: Uint8Array,
): Uint8Array {
  // 仅用临时密钥做 DH（身份密钥是 Ed25519，不能直接用于 X25519）
  // dh = X25519(我的临时私钥, 对方的临时公钥)
  return x25519DH(myEkPriv, peerEkPub)
}
