import { create } from 'zustand'

export const MAX_VISIBLE_TOASTS = 4
export const TOAST_DURATION_MS = 2600
export const TOAST_EXIT_MS = 260

export interface ToastItem {
  id: number
  msg: string
  warning: boolean
  leaving: boolean
  count: number
  pulseKey: number
}

interface ToastState {
  toast: ToastItem | null
  toasts: ToastItem[]
  show: (msg: string, warning?: boolean) => void
  dismiss: (id: number) => void
  pause: (id: number) => void
  resume: (id: number) => void
  clear: () => void
}

function latestToast(list: ToastItem[]): ToastItem | null {
  for (let i = list.length - 1; i >= 0; i--) {
    if (!list[i].leaving) return list[i]
  }
  return list[list.length - 1] ?? null
}

interface TimerPair {
  hide?: number
  remove?: number
  remainingMs: number
  startedAt: number
}

const timers = new Map<number, TimerPair>()
let nextId = 1

function clearToastTimers(id: number) {
  const entry = timers.get(id)
  if (!entry) return
  if (entry.hide !== undefined) globalThis.clearTimeout(entry.hide)
  if (entry.remove !== undefined) globalThis.clearTimeout(entry.remove)
  timers.delete(id)
}

function scheduleDismiss(
  id: number,
  delayMs: number,
  set: (fn: (s: ToastState) => Partial<ToastState> | ToastState) => void,
) {
  const existing = timers.get(id)
  if (existing?.hide !== undefined) globalThis.clearTimeout(existing.hide)
  if (existing?.remove !== undefined) globalThis.clearTimeout(existing.remove)

  const hide = globalThis.setTimeout(() => {
    set((s) => {
      const toasts = s.toasts.map((item) => (item.id === id ? { ...item, leaving: true } : item))
      return { toasts, toast: latestToast(toasts) }
    })
    const remove = globalThis.setTimeout(() => {
      clearToastTimers(id)
      set((s) => {
        const toasts = s.toasts.filter((item) => item.id !== id)
        return { toasts, toast: latestToast(toasts) }
      })
    }, TOAST_EXIT_MS) as unknown as number
    const cur = timers.get(id)
    if (cur) {
      cur.hide = undefined
      cur.remove = remove
    }
  }, delayMs) as unknown as number

  timers.set(id, {
    hide,
    remove: undefined,
    remainingMs: delayMs,
    startedAt: Date.now(),
  })
}

export const useToastStore = create<ToastState>((set, get) => ({
  toast: null,
  toasts: [],

  show: (msg, warning = false) => {
    const clean = msg.trim()
    if (!clean) return

    const existing = get().toasts.find(
      (item) => !item.leaving && item.msg === clean && item.warning === warning,
    )
    if (existing) {
      set((s) => {
        const toasts = s.toasts.map((item) =>
          item.id === existing.id
            ? { ...item, count: item.count + 1, pulseKey: item.pulseKey + 1 }
            : item,
        )
        return { toasts, toast: latestToast(toasts) }
      })
      scheduleDismiss(existing.id, warning ? 5200 : TOAST_DURATION_MS, set)
      return
    }

    const id = nextId++
    const active = get().toasts.filter((item) => !item.leaving)
    const overflowCount = Math.max(0, active.length + 1 - MAX_VISIBLE_TOASTS)
    const overflowIds = new Set(active.slice(0, overflowCount).map((item) => item.id))

    set((s) => {
      const toasts = [
        ...s.toasts.map((item) =>
          overflowIds.has(item.id) ? { ...item, leaving: true } : item,
        ),
        { id, msg: clean, warning, leaving: false, count: 1, pulseKey: 0 },
      ]
      return { toasts, toast: latestToast(toasts) }
    })

    for (const oldId of overflowIds) {
      const oldTimer = timers.get(oldId)
      if (oldTimer?.hide !== undefined) globalThis.clearTimeout(oldTimer.hide)
      if (oldTimer?.remove !== undefined) globalThis.clearTimeout(oldTimer.remove)
      const remove = globalThis.setTimeout(() => {
        clearToastTimers(oldId)
        set((s) => {
          const toasts = s.toasts.filter((item) => item.id !== oldId)
          return { toasts, toast: latestToast(toasts) }
        })
      }, TOAST_EXIT_MS) as unknown as number
      timers.set(oldId, {
        hide: undefined,
        remove,
        remainingMs: 0,
        startedAt: Date.now(),
      })
    }

    scheduleDismiss(id, warning ? 5200 : TOAST_DURATION_MS, set)
  },

  dismiss: (id) => {
    const target = get().toasts.find((item) => item.id === id)
    if (!target || target.leaving) return
    const entry = timers.get(id)
    if (entry?.hide !== undefined) globalThis.clearTimeout(entry.hide)
    if (entry?.remove !== undefined) globalThis.clearTimeout(entry.remove)

    set((s) => {
      const toasts = s.toasts.map((item) => (item.id === id ? { ...item, leaving: true } : item))
      return { toasts, toast: latestToast(toasts) }
    })
    const remove = globalThis.setTimeout(() => {
      clearToastTimers(id)
      set((s) => {
        const toasts = s.toasts.filter((item) => item.id !== id)
        return { toasts, toast: latestToast(toasts) }
      })
    }, TOAST_EXIT_MS) as unknown as number
    timers.set(id, {
      hide: undefined,
      remove,
      remainingMs: 0,
      startedAt: Date.now(),
    })
  },

  pause: (id) => {
    const entry = timers.get(id)
    if (!entry || entry.hide === undefined) return
    globalThis.clearTimeout(entry.hide)
    const elapsed = Date.now() - entry.startedAt
    entry.hide = undefined
    entry.remainingMs = Math.max(400, entry.remainingMs - elapsed)
  },

  resume: (id) => {
    const target = get().toasts.find((item) => item.id === id)
    if (!target || target.leaving) return
    const entry = timers.get(id)
    if (!entry || entry.hide !== undefined) return
    scheduleDismiss(id, entry.remainingMs, set)
  },

  clear: () => {
    for (const id of Array.from(timers.keys())) {
      clearToastTimers(id)
    }
    set({ toasts: [], toast: null })
  },
}))

export function showToastMessage(msg: string, warning = false) {
  useToastStore.getState().show(msg, warning)
}
