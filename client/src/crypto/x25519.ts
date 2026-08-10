/**
 * X25519 密钥交换 — @noble/curves/x25519
 *
 * 替代旧的 ECDH P-256 ecdh.ts
 * X25519: 32B 密钥, DH 常量时间, CNSA 推荐
 */
import { x25519 } from '@noble/curves/ed25519.js'

export interface X25519KeyPair {
  privateKey: Uint8Array // 32 bytes
  publicKey: Uint8Array // 32 bytes
}

/** 生成 X25519 密钥对 */
export function generateX25519KeyPair(): X25519KeyPair {
  const priv = x25519.utils.randomSecretKey()
  const pub = x25519.getPublicKey(priv)
  return { privateKey: priv, publicKey: pub }
}

/** X25519 DH 计算：shared = X25519(myPriv, theirPub) */
export function x25519DH(myPriv: Uint8Array, theirPub: Uint8Array): Uint8Array {
  return x25519.getSharedSecret(myPriv, theirPub)
}

/** 从私钥获取公钥 */
export function getX25519PubKey(priv: Uint8Array): Uint8Array {
  return x25519.getPublicKey(priv)
}
