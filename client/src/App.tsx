import { useEffect, useRef, useState, useCallback } from 'react'
import { BroadcastTransport } from './transport/broadcast'
import { SignalingClient } from './transport/signaling'
import { WebRTCTransport } from './transport/webrtc'
import { Session } from './crypto/session'
import { useChatStore } from './store/chatStore'
import { IdentityCard } from './components/IdentityCard'
import { ChatWindow } from './components/ChatWindow'
import { RoomSetup } from './components/RoomSetup'
import { ConnectionStatus } from './components/ConnectionStatus'
import { loadIdentity } from './crypto/ed25519'
import { computeSafetyNumber } from './crypto/safetyNumber'
import { sendFile, FileReceiver } from './file/transfer'
import { notifyNewMessage } from './utils/notification'

type AppMode = 'local' | 'network'

function signalingUrl(): string {
  return `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws`
}

export default function App() {
  const sessionRef = useRef<Session | null>(null)
  const clientRef = useRef<SignalingClient | null>(null)
  const webrtcRef = useRef<WebRTCTransport | null>(null)
  const sendingRef = useRef(false)
  const fileReceiverRef = useRef<FileReceiver | null>(null)
  const isCreatorRef = useRef(false)
  const relayHandlerRef = useRef<((data: Uint8Array) => void) | null>(null)

  const [sendingFile, setSendingFile] = useState(false)
  const [sendFileProgress, setSendFileProgress] = useState<{ sent: number; total: number } | null>(null)
  const [transportType, setTransportType] = useState<'relay' | 'p2p' | 'connecting'>('relay')
  const [connectionQuality, setConnectionQuality] = useState<number>(0)

  const [mode] = useState<AppMode>(() =>
    new URLSearchParams(window.location.search).get('mode') === 'local' ? 'local' : 'network'
  )
  const [roomCode, setRoomCode] = useState('')
  const [connectionStep, setConnectionStep] = useState('')
  const [setupError, setSetupError] = useState('')
  const [setupLoading, setSetupLoading] = useState(false)

  const {
    mySafetyNumber, peerSafetyNumber, peerVerified,
    sessionState, connectionState, addMessage, setSessionState,
    setConnectionState, setMySafetyNumber, setPeerSafetyNumber,
    setPeerVerified, setPeerTyping, reset, updateFileMessage,
    unreadCount, resetUnread, incrementUnread,
  } = useChatStore()

  // ====== WebRTC P2P 升级 ======
  const upgradeToWebRTC = useCallback(async (client: SignalingClient) => {
    const session = sessionRef.current
    if (!session?.ratchet) return

    setTransportType('connecting')
    const webrtc = new WebRTCTransport(client, isCreatorRef.current)
    webrtcRef.current = webrtc

    webrtc.onStateChange = (state) => {
      if (state === 'connected') {
        // 切换到 P2P 数据通道！
        session.rebind(client, webrtc)
        setTransportType('p2p')
        client.quality.transport = 'p2p'
        addMessage({ text: '[已切换到点对点直连 🔗，消息不再经过服务器]', from: 'peer' })
      } else if (state === 'failed') {
        setTransportType('relay')
        addMessage({ text: '[无法建立直连，使用服务器中转模式（消息仍为端到端加密）]', from: 'peer' })
      }
    }

    // 关键：WebRTC 收到的加密数据 → session.receive() 解密
    webrtc.onMessage((data: Uint8Array) => {
      const s = sessionRef.current
      if (!s) return
      s.receive(data).then(plain => {
        if (!fileReceiverRef.current?.handleMessage(plain)) {
          addMessage({ text: plain, from: 'peer' })
          notifyNewMessage()
          if (!document.hasFocus()) incrementUnread()
        }
      }).catch(e => {
        addMessage({ text: '[解密失败] ' + (e?.message || String(e)), from: 'peer' })
      })
    })

    // 发起方调用 connect()
    if (isCreatorRef.current) {
      try {
        await webrtc.connect()
      } catch {
        setTransportType('relay')
      }
    }
    // 接收方：WebRTCTransport 构造函数已注册 onSignal 监听 webrtc_offer
  }, [addMessage])

  // 定时更新连接质量
  useEffect(() => {
    const timer = setInterval(() => {
      if (clientRef.current) {
        setConnectionQuality(clientRef.current.quality.rtt)
      }
    }, 3000)
    return () => clearInterval(timer)
  }, [])

  // ====== 未读消息：页面标题闪烁/未读数 ======
  const titleRef = useRef(document.title)
  const flashTimerRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined)

  const updateTitle = useCallback((count: number, focused: boolean) => {
    if (count === 0 || focused) {
      document.title = titleRef.current
      if (flashTimerRef.current) {
        clearInterval(flashTimerRef.current)
        flashTimerRef.current = undefined
      }
      return
    }
    let on = true
    if (flashTimerRef.current) clearInterval(flashTimerRef.current)
    flashTimerRef.current = setInterval(() => {
      document.title = on ? `(${count}) 新消息` : titleRef.current
      on = !on
    }, 1000)
  }, [])

  useEffect(() => {
    const handleFocus = () => {
      resetUnread()
      updateTitle(0, true)
    }
    const handleBlur = () => {
      updateTitle(unreadCount, false)
    }
    window.addEventListener('focus', handleFocus)
    window.addEventListener('blur', handleBlur)
    return () => {
      window.removeEventListener('focus', handleFocus)
      window.removeEventListener('blur', handleBlur)
      if (flashTimerRef.current) clearInterval(flashTimerRef.current)
    }
  }, [resetUnread, updateTitle, unreadCount])

  useEffect(() => {
    updateTitle(unreadCount, document.hasFocus())
  }, [unreadCount, updateTitle])

  // ====== 打字状态发送/接收 ======
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const lastTypingSendRef = useRef(0)

  const handleTyping = useCallback((isTyping: boolean) => {
    const client = clientRef.current
    if (!client) return
    if (isTyping) {
      const now = Date.now()
      // 每 1 秒重发 typing_start，刷新接收方计时器
      if (now - lastTypingSendRef.current > 1000) {
        client.sendSignal({ type: 'typing_start' })
        lastTypingSendRef.current = now
      }
      clearTimeout(typingTimerRef.current)
      typingTimerRef.current = setTimeout(() => {
        client.sendSignal({ type: 'typing_stop' })
        typingTimerRef.current = undefined
        lastTypingSendRef.current = 0
      }, 2000)
    } else {
      clearTimeout(typingTimerRef.current)
      typingTimerRef.current = undefined
      lastTypingSendRef.current = 0
      client.sendSignal({ type: 'typing_stop' })
    }
  }, [])

  useEffect(() => {
    return () => clearTimeout(typingTimerRef.current)
  }, [])

  // ====== 初始化：本地模式 ======
  useEffect(() => {
    if (mode !== 'network') return
    loadIdentity().then(async (id) => {
      setMySafetyNumber(await computeSafetyNumber(id.publicKey))
    }).catch(console.error)
  }, [mode, setMySafetyNumber])

  const setupClientHooks = useCallback((client: SignalingClient) => {
    client.onReconnecting = () => {
      setConnectionState('reconnecting')
      addMessage({ text: '[连接中断，正在重连...]', from: 'peer' })
    }
    client.onReconnected = () => {
      setConnectionState('idle')
      addMessage({ text: '[已重新连接]', from: 'peer' })
      // 重连后尝试重新建立 WebRTC
      if (isCreatorRef.current) {
        setTimeout(() => upgradeToWebRTC(client), 1000)
      }
    }
    client.onIdleTimeout = () => {
      setConnectionState('idle_timeout')
      setConnectionStep('')
      addMessage({ text: '[连接已自动断开，聊天记录已清除]', from: 'peer' })
      sessionRef.current = null
      webrtcRef.current?.destroy()
      webrtcRef.current = null
    }
    client.onStateChange = (s) => {
      if (s === 'disconnected' && client.state === 'disconnected' && !client.roomCode) {
        setSessionState('error')
        setConnectionStep('')
        setConnectionState('disconnected')
        addMessage({ text: '[房间已关闭，无法重连]', from: 'peer' })
        sessionRef.current = null
      }
    }
  }, [setConnectionState, addMessage, setSessionState, upgradeToWebRTC])

  // ====== 通用：绑定信号事件（打字状态等）======
  const bindTypingEvents = useCallback((client: SignalingClient) => {
    const origSignal = client.onSignal
    let typingClearTimer: ReturnType<typeof setTimeout>
    client.onSignal = (msg: Record<string, unknown>) => {
      if (msg.type === 'typing_start') {
        clearTimeout(typingClearTimer)
        setPeerTyping(true)
        // 5s 安全兜底：防止 typing_stop 因网络问题未送达
        typingClearTimer = setTimeout(() => setPeerTyping(false), 5000)
      } else if (msg.type === 'typing_stop') {
        clearTimeout(typingClearTimer)
        setPeerTyping(false)
      }
      origSignal?.(msg)
    }
  }, [setPeerTyping])

  const resetSession = useCallback((client: SignalingClient) => {
    if (relayHandlerRef.current) {
      client.offMessage(relayHandlerRef.current)
      relayHandlerRef.current = null
    }
    sessionRef.current = null
    webrtcRef.current?.destroy()
    webrtcRef.current = null
    setTransportType('relay')
  }, [setTransportType])

  const startSession = useCallback((client: SignalingClient, initiate: boolean) => {
    resetSession(client)

    const session = new Session(client, client)
    sessionRef.current = session
    session.onStateChange = (s) => {
      setSessionState(s)
      if (s === 'connected') {
        setConnectionStep('connected')
        setPeerVerified(true)
        // X3DH 握手完成 → 尝试升级到 WebRTC P2P
        setTimeout(() => upgradeToWebRTC(client), 300)
      }
    }
    session.onPeerFound = (peer) => setPeerSafetyNumber(peer.safetyNumber)
    session.onMessage = (msg) => {
      addMessage(msg)
      if (msg.from === 'peer') {
        notifyNewMessage()
        if (!document.hasFocus()) incrementUnread()
      }
    }

    const relayHandler = (data: Uint8Array) => {
      session.receive(data).then(plain => {
        if (!fileReceiverRef.current?.handleMessage(plain)) {
          addMessage({ text: plain, from: 'peer' })
          notifyNewMessage()
          if (!document.hasFocus()) incrementUnread()
        }
      }).catch(e => {
        addMessage({ text: '[解密失败] ' + (e?.message || String(e)), from: 'peer' })
      })
    }
    relayHandlerRef.current = relayHandler
    client.onMessage(relayHandler)

    if (initiate) {
      session.start().then(() => setMySafetyNumber(session.safetyNumber))
    } else {
      session.prepare().then(() => setMySafetyNumber(session.safetyNumber))
    }
  }, [resetSession, addMessage, setSessionState, setMySafetyNumber, setPeerSafetyNumber, setPeerVerified, incrementUnread, upgradeToWebRTC])

  /** 进入房间后的统一设置：记录角色、绑定 peer 事件、初始化握手 */
  const setupInRoom = useCallback((client: SignalingClient, code: string, role: 'creator' | 'joiner', hasPeer: boolean) => {
    clientRef.current = client
    isCreatorRef.current = role === 'creator'
    setRoomCode(code)
    setConnectionStep('room_ok')

    // 链式绑定：处理 peer 相关事件（不覆盖 typing/session handler）
    const prevSignal = client.onSignal
    client.onSignal = (msg: Record<string, unknown>) => {
      if (msg.type === 'peer_joined') {
        if (role === 'creator' && !sessionRef.current?.ratchet) {
          startSession(client, true)
          addMessage({ text: '[提示] 消息仅保存在内存中，刷新页面将丢失', from: 'peer' })
        }
      } else if (msg.type === 'peer_rejoined') {
        // 对方刷新后重连：双方重置会话并重新握手
        startSession(client, role === 'creator')
        addMessage({ text: '[对方已重新连接，正在重建加密会话...]', from: 'peer' })
      } else if (msg.type === 'peer_reconnected') {
        if (role === 'creator' && !sessionRef.current?.ratchet) {
          startSession(client, true)
        } else {
          addMessage({ text: '[对方已重新连接]', from: 'peer' })
        }
      } else if (msg.type === 'peer_left') {
        setSessionState('error')
        setConnectionStep('')
        setConnectionState('disconnected')
        addMessage({ text: '[对方已离开对话，聊天记录已清除]', from: 'peer' })
        resetSession(client)
      } else if (msg.type === 'peer_unstable') {
        addMessage({ text: '[对方连接不稳定...]', from: 'peer' })
      } else {
        prevSignal?.(msg)
      }
    }

    // 初始握手：创建者等待 peer 后主动发起；加入者立即等待对方 init
    if (role === 'creator') {
      if (hasPeer) startSession(client, true)
    } else {
      startSession(client, false)
    }
  }, [startSession, resetSession, addMessage, setSessionState, setConnectionState])

  // ====== 本地模式 ======
  const startLocal = useCallback(() => {
    const t = new BroadcastTransport()
    startSession(t as unknown as SignalingClient, true)
    return () => { t.destroy() }
  }, [startSession])

  const localStarted = useRef(false)
  useEffect(() => {
    if (mode === 'local' && !localStarted.current) {
      localStarted.current = true
      startLocal()
    }
  }, [mode, startLocal])

  // ====== 网络模式：创建房间 ======
  const handleCreateRoom = useCallback(async () => {
    setSetupLoading(true); setSetupError('')
    try {
      const client = new SignalingClient(signalingUrl())
      await client.connect()
      setupClientHooks(client)
      bindTypingEvents(client)
      const code = await client.createRoom()
      window.history.replaceState(null, '', '/?room=' + code + '&role=creator')
      setupInRoom(client, code, 'creator', false)
      setSetupLoading(false)
    } catch (e) {
      setSetupError('连接失败：' + (e as Error).message)
      setSetupLoading(false)
    }
  }, [setupClientHooks, bindTypingEvents, setupInRoom])

  // ====== 网络模式：加入房间 ======
  const handleJoinRoom = useCallback(async (code: string) => {
    setSetupLoading(true); setSetupError('')
    try {
      const client = new SignalingClient(signalingUrl())
      await client.connect()
      setupClientHooks(client)
      bindTypingEvents(client)
      await client.joinRoom(code)
      window.history.replaceState(null, '', '/?room=' + code + '&role=joiner')
      setupInRoom(client, code, 'joiner', false)
      setSetupLoading(false)
    } catch (e) {
      setSetupError('加入失败：' + (e as Error).message)
      setSetupLoading(false)
    }
  }, [setupClientHooks, bindTypingEvents, setupInRoom])

  // ====== 网络模式：刷新后重新加入房间 ======
  const handleRejoinRoom = useCallback(async (code: string, role: 'creator' | 'joiner') => {
    setSetupLoading(true); setSetupError('')
    try {
      const client = new SignalingClient(signalingUrl())
      await client.connect()
      setupClientHooks(client)
      bindTypingEvents(client)
      const { hasPeer } = await client.rejoinRoom(code)
      window.history.replaceState(null, '', '/?room=' + code + '&role=' + role)
      setupInRoom(client, code, role, hasPeer)
      setSetupLoading(false)
    } catch (e) {
      window.history.replaceState(null, '', '/')
      setSetupError('重连失败：' + (e as Error).message)
      setSetupLoading(false)
    }
  }, [setupClientHooks, bindTypingEvents, setupInRoom])

  // ====== URL 参数 ?room=CODE&role=... 自动加入/重连 ======
  const autoJoinAttempted = useRef(false)
  useEffect(() => {
    if (mode !== 'network' || autoJoinAttempted.current) return
    const params = new URLSearchParams(window.location.search)
    const roomParam = params.get('room')
    if (roomParam && /^\d{6}$/.test(roomParam)) {
      autoJoinAttempted.current = true
      const role = params.get('role')
      const timer = setTimeout(() => {
        if (role === 'creator' || role === 'joiner') handleRejoinRoom(roomParam, role)
        else handleJoinRoom(roomParam)
      }, 300)
      return () => clearTimeout(timer)
    }
  }, [mode, handleJoinRoom, handleRejoinRoom])

  // ====== 主动断开连接 ======
  const handleDisconnect = useCallback(() => {
    if (!confirm('断开后聊天记录将永久丢失，确认继续？')) {
      return
    }
    const client = clientRef.current
    if (client && relayHandlerRef.current) {
      client.offMessage(relayHandlerRef.current)
      relayHandlerRef.current = null
    }
    webrtcRef.current?.destroy()
    webrtcRef.current = null
    clientRef.current?.leave()
    clientRef.current = null
    sessionRef.current = null
    setTransportType('relay')
    setRoomCode('')
    setConnectionStep('')
    window.history.replaceState(null, '', '/')
    reset()
    addMessage({ text: '[你已断开连接，聊天记录已清除]', from: 'peer' })
  }, [reset, addMessage])

  const handleSend = (text: string) => {
    const s = sessionRef.current
    if (!s?.ratchet) { addMessage({ text: '[错误] 未连接', from: 'peer' }); return }
    if (sendingRef.current) return
    sendingRef.current = true
    s.send(text).then(() => {
      addMessage({ text, from: 'me' })
    }).catch(e => {
      addMessage({ text: '[发送失败] ' + (e as Error).message, from: 'peer' })
    }).finally(() => {
      sendingRef.current = false
    })
  }

  const handleFileSend = useCallback(async (file: File) => {
    const s = sessionRef.current
    if (!s?.ratchet) { addMessage({ text: '[错误] 未连接', from: 'peer' }); return }
    if (sendingFile) return

    setSendingFile(true)
    setSendFileProgress({ sent: 0, total: Math.ceil(file.size / (48 * 1024)) })

    addMessage({
      type: 'file',
      from: 'me',
      progress: {
        id: 'sending',
        name: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        totalChunks: Math.ceil(file.size / (48 * 1024)),
        receivedChunks: Math.ceil(file.size / (48 * 1024)),
        status: 'complete',
        url: URL.createObjectURL(file),
      },
    })

    try {
      await sendFile(
        file,
        (text) => s.send(text).then(() => {}),
        (sent, total) => setSendFileProgress({ sent, total }),
      )
    } catch (e) {
      addMessage({ text: '[文件发送失败] ' + (e as Error).message, from: 'peer' })
    } finally {
      setSendingFile(false)
      setSendFileProgress(null)
    }
  }, [sendingFile, addMessage])

  // 初始化文件接收器
  useEffect(() => {
    const receiver = new FileReceiver()
    fileReceiverRef.current = receiver

    receiver.onProgress = (progress) => {
      const existing = useChatStore.getState().messages.find(
        (m) => 'type' in m && m.type === 'file' && m.progress.id === progress.id
      )
      if (existing) {
        updateFileMessage(progress.id, progress)
        // 文件接收完成时播放提示音
        if (progress.status === 'complete') {
          notifyNewMessage()
          if (!document.hasFocus()) incrementUnread()
        }
      } else {
        addMessage({ type: 'file', from: 'peer', progress })
        // 收到新文件时也触发提示音和未读计数
        notifyNewMessage()
        if (!document.hasFocus()) incrementUnread()
      }
    }

    return () => { receiver.destroy() }
  }, [addMessage, updateFileMessage])

  const isFullConnected = connectionStep === 'connected'

  // ====== 本地模式 ======
  if (mode === 'local') {
    return (
      <div className="mx-auto flex h-dvh max-w-2xl flex-col gap-2 sm:gap-4 px-2 sm:px-4 py-2 sm:py-4">
        <h1 className="text-center text-lg sm:text-xl font-semibold text-gray-800">🔐 加密通讯</h1>
        <ConnectionStatus roomCode="" webRTCState="connected" sessionState={sessionState} connectionState={connectionState} transportType="p2p" latency={0} />
        <div className="grid grid-cols-1 min-[480px]:grid-cols-2 gap-2 sm:gap-4">
          <IdentityCard safetyNumber={mySafetyNumber} label="我的安全号码" />
          <IdentityCard safetyNumber={peerSafetyNumber} label="对方安全号码" verified={peerVerified} />
        </div>
        <div className="flex-1 min-h-0"><ChatWindow onSend={handleSend} onFileSend={handleFileSend} sendingFile={sendingFile} sendFileProgress={sendFileProgress} /></div>
      </div>
    )
  }

  return (
    <div className="mx-auto flex h-dvh max-w-2xl flex-col gap-2 sm:gap-4 px-2 sm:px-4 py-2 sm:py-4">
      <h1 className="text-center text-lg sm:text-xl font-semibold text-gray-800">🔐 加密通讯</h1>

      <div className="grid grid-cols-1 min-[480px]:grid-cols-2 gap-2 sm:gap-4">
        <IdentityCard safetyNumber={mySafetyNumber} label="我的安全号码" />
        <IdentityCard safetyNumber={peerSafetyNumber} label="对方安全号码" verified={peerVerified} />
      </div>

      <ConnectionStatus
        roomCode={roomCode}
        webRTCState={connectionStep === 'connected' ? 'connected' : (connectionStep === 'room_ok' ? 'connecting' : 'idle')}
        sessionState={sessionState}
        connectionState={connectionState}
        transportType={transportType}
        latency={connectionQuality}
      />

      {!isFullConnected && connectionState !== 'idle_timeout' && (
        <RoomSetup
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          loading={setupLoading}
          error={setupError}
          roomCode={roomCode}
        />
      )}

      {isFullConnected && (
        <div className="relative flex-1 min-h-0">
          <button
            onClick={handleDisconnect}
            className="absolute right-0 -top-8 z-10 rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-medium text-red-500 transition hover:bg-red-50 hover:text-red-600"
          >
            断开连接
          </button>
          <ChatWindow
            onSend={handleSend}
            onFileSend={handleFileSend}
            onDisconnect={handleDisconnect}
            onTyping={handleTyping}
            sendingFile={sendingFile}
            sendFileProgress={sendFileProgress}
          />
        </div>
      )}

      {connectionState === 'idle_timeout' && (
        <div className="flex flex-col items-center gap-3 py-8">
          <p className="text-sm text-gray-500">连接已因 5 分钟无活动自动断开，聊天记录已清除</p>
          <button
            onClick={() => { reset(); setRoomCode(''); setConnectionStep('') }}
            className="rounded-xl bg-indigo-600 px-6 py-3 text-sm font-medium text-white hover:bg-indigo-700 transition"
          >
            重新开始
          </button>
        </div>
      )}
    </div>
  )
}
