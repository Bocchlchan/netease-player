import { useEffect, useRef, useState, type ReactNode } from 'react'

export function SmoothHeight({
  children,
  duration = 260,
  className = '',
  innerClassName = '',
}: {
  children: ReactNode
  duration?: number
  className?: string
  innerClassName?: string
}) {
  const innerRef = useRef<HTMLDivElement | null>(null)
  const [height, setHeight] = useState<number | undefined>(undefined)

  useEffect(() => {
    const inner = innerRef.current
    if (!inner || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      const next = inner.offsetHeight
      if (next >= 0) setHeight(next)
    })
    ro.observe(inner)
    return () => ro.disconnect()
  }, [])

  return (
    <div
      className={`am-smooth-height overflow-hidden ${className}`}
      style={{
        height: height !== undefined ? `${height}px` : undefined,
        transitionDuration: `${duration}ms`,
      }}
    >
      <div ref={innerRef} className={`flow-root ${innerClassName}`}>
        {children}
      </div>
    </div>
  )
}
