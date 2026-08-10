/** 传输层接口 — 加密层完全不了解底层传输方式 */

export interface Transport {
  send(data: Uint8Array): void
  onMessage(handler: (data: Uint8Array) => void): void
  offMessage(handler: (data: Uint8Array) => void): void
}

/** 信令层接口 */
export interface SignalIO {
  sendSignal(msg: Record<string, unknown>): void
  onSignal: ((msg: Record<string, unknown>) => void) | null
}

/** 信令消息类型 */
export type SignalMessage =
  | { type: 'x3dh_init'; ik: string; ek: string; sig: string }
  | { type: 'x3dh_reply'; ik: string; ek: string; sig: string }
  | { type: 'webrtc_offer'; sdp: string }
  | { type: 'webrtc_answer'; sdp: string }
  | { type: 'ice_candidate'; candidate: string }
