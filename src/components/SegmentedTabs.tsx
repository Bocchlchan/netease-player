import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export interface SegmentedTabItem<T extends string | number> {
  value: T
  label: ReactNode
}

export interface SegmentedTabsProps<T extends string | number> {
  items: ReadonlyArray<SegmentedTabItem<T>>
  value: T
  onChange: (value: T) => void
  size?: 'sm' | 'md'
  ariaLabel?: string
  className?: string
}

interface ThumbRect {
  left: number
  width: number
  visible: boolean
}

export function SegmentedTabs<T extends string | number>({
  items,
  value,
  onChange,
  size = 'md',
  ariaLabel,
  className,
}: SegmentedTabsProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const buttonRefs = useRef<Map<T, HTMLButtonElement>>(new Map())
  const [thumb, setThumb] = useState<ThumbRect>({ left: 0, width: 0, visible: false })
  const [animated, setAnimated] = useState(false)

  const measure = useCallback(() => {
    const activeButton = buttonRefs.current.get(value)
    if (!activeButton) {
      setThumb((prev) => (prev.visible ? { left: 0, width: 0, visible: false } : prev))
      return
    }
    const left = activeButton.offsetLeft
    const width = activeButton.offsetWidth
    if (width <= 0) return
    setThumb((prev) => {
      if (prev.visible && prev.left === left && prev.width === width) {
        return prev
      }
      return { left, width, visible: true }
    })
  }, [value])

  const itemsKey = items.map((item) => String(item.value)).join('\0')

  useLayoutEffect(() => {
    measure()
  }, [measure, itemsKey, size])

  useEffect(() => {
    if (!thumb.visible || animated) return
    const frameId = requestAnimationFrame(() => {
      setAnimated(true)
    })
    return () => cancelAnimationFrame(frameId)
  }, [thumb.visible, animated])

  useEffect(() => {
    const container = containerRef.current
    if (!container || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      measure()
    })
    observer.observe(container)
    const activeButton = buttonRefs.current.get(value)
    if (activeButton) {
      observer.observe(activeButton)
    }
    return () => observer.disconnect()
  }, [measure, value, itemsKey])

  const sizeClasses =
    size === 'sm' ? 'px-2.5 py-[4px] text-[11px] leading-4' : 'px-3.5 py-[5px] text-[12px] leading-4'

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`relative inline-flex items-center rounded-[9px] p-[3px] bg-[var(--am-seg-track)] select-none${
        className ? ` ${className}` : ''
      }`}
    >
      {thumb.visible && (
        <span
          aria-hidden="true"
          className={`absolute top-[3px] bottom-[3px] left-0 rounded-[6.5px] pointer-events-none bg-[var(--am-seg-thumb)]${
            animated
              ? ' transition-[transform,width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none'
              : ''
          }`}
          style={{
            width: `${thumb.width}px`,
            transform: `translateX(${thumb.left}px)`,
            boxShadow: 'var(--am-seg-thumb-shadow), 0 0 0 0.5px var(--am-seg-thumb-ring)',
          }}
        />
      )}
      {items.map((item) => {
        const active = item.value === value
        return (
          <button
            key={String(item.value)}
            ref={(el) => {
              if (el) {
                buttonRefs.current.set(item.value, el)
              } else {
                buttonRefs.current.delete(item.value)
              }
            }}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={`relative z-10 inline-flex items-center justify-center whitespace-nowrap rounded-[6.5px] cursor-pointer transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--am-accent-rgb),0.55)] ${sizeClasses} ${
              active
                ? 'text-[var(--am-text-primary)] font-semibold'
                : 'text-[var(--am-text-muted)] font-medium hover:text-[var(--am-text-primary)]'
            }`}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}
