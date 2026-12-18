import type React from 'react'
import { create } from 'zustand'
import { showToastMessage } from './toastStore'

interface CopyMenuItem {
  label: string
  value: string
  toastLabel?: string
}

export type ContextMenuIcon =
  | 'copy'
  | 'play'
  | 'next'
  | 'heart'
  | 'folder'
  | 'download'
  | 'comment'
  | 'share'
  | 'disc'
  | 'user'
  | 'trash'
  | 'sparkles'
  | 'film'
  | 'history'
  | 'link'

export type ContextMenuEntry =
  | {
      separator: true
    }
  | {
      separator?: false
      label: string
      icon?: ContextMenuIcon
      danger?: boolean
      onSelect: () => void
    }

interface ContextMenuState {
  menu: {
    x: number
    y: number
    items: ContextMenuEntry[]
  } | null
  open: (x: number, y: number, items: ContextMenuEntry[]) => void
  close: () => void
}

export const useContextMenuStore = create<ContextMenuState>((set) => ({
  menu: null,
  open: (x, y, items) => set({ menu: { x, y, items } }),
  close: () => set({ menu: null }),
}))

export function openActionMenu(e: React.MouseEvent, items: ContextMenuEntry[]) {
  if (items.length === 0) return
  e.preventDefault()
  e.stopPropagation()
  useContextMenuStore.getState().open(e.clientX, e.clientY, items)
}

export function openCopyMenu(e: React.MouseEvent, items: CopyMenuItem[]) {
  const valid = items.filter((item) => item.value.trim().length > 0)
  if (valid.length === 0) return
  e.preventDefault()
  e.stopPropagation()
  useContextMenuStore.getState().open(
    e.clientX,
    e.clientY,
    valid.map((item) => ({
      label: item.label,
      icon: 'copy' as const,
      onSelect: () => void copyTextWithToast(item.value, item.toastLabel),
    })),
  )
}

export async function copyTextWithToast(value: string, toastLabel?: string) {
  try {
    await navigator.clipboard.writeText(value)
  } catch {
    const el = document.createElement('textarea')
    el.value = value
    el.style.position = 'fixed'
    el.style.opacity = '0'
    document.body.appendChild(el)
    el.select()
    document.execCommand('copy')
    document.body.removeChild(el)
  }
  showToastMessage(toastLabel ? `已复制${toastLabel}：${value}` : `已复制：${value}`)
}
