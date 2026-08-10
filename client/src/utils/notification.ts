/**
 * 声音和震动通知工具
 *
 * - 使用 Web Audio API 生成提示音（无需额外音频文件）
 * - 移动端支持震动（需要用户交互触发）
 */

let audioCtx: AudioContext | null = null

function getAudioContext(): AudioContext {
  if (!audioCtx) {
    audioCtx = new AudioContext()
  }
  // 浏览器可能在空闲时暂停 AudioContext，需主动恢复
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {})
  }
  return audioCtx
}

/** 播放简短的提示音 */
export function playNotificationSound(): void {
  try {
    const ctx = getAudioContext()
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()

    oscillator.connect(gain)
    gain.connect(ctx.destination)

    oscillator.type = 'sine'
    gain.gain.setValueAtTime(0.3, ctx.currentTime)

    // 双音 "叮咚"
    oscillator.frequency.setValueAtTime(800, ctx.currentTime)
    oscillator.frequency.setValueAtTime(1000, ctx.currentTime + 0.1)
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3)

    oscillator.start(ctx.currentTime)
    oscillator.stop(ctx.currentTime + 0.3)
  } catch {
    // 静默失败 — 浏览器可能限制 AudioContext
  }
}

/** 移动端震动 */
export function vibrate(pattern: number | number[] = 200): void {
  try {
    if ('vibrate' in navigator) {
      navigator.vibrate(pattern)
    }
  } catch {
    // 静默失败
  }
}

/** 收到新消息通知：声音 + 震动 */
export function notifyNewMessage(): void {
  playNotificationSound()
  vibrate([100, 50, 100])
}
