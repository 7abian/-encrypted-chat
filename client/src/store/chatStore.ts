import { create } from 'zustand'
import type { DecryptedMessage, SessionState } from '../crypto/session'
import type { FileTransferProgress } from '../file/transfer'

export type ConnectionState = 'idle' | 'reconnecting' | 'disconnected' | 'idle_timeout'

export interface FileMessageEntry {
  type: 'file'
  from: 'me' | 'peer'
  progress: FileTransferProgress
  timestamp?: number
}

export type ChatMessage = DecryptedMessage | FileMessageEntry

interface ChatState {
  messages: ChatMessage[]
  sessionState: SessionState
  connectionState: ConnectionState
  mySafetyNumber: string
  peerSafetyNumber: string
  peerVerified: boolean
  peerTyping: boolean
  unreadCount: number

  addMessage: (msg: ChatMessage) => void
  updateFileMessage: (id: string, progress: FileTransferProgress) => void
  setSessionState: (s: SessionState) => void
  setConnectionState: (s: ConnectionState) => void
  setMySafetyNumber: (n: string) => void
  setPeerSafetyNumber: (n: string) => void
  setPeerVerified: (v: boolean) => void
  setPeerTyping: (v: boolean) => void
  incrementUnread: () => void
  resetUnread: () => void
  reset: () => void
}

export const useChatStore = create<ChatState>((set) => ({
  messages: [],
  sessionState: 'loading',
  connectionState: 'idle',
  mySafetyNumber: '',
  peerSafetyNumber: '',
  peerVerified: false,
  peerTyping: false,
  unreadCount: 0,

  addMessage: (msg) =>
    set((s) => ({
      messages: [...s.messages, { ...msg, timestamp: msg.timestamp ?? Date.now() }],
    })),

  updateFileMessage: (id, progress) =>
    set((s) => ({
      messages: s.messages.map((m) => {
        if ('type' in m && m.type === 'file' && m.progress.id === id) {
          return { ...m, progress }
        }
        return m
      }),
    })),

  setSessionState: (sessionState) => set({ sessionState }),
  setConnectionState: (connectionState) => set({ connectionState }),
  setMySafetyNumber: (mySafetyNumber) => set({ mySafetyNumber }),
  setPeerSafetyNumber: (peerSafetyNumber) => set({ peerSafetyNumber }),
  setPeerVerified: (peerVerified) => set({ peerVerified }),
  setPeerTyping: (peerTyping) => set({ peerTyping }),
  incrementUnread: () => set((s) => ({ unreadCount: s.unreadCount + 1 })),
  resetUnread: () => set({ unreadCount: 0 }),

  reset: () => set({
    messages: [],
    sessionState: 'loading',
    connectionState: 'idle',
    peerSafetyNumber: '',
    peerVerified: false,
    peerTyping: false,
    unreadCount: 0,
  }),
}))
