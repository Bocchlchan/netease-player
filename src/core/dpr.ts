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
