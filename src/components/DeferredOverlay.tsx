import { Suspense, useState, type ReactNode } from 'react'

export function DeferredOverlay({ active, children }: { active: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(active)
  if (active && !opened) setOpened(true)
  if (!active && !opened) return null
  return <Suspense fallback={null}>{children}</Suspense>
}
