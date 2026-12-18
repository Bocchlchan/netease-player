import './tauriBridge'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './store/fontStore'
import './store/equalizerStore'
import './store/audioPrefsStore'
import './store/appearanceStore'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
