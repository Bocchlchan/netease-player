export interface DisplayMetrics {
  scaleFactor: number
  width: number
  height: number
  availWidth: number
  availHeight: number
}

export type UiScaleMode = 'auto' | number

export const UI_SCALE_STEPS = [0.9, 1, 1.1, 1.25, 1.5] as const
export const UI_SCALE_PRESETS: ReadonlyArray<{ value: UiScaleMode; label: string }> = [
  { value: 'auto', label: '自动' },
  ...UI_SCALE_STEPS.map((value) => ({ value, label: `${Math.round(value * 100)}%` })),
]

/**
 * Returns a clamped devicePixelRatio suitable for crisp UI canvas / image rendering.
 */
export function getClampedDpr(maxDpr = 2): number {
  if (typeof window === 'undefined') return 1
  const raw = window.devicePixelRatio || 1
  return Math.max(1, Math.min(maxDpr, raw))
}

/**
 * Computes a Netease CDN thumbnail param (e.g. `400y400`) scaled for the current screen DPI.
 */
export function getDprCoverSize(cssWidth: number, cssHeight = cssWidth, maxDpr = 2): string {
  const dpr = getClampedDpr(maxDpr)
  const w = Math.min(1080, Math.max(64, Math.ceil(cssWidth * dpr)))
  const h = Math.min(1080, Math.max(64, Math.ceil(cssHeight * dpr)))
  return `${w}y${h}`
}

// WebView2 already applies Windows DPI. Keep automatic zoom neutral even on small displays.
export function normalizeScaleMode(raw: unknown): UiScaleMode {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 'auto'
  const min = UI_SCALE_STEPS[0]
  const max = UI_SCALE_STEPS[UI_SCALE_STEPS.length - 1]
  return Math.round(Math.max(min, Math.min(max, raw)) * 100) / 100
}

export function resolveEffectiveUiScale(mode: UiScaleMode): number {
  return mode === 'auto' ? 1 : mode
}

export function readBrowserDisplayMetrics(): DisplayMetrics {
  if (typeof window === 'undefined') {
    return { scaleFactor: 1, width: 1920, height: 1080, availWidth: 1920, availHeight: 1080 }
  }
  const scaleFactor = window.devicePixelRatio || 1
  const width = window.screen?.width || window.innerWidth || 1920
  const height = window.screen?.height || window.innerHeight || 1080
  const availWidth = window.screen?.availWidth || width
  const availHeight = window.screen?.availHeight || height
  return { scaleFactor, width, height, availWidth, availHeight }
}

/**
 * Subscribes to display DPI / browser zoom changes (including dragging windows across mixed-DPI monitors).
 */
export function watchDevicePixelRatio(onChange: (dpr: number) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {}
  }
  let mq: MediaQueryList | null = null
  let disposed = false

  const handleChange = () => {
    if (disposed) return
    onChange(window.devicePixelRatio || 1)
    listen()
  }

  const listen = () => {
    if (mq) {
      mq.removeEventListener('change', handleChange)
      mq = null
    }
    const dpr = window.devicePixelRatio || 1
    mq = window.matchMedia(`(resolution: ${dpr}dppx)`)
    mq.addEventListener('change', handleChange)
  }

  listen()
  return () => {
    disposed = true
    if (mq) {
      mq.removeEventListener('change', handleChange)
      mq = null
    }
  }
}
