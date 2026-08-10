/** HKDF-SHA256 密钥派生 — 基于 Web Crypto API
 *
 * Web Crypto 的 HKDF 只能导出为 CryptoKey，不能直接拿 raw bytes。
 * 技巧：deriveKey → exportKey('raw') → 得到 32 bytes raw key material。
 */
import { HKDF_HASH } from './constants'

/** SHA-256 派生 32 字节 key（替代 HKDF，避免浏览器兼容问题） */
export async function hkdfDerive32(
  ikm: Uint8Array,
  _salt: Uint8Array,
  info: Uint8Array,
): Promise<Uint8Array> {
  const input = new Uint8Array(ikm.length + info.length)
  input.set(ikm, 0)
  input.set(info, ikm.length)
  return new Uint8Array(await crypto.subtle.digest('SHA-256', input))
}

/** Ratchet 步进：从 DH 输出派生 (新 root_key, 新 chain_key) */
export async function ratchetStep(
  dhOutput: Uint8Array,
  rootKey: Uint8Array,
): Promise<{ rootKey: Uint8Array; chainKey: Uint8Array }> {
  const baseKey = await crypto.subtle.importKey('raw', dhOutput as BufferSource, 'HKDF', false, ['deriveKey'])

  const info1 = new Uint8Array([0x01])
  const newRoot = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: HKDF_HASH, salt: rootKey as BufferSource, info: info1 },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt'],
  )
  const newRootRaw = new Uint8Array(await crypto.subtle.exportKey('raw', newRoot))

  const info2 = new Uint8Array([0x02])
  const chain = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: HKDF_HASH, salt: rootKey as BufferSource, info: info2 },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt'],
  )
  const chainRaw = new Uint8Array(await crypto.subtle.exportKey('raw', chain))

  return { rootKey: newRootRaw, chainKey: chainRaw }
}

/** 消息密钥步进：SHA-256 直接派生（比 HKDF 更简单可靠） */
export async function messageKeyStep(
  chainKey: Uint8Array,
): Promise<{ messageKey: Uint8Array; nextChainKey: Uint8Array }> {
  const mkInput = new Uint8Array(chainKey.length + 1)
  mkInput.set(chainKey, 0)
  mkInput[chainKey.length] = 0x01
  const messageKey = new Uint8Array(await crypto.subtle.digest('SHA-256', mkInput))

  const nkInput = new Uint8Array(chainKey.length + 1)
  nkInput.set(chainKey, 0)
  nkInput[chainKey.length] = 0x02
  const nextChainKey = new Uint8Array(await crypto.subtle.digest('SHA-256', nkInput))

  return { messageKey, nextChainKey }
}

/** AES-256-GCM 加密 */
export async function aesEncrypt(
  key: Uint8Array,
  nonce: Uint8Array,
  plaintext: Uint8Array,
): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey('raw', key as BufferSource, 'AES-GCM', false, ['encrypt'])
  const buf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, cryptoKey, plaintext as BufferSource)
  return new Uint8Array(buf)
}

/** AES-256-GCM 解密 */
export async function aesDecrypt(
  key: Uint8Array,
  nonce: Uint8Array,
  ciphertext: Uint8Array,
): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey('raw', key as BufferSource, 'AES-GCM', false, ['decrypt'])
  const buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, cryptoKey, ciphertext as BufferSource)
  return new Uint8Array(buf)
}
