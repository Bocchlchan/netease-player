import { type ReactNode, useEffect, useRef, useState } from 'react'

interface MarqueeTextProps {
  children: ReactNode
  watchKey?: string | number
  className?: string
  speed?: number
  dwellMs?: number
  fadePx?: number
  bleedLeft?: boolean
  align?: 'left' | 'center' | 'center-md-left'
}

export function MarqueeText({
  children,
  watchKey,
  className = '',
  speed = 28,
  dwellMs = 2400,
  fadePx = 16,
  align = 'left',
}: MarqueeTextProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLSpanElement | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const animsRef = useRef<Animation[]>([])
  const [overflowDelta, setOverflowDelta] = useState(0)

  useEffect(() => {
    const measure = () => {
      const container = containerRef.current
      const content = contentRef.current
      if (!container || !content) return
      const containerW = container.clientWidth
      const contentW = content.scrollWidth
      const delta = contentW - containerW
      setOverflowDelta(containerW > 0 && delta > 1 ? delta : 0)
    }

    const rafId = window.requestAnimationFrame(measure)
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    if (observer) {
      if (containerRef.current) observer.observe(containerRef.current)
      if (contentRef.current) observer.observe(contentRef.current)
    }
    return () => {
      window.cancelAnimationFrame(rafId)
      observer?.disconnect()
    }
  }, [watchKey])

  const isOverflowing = overflowDelta > 0

  useEffect(() => {
    const container = containerRef.current
    const track = trackRef.current
    if (!container || !track || !isOverflowing) return

    const shift = overflowDelta
    const slideMs = Math.max(1800, (shift / speed) * 1000)
    const endDwellMs = Math.max(1400, Math.round(dwellMs * 0.75))
    const totalMs = dwellMs + slideMs + endDwellMs + slideMs

    const o1 = dwellMs / totalMs
    const o2 = (dwellMs + slideMs) / totalMs
    const o3 = (dwellMs + slideMs + endDwellMs) / totalMs
    const step = Math.min(0.03, (o2 - o1) * 0.25)

    const trackAnim = track.animate(
      [
        { transform: 'translate3d(0, 0, 0)', offset: 0 },
        {
          transform: 'translate3d(0, 0, 0)',
          offset: o1,
          easing: 'cubic-bezier(0.35, 0, 0.25, 1)',
        },
        { transform: `translate3d(-${shift}px, 0, 0)`, offset: o2 },
        {
          transform: `translate3d(-${shift}px, 0, 0)`,
          offset: o3,
          easing: 'cubic-bezier(0.35, 0, 0.25, 1)',
        },
        { transform: 'translate3d(0, 0, 0)', offset: 1 },
      ],
      {
        duration: totalMs,
        iterations: Infinity,
        easing: 'linear',
      },
    )

    const maskAnim = container.animate(
      [
        { '--am-mask-l': 1, '--am-mask-r': 0, offset: 0 },
        { '--am-mask-l': 1, '--am-mask-r': 0, offset: o1 },
        { '--am-mask-l': 0, '--am-mask-r': 0, offset: o1 + step },
        { '--am-mask-l': 0, '--am-mask-r': 0, offset: o2 - step },
        { '--am-mask-l': 0, '--am-mask-r': 1, offset: o2 },
        { '--am-mask-l': 0, '--am-mask-r': 1, offset: o3 },
        { '--am-mask-l': 0, '--am-mask-r': 0, offset: o3 + step },
        { '--am-mask-l': 0, '--am-mask-r': 0, offset: 1 - step },
        { '--am-mask-l': 1, '--am-mask-r': 0, offset: 1 },
      ],
      {
        duration: totalMs,
        iterations: Infinity,
        easing: 'linear',
      },
    )

    animsRef.current = [trackAnim, maskAnim]

    return () => {
      trackAnim.cancel()
      maskAnim.cancel()
      animsRef.current = []
    }
  }, [isOverflowing, overflowDelta, speed, dwellMs, watchKey])

  const fade = `linear-gradient(to right, rgba(0, 0, 0, var(--am-mask-l, 1)) 0px, black ${fadePx}px, black calc(100% - ${fadePx}px), rgba(0, 0, 0, var(--am-mask-r, 0)) 100%)`
  const alignCls =
    align === 'center'
      ? 'justify-center'
      : align === 'center-md-left'
        ? 'justify-center md:justify-start'
        : 'justify-start'

  return (
    <div
      ref={containerRef}
      onMouseEnter={() => {
        if (isOverflowing) animsRef.current.forEach((a) => a.pause())
      }}
      onMouseLeave={() => {
        if (isOverflowing) animsRef.current.forEach((a) => a.play())
      }}
      className={`relative overflow-hidden whitespace-nowrap ${
        isOverflowing ? '' : `flex items-center ${alignCls}`
      } ${className}`}
      style={
        isOverflowing
          ? {
              maskImage: fade,
              WebkitMaskImage: fade,
            }
          : undefined
      }
    >
      <div ref={trackRef} className="inline-flex items-center whitespace-nowrap will-change-transform">
        <span ref={contentRef} className="inline-flex items-center whitespace-nowrap">
          {children}
        </span>
      </div>
    </div>
  )
}
