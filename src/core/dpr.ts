export interface DisplayMetrics {
  scaleFactor: number
  width: number
  height: number
  availWidth: number
  availHeight: number
}

export type UiScaleMode = 'auto' | number

export const UI_SCALE_PRESETS: ReadonlyArray<{ value: UiScaleMode; label: string }> = [
  { value: 'auto', label: '自动' },
  { value: 0.7, label: '70%' },
  { value: 0.8, label: '80%' },
  { value: 0.9, label: '90%' },
  { value: 1, label: '100%' },
  { value: 1.1, label: '110%' },
  { value: 1.25, label: '125%' },
  { value: 1.5, label: '150%' },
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

/**
 * Computes the ideal UI zoom factor from true OS display metrics (independent of WebView zoom).
 *
 * Goals:
 * - On 1080p@100%, 2K@100-150%, 4K@150-200%: stay at 1.00 (already spacious).
 * - On 1080p@125% (1536x864): ~0.92 (effective 1670x939, physical DPR ~1.15x).
 * - On 1080p@150% (1280x720): ~0.80 (effective 1600x900, physical DPR ~1.20x).
 * - On 1080p@175% (1097x617): ~0.70 (effective 1567x881, physical DPR ~1.22x).
 * - On 1080p@200% (960x540):  ~0.65 (effective 1477x831, physical DPR ~1.30x).
 * - On mobile touch screens:  1.00 (do not shrink phone UIs).
 */
export function computeAutoUiScale(metrics: DisplayMetrics, isTouchMobile = false): number {
  const { scaleFactor, width, height } = metrics
  if (isTouchMobile || width < 900 || scaleFactor <= 1.01) return 1
  if (width >= 1640 && height >= 900) return 1
  const raw = Math.min(1, Math.min(width / 1600, height / 900))
  // Keep effective physical DPI >= 1.15 so text stays razor sharp, and clamp within [0.65, 1.0].
  const minSharp = Math.max(0.65, 1.15 / scaleFactor)
  const clamped = Math.max(Math.min(minSharp, 1), Math.min(1, raw))
  return Math.round(clamped * 100) / 100
}

export function resolveEffectiveUiScale(
  mode: UiScaleMode,
  metrics: DisplayMetrics | null,
  isTouchMobile = false,
): number {
  if (mode === 'auto') {
    return metrics ? computeAutoUiScale(metrics, isTouchMobile) : 1
  }
  if (!Number.isFinite(mode)) return 1
  return Math.round(Math.max(0.6, Math.min(1.75, mode)) * 100) / 100
}

/**
 * Reads fallback browser display metrics, dividing out any CSS zoom already applied by this app.
 */
export function readBrowserDisplayMetrics(appliedZoom = 1): DisplayMetrics {
  if (typeof window === 'undefined') {
    return { scaleFactor: 1, width: 1920, height: 1080, availWidth: 1920, availHeight: 1080 }
  }
  const safeZoom = appliedZoom > 0.2 ? appliedZoom : 1
  const rawDpr = window.devicePixelRatio || 1
  const scaleFactor = Math.max(1, rawDpr / safeZoom)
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
