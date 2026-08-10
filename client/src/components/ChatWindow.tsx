import { useState, useRef, useEffect, useCallback } from 'react'
import { useChatStore } from '../store/chatStore'
import { MessageBubble } from './MessageBubble'
import { FileUploadButton } from './FileUploadButton'
import { FileMessage } from './FileMessage'
import type { ChatMessage } from '../store/chatStore'

interface Props {
  onSend: (text: string) => void
  onFileSend?: (file: File) => void
  onDisconnect?: () => void
  onTyping?: (isTyping: boolean) => void
  sendingFile?: boolean
  sendFileProgress?: { sent: number; total: number } | null
}

function formatTimeHeader(ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  const isToday = d.toDateString() === now.toDateString()
  const h = d.getHours().toString().padStart(2, '0')
  const m = d.getMinutes().toString().padStart(2, '0')
  if (isToday) return `${h}:${m}`
  const month = (d.getMonth() + 1).toString().padStart(2, '0')
  const day = d.getDate().toString().padStart(2, '0')
  return `${month}-${day} ${h}:${m}`
}

const TIME_GAP_MS = 5 * 60 * 1000 // 超过5分钟显示时间分隔

function needTimeDivider(prev: ChatMessage, curr: ChatMessage): boolean {
  const prevTs = prev.timestamp ?? 0
  const currTs = curr.timestamp ?? 0
  return currTs - prevTs > TIME_GAP_MS
}

export function ChatWindow({ onSend, onFileSend, onTyping, sendingFile, sendFileProgress }: Props) {
  const messages = useChatStore((s) => s.messages)
  const sessionState = useChatStore((s) => s.sessionState)
  const peerTyping = useChatStore((s) => s.peerTyping)
  const [input, setInput] = useState('')
  const [isDragging, setIsDragging] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, peerTyping])

  const handleSend = () => {
    const text = input.trim()
    if (!text || sessionState !== 'connected') return
    onSend(text)
    setInput('')
    // 发送后停止打字提示
    if (onTyping) {
      clearTimeout(typingTimerRef.current)
      onTyping(false)
    }
    inputRef.current?.focus()
  }

  const handleInputChange = (value: string) => {
    setInput(value)
    if (!onTyping) return
    // 有输入时通知对方正在打字，停止输入后 1.5s 取消
    if (value.length > 0) {
      onTyping(true)
      clearTimeout(typingTimerRef.current)
      typingTimerRef.current = setTimeout(() => onTyping(false), 1500)
    } else {
      clearTimeout(typingTimerRef.current)
      onTyping(false)
    }
  }

  // 清理定时器
  useEffect(() => {
    return () => clearTimeout(typingTimerRef.current)
  }, [])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  // Ctrl+V 粘贴图片
  const handlePaste = useCallback(async (e: React.ClipboardEvent) => {
    if (sessionState !== 'connected' || !onFileSend) return
    const items = e.clipboardData.items
    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      if (item.type.startsWith('image/')) {
        e.preventDefault()
        const blob = item.getAsFile()
        if (blob) {
          const ext = item.type.split('/')[1] || 'png'
          const file = new File([blob], `paste-${Date.now()}.${ext}`, { type: item.type })
          onFileSend(file)
        }
        return
      }
    }
  }, [sessionState, onFileSend])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    if (sessionState !== 'connected' || !onFileSend) return
    const file = e.dataTransfer.files[0]
    if (file) onFileSend(file)
  }, [sessionState, onFileSend])

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = () => setIsDragging(false)

  const connected = sessionState === 'connected'

  // 构建带时间分隔的消息列表
  const items: Array<{ type: 'divider'; time: number } | { type: 'message'; msg: ChatMessage; idx: number }> = []
  messages.forEach((msg, i) => {
    if (i > 0 && needTimeDivider(messages[i - 1], msg)) {
      items.push({ type: 'divider', time: msg.timestamp ?? Date.now() })
    }
    items.push({ type: 'message', msg, idx: i })
  })

  return (
    <div
      className={`relative flex h-full flex-col rounded-xl border bg-white shadow-sm transition ${
        isDragging ? 'border-indigo-400 bg-indigo-50/30' : 'border-gray-200'
      }`}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onPaste={handlePaste}
    >
      {/* 消息列表 */}
      <div className="flex-1 overflow-y-auto p-4">
        {messages.length === 0 && (
          <p className="py-12 text-center text-sm text-gray-400">
            {connected
              ? '连接已建立，开始发送加密消息吧 🔐'
              : '等待对方连接...'}
          </p>
        )}
        {items.map((item) => {
          if (item.type === 'divider') {
            return (
              <div key={`div-${item.time}`} className="flex items-center gap-3 my-4">
                <div className="flex-1 h-px bg-gray-200" />
                <span className="text-xs text-gray-400 whitespace-nowrap">{formatTimeHeader(item.time)}</span>
                <div className="flex-1 h-px bg-gray-200" />
              </div>
            )
          }
          const m = item.msg
          if ('type' in m && m.type === 'file') {
            return <FileMessage key={item.idx} progress={m.progress} from={m.from} />
          }
          return <MessageBubble key={item.idx} msg={m as { text: string; from: 'me' | 'peer' }} />
        })}

        {/* 对方正在输入提示 */}
        {peerTyping && (
          <div className="mb-2 flex justify-start">
            <div className="rounded-2xl rounded-bl-md bg-gray-100 px-4 py-2 text-sm text-gray-400">
              <span className="typing-dots inline-flex gap-1">
                <span className="typing-dot" />
                <span className="typing-dot" />
                <span className="typing-dot" />
              </span>
              <span className="ml-1 text-xs">对方正在输入...</span>
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* 拖拽提示 */}
      {isDragging && (
        <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-indigo-50/80">
          <p className="text-lg font-medium text-indigo-600">释放发送文件</p>
        </div>
      )}

      {/* 发送进度 */}
      {sendingFile && sendFileProgress && (
        <div className="border-t border-gray-100 px-4 py-2">
          <div className="flex items-center gap-2 text-xs text-gray-500">
            <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
            </svg>
            <span>发送中 {sendFileProgress.sent}/{sendFileProgress.total}</span>
            <div className="flex-1 h-1 rounded bg-gray-200">
              <div
                className="h-full rounded bg-indigo-500 transition-all"
                style={{ width: `${(sendFileProgress.sent / sendFileProgress.total) * 100}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* 输入区域 */}
      <div className="border-t border-gray-100 p-3">
        <div className="flex gap-2">
          <FileUploadButton
            onFileSelect={(file) => onFileSend?.(file)}
            disabled={!connected || !!sendingFile}
          />
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={connected ? '输入消息...（支持 Ctrl+V 粘贴图片）' : '等待连接...'}
            disabled={!connected}
            className="flex-1 rounded-lg border border-gray-200 px-4 py-2 text-sm outline-none transition focus:border-indigo-400 disabled:bg-gray-50 disabled:text-gray-400"
          />
          <button
            onClick={handleSend}
            disabled={!connected || !input.trim()}
            className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-medium text-white transition hover:bg-indigo-700 disabled:bg-gray-300"
          >
            发送
          </button>
        </div>
      </div>
    </div>
  )
}
