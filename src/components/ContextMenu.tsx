import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Copy,
  Disc3,
  Download,
  Film,
  FolderPlus,
  Heart,
  History,
  Link2,
  ListPlus,
  MessageSquare,
  Play,
  Share2,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react'
import { type ContextMenuIcon, useContextMenuStore } from '../store/contextMenuStore'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'

function renderIcon(icon?: ContextMenuIcon) {
  const cls = 'w-3.5 h-3.5 shrink-0 opacity-85'
  switch (icon) {
    case 'play':
      return <Play className={cls} />
    case 'next':
      return <ListPlus className={cls} />
    case 'heart':
      return <Heart className={cls} />
    case 'folder':
      return <FolderPlus className={cls} />
    case 'download':
      return <Download className={cls} />
    case 'comment':
      return <MessageSquare className={cls} />
    case 'share':
      return <Share2 className={cls} />
    case 'disc':
      return <Disc3 className={cls} />
    case 'user':
      return <User className={cls} />
    case 'trash':
      return <Trash2 className={cls} />
    case 'sparkles':
      return <Sparkles className={cls} />
    case 'film':
      return <Film className={cls} />
    case 'history':
      return <History className={cls} />
    case 'link':
      return <Link2 className={cls} />
    default:
      return <Copy className={cls} />
  }
}

export function ContextMenu() {
  const menu = useContextMenuStore((s) => s.menu)
  const close = useContextMenuStore((s) => s.close)
  const [cachedMenu, setCachedMenu] = useState(menu)
  if (menu && menu !== cachedMenu) setCachedMenu(menu)
  const { rendered, closing } = useAnimatedPresence(Boolean(menu), 150)
  const activeMenu = menu ?? cachedMenu
  const boxRef = useRef<HTMLDivElement | null>(null)
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number }>({
    left: 0,
    top: 0,
    maxHeight: 480,
  })

  useEffect(() => {
    if (!menu) return

    const handleClose = () => close()
    const handleWheel = (e: WheelEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) close()
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    const handleResize = () => {
      const el = boxRef.current
      if (!el) return
      const margin = 8
      const vw = window.innerWidth
      const vh = window.innerHeight
      const maxHeight = Math.max(140, vh - margin * 2)
      const visibleH = Math.min(el.scrollHeight, maxHeight)
      const visibleW = Math.min(el.offsetWidth || 210, vw - margin * 2)
      const rawLeft = menu.x + visibleW + margin <= vw ? Math.max(margin, menu.x) : menu.x - visibleW
      const left = Math.max(margin, Math.min(rawLeft, Math.max(margin, vw - visibleW - margin)))
      const rawTop = menu.y + visibleH + margin <= vh ? Math.max(margin, menu.y) : menu.y - visibleH
      const top = Math.max(margin, Math.min(rawTop, Math.max(margin, vh - visibleH - margin)))
      setPos({ left, top, maxHeight })
    }

    window.addEventListener('pointerdown', handleClose)
    window.addEventListener('wheel', handleWheel, { passive: true })
    window.addEventListener('keydown', handleKey)
    window.addEventListener('blur', handleClose)
    window.addEventListener('resize', handleResize)
    return () => {
      window.removeEventListener('pointerdown', handleClose)
      window.removeEventListener('wheel', handleWheel)
      window.removeEventListener('keydown', handleKey)
      window.removeEventListener('blur', handleClose)
      window.removeEventListener('resize', handleResize)
    }
  }, [menu, close])

  useLayoutEffect(() => {
    if (!menu) return
    const el = boxRef.current
    const margin = 8
    const vw = window.innerWidth
    const vh = window.innerHeight
    const maxHeight = Math.max(140, vh - margin * 2)
    const rawH = el ? el.scrollHeight : menu.items.length * 32 + 12
    const visibleH = Math.min(rawH, maxHeight)
    const visibleW = Math.min(el?.offsetWidth || 210, vw - margin * 2)
    const rawLeft = menu.x + visibleW + margin <= vw ? Math.max(margin, menu.x) : menu.x - visibleW
    const left = Math.max(margin, Math.min(rawLeft, Math.max(margin, vw - visibleW - margin)))
    const rawTop = menu.y + visibleH + margin <= vh ? Math.max(margin, menu.y) : menu.y - visibleH
    const top = Math.max(margin, Math.min(rawTop, Math.max(margin, vh - visibleH - margin)))
    setPos({ left, top, maxHeight })
  }, [menu])

  if (!rendered || !activeMenu) return null

  return (
    <div
      ref={boxRef}
      style={{ left: pos.left, top: pos.top, maxHeight: pos.maxHeight }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      className={`fixed z-[85] min-w-[176px] max-w-[270px] overflow-y-auto no-scrollbar p-1 rounded-xl bg-[var(--am-bg-popover)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] ${
        closing ? 'am-popover-exit' : 'am-popover-enter'
      }`}
    >
      {activeMenu.items.map((item, idx) =>
        item.separator ? (
          <div key={`sep-${idx}`} className="my-1 h-px bg-[var(--am-border-subtle)] mx-1.5" />
        ) : (
          <button
            key={`${item.label}-${idx}`}
            onClick={() => {
              close()
              item.onSelect()
            }}
            className={`w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2 text-left text-[12px] am-press cursor-pointer transition-colors focus:outline-none ${
              item.danger
                ? 'text-rose-500 hover:text-white hover:bg-rose-500'
                : 'text-[var(--am-text-secondary)] hover:text-white hover:bg-[var(--am-accent)]'
            }`}
          >
            {renderIcon(item.icon)}
            <span className="truncate">{item.label}</span>
          </button>
        ),
      )}
    </div>
  )
}
