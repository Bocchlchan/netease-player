import { useEffect, useState } from 'react'

export function useAnimatedPresence(
  open: boolean,
  exitMs = 170,
): { rendered: boolean; closing: boolean } {
  const [rendered, setRendered] = useState(open)
  const [closing, setClosing] = useState(false)

  if (open && (!rendered || closing)) {
    setRendered(true)
    setClosing(false)
  } else if (!open && rendered && !closing) {
    setClosing(true)
  }

  useEffect(() => {
    if (!closing) return
    const timer = window.setTimeout(() => {
      setRendered(false)
      setClosing(false)
    }, exitMs)
    return () => window.clearTimeout(timer)
  }, [closing, exitMs])

  return { rendered, closing }
}
