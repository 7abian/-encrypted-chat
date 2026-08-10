/** Buffer/Base64/Hex 工具函数 */

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** Uint8Array → Base64 string */
export function bufToBase64(buf: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < buf.length; i++) {
    binary += String.fromCharCode(buf[i])
  }
  return btoa(binary)
}

/** Base64 string → Uint8Array */
export function base64ToBuf(b64: string): Uint8Array {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

/** String → Uint8Array */
export function strToBuf(s: string): Uint8Array {
  return encoder.encode(s)
}

/** Uint8Array → String */
export function bufToStr(buf: Uint8Array): string {
  return decoder.decode(buf)
}

/** Uint8Array → hex string */
export function bufToHex(buf: Uint8Array): string {
  return Array.from(buf)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
}

/** hex string → Uint8Array */
export function hexToBuf(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16)
  }
  return bytes
}

/** 连接 Uint8Array */
export function concatBufs(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.byteLength + b.byteLength)
  out.set(a, 0)
  out.set(b, a.byteLength)
  return out
}

/** 常量时间比较两个 Uint8Array（安全比较，防时序攻击） */
export function equalBufs(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let result = 0
  for (let i = 0; i < a.length; i++) {
    result |= a[i] ^ b[i]
  }
  return result === 0
}
