import { useEffect, useState } from 'react'
import { Copy, X } from '../icons'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { showToastMessage } from '../store/toastStore'

interface ExpandableDescriptionProps {
  title: string
  text?: string
  emptyText?: string
  hideWhenEmpty?: boolean
  className?: string
  lineClampClass?: string
}

export function ExpandableDescription({
  title,
  text,
  emptyText = '暂无简介',
  hideWhenEmpty = false,
  className = 'mt-2 max-w-2xl',
  lineClampClass = 'line-clamp-2',
}: ExpandableDescriptionProps) {
  const [open, setOpen] = useState(false)
  const modal = useAnimatedPresence(open, 170)
  const trimmed = text?.trim() ?? ''

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  if (!trimmed) {
    if (hideWhenEmpty) return null
    return (
      <p className={`text-xs text-[var(--am-text-muted)] leading-relaxed ${className}`}>
        {emptyText}
      </p>
    )
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(trimmed)
      showToastMessage('已复制简介')
    } catch {
      showToastMessage('复制失败')
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="点击查看完整简介"
        className={`-mx-2 px-2 py-1 rounded-none border-l-2 border-l-transparent hover:border-l-[var(--am-accent)] hover:bg-[var(--am-bg-surface)] hover:text-[var(--am-text-secondary)] text-left text-xs text-[var(--am-text-muted)] leading-relaxed cursor-pointer transition-colors ${className}`}
      >
        <span className={lineClampClass}>{trimmed}</span>
      </button>

      {modal.rendered && (
        <div
          onClick={() => setOpen(false)}
          className={`fixed inset-0 z-[80] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4 ${
            modal.closing ? 'am-modal-backdrop-exit' : 'am-modal-backdrop'
          }`}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-lg am-shell bg-[var(--am-bg-popover)] overflow-hidden ${
              modal.closing ? 'am-modal-card-exit' : 'am-modal-card'
            }`}
          >
            <div className="am-shell-header px-5 py-3.5 flex items-center justify-between gap-3">
              <h3 className="text-[15px] font-semibold text-[var(--am-text-primary)] truncate">
                {title} · 简介
              </h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="关闭简介弹窗"
                className="w-7 h-7 rounded-none inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5">
              <div className="max-h-72 overflow-y-auto text-[13px] text-[var(--am-text-secondary)] leading-relaxed whitespace-pre-wrap select-text pr-1 pt-3 pb-6 am-fade-y-tight">
                {trimmed}
              </div>
            </div>
            <div className="px-5 py-3 border-t border-[var(--am-border-subtle)] flex items-center justify-end">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="h-8 px-3.5 rounded-none bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] inline-flex items-center gap-1.5 am-press cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>复制简介</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
