import { describe, it, expect } from 'vitest'
import { hkdfDerive32, ratchetStep, messageKeyStep, aesEncrypt, aesDecrypt } from '../crypto/hkdf'

describe('hkdf', () => {
  it('hkdfDerive32 produces 32 bytes', async () => {
    const ikm = new Uint8Array(32).fill(0x01)
    const salt = new Uint8Array(32)
    const info = new TextEncoder().encode('test-info')
    const key = await hkdfDerive32(ikm, salt, info)
    expect(key.byteLength).toBe(32)
  })

  it('hkdfDerive32 is deterministic', async () => {
    const ikm = new Uint8Array(32).fill(0x42)
    const salt = new Uint8Array(32)
    const info = new TextEncoder().encode('deterministic')
    const k1 = await hkdfDerive32(ikm, salt, info)
    const k2 = await hkdfDerive32(ikm, salt, info)
    expect(k1).toEqual(k2)
  })

  it('hkdfDerive32 different inputs produce different outputs', async () => {
    const salt = new Uint8Array(32)
    const info = new TextEncoder().encode('test')
    const k1 = await hkdfDerive32(new Uint8Array(32).fill(0x01), salt, info)
    const k2 = await hkdfDerive32(new Uint8Array(32).fill(0x02), salt, info)
    expect(k1).not.toEqual(k2)
  })

  it('ratchetStep produces distinct rootKey and chainKey', async () => {
    const dhOutput = new Uint8Array(32).fill(0xAA)
    const rootKey = new Uint8Array(32).fill(0xBB)
    const result = await ratchetStep(dhOutput, rootKey)

    expect(result.rootKey.byteLength).toBe(32)
    expect(result.chainKey.byteLength).toBe(32)
    expect(result.rootKey).not.toEqual(result.chainKey)
    expect(result.rootKey).not.toEqual(rootKey)
  })

  it('ratchetStep is deterministic', async () => {
    const dh = new Uint8Array(32).fill(0x11)
    const rk = new Uint8Array(32).fill(0x22)
    const r1 = await ratchetStep(dh, rk)
    const r2 = await ratchetStep(dh, rk)
    expect(r1.rootKey).toEqual(r2.rootKey)
    expect(r1.chainKey).toEqual(r2.chainKey)
  })

  it('messageKeyStep produces messageKey and advances chain', async () => {
    const chainKey = new Uint8Array(32).fill(0xCC)
    const { messageKey, nextChainKey } = await messageKeyStep(chainKey)

    expect(messageKey.byteLength).toBe(32)
    expect(nextChainKey.byteLength).toBe(32)
    expect(messageKey).not.toEqual(nextChainKey)
    expect(nextChainKey).not.toEqual(chainKey)
  })

  it('messageKeyStep chain advances produce unique keys', async () => {
    let ck: Uint8Array = new Uint8Array(32).fill(0xDD)
    const keys: Uint8Array[] = []
    for (let i = 0; i < 5; i++) {
      const { messageKey, nextChainKey } = await messageKeyStep(ck)
      keys.push(messageKey)
      ck = new Uint8Array(nextChainKey)
    }
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        expect(keys[i]).not.toEqual(keys[j])
      }
    }
  })
})

describe('AES-256-GCM', () => {
  it('encrypt then decrypt recovers plaintext', async () => {
    const key = new Uint8Array(32).fill(0x55)
    const nonce = new Uint8Array(12).fill(0x01)
    const plaintext = new TextEncoder().encode('hello encrypted world')

    const ct = await aesEncrypt(key, nonce, plaintext)
    expect(ct.byteLength).toBeGreaterThan(plaintext.byteLength)

    const pt = await aesDecrypt(key, nonce, ct)
    expect(new TextDecoder().decode(pt)).toBe('hello encrypted world')
  })

  it('wrong key fails to decrypt', async () => {
    const key1 = new Uint8Array(32).fill(0x01)
    const key2 = new Uint8Array(32).fill(0x02)
    const nonce = new Uint8Array(12).fill(0x03)
    const plaintext = new TextEncoder().encode('secret')

    const ct = await aesEncrypt(key1, nonce, plaintext)
    await expect(aesDecrypt(key2, nonce, ct)).rejects.toThrow()
  })

  it('wrong nonce fails to decrypt', async () => {
    const key = new Uint8Array(32).fill(0x04)
    const nonce1 = new Uint8Array(12).fill(0x05)
    const nonce2 = new Uint8Array(12).fill(0x06)
    const plaintext = new TextEncoder().encode('secret')

    const ct = await aesEncrypt(key, nonce1, plaintext)
    await expect(aesDecrypt(key, nonce2, ct)).rejects.toThrow()
  })

  it('tampered ciphertext fails', async () => {
    const key = new Uint8Array(32).fill(0x07)
    const nonce = new Uint8Array(12).fill(0x08)
    const ct = await aesEncrypt(key, nonce, new TextEncoder().encode('data'))
    ct[0] ^= 0xFF
    await expect(aesDecrypt(key, nonce, ct)).rejects.toThrow()
  })
})
