import { create } from 'zustand'
import { reapplyCurrentAdaptiveTheme, setAmbientIntensityOverride } from '../core/colorExtractor'
import {
  readBrowserDisplayMetrics,
  resolveEffectiveUiScale,
  type DisplayMetrics,
  type UiScaleMode,
} from '../core/dpr'
import { showToastMessage } from './toastStore'

const STORAGE_KEY = 'netease_player_appearance'
const SCALE_STEPS = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5] as const

interface AppearanceData {
  ambientIntensity: number
  uiScaleMode: UiScaleMode
}

function normalizeScaleMode(raw: unknown): UiScaleMode {
  if (raw === 'auto' || raw === undefined || raw === null) return 'auto'
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.round(Math.max(0.6, Math.min(1.75, raw)) * 100) / 100
  }
  return 'auto'
}

function loadAppearance(): AppearanceData {
  if (typeof localStorage === 'undefined') {
    return { ambientIntensity: 1, uiScaleMode: 'auto' }
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ambientIntensity: 1, uiScaleMode: 'auto' }
    const parsed = JSON.parse(raw) as Partial<AppearanceData>
    const intensity =
      typeof parsed.ambientIntensity === 'number' && Number.isFinite(parsed.ambientIntensity)
        ? Math.max(0, Math.min(2, parsed.ambientIntensity))
        : 1
    return {
      ambientIntensity: intensity,
      uiScaleMode: normalizeScaleMode(parsed.uiScaleMode),
    }
  } catch {
    return { ambientIntensity: 1, uiScaleMode: 'auto' }
  }
}

function saveAppearance(next: AppearanceData) {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
    }
  }
  setAmbientIntensityOverride(next.ambientIntensity)
  reapplyCurrentAdaptiveTheme()
}

function isTouchMobileViewport(): boolean {
  if (typeof window === 'undefined') return false
  return (window.screen?.width ?? window.innerWidth) < 900 && (navigator?.maxTouchPoints ?? 0) > 0
}

let lastAppliedCssZoom = 1

function applyUiZoom(factor: number): void {
  if (typeof window === 'undefined') return
  const setWindowZoom = window.electronAPI?.setWindowZoom
  if (setWindowZoom) {
    lastAppliedCssZoom = 1
    if (document.documentElement.style.zoom) {
      document.documentElement.style.zoom = ''
    }
    void setWindowZoom(factor).catch(() => {})
    return
  }
  lastAppliedCssZoom = factor
  document.documentElement.style.zoom = Math.abs(factor - 1) < 0.005 ? '' : String(factor)
}

interface AppearanceStore extends AppearanceData {
  displayMetrics: DisplayMetrics | null
  effectiveUiScale: number
  setAmbientIntensity: (value: number) => void
  setUiScaleMode: (mode: UiScaleMode) => void
  stepUiScale: (dir: 1 | -1) => void
  resetAppearance: () => void
  syncDisplayMetrics: (metrics: DisplayMetrics) => void
}

const initial = loadAppearance()
setAmbientIntensityOverride(initial.ambientIntensity)

const initialMetrics =
  typeof window !== 'undefined' && !window.electronAPI?.getDisplayInfo
    ? readBrowserDisplayMetrics(1)
    : null
const initialScale = resolveEffectiveUiScale(
  initial.uiScaleMode,
  initialMetrics,
  isTouchMobileViewport(),
)
if (typeof window !== 'undefined' && !window.electronAPI?.setWindowZoom) {
  applyUiZoom(initialScale)
}

export const useAppearanceStore = create<AppearanceStore>((set, get) => ({
  ...initial,
  displayMetrics: initialMetrics,
  effectiveUiScale: initialScale,

  setAmbientIntensity: (value) => {
    const clamped = Number(Math.max(0, Math.min(2, value)).toFixed(2))
    const next: AppearanceData = {
      ambientIntensity: clamped,
      uiScaleMode: get().uiScaleMode,
    }
    saveAppearance(next)
    set({ ambientIntensity: clamped })
  },

  setUiScaleMode: (mode) => {
    const normalized = normalizeScaleMode(mode)
    const metrics = get().displayMetrics ?? readBrowserDisplayMetrics(lastAppliedCssZoom)
    const effective = resolveEffectiveUiScale(normalized, metrics, isTouchMobileViewport())
    saveAppearance({ ambientIntensity: get().ambientIntensity, uiScaleMode: normalized })
    applyUiZoom(effective)
    set({ uiScaleMode: normalized, effectiveUiScale: effective })
  },

  stepUiScale: (dir) => {
    const current = get().effectiveUiScale
    const next =
      dir > 0
        ? SCALE_STEPS.find((s) => s > current + 0.01) ?? SCALE_STEPS[SCALE_STEPS.length - 1]
        : [...SCALE_STEPS].reverse().find((s) => s < current - 0.01) ?? SCALE_STEPS[0]
    get().setUiScaleMode(next)
    showToastMessage(`界面缩放：${Math.round(next * 100)}%`)
  },

  syncDisplayMetrics: (metrics) => {
    const effective = resolveEffectiveUiScale(
      get().uiScaleMode,
      metrics,
      isTouchMobileViewport(),
    )
    applyUiZoom(effective)
    set({ displayMetrics: metrics, effectiveUiScale: effective })
  },

  resetAppearance: () => {
    const next: AppearanceData = { ambientIntensity: 1, uiScaleMode: get().uiScaleMode }
    saveAppearance(next)
    set({ ambientIntensity: 1 })
  },
}))

if (typeof window !== 'undefined') {
  const api = window.electronAPI
  if (api?.getDisplayInfo) {
    void api
      .getDisplayInfo()
      .then((info) => {
        if (info) useAppearanceStore.getState().syncDisplayMetrics(info)
      })
      .catch(() => {})
    api.onDisplayChange?.((info) => {
      useAppearanceStore.getState().syncDisplayMetrics(info)
    })
  }

  window.addEventListener('keydown', (event) => {
    if (!event.ctrlKey && !event.metaKey) return
    if (event.altKey) return
    if (event.key === '=' || event.key === '+') {
      event.preventDefault()
      useAppearanceStore.getState().stepUiScale(1)
    } else if (event.key === '-' || event.key === '_') {
      event.preventDefault()
      useAppearanceStore.getState().stepUiScale(-1)
    } else if (event.key === '0') {
      event.preventDefault()
      useAppearanceStore.getState().setUiScaleMode('auto')
      const pct = Math.round(useAppearanceStore.getState().effectiveUiScale * 100)
      showToastMessage(`界面缩放已恢复自动（当前 ${pct}%）`)
    }
  })
}
