import { useEffect, useRef, useState } from 'react'

export function AnimatedNumber({
  value,
  duration = 520,
  prefix = '',
  suffix = '',
  fallback = '—',
  className = '',
}: {
  value: number | undefined | null
  duration?: number
  prefix?: string
  suffix?: string
  fallback?: string
  className?: string
}) {
  const [display, setDisplay] = useState<number | null>(() => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null
    return 0
  })
  const prevRef = useRef<number>(0)

  useEffect(() => {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return
    }
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const from = prevRef.current
    const to = value
    prevRef.current = to

    if (reduced || from === to || duration <= 0) {
      const id = window.requestAnimationFrame(() => setDisplay(to))
      return () => window.cancelAnimationFrame(id)
    }

    let rafId = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      const next = Math.round(from + (to - from) * eased)
      setDisplay(next)
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick)
      }
    }
    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [value, duration])

  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return <span className={className}>{fallback}</span>
  }
  const shown = display ?? value
  return (
    <span className={`tabular-nums inline-block ${className}`}>
      {prefix}
      {shown}
      {suffix}
    </span>
  )
}
