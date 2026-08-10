import { describe, it, expect } from 'vitest'
import { DoubleRatchet, type RatchetParams } from '../crypto/ratchet'
import { generateX25519KeyPair } from '../crypto/x25519'
import { strToBuf, bufToStr } from '../crypto/utils'

function makeRatchetPair(): { aliceParams: RatchetParams; bobParams: RatchetParams } {
  const aliceDh = generateX25519KeyPair()
  const bobDh = generateX25519KeyPair()
  const rootKey = new Uint8Array(32); crypto.getRandomValues(rootKey)
  const sendChainKey = new Uint8Array(32); crypto.getRandomValues(sendChainKey)
  const recvChainKey = new Uint8Array(32); crypto.getRandomValues(recvChainKey)

  const aliceIk = new Uint8Array(32); crypto.getRandomValues(aliceIk)
  const bobIk = new Uint8Array(32); crypto.getRandomValues(bobIk)

  const aliceParams: RatchetParams = {
    rootKey: new Uint8Array(rootKey),
    sendChainKey: new Uint8Array(sendChainKey),
    recvChainKey: new Uint8Array(recvChainKey),
    dhPriv: aliceDh.privateKey,
    dhPub: aliceDh.publicKey,
    remoteDhPub: bobDh.publicKey,
    sendGeneration: 0, sendMsgNum: 0,
    recvGeneration: 0, recvMsgNum: 0,
    ikPub: aliceIk, peerIkPub: bobIk,
  }

  const bobParams: RatchetParams = {
    rootKey: new Uint8Array(rootKey),
    sendChainKey: new Uint8Array(recvChainKey),
    recvChainKey: new Uint8Array(sendChainKey),
    dhPriv: bobDh.privateKey,
    dhPub: bobDh.publicKey,
    remoteDhPub: aliceDh.publicKey,
    sendGeneration: 0, sendMsgNum: 0,
    recvGeneration: 0, recvMsgNum: 0,
    ikPub: bobIk, peerIkPub: aliceIk,
  }

  return { aliceParams, bobParams }
}

describe('DoubleRatchet', () => {
  it('single message: encrypt then decrypt', async () => {
    const { aliceParams, bobParams } = makeRatchetPair()
    const alice = new DoubleRatchet(aliceParams)
    const bob = new DoubleRatchet(bobParams)

    const plaintext = strToBuf('hello bob')
    const envelope = await alice.encrypt(plaintext)
    const encoded = alice.encodeMessage(envelope)
    const decoded = bob.decodeMessage(encoded)
    const result = await bob.decrypt(decoded)

    expect(bufToStr(result)).toBe('hello bob')
  })

  it('multiple messages in sequence', async () => {
    const { aliceParams, bobParams } = makeRatchetPair()
    const alice = new DoubleRatchet(aliceParams)
    const bob = new DoubleRatchet(bobParams)

    for (let i = 0; i < 10; i++) {
      const msg = `message ${i}`
      const env = await alice.encrypt(strToBuf(msg))
      const raw = alice.encodeMessage(env)
      const dec = bob.decodeMessage(raw)
      const pt = await bob.decrypt(dec)
      expect(bufToStr(pt)).toBe(msg)
    }
  })

  it('bidirectional communication', async () => {
    const { aliceParams, bobParams } = makeRatchetPair()
    const alice = new DoubleRatchet(aliceParams)
    const bob = new DoubleRatchet(bobParams)

    // Alice -> Bob
    const e1 = await alice.encrypt(strToBuf('from alice'))
    const p1 = await bob.decrypt(bob.decodeMessage(alice.encodeMessage(e1)))
    expect(bufToStr(p1)).toBe('from alice')

    // Bob -> Alice
    const e2 = await bob.encrypt(strToBuf('from bob'))
    const p2 = await alice.decrypt(alice.decodeMessage(bob.encodeMessage(e2)))
    expect(bufToStr(p2)).toBe('from bob')
  })

  it('duplicate message is rejected', async () => {
    const { aliceParams, bobParams } = makeRatchetPair()
    const alice = new DoubleRatchet(aliceParams)
    const bob = new DoubleRatchet(bobParams)

    const env = await alice.encrypt(strToBuf('once'))
    const raw = alice.encodeMessage(env)

    await bob.decrypt(bob.decodeMessage(raw))
    await expect(bob.decrypt(bob.decodeMessage(raw))).rejects.toThrow('Duplicate')
  })

  it('tampered ciphertext fails decryption', async () => {
    const { aliceParams, bobParams } = makeRatchetPair()
    const alice = new DoubleRatchet(aliceParams)
    const bob = new DoubleRatchet(bobParams)

    const env = await alice.encrypt(strToBuf('secret'))
    env.ciphertext[0] ^= 0xFF
    const raw = alice.encodeMessage(env)

    await expect(bob.decrypt(bob.decodeMessage(raw))).rejects.toThrow()
  })

  it('each message uses a unique key (ciphertexts differ)', async () => {
    const { aliceParams } = makeRatchetPair()
    const alice = new DoubleRatchet(aliceParams)

    const e1 = await alice.encrypt(strToBuf('same'))
    const e2 = await alice.encrypt(strToBuf('same'))

    const r1 = alice.encodeMessage(e1)
    const r2 = alice.encodeMessage(e2)
    expect(r1).not.toEqual(r2)
  })
})
