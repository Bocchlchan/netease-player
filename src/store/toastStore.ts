import { create } from 'zustand'

interface ToastItem {
  id: number
  msg: string
  leaving: boolean
}

interface ToastState {
  toast: ToastItem | null
  show: (msg: string) => void
}

let hideTimer: number | undefined
let removeTimer: number | undefined
let nextId = 1

export const useToastStore = create<ToastState>((set) => ({
  toast: null,
  show: (msg) => {
    if (hideTimer) window.clearTimeout(hideTimer)
    if (removeTimer) window.clearTimeout(removeTimer)

    const id = nextId++
    set({ toast: { id, msg, leaving: false } })

    hideTimer = window.setTimeout(() => {
      set((s) => (s.toast?.id === id ? { toast: { ...s.toast, leaving: true } } : s))
      removeTimer = window.setTimeout(() => {
        set((s) => (s.toast?.id === id ? { toast: null } : s))
      }, 260)
    }, 2400)
  },
}))

export function showToastMessage(msg: string) {
  useToastStore.getState().show(msg)
}
