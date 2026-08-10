/**
 * Ed25519 身份密钥 — @noble/ed25519
 *
 * 替代旧的 ECDSA P-256 identity.ts
 * Ed25519: 32B 公钥, 64B 签名, 常量时间, 无侧信道
 */
import * as ed from '@noble/ed25519'
import { bufToHex, hexToBuf } from './utils'

const STORAGE_KEY = 'ed25519-identity-v2'

export interface IdentityKeyPair {
  publicKey: Uint8Array // 32 bytes
  privateKey: Uint8Array // 32 bytes
}

/** 生成全新 Ed25519 密钥对 */
export async function generateIdentity(): Promise<IdentityKeyPair> {
  const priv = ed.utils.randomSecretKey()
  const pub = await ed.getPublicKeyAsync(priv)
  const keypair = { publicKey: pub, privateKey: priv }

  // 持久化到 localStorage（hex 编码私钥）
  localStorage.setItem(STORAGE_KEY, bufToHex(priv))

  return keypair
}

/** 加载已有身份或生成新身份 */
export async function loadIdentity(): Promise<IdentityKeyPair> {
  const stored = localStorage.getItem(STORAGE_KEY)
  if (stored) {
    const priv = hexToBuf(stored)
    const pub = await ed.getPublicKeyAsync(priv)
    return { publicKey: pub, privateKey: priv }
  }
  return generateIdentity()
}

/** Ed25519 签名 — 64 字节 */
export async function signEd25519(
  privateKey: Uint8Array,
  data: Uint8Array,
): Promise<Uint8Array> {
  return ed.signAsync(data, privateKey)
}

/** Ed25519 验签 */
export async function verifyEd25519(
  signature: Uint8Array,
  data: Uint8Array,
  publicKey: Uint8Array,
): Promise<boolean> {
  return ed.verifyAsync(signature, data, publicKey)
}
