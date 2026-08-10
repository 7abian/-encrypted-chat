/**
 * 二进制消息封包格式
 *
 * Byte offset | Size | Field
 * ------------|------|---------------------------
 * 0           | 1    | version (0x01)
 * 1           | 1    | flags (bit 0: has_dh_pub)
 * 2           | 4    | dh_generation (uint32 big-endian)
 * 6           | 4    | message_number (uint32 big-endian)
 * 10          | 32*  | dh_pub_key (仅 has_dh_pub=1 时)
 * 10+dh      | rest | AES-256-GCM ciphertext
 */

export interface EncryptedMessage {
  version: number
  dhPub: Uint8Array | null // 32 bytes X25519 pub key, or null
  generation: number
  messageNumber: number
  ciphertext: Uint8Array // AES-GCM output (ciphertext + 16B auth tag)
}

/** Nonce 生成：gen(4B) + msgNum(4B) + zero(4B) = 12B */
export function makeNonce(generation: number, msgNum: number): Uint8Array {
  const nonce = new Uint8Array(12)
  const view = new DataView(nonce.buffer)
  view.setUint32(0, generation, false)
  view.setUint32(4, msgNum, false)
  view.setUint32(8, 0, false)
  return nonce
}

/** 编码 EncryptedMessage → Uint8Array */
export function encodeEnvelope(msg: EncryptedMessage): Uint8Array {
  const hasDh = msg.dhPub !== null
  const headerLen = hasDh ? 42 : 10
  const totalLen = headerLen + msg.ciphertext.byteLength
  const buf = new Uint8Array(totalLen)
  const view = new DataView(buf.buffer)

  buf[0] = msg.version
  buf[1] = hasDh ? 0x01 : 0x00
  view.setUint32(2, msg.generation, false)
  view.setUint32(6, msg.messageNumber, false)

  if (hasDh && msg.dhPub) {
    buf.set(msg.dhPub, 10)
  }

  buf.set(msg.ciphertext, headerLen)
  return buf
}

/** 解码 Uint8Array → EncryptedMessage */
export function decodeEnvelope(data: Uint8Array): EncryptedMessage {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)

  const version = data[0]
  const flags = data[1]
  const hasDh = (flags & 0x01) !== 0
  const generation = view.getUint32(2, false)
  const messageNumber = view.getUint32(6, false)

  let dhPub: Uint8Array | null = null
  let offset = 10
  if (hasDh) {
    dhPub = data.slice(10, 42)
    offset = 42
  }

  const ciphertext = data.slice(offset)

  return { version, dhPub, generation, messageNumber, ciphertext }
}

/** Uint8Array → Base64（用于信令通道传输） */
export function bufToBase64(buf: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < buf.length; i++) {
    binary += String.fromCharCode(buf[i])
  }
  return btoa(binary)
}

/** Base64 → Uint8Array */
export function base64ToBuf(b64: string): Uint8Array {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}
