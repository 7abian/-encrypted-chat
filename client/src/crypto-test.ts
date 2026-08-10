/**
 * 浏览器端到端加密测试 — 自包含，不涉及网络/传输层
 * 访问路径：/?crypto-test
 */
import { loadIdentity, signEd25519, verifyEd25519 } from './crypto/ed25519'
import { generateX25519KeyPair, x25519DH } from './crypto/x25519'
import { bufToHex } from './crypto/utils'

const HS = (u: Uint8Array) => bufToHex(u).slice(0, 16) + '...'

export async function runCryptoTest(): Promise<string> {
  const lines: string[] = []
  const L = (s: string, ok?: boolean) => { lines.push((ok === false ? '❌ ' : ok === true ? '✅ ' : '') + s) }

  try {
    L('=== 浏览器加密测试 ===')

    // 1. 身份密钥
    L('1. 加载身份密钥...')
    const alice = await loadIdentity()
    const bob = await loadIdentity()
    L('   Alice: ' + HS(alice.publicKey), true)
    L('   Bob:   ' + HS(bob.publicKey), true)

    // 2. 临时密钥
    L('2. 生成 X25519 临时密钥...')
    const aEk = generateX25519KeyPair()
    const bEk = generateX25519KeyPair()
    L('   OK', true)

    // 3. 签名验证
    L('3. Ed25519 签名验证...')
    const aData = new Uint8Array([...alice.publicKey, ...aEk.publicKey])
    const aSig = await signEd25519(alice.privateKey, aData)
    const aOk = await verifyEd25519(aSig, aData, alice.publicKey)
    L('   ' + (aOk ? '通过' : '失败'), aOk)
    if (!aOk) return lines.join('\n')

    // 4. DH
    L('4. X25519 DH...')
    const aDH = x25519DH(aEk.privateKey, bEk.publicKey)
    const bDH = x25519DH(bEk.privateKey, aEk.publicKey)
    const dhMatch = bufToHex(aDH) === bufToHex(bDH)
    L('   ' + (dhMatch ? '一致' : '不一致!'), dhMatch)
    if (!dhMatch) return lines.join('\n')

    // 5. 密钥派生
    L('5. SHA-256 密钥派生...')
    const enc = new TextEncoder()
    const derive = async (ikm: Uint8Array, tag: string) => {
      const info = enc.encode(tag)
      const input = new Uint8Array(ikm.length + info.length)
      input.set(ikm, 0); input.set(info, ikm.length)
      return new Uint8Array(await crypto.subtle.digest('SHA-256', input))
    }
    const aRoot = await derive(aDH, 'root-key-v2')
    const bRoot = await derive(bDH, 'root-key-v2')
    L('   Root key: ' + (bufToHex(aRoot) === bufToHex(bRoot) ? '一致' : '不一致!'),
      bufToHex(aRoot) === bufToHex(bRoot))
    if (bufToHex(aRoot) !== bufToHex(bRoot)) return lines.join('\n')

    const aSend = await derive(aRoot, 'initiator-send')
    const bRecv = await derive(bRoot, 'initiator-send')
    const aRecv = await derive(aRoot, 'responder-send')
    const bSend = await derive(bRoot, 'responder-send')
    L('   Send chain: ' + (bufToHex(aSend) === bufToHex(bRecv) ? '一致' : '不一致!'),
      bufToHex(aSend) === bufToHex(bRecv))

    if (bufToHex(aSend) !== bufToHex(bRecv)) return lines.join('\n')
    if (bufToHex(aRecv) !== bufToHex(bSend)) {
      L('   Recv chain: 不一致!', false)
      return lines.join('\n')
    }

    // 6. 10轮消息加解密
    L('6. 消息加解密测试 (10轮)...')
    const msgStep = async (ck: Uint8Array) => {
      const mk = new Uint8Array(ck.length + 1); mk.set(ck, 0); mk[ck.length] = 0x01
      const nk = new Uint8Array(ck.length + 1); nk.set(ck, 0); nk[ck.length] = 0x02
      const [m, n] = await Promise.all([
        crypto.subtle.digest('SHA-256', mk).then(h => new Uint8Array(h)),
        crypto.subtle.digest('SHA-256', nk).then(h => new Uint8Array(h)),
      ])
      return { mk: m, nk: n }
    }

    let aSC = aSend, aRC = aRecv, bSC = bSend, bRC = bRecv
    let aSN = 0, bSN = 0, aRN = 0, bRN = 0

    for (let r = 0; r < 10; r++) {
      // Alice -> Bob
      const { mk: amk, nk: ank } = await msgStep(aSC)
      const nc = new Uint8Array(12); new DataView(nc.buffer).setUint32(4, aSN, false)
      const k = await crypto.subtle.importKey('raw', amk, 'AES-GCM', false, ['encrypt'])
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nc }, k, enc.encode('A' + r)))
      aSC = ank; aSN++

      const { mk: bmk } = await msgStep(bRC)
      const dnc = new Uint8Array(12); new DataView(dnc.buffer).setUint32(4, bRN, false)
      const dk = await crypto.subtle.importKey('raw', bmk, 'AES-GCM', false, ['decrypt'])
      const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: dnc }, dk, ct))
      bRC = (await msgStep(bRC)).nk; bRN++

      if (new TextDecoder().decode(pt) !== 'A' + r) {
        L('   A->B msg' + r + ': 失败 (got:' + new TextDecoder().decode(pt) + ')', false)
        return lines.join('\n')
      }

      // Bob -> Alice
      const { mk: bmk2, nk: bnk2 } = await msgStep(bSC)
      const nc2 = new Uint8Array(12); new DataView(nc2.buffer).setUint32(4, bSN, false)
      const k2 = await crypto.subtle.importKey('raw', bmk2, 'AES-GCM', false, ['encrypt'])
      const ct2 = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nc2 }, k2, enc.encode('B' + r)))
      bSC = bnk2; bSN++

      const { mk: amk2 } = await msgStep(aRC)
      const dnc2 = new Uint8Array(12); new DataView(dnc2.buffer).setUint32(4, aRN, false)
      const dk2 = await crypto.subtle.importKey('raw', amk2, 'AES-GCM', false, ['decrypt'])
      const pt2 = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: dnc2 }, dk2, ct2))
      aRC = (await msgStep(aRC)).nk; aRN++

      if (new TextDecoder().decode(pt2) !== 'B' + r) {
        L('   B->A msg' + r + ': 失败', false)
        return lines.join('\n')
      }
    }
    L('   10轮双向全部通过', true)
    L('✅ 浏览器加密测试通过', true)
  } catch (e) {
    L('FATAL: ' + (e as Error).message, false)
  }
  return lines.join('\n')
}
