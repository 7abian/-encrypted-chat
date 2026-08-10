import { describe, it, expect } from 'vitest'
import { encodeEnvelope, decodeEnvelope, makeNonce } from '../crypto/envelope'

describe('envelope', () => {
  it('encode/decode without DH pub key', () => {
    const msg = {
      version: 0x01,
      dhPub: null,
      generation: 3,
      messageNumber: 7,
      ciphertext: new Uint8Array([10, 20, 30, 40, 50]),
    }
    const encoded = encodeEnvelope(msg)
    const decoded = decodeEnvelope(encoded)

    expect(decoded.version).toBe(0x01)
    expect(decoded.dhPub).toBeNull()
    expect(decoded.generation).toBe(3)
    expect(decoded.messageNumber).toBe(7)
    expect(decoded.ciphertext).toEqual(msg.ciphertext)
  })

  it('encode/decode with DH pub key', () => {
    const dhPub = new Uint8Array(32)
    dhPub.fill(0xAB)

    const msg = {
      version: 0x01,
      dhPub,
      generation: 100,
      messageNumber: 255,
      ciphertext: new Uint8Array([1, 2, 3]),
    }
    const encoded = encodeEnvelope(msg)
    const decoded = decodeEnvelope(encoded)

    expect(decoded.version).toBe(0x01)
    expect(decoded.dhPub).toEqual(dhPub)
    expect(decoded.generation).toBe(100)
    expect(decoded.messageNumber).toBe(255)
    expect(decoded.ciphertext).toEqual(msg.ciphertext)
  })

  it('envelope size is correct', () => {
    const ct = new Uint8Array(48)
    const withoutDh = encodeEnvelope({ version: 1, dhPub: null, generation: 0, messageNumber: 0, ciphertext: ct })
    const withDh = encodeEnvelope({ version: 1, dhPub: new Uint8Array(32), generation: 0, messageNumber: 0, ciphertext: ct })

    expect(withoutDh.byteLength).toBe(10 + 48)
    expect(withDh.byteLength).toBe(42 + 48)
  })

  it('makeNonce produces 12-byte nonce', () => {
    const nonce = makeNonce(1, 5)
    expect(nonce.byteLength).toBe(12)

    const view = new DataView(nonce.buffer)
    expect(view.getUint32(0, false)).toBe(1)
    expect(view.getUint32(4, false)).toBe(5)
    expect(view.getUint32(8, false)).toBe(0)
  })

  it('different gen/msgNum produce different nonces', () => {
    const n1 = makeNonce(0, 0)
    const n2 = makeNonce(0, 1)
    const n3 = makeNonce(1, 0)
    expect(n1).not.toEqual(n2)
    expect(n1).not.toEqual(n3)
  })
})
