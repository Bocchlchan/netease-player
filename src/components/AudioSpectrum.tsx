import { useEffect, useRef } from 'react'
import { fillSpectrumBars } from '../core/audioReactive'
import { getClampedDpr, watchDevicePixelRatio } from '../core/dpr'

interface AudioSpectrumProps {
  isPlaying: boolean
}

const BAR_COUNT = 36

function readAccentRgb(): string {
  return (
    getComputedStyle(document.documentElement).getPropertyValue('--am-accent-rgb').trim() ||
    '250, 45, 72'
  )
}

export function AudioSpectrum({ isPlaying }: AudioSpectrumProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const isPlayingRef = useRef(isPlaying)

  useEffect(() => {
    isPlayingRef.current = isPlaying
  }, [isPlaying])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = 400
    let height = 38
    let barW = 8
    const gap = 3

    const buildGradient = (rgb: string) => {
      const grad = ctx.createLinearGradient(0, 0, 0, height)
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.96)')
      grad.addColorStop(1, `rgba(${rgb}, 0.85)`)
      return grad
    }

    let accentRgb = readAccentRgb()
    let barGradient = buildGradient(accentRgb)

    const resize = () => {
      const dpr = getClampedDpr(3)
      const cssW = Math.max(120, Math.round(canvas.clientWidth || 400))
      const cssH = Math.max(24, Math.round(canvas.clientHeight || 38))
      const targetW = Math.round(cssW * dpr)
      const targetH = Math.round(cssH * dpr)
      if (canvas.width === targetW && canvas.height === targetH && width === cssW && height === cssH) {
        return
      }
      width = cssW
      height = cssH
      canvas.width = targetW
      canvas.height = targetH
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      barW = Math.max(2, (width - gap * (BAR_COUNT - 1)) / BAR_COUNT)
      barGradient = buildGradient(accentRgb)
    }

    resize()
    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    resizeObserver?.observe(canvas)
    const stopDprWatch = watchDevicePixelRatio(resize)

    const styleObserver = new MutationObserver(() => {
      const next = readAccentRgb()
      if (next !== accentRgb) {
        accentRgb = next
        barGradient = buildGradient(accentRgb)
      }
    })
    styleObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style'],
    })

    const rawBars = new Float32Array(BAR_COUNT)
    const smoothBars = new Float32Array(BAR_COUNT)
    let rafId = 0
    let lastTime = performance.now()
    let active = true

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
    }

    const tick = (now: number) => {
      rafId = 0
      if (!active || document.hidden) return
      if (now - lastTime < 4) {
        rafId = window.requestAnimationFrame(tick)
        return
      }
      const dt = Math.min(0.05, Math.max(0.0001, (now - lastTime) / 1000))
      lastTime = now

      if (isPlayingRef.current) {
        fillSpectrumBars(rawBars)
      } else {
        rawBars.fill(0)
      }

      ctx.clearRect(0, 0, width, height)
      ctx.fillStyle = barGradient

      for (let i = 0; i < BAR_COUNT; i++) {
        const target = rawBars[i]
        const rate = target > smoothBars[i] ? 34 : 13
        smoothBars[i] += (target - smoothBars[i]) * (1 - Math.exp(-rate * dt))

        const val = smoothBars[i]
        const barH = Math.max(3, val * (height - 4))
        const x = i * (barW + gap)
        const y = height - barH

        ctx.globalAlpha = 0.28 + val * 0.72
        ctx.beginPath()
        ctx.roundRect(x, y, barW, barH, barW / 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1

      if (active && !document.hidden) {
        rafId = window.requestAnimationFrame(tick)
      }
    }

    const startLoop = () => {
      if (!active || document.hidden || rafId) return
      lastTime = performance.now()
      rafId = window.requestAnimationFrame(tick)
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopLoop()
      } else {
        startLoop()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    startLoop()
    return () => {
      active = false
      stopLoop()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      resizeObserver?.disconnect()
      stopDprWatch()
      styleObserver.disconnect()
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      style={{ height: 38 }}
      className="mt-4 block w-full opacity-90 transform-gpu"
    />
  )
}
