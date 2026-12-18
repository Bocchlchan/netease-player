import { useCallback, useState } from 'react'
import type { ViewMode } from '../types/view'

export function useNavigation(initialView: ViewMode = 'new') {
  const [navHistory, setNavHistory] = useState<{ stack: ViewMode[]; index: number }>({
    stack: [initialView],
    index: 0,
  })

  const view = navHistory.stack[navHistory.index] ?? initialView
  const canGoBack = navHistory.index > 0
  const canGoForward = navHistory.index < navHistory.stack.length - 1

  const setView = useCallback(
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

  const goBack = useCallback(() => {
    setNavHistory((prev) => (prev.index > 0 ? { ...prev, index: prev.index - 1 } : prev))
  }, [])

  const goForward = useCallback(() => {
    setNavHistory((prev) =>
      prev.index < prev.stack.length - 1 ? { ...prev, index: prev.index + 1 } : prev,
    )
  }, [])

  return { view, canGoBack, canGoForward, setView, goBack, goForward }
}
