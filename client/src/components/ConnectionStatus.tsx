import type { ConnectionState } from '../store/chatStore'

interface Props {
  roomCode: string
  webRTCState: string
  sessionState: string
  connectionState: ConnectionState
  transportType?: 'relay' | 'p2p' | 'connecting'
  latency?: number
}

export function ConnectionStatus({ roomCode, webRTCState, sessionState, connectionState, transportType, latency }: Props) {
  const isConnected = sessionState === 'connected'
  const isReconnecting = connectionState === 'reconnecting'
  const isIdleTimeout = connectionState === 'idle_timeout'

  const statusColor = isReconnecting
    ? 'bg-orange-100 text-orange-700'
    : isIdleTimeout
      ? 'bg-red-100 text-red-700'
      : isConnected
        ? 'bg-green-100 text-green-700'
        : 'bg-amber-100 text-amber-700'

  const dotColor = isReconnecting
    ? 'bg-orange-500 animate-pulse'
    : isIdleTimeout
      ? 'bg-red-500'
      : isConnected
        ? 'bg-green-500'
        : 'bg-amber-500 animate-pulse'

  const statusText = () => {
    if (isIdleTimeout) return '已断开 — 5分钟无活动'
    if (isReconnecting) return '连接中断，正在重连...'
    if (connectionState === 'disconnected') return '已断开连接'
    if (!roomCode) return '连接信令服务器...'
    if (roomCode && webRTCState !== 'connected') return '建立连接...'
    if (webRTCState === 'connected' && !isConnected) return '密钥协商中...'
    if (isConnected) return '已连接 — 端到端加密'
    return ''
  }

  const latencyColor = !latency ? 'text-gray-400' :
    latency < 100 ? 'text-green-600' :
    latency < 300 ? 'text-amber-600' :
    'text-red-600'

  return (
    <div className="flex flex-col items-center gap-1">
      {roomCode && (
        <div className="mb-1 rounded-lg bg-indigo-50 px-3 py-1 font-mono text-lg font-bold tracking-widest text-indigo-700">
          {roomCode}
        </div>
      )}

      <div className="flex items-center gap-2 text-xs text-gray-400">
        <Step done={!!roomCode} label="房间" />
        <span>→</span>
        <Step done={webRTCState === 'connected'} label="连接" />
        <span>→</span>
        <Step done={isConnected} label="加密" />
      </div>

      <div className="flex items-center gap-2">
        <span
          className={`mt-1 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${statusColor}`}
        >
          <span className={`inline-block h-2 w-2 rounded-full ${dotColor}`} />
          {statusText()}
        </span>

        {/* 传输类型和延迟 */}
        {isConnected && transportType && (
          <span
            title={
              transportType === 'p2p'
                ? '点对点直连：消息不经过服务器，直接在设备间传输'
                : transportType === 'connecting'
                  ? '正在尝试建立点对点直连...'
                  : '服务器中转：消息通过服务器加密转发（端到端加密，服务器无法解密）'
            }
            className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-medium ${
              transportType === 'p2p'
                ? 'bg-green-50 text-green-700'
                : transportType === 'connecting'
                  ? 'bg-blue-50 text-blue-700'
                  : 'bg-gray-100 text-gray-500'
            }`}
          >
            {transportType === 'p2p' ? '🔗 直连' : transportType === 'connecting' ? '🔄 切换中' : '📡 中转'}
          </span>
        )}

        {isConnected && latency !== undefined && latency > 0 && (
          <span className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-medium bg-gray-50 ${latencyColor}`}>
            {latency}ms
          </span>
        )}
      </div>
    </div>
  )
}

function Step({ done, label }: { done: boolean; label: string }) {
  return (
    <span className={done ? 'font-medium text-green-600' : ''}>
      {done ? '✓' : '○'} {label}
    </span>
  )
}
