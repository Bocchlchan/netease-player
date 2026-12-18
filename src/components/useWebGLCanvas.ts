import { useEffect, useRef, useState } from 'react'

// Restoration reuses the context object, but invalidates every GPU resource.
// A new epoch makes both the draw loop and texture loaders start from scratch.
export function useWebGLCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [contextEpoch, setContextEpoch] = useState<number | null>(0)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let epoch = 0
    const lost = (event: Event) => {
      event.preventDefault()
      setContextEpoch(null)
    }
    const restored = () => setContextEpoch(++epoch)
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restored)
    return () => {
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
    }
  }, [])

  return { canvasRef, contextEpoch }
}
