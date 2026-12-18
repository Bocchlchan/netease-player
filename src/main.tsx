import './tauriBridge'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './store/fontStore'
import './store/equalizerStore'
import './store/audioPrefsStore'
import './store/appearanceStore'
import App from './App.tsx'

document.addEventListener(
  'selectstart',
  (event) => {
    const raw = event.target
    const el = raw instanceof Element ? raw : raw instanceof Node ? raw.parentElement : null
    if (el?.closest('input, textarea, [contenteditable="true"], .select-text')) return
    event.preventDefault()
  },
  true,
)

window.getSelection()?.removeAllRanges()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
