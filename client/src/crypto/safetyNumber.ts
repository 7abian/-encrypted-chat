/**
 * 安全号码指纹 — SHA-256 十六进制显示
 *
 * 用户通过语音/面对面比对这组号码来验证对方身份
 * 格式：12 组 × 4 个十六进制字符，空格分隔
 * 示例：a3f8 2b1c 9d4e 57f8 a1b2 c3d4 e5f6 7890 abcd ef01 2345 6789
 */
import { bufToHex } from './utils'

/** 从 Ed25519 身份公钥计算安全号码 */
export async function computeSafetyNumber(identityPubKey: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', identityPubKey as BufferSource)
  // 取前 24 字节 = 48 hex chars = 12 组 × 4 chars
  const hex = bufToHex(new Uint8Array(hash.slice(0, 24)))
  const groups: string[] = []
  for (let i = 0; i < hex.length; i += 4) {
    groups.push(hex.slice(i, i + 4))
  }
  return groups.join(' ')
}
