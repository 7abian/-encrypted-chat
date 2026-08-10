import { useEffect, useState } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export function PWAInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [showPrompt, setShowPrompt] = useState(false)

  useEffect(() => {
    // 检测是否已安装或是否为移动端
    const isInstalled = window.matchMedia('(display-mode: standalone)').matches
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
    
    if (isInstalled || !isMobile) return

    const handler = (e: Event) => {
      e.preventDefault()
      const evt = e as BeforeInstallPromptEvent
      setDeferredPrompt(evt)
      // 延迟 3 秒显示提示，避免打扰初次访问
      setTimeout(() => setShowPrompt(true), 3000)
    }

    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  const handleInstall = async () => {
    if (!deferredPrompt) return
    deferredPrompt.prompt()
    const { outcome } = await deferredPrompt.userChoice
    if (outcome === 'accepted') {
      setShowPrompt(false)
    }
    setDeferredPrompt(null)
  }

  const handleDismiss = () => {
    setShowPrompt(false)
    localStorage.setItem('pwa-prompt-dismissed', Date.now().toString())
  }

  // 检查是否在 7 天内关闭过提示
  useEffect(() => {
    const dismissed = localStorage.getItem('pwa-prompt-dismissed')
    if (dismissed) {
      const daysSince = (Date.now() - parseInt(dismissed)) / (1000 * 60 * 60 * 24)
      if (daysSince < 7) setShowPrompt(false)
    }
  }, [])

  if (!showPrompt || !deferredPrompt) return null

  return (
    <div className="pwa-install-prompt fixed bottom-0 left-0 right-0 z-50 bg-gradient-to-t from-indigo-600 to-indigo-500 p-4 text-white shadow-2xl safe-bottom">
      <div className="mx-auto flex max-w-2xl items-center gap-3">
        <div className="flex-shrink-0 rounded-lg bg-white p-2">
          <svg className="h-8 w-8 text-indigo-600" fill="currentColor" viewBox="0 0 20 20">
            <path d="M10 2a6 6 0 00-6 6v3.586l-.707.707A1 1 0 004 14h12a1 1 0 00.707-1.707L16 11.586V8a6 6 0 00-6-6zM10 18a3 3 0 01-3-3h6a3 3 0 01-3 3z" />
          </svg>
        </div>
        <div className="flex-1">
          <p className="text-sm font-semibold">安装到主屏幕</p>
          <p className="text-xs opacity-90">快速访问加密通讯，像原生应用一样使用</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleDismiss}
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-white/80 hover:bg-white/10"
          >
            稍后
          </button>
          <button
            onClick={handleInstall}
            className="rounded-lg bg-white px-4 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50"
          >
            安装
          </button>
        </div>
      </div>
    </div>
  )
}
