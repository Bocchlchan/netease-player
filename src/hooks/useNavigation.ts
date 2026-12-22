import { useLayoutEffect, useRef, useState } from 'react'
import type { ViewMode } from '../types/view'

// Fetch first. Only the current navigation may apply its result to the view.
type Load = () => Promise<void | (() => void)>
type Entry = { view: ViewMode; key?: string | number; load?: Load }
export type ViewLoader = (view: ViewMode, load: Load, key?: Entry['key']) => Promise<void>

interface NavigationState {
  view: ViewMode
  canGoBack: boolean
  canGoForward: boolean
  loading: boolean
  loadFailed: boolean
}

export function createNavigation(initialView: ViewMode, publish: (state: NavigationState) => void) {
  const stack: Entry[] = [{ view: initialView }]
  let index = 0
  let request = 0
  let failedLoad: Load | undefined

  function update(loading: boolean, loadFailed = false) {
    publish({
      view: stack[index].view, canGoBack: index > 0,
      canGoForward: index < stack.length - 1, loading, loadFailed,
    })
  }

  async function activate(load?: Load) {
    const id = ++request
    failedLoad = undefined
    update(Boolean(load))
    if (!load) return
    try {
      const apply = await load()
      if (id !== request) return
      apply?.()
      if (id === request) update(false)
    } catch (err) {
      if (id !== request) return
      console.error(err)
      failedLoad = load
      update(false, true)
    }
  }

  function push(entry: Entry) {
    const current = stack[index]
    if (current.view !== entry.view || current.key !== entry.key) {
      index++
      stack.splice(index)
    }
    stack[index] = entry
  }

  function setView(next: ViewMode | ((prev: ViewMode) => ViewMode)) {
    const view = typeof next === 'function' ? next(stack[index].view) : next
    push({ view })
    void activate()
  }

  const runLoader: ViewLoader = (view, load, key) => {
    // Resource pages share a single detail slot. Restore by ID on back/forward.
    // One-off actions such as starting FM must never run again on history traversal.
    push(key === undefined ? { view } : { view, key, load })
    return activate(load)
  }

  function move(delta: number) {
    const entry = stack[index + delta]
    if (!entry) return
    index += delta
    return activate(entry.load)
  }

  return {
    resetNavigation(view: ViewMode) {
      stack.splice(0, stack.length, { view })
      index = 0
      void activate()
    },
    setView, runLoader, goBack: () => move(-1), goForward: () => move(1),
    retry: () => failedLoad && activate(failedLoad),
  }
}

export function useNavigation(initialView: ViewMode = 'new') {
  const mainRef = useRef<HTMLElement | null>(null)
  const [state, setState] = useState<NavigationState>({
    view: initialView, canGoBack: false, canGoForward: false, loading: false, loadFailed: false,
  })
  const [navigation] = useState(() => createNavigation(initialView, setState))
  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0
  }, [state.view, state.loading])
  return { ...state, mainRef, ...navigation }
}
