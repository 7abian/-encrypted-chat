import { describe, it, expect } from 'vitest'
import { createX3DHInit, processX3DHInit, processX3DHReply } from '../crypto/x3dh'
import { generateX25519KeyPair } from '../crypto/x25519'
import * as ed from '@noble/ed25519'
import type { IdentityKeyPair } from '../crypto/ed25519'

async function makeIdentity(): Promise<IdentityKeyPair> {
  const priv = ed.utils.randomSecretKey()
  const pub = await ed.getPublicKeyAsync(priv)
  return { publicKey: pub, privateKey: priv }
}

describe('x3dh', () => {
  it('full handshake: init → process → reply → process reply', async () => {
    const alice = await makeIdentity()
    const bob = await makeIdentity()
    const aliceEk = generateX25519KeyPair()
    const bobEk = generateX25519KeyPair()

    const init = await createX3DHInit(alice, aliceEk)
    expect(init.type).toBe('x3dh_init')
    expect(init.ik).toBeTruthy()
    expect(init.ek).toBeTruthy()
    expect(init.sig).toBeTruthy()

    const { reply, ratchetParams: bobParams } = await processX3DHInit(init, bob, bobEk)
    expect(reply.type).toBe('x3dh_reply')
    expect(bobParams.rootKey.byteLength).toBe(32)
    expect(bobParams.sendChainKey.byteLength).toBe(32)

    const aliceParams = await processX3DHReply(reply, alice, aliceEk)
    expect(aliceParams.rootKey.byteLength).toBe(32)
    expect(aliceParams.sendChainKey.byteLength).toBe(32)

    expect(aliceParams.rootKey).toEqual(bobParams.rootKey)
    expect(aliceParams.sendChainKey).toEqual(bobParams.recvChainKey)
    expect(aliceParams.recvChainKey).toEqual(bobParams.sendChainKey)
  })

  it('invalid signature in init is rejected', async () => {
    const alice = await makeIdentity()
    const bob = await makeIdentity()
    const aliceEk = generateX25519KeyPair()
    const bobEk = generateX25519KeyPair()

    const init = await createX3DHInit(alice, aliceEk)
    const badSig = new Uint8Array(64).fill(0)
    const { bufToBase64 } = await import('../crypto/utils')
    init.sig = bufToBase64(badSig)

    await expect(processX3DHInit(init, bob, bobEk)).rejects.toThrow()
  })

  it('invalid signature in reply is rejected', async () => {
    const alice = await makeIdentity()
    const bob = await makeIdentity()
    const aliceEk = generateX25519KeyPair()
    const bobEk = generateX25519KeyPair()

    const init = await createX3DHInit(alice, aliceEk)
    const { reply } = await processX3DHInit(init, bob, bobEk)

    const { bufToBase64 } = await import('../crypto/utils')
    reply.sig = bufToBase64(new Uint8Array(64).fill(0))

    await expect(processX3DHReply(reply, alice, aliceEk)).rejects.toThrow()
  })
})
