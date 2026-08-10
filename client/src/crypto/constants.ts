/** 协议常量 — 所有魔术数字和字符串的单一来源 */

const encoder = new TextEncoder()

// HKDF info strings
export const INFO_ROOT_KEY = encoder.encode('root-key-v2')
export const INFO_RATCHET_STEP = encoder.encode('ratchet-step-v1')
export const INFO_MESSAGE_KEY = encoder.encode('message-keys-v1')
export const INFO_X3DH = encoder.encode('x3dh-handshake-v1')

// Keys and hashes
export const ZEROS_32 = new Uint8Array(32)
export const HKDF_HASH = 'SHA-256'
export const AES_KEY_LEN = 256
export const AES_IV_LEN = 12

// Ratchet policy
export const RATCHET_INTERVAL = 999999 // 暂时禁用 DH 棘轮，先用纯对称棘轮
export const MAX_SKIPPED_KEYS = 100
export const MAX_MSGS_PER_CHAIN = 1000 // 单链最多 1000 条消息，超出强制 DH 棘轮

// Key sizes (bytes)
export const ED25519_PUBKEY_LEN = 32
export const ED25519_SIG_LEN = 64
export const X25519_KEY_LEN = 32

// Envelope
export const ENVELOPE_VERSION = 0x01
export const MAX_SEEN_MESSAGES = 2000

// HKDF 派生字节数
export const ROOT_KEY_LEN = 32
export const CHAIN_KEY_LEN = 32
export const MESSAGE_KEY_LEN = 32
