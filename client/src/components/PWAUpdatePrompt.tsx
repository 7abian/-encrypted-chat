import { useEffect, useState } from 'react'

export function PWAUpdatePrompt() {
  const [showUpdate, setShowUpdate] = useState(false)
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null)

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then((reg) => {
        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing
          if (!newWorker) return

          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              setShowUpdate(true)
              setRegistration(reg)
            }
          })
        })
      })
    }
  }, [])

  const handleUpdate = () => {
    if (registration?.waiting) {
      registration.waiting.postMessage({ type: 'SKIP_WAITING' })
      window.location.reload()
    }
  }

  if (!showUpdate) return null

  return (
    <div className="fixed top-4 left-4 right-4 z-50 mx-auto max-w-md animate-fade-in">
      <div className="rounded-lg bg-indigo-600 p-4 text-white shadow-xl">
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0">
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </div>
          <div className="flex-1">
            <p className="text-sm font-semibold">新版本可用</p>
            <p className="mt-1 text-xs opacity-90">发现新版本，刷新以获取最新功能</p>
          </div>
          <button
            onClick={handleUpdate}
            className="flex-shrink-0 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50"
          >
            更新
          </button>
        </div>
      </div>
    </div>
  )
}
