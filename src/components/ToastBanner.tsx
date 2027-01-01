import { useLayoutEffect, useRef } from 'react'
import { useToastStore } from '../store/toastStore'

export function ToastBanner() {
  const toasts = useToastStore((s) => s.toasts)
  const dismiss = useToastStore((s) => s.dismiss)
  const pause = useToastStore((s) => s.pause)
  const resume = useToastStore((s) => s.resume)

  const nodeRefs = useRef(new Map<number, HTMLDivElement>())
  const prevTopsRef = useRef(new Map<number, number>())

  useLayoutEffect(() => {
    const nextTops = new Map<number, number>()
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

    for (const [id, el] of nodeRefs.current) {
      const rect = el.getBoundingClientRect()
      nextTops.set(id, rect.top)
      const prevTop = prevTopsRef.current.get(id)
      if (!reduced && prevTop !== undefined) {
        const deltaY = prevTop - rect.top
        if (Math.abs(deltaY) > 0.5) {
          el.style.transition = 'none'
          el.style.transform = `translate3d(0, ${deltaY}px, 0)`
          void el.offsetHeight
          el.style.transition = 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)'
          el.style.transform = 'translate3d(0, 0, 0)'
        }
      }
    }
    prevTopsRef.current = nextTops
  }, [toasts])

  if (toasts.length === 0) return null

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="flex flex-col items-end gap-2 pointer-events-none max-w-[min(360px,calc(100vw-2rem))]"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          ref={(el) => {
            if (el) nodeRefs.current.set(toast.id, el)
            else nodeRefs.current.delete(toast.id)
          }}
          className="pointer-events-none"
        >
          <button
            type="button"
            key={toast.pulseKey}
            onClick={() => dismiss(toast.id)}
            onMouseEnter={() => pause(toast.id)}
            onMouseLeave={() => resume(toast.id)}
            title="点击关闭"
            className={`pointer-events-auto cursor-pointer text-left px-4 py-2 am-lozenge bg-[var(--am-bg-popover)] backdrop-blur-xl text-xs font-medium text-[var(--am-text-primary)] flex items-center gap-2 select-none ${
              toast.leaving
                ? 'am-toast-exit'
                : toast.pulseKey > 0
                  ? 'am-toast-pulse'
                  : 'am-toast-enter'
            }`}
          >
            <span className="leading-snug break-words">{toast.msg}</span>
            {toast.count > 1 && (
              <span className="shrink-0 text-[11px] font-semibold text-[var(--am-accent)] tabular-nums leading-none">
                ×{toast.count}
              </span>
            )}
          </button>
        </div>
      ))}
    </div>
  )
}
