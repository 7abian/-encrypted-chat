import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { PWAInstallPrompt } from './components/PWAInstallPrompt.tsx'

// 测试模式：?test
if (new URLSearchParams(window.location.search).has('test')) {
  import('./crypto-test').then(m => {
    const el = document.createElement('pre')
    el.style.cssText = 'font-family:monospace;max-width:800px;margin:20px auto;padding:16px;background:#111;color:#0f0;white-space:pre-wrap;font-size:13px;line-height:1.6'
    document.body.appendChild(el)
    m.runCryptoTest().then(r => { el.textContent = r })
  })
} else {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
      <PWAInstallPrompt />
    </StrictMode>,
  )
}
