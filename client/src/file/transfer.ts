/**
 * 文件传输模块 — 分片加密传输
 *
 * 协议设计：
 *   1. 发送方: file_start { id, name, size, type, totalChunks }
 *   2. 发送方: file_chunk { id, index, data(base64) } × N
 *   3. 发送方: file_end { id }
 *
 * 每个 chunk 都经过 Double Ratchet 加密（和普通文本消息一样的加密通道）
 * 文件大小限制: 10MB
 * 分片大小: 48KB（加密后约64KB，WebSocket 友好）
 */

export const MAX_FILE_SIZE = 10 * 1024 * 1024 // 10MB
export const CHUNK_SIZE = 48 * 1024 // 48KB per chunk

export interface FileStartMessage {
  type: 'file_start'
  id: string
  name: string
  size: number
  mimeType: string
  totalChunks: number
}

export interface FileChunkMessage {
  type: 'file_chunk'
  id: string
  index: number
  data: string // base64 encoded chunk
}

export interface FileEndMessage {
  type: 'file_end'
  id: string
}

export type FileTransferMessage = FileStartMessage | FileChunkMessage | FileEndMessage

export interface FileTransferProgress {
  id: string
  name: string
  size: number
  mimeType: string
  totalChunks: number
  receivedChunks: number
  status: 'receiving' | 'complete' | 'error'
  blob?: Blob
  url?: string
}

function generateFileId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

function uint8ToBase64(buf: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < buf.length; i++) binary += String.fromCharCode(buf[i])
  return btoa(binary)
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** 文件分片发送器 */
export async function sendFile(
  file: File,
  sendMessage: (text: string) => Promise<void>,
  onProgress?: (sent: number, total: number) => void,
): Promise<void> {
  if (file.size > MAX_FILE_SIZE) {
    throw new Error(`文件过大，最大支持 ${MAX_FILE_SIZE / 1024 / 1024}MB`)
  }

  const id = generateFileId()
  const totalChunks = Math.ceil(file.size / CHUNK_SIZE)

  const startMsg: FileStartMessage = {
    type: 'file_start',
    id,
    name: file.name,
    size: file.size,
    mimeType: file.type || 'application/octet-stream',
    totalChunks,
  }
  await sendMessage(JSON.stringify(startMsg))

  const buffer = await file.arrayBuffer()
  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_SIZE
    const end = Math.min(start + CHUNK_SIZE, file.size)
    const chunk = new Uint8Array(buffer.slice(start, end))

    const chunkMsg: FileChunkMessage = {
      type: 'file_chunk',
      id,
      index: i,
      data: uint8ToBase64(chunk),
    }
    await sendMessage(JSON.stringify(chunkMsg))
    onProgress?.(i + 1, totalChunks)
  }

  const endMsg: FileEndMessage = { type: 'file_end', id }
  await sendMessage(JSON.stringify(endMsg))
}

/** 文件接收组装器 */
export class FileReceiver {
  private transfers = new Map<string, {
    meta: FileStartMessage
    chunks: (Uint8Array | null)[]
    received: number
  }>()

  onProgress: ((progress: FileTransferProgress) => void) | null = null
  onComplete: ((progress: FileTransferProgress) => void) | null = null

  /** 处理收到的消息，如果是文件消息返回 true */
  handleMessage(text: string): boolean {
    let msg: FileTransferMessage
    try {
      msg = JSON.parse(text)
    } catch {
      return false
    }

    if (!msg || !msg.type) return false

    switch (msg.type) {
      case 'file_start':
        return this.handleStart(msg)
      case 'file_chunk':
        return this.handleChunk(msg)
      case 'file_end':
        return this.handleEnd(msg)
      default:
        return false
    }
  }

  private handleStart(msg: FileStartMessage): boolean {
    this.transfers.set(msg.id, {
      meta: msg,
      chunks: new Array(msg.totalChunks).fill(null),
      received: 0,
    })
    this.onProgress?.({
      id: msg.id,
      name: msg.name,
      size: msg.size,
      mimeType: msg.mimeType,
      totalChunks: msg.totalChunks,
      receivedChunks: 0,
      status: 'receiving',
    })
    return true
  }

  private handleChunk(msg: FileChunkMessage): boolean {
    const transfer = this.transfers.get(msg.id)
    if (!transfer) return false

    transfer.chunks[msg.index] = base64ToUint8(msg.data)
    transfer.received++

    this.onProgress?.({
      id: msg.id,
      name: transfer.meta.name,
      size: transfer.meta.size,
      mimeType: transfer.meta.mimeType,
      totalChunks: transfer.meta.totalChunks,
      receivedChunks: transfer.received,
      status: 'receiving',
    })
    return true
  }

  private handleEnd(msg: FileEndMessage): boolean {
    const transfer = this.transfers.get(msg.id)
    if (!transfer) return false

    const parts: Uint8Array[] = []
    for (const chunk of transfer.chunks) {
      if (!chunk) {
        this.onProgress?.({
          id: msg.id,
          name: transfer.meta.name,
          size: transfer.meta.size,
          mimeType: transfer.meta.mimeType,
          totalChunks: transfer.meta.totalChunks,
          receivedChunks: transfer.received,
          status: 'error',
        })
        this.transfers.delete(msg.id)
        return true
      }
      parts.push(chunk)
    }

    const blob = new Blob(parts as BlobPart[], { type: transfer.meta.mimeType })
    const url = URL.createObjectURL(blob)

    const progress: FileTransferProgress = {
      id: msg.id,
      name: transfer.meta.name,
      size: transfer.meta.size,
      mimeType: transfer.meta.mimeType,
      totalChunks: transfer.meta.totalChunks,
      receivedChunks: transfer.received,
      status: 'complete',
      blob,
      url,
    }
    this.onProgress?.(progress)
    this.onComplete?.(progress)
    this.transfers.delete(msg.id)
    return true
  }

  destroy(): void {
    this.transfers.clear()
  }
}

/** 判断 MIME 类型是否为图片 */
export function isImageType(mimeType: string): boolean {
  return mimeType.startsWith('image/')
}

/** 格式化文件大小 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}
