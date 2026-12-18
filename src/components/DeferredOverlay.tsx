import { Suspense, useState, type ReactNode } from 'react'

// Load the first time the overlay opens. Keep it mounted so exit animations and drafts survive.
export function DeferredOverlay({ active, children }: { active: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(active)
  if (active && !opened) setOpened(true)
  if (!active && !opened) return null
  return <Suspense fallback={null}>{children}</Suspense>
}
