import { create } from 'zustand'
import { reapplyCurrentAdaptiveTheme, setAmbientIntensityOverride } from '../core/colorExtractor'
import {
  normalizeScaleMode,
  readBrowserDisplayMetrics,
  UI_SCALE_STEPS,
  watchDevicePixelRatio,
  resolveEffectiveUiScale,
  type DisplayMetrics,
  type UiScaleMode,
} from '../core/dpr'
import { showToastMessage } from './toastStore'

const STORAGE_KEY = 'netease_player_appearance'

interface AppearanceData {
  ambientIntensity: number
  uiScaleMode: UiScaleMode
  overlayBlurEnabled: boolean
}

function loadAppearance(): AppearanceData {
  if (typeof localStorage === 'undefined') {
    return { ambientIntensity: 1, uiScaleMode: 'auto', overlayBlurEnabled: true }
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ambientIntensity: 1, uiScaleMode: 'auto', overlayBlurEnabled: true }
    const parsed = JSON.parse(raw) as Partial<AppearanceData>
    const intensity =
      typeof parsed.ambientIntensity === 'number' && Number.isFinite(parsed.ambientIntensity)
        ? Math.max(0, Math.min(2, parsed.ambientIntensity))
        : 1
    return {
      ambientIntensity: intensity,
      uiScaleMode: normalizeScaleMode(parsed.uiScaleMode),
      overlayBlurEnabled: parsed.overlayBlurEnabled !== false,
    }
  } catch {
    return { ambientIntensity: 1, uiScaleMode: 'auto', overlayBlurEnabled: true }
  }
}

function applyOverlayBlur(enabled: boolean): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.overlayBlur = enabled ? 'on' : 'off'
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

function applyUiZoom(factor: number): void {
  if (typeof window === 'undefined') return
  document.documentElement.style.setProperty('--am-window-inset', `${100 / factor}px`)
  const setWindowZoom = window.electronAPI?.setWindowZoom
  if (setWindowZoom) {
    void setWindowZoom(factor).catch(() => showToastMessage('设置界面缩放失败'))
    return
  }
  document.documentElement.style.zoom = factor === 1 ? '' : String(factor)
}

interface AppearanceStore extends AppearanceData {
  displayMetrics: DisplayMetrics | null
  effectiveUiScale: number
  setAmbientIntensity: (value: number) => void
  setUiScaleMode: (mode: UiScaleMode) => void
  setOverlayBlurEnabled: (enabled: boolean) => void
  stepUiScale: (dir: 1 | -1) => void
  resetAppearance: () => void
  syncDisplayMetrics: (metrics: DisplayMetrics) => void
}

const initial = loadAppearance()
setAmbientIntensityOverride(initial.ambientIntensity)
applyOverlayBlur(initial.overlayBlurEnabled)

const initialMetrics =
  typeof window !== 'undefined' && !window.electronAPI?.getDisplayInfo
    ? readBrowserDisplayMetrics()
    : null
const initialScale = resolveEffectiveUiScale(initial.uiScaleMode)
applyUiZoom(initialScale)

export const useAppearanceStore = create<AppearanceStore>((set, get) => ({
  ...initial,
  displayMetrics: initialMetrics,
  effectiveUiScale: initialScale,

  setAmbientIntensity: (value) => {
    const clamped = Number(Math.max(0, Math.min(2, value)).toFixed(2))
    const next: AppearanceData = {
      ambientIntensity: clamped,
      uiScaleMode: get().uiScaleMode,
      overlayBlurEnabled: get().overlayBlurEnabled,
    }
    saveAppearance(next)
    set({ ambientIntensity: clamped })
  },

  setUiScaleMode: (mode) => {
    const normalized = normalizeScaleMode(mode)
    const effective = resolveEffectiveUiScale(normalized)
    saveAppearance({
      ambientIntensity: get().ambientIntensity,
      uiScaleMode: normalized,
      overlayBlurEnabled: get().overlayBlurEnabled,
    })
    if (effective !== get().effectiveUiScale) applyUiZoom(effective)
    set({ uiScaleMode: normalized, effectiveUiScale: effective })
  },

  setOverlayBlurEnabled: (enabled) => {
    const next: AppearanceData = {
      ambientIntensity: get().ambientIntensity,
      uiScaleMode: get().uiScaleMode,
      overlayBlurEnabled: enabled,
    }
    saveAppearance(next)
    applyOverlayBlur(enabled)
    set({ overlayBlurEnabled: enabled })
  },

  stepUiScale: (dir) => {
    const current = get().effectiveUiScale
    const next =
      dir > 0
        ? UI_SCALE_STEPS.find((s) => s > current + 0.01) ?? UI_SCALE_STEPS[UI_SCALE_STEPS.length - 1]
        : [...UI_SCALE_STEPS].reverse().find((s) => s < current - 0.01) ?? UI_SCALE_STEPS[0]
    get().setUiScaleMode(next)
    showToastMessage(`界面缩放：${Math.round(next * 100)}%`)
  },

  syncDisplayMetrics: (displayMetrics) => set({ displayMetrics }),

  resetAppearance: () => {
    const next: AppearanceData = {
      ambientIntensity: 1,
      uiScaleMode: get().uiScaleMode,
      overlayBlurEnabled: true,
    }
    saveAppearance(next)
    applyOverlayBlur(true)
    set({ ambientIntensity: 1, overlayBlurEnabled: true })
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
  } else {
    watchDevicePixelRatio(() => useAppearanceStore.getState().syncDisplayMetrics(readBrowserDisplayMetrics()))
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
      showToastMessage('界面缩放已恢复为跟随系统')
    }
  })
}
