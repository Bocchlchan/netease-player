import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from '../icons'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'

export interface CustomSelectOption<T extends string = string> {
  value: T
  label: string
  badge?: string
}

interface MenuPlacement {
  left: number
  top?: number
  bottom?: number
  width: number
  maxHeight: number
  openUp: boolean
  scrollable: boolean
}

export function CustomSelect<T extends string = string>({
  id,
  value,
  options,
  onChange,
  ariaLabel,
  disabled = false,
  className = 'w-48',
  menuMinWidth = 0,
  align = 'left',
}: {
  id?: string
  value: T
  options: CustomSelectOption<T>[]
  onChange: (value: T) => void
  ariaLabel?: string
  disabled?: boolean
  className?: string
  menuMinWidth?: number
  align?: 'left' | 'right'
}) {
  const [open, setOpen] = useState(false)
  const [placement, setPlacement] = useState<MenuPlacement | null>(null)
  const menu = useAnimatedPresence(open, 160)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const selectedRef = useRef<HTMLButtonElement | null>(null)
  const activeOption = options.find((opt) => opt.value === value) ?? options[0]

  const toggleOpen = () => {
    if (disabled) return
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect()
      const margin = 12
      const gap = 6
      const spaceBelow = window.innerHeight - rect.bottom - margin - gap
      const spaceAbove = rect.top - margin - gap
      const desiredHeight = Math.min(280, Math.max(88, options.length * 32 + 12))
      const openUp = spaceBelow < Math.min(220, desiredHeight) && spaceAbove > spaceBelow
      const available = Math.max(120, openUp ? spaceAbove : spaceBelow)
      const width = Math.min(
        window.innerWidth - margin * 2,
        Math.max(rect.width, menuMinWidth),
      )
      const rawLeft = align === 'right' ? rect.right - width : rect.left
      const left = Math.max(margin, Math.min(rawLeft, window.innerWidth - width - margin))
      const maxHeight = Math.min(280, available)
      setPlacement({
        left,
        top: openUp ? undefined : rect.bottom + gap,
        bottom: openUp ? window.innerHeight - rect.top + gap : undefined,
        width,
        maxHeight,
        openUp,
        scrollable: options.length * 32 + 12 > maxHeight,
      })
    }
    setOpen((v) => !v)
  }

  useEffect(() => {
    if (!open) return
    const frame = window.requestAnimationFrame(() => {
      selectedRef.current?.scrollIntoView({ block: 'center' })
    })
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    const onResize = () => setOpen(false)

    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open])

  return (
    <div ref={wrapRef} className="relative inline-block max-w-full">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggleOpen}
        className={`h-8 max-w-full px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-primary)] inline-flex items-center justify-between gap-2 cursor-pointer transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--am-accent-rgb),0.55)] disabled:opacity-50 disabled:cursor-default ${className}`}
      >
        <span className="truncate">{activeOption?.label ?? ''}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--am-text-muted)] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {menu.rendered &&
        placement &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              left: placement.left,
              top: placement.top,
              bottom: placement.bottom,
              width: placement.width,
              maxHeight: placement.maxHeight,
            }}
            className={`fixed z-[90] flex flex-col overflow-hidden rounded-xl bg-[var(--am-bg-popover)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] ${
              placement.openUp
                ? align === 'right'
                  ? 'origin-bottom-right'
                  : 'origin-bottom-left'
                : align === 'right'
                  ? 'origin-top-right'
                  : 'origin-top-left'
            } ${menu.closing ? 'am-popover-exit' : 'am-popover-enter'}`}
          >
            <div
              role="listbox"
              aria-label={ariaLabel}
              className={`min-h-0 flex-1 overflow-y-auto my-1.5 mr-1 pl-1.5 pr-1 ${
                placement.scrollable ? 'pt-3 pb-5 am-fade-y-tight' : ''
              }`}
            >
              {options.map((opt) => {
                const selected = opt.value === value
                return (
                  <button
                    key={opt.value}
                    ref={selected ? selectedRef : undefined}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      onChange(opt.value)
                      setOpen(false)
                    }}
                    className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-xs text-left cursor-pointer transition ${
                      selected
                        ? 'bg-[var(--am-seg-track)] text-[var(--am-text-primary)] font-semibold'
                        : 'text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)]'
                    }`}
                  >
                    <span className="truncate flex items-center gap-1.5">
                      <span>{opt.label}</span>
                      {opt.badge && (
                        <span className="px-1 py-[1px] rounded text-[9px] font-semibold bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] text-[var(--am-text-muted)] shrink-0">
                          {opt.badge}
                        </span>
                      )}
                    </span>
                    {selected && <Check className="w-3.5 h-3.5 text-[var(--am-accent)] shrink-0" />}
                  </button>
                )
              })}
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
