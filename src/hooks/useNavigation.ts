import { useCallback, useRef, useState } from 'react'
import type { ViewMode } from '../types/view'

export type ViewLoader = (view: ViewMode, load: () => Promise<void>) => Promise<void>

export function useNavigation(initialView: ViewMode = 'new') {
  const mainRef = useRef<HTMLElement | null>(null)
  const loadId = useRef(0)
  const [loading, setLoading] = useState(false)
  const [navHistory, setNavHistory] = useState<{ stack: ViewMode[]; index: number }>({
    stack: [initialView],
    index: 0,
  })

  const view = navHistory.stack[navHistory.index] ?? initialView
  const canGoBack = navHistory.index > 0
  const canGoForward = navHistory.index < navHistory.stack.length - 1

  const pushView = useCallback(
    (next: ViewMode | ((prev: ViewMode) => ViewMode)) => {
      setNavHistory((prev) => {
        const current = prev.stack[prev.index] ?? initialView
        const resolved = typeof next === 'function' ? next(current) : next
        if (resolved === current) return prev
        const sliced = prev.stack.slice(0, prev.index + 1)
        return { stack: [...sliced, resolved], index: sliced.length }
      })
    },
    [initialView],
  )

  const cancelLoading = useCallback(() => {
    loadId.current += 1
    setLoading(false)
  }, [])

  const setView = useCallback((next: Parameters<typeof pushView>[0]) => {
    cancelLoading()
    pushView(next)
  }, [cancelLoading, pushView])

  const runLoader: ViewLoader = useCallback(async (target, load) => {
    const id = ++loadId.current
    if (mainRef.current) mainRef.current.scrollTop = 0
    setLoading(true)
    pushView(target)
    try {
      await load()
    } catch (err) {
      console.error(err)
    } finally {
      if (loadId.current === id) setLoading(false)
    }
  }, [pushView])

  const goBack = useCallback(() => {
    cancelLoading()
    setNavHistory((prev) => (prev.index > 0 ? { ...prev, index: prev.index - 1 } : prev))
  }, [cancelLoading])

  const goForward = useCallback(() => {
    cancelLoading()
    setNavHistory((prev) =>
      prev.index < prev.stack.length - 1 ? { ...prev, index: prev.index + 1 } : prev,
    )
  }, [cancelLoading])

  return { view, mainRef, loading, runLoader, canGoBack, canGoForward, setView, goBack, goForward }
}
