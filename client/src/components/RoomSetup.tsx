import { useState, useCallback } from 'react'

interface Props {
  onCreateRoom: () => void
  onJoinRoom: (code: string) => void
  loading: boolean
  error: string
  roomCode: string
}

function buildRoomLink(code: string): string {
  const base = `${window.location.protocol}//${window.location.host}`
  return `${base}/?room=${code}`
}

export function RoomSetup({ onCreateRoom, onJoinRoom, loading, error, roomCode }: Props) {
  const [code, setCode] = useState('')
  const [mode, setMode] = useState<'choose' | 'create' | 'join'>('choose')
  const [copied, setCopied] = useState(false)

  const handleCopyLink = useCallback(async () => {
    if (!roomCode) return
    const link = buildRoomLink(roomCode)
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // fallback: 选中文本手动复制
      const textarea = document.createElement('textarea')
      textarea.value = link
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      document.body.removeChild(textarea)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }, [roomCode])

  // 已有房间码 → 显示房间信息和复制链接
  if (roomCode) {
    return (
      <div className="flex flex-col items-center gap-4 py-4">
        <p className="text-sm text-gray-500">房间已创建，分享链接给对方</p>
        <div className="flex items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3">
          <span className="text-lg font-mono tracking-[0.3em] text-indigo-700">{roomCode}</span>
        </div>
        <button
          onClick={handleCopyLink}
          className="rounded-xl bg-indigo-600 px-6 py-2 text-sm font-medium text-white hover:bg-indigo-700 transition flex items-center gap-2"
        >
          {copied ? (
            <>
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
              已复制
            </>
          ) : (
            <>
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
              </svg>
              复制房间链接
            </>
          )}
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-col items-center justify-center gap-6 py-8">
      {mode === 'choose' && (
        <div className="flex gap-3">
          <button
            onClick={() => setMode('create')}
            className="rounded-xl bg-indigo-600 px-6 py-3 text-sm font-medium text-white hover:bg-indigo-700 transition"
          >
            创建房间
          </button>
          <button
            onClick={() => setMode('join')}
            className="rounded-xl border border-gray-300 bg-white px-6 py-3 text-sm font-medium text-gray-700 hover:bg-gray-50 transition"
          >
            加入房间
          </button>
        </div>
      )}

      {mode === 'create' && (
        <div className="flex flex-col items-center gap-4">
          <p className="text-sm text-gray-500">创建房间后分享房间码给对方</p>
          <button
            onClick={onCreateRoom}
            disabled={loading}
            className="rounded-xl bg-indigo-600 px-8 py-3 text-sm font-medium text-white hover:bg-indigo-700 disabled:bg-gray-300 transition"
          >
            {loading ? '创建中...' : '创建房间'}
          </button>
          <button onClick={() => setMode('choose')} className="text-xs text-gray-400 hover:text-gray-600">返回</button>
        </div>
      )}

      {mode === 'join' && (
        <div className="flex flex-col items-center gap-4">
          <p className="text-sm text-gray-500">输入对方分享的 6 位房间码</p>
          <input
            type="text" maxLength={6} placeholder="000000"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            className="rounded-xl border border-gray-300 px-4 py-3 text-center text-2xl font-mono tracking-[0.5em] outline-none focus:border-indigo-400 w-48"
          />
          <button
            onClick={() => code.length === 6 && onJoinRoom(code)}
            disabled={code.length !== 6 || loading}
            className="rounded-xl bg-indigo-600 px-8 py-3 text-sm font-medium text-white hover:bg-indigo-700 disabled:bg-gray-300 transition"
          >
            {loading ? '加入中...' : '加入房间'}
          </button>
          <button onClick={() => setMode('choose')} className="text-xs text-gray-400 hover:text-gray-600">返回</button>
        </div>
      )}

      {error && (
        <p className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-600">{error}</p>
      )}
    </div>
  )
}
