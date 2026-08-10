import { describe, it, expect } from 'vitest'
import { bufToBase64, base64ToBuf, strToBuf, bufToStr, bufToHex, hexToBuf, equalBufs, concatBufs } from '../crypto/utils'

describe('utils', () => {
  it('base64 round-trip', () => {
    const data = new Uint8Array([0, 1, 128, 255, 42])
    const b64 = bufToBase64(data)
    const back = base64ToBuf(b64)
    expect(equalBufs(data, back)).toBe(true)
  })

  it('hex round-trip', () => {
    const data = new Uint8Array([0, 15, 16, 255])
    const hex = bufToHex(data)
    expect(hex).toBe('000f10ff')
    expect(equalBufs(hexToBuf(hex), data)).toBe(true)
  })

  it('str round-trip', () => {
    const text = '你好世界 hello'
    const buf = strToBuf(text)
    expect(bufToStr(buf)).toBe(text)
  })

  it('concatBufs', () => {
    const a = new Uint8Array([1, 2, 3])
    const b = new Uint8Array([4, 5])
    const c = concatBufs(a, b)
    expect(c).toEqual(new Uint8Array([1, 2, 3, 4, 5]))
  })

  it('equalBufs constant-time comparison', () => {
    const a = new Uint8Array([1, 2, 3])
    const b = new Uint8Array([1, 2, 3])
    const c = new Uint8Array([1, 2, 4])
    const d = new Uint8Array([1, 2])
    expect(equalBufs(a, b)).toBe(true)
    expect(equalBufs(a, c)).toBe(false)
    expect(equalBufs(a, d)).toBe(false)
  })
})
