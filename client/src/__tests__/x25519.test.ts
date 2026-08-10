import { describe, it, expect } from 'vitest'
import { generateX25519KeyPair, x25519DH, getX25519PubKey } from '../crypto/x25519'

describe('x25519', () => {
  it('generateX25519KeyPair produces 32-byte keys', () => {
    const kp = generateX25519KeyPair()
    expect(kp.privateKey.byteLength).toBe(32)
    expect(kp.publicKey.byteLength).toBe(32)
  })

  it('getX25519PubKey derives correct public key', () => {
    const kp = generateX25519KeyPair()
    const pub = getX25519PubKey(kp.privateKey)
    expect(pub).toEqual(kp.publicKey)
  })

  it('DH shared secret is symmetric', () => {
    const alice = generateX25519KeyPair()
    const bob = generateX25519KeyPair()
    const s1 = x25519DH(alice.privateKey, bob.publicKey)
    const s2 = x25519DH(bob.privateKey, alice.publicKey)
    expect(s1).toEqual(s2)
  })

  it('different key pairs produce different shared secrets', () => {
    const alice = generateX25519KeyPair()
    const bob = generateX25519KeyPair()
    const carol = generateX25519KeyPair()
    const s1 = x25519DH(alice.privateKey, bob.publicKey)
    const s2 = x25519DH(alice.privateKey, carol.publicKey)
    expect(s1).not.toEqual(s2)
  })

  it('shared secret is 32 bytes', () => {
    const a = generateX25519KeyPair()
    const b = generateX25519KeyPair()
    const s = x25519DH(a.privateKey, b.publicKey)
    expect(s.byteLength).toBe(32)
  })
})
