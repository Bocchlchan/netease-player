import { useLayoutEffect, useRef } from 'react'
import { AlertTriangle } from 'lucide-react'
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
          // Flush layout so the subsequent transition glides cleanly on Y without clipping.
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
            className={`pointer-events-auto cursor-pointer text-left rounded-xl border shadow-[var(--am-shadow-popover)] backdrop-blur-xl text-[var(--am-text-primary)] flex items-center gap-2 select-none ${
              toast.warning
                ? 'px-4 py-3 bg-[rgba(var(--am-accent-rgb),0.14)] border-[rgba(var(--am-accent-rgb),0.48)] text-sm font-semibold ring-1 ring-[rgba(var(--am-accent-rgb),0.14)]'
                : 'px-4 py-2.5 bg-[var(--am-bg-popover)] border-[var(--am-border)] text-xs font-medium'
            } ${
              toast.leaving
                ? 'am-toast-exit'
                : toast.pulseKey > 0
                  ? 'am-toast-pulse'
                  : 'am-toast-enter'
            }`}
          >
            {toast.warning && (
              <AlertTriangle aria-hidden="true" className="size-4 shrink-0 text-amber-300" />
            )}
            <span className="leading-snug break-words">{toast.msg}</span>
            {toast.count > 1 && (
              <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-[rgba(var(--am-accent-rgb),0.16)] text-[10px] font-semibold text-[var(--am-accent)] tabular-nums leading-none">
                ×{toast.count}
              </span>
            )}
          </button>
        </div>
      ))}
    </div>
  )
}
