import { useEffect, useState } from 'react'
import { Disc3 } from 'lucide-react'
import {
  getCachedImageUrl,
  isImageMarkedFailed,
  loadPrioritizedImage,
  markImageFailed,
  releaseImageUrl,
  retainImageUrl,
} from '../core/imageLoader'

interface LyricCoverStageProps {
  src: string
  alt: string
  isPlaying: boolean
  drawerVisible: boolean
}

interface CoverLayer {
  id: number
  remoteSrc: string
  displaySrc: string
  animMode: 'bloom' | 'enter'
}

interface CoverStageState {
  active: CoverLayer | null
  leaving: CoverLayer | null
  failed: boolean
}

let nextLayerId = 1

function isRemoteHttpUrl(url?: string): boolean {
  return Boolean(url && /^https?:\/\//i.test(url))
}

function decodeOffscreen(url: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const img = new Image()
    img.referrerPolicy = 'no-referrer'
    const cleanup = () => {
      img.onload = null
      img.onerror = null
    }
    img.onload = () => {
      cleanup()
      if (signal.aborted) {
        reject(new DOMException('Aborted', 'AbortError'))
        return
      }
      if (typeof img.decode === 'function') {
        img.decode().catch(() => {}).finally(resolve)
      } else {
        resolve()
      }
    }
    img.onerror = () => {
      cleanup()
      reject(new Error('Image decode failed'))
    }
    img.src = url
  })
}

function resolveInitialCoverState(src: string): CoverStageState {
  if (!src || isImageMarkedFailed(src)) {
    return { active: null, leaving: null, failed: Boolean(src) }
  }
  const initialDisplay = isRemoteHttpUrl(src) ? getCachedImageUrl(src) : src
  if (!initialDisplay) {
    return { active: null, leaving: null, failed: false }
  }
  return {
    active: {
      id: nextLayerId++,
      remoteSrc: src,
      displaySrc: initialDisplay,
      animMode: 'bloom',
    },
    leaving: null,
    failed: false,
  }
}

export function LyricCoverStage({
  src,
  alt,
  isPlaying,
  drawerVisible,
}: LyricCoverStageProps) {
  const [stage, setStage] = useState<CoverStageState>(() => resolveInitialCoverState(src))

  const activeRemote = stage.active?.remoteSrc
  const leavingRemote = stage.leaving?.remoteSrc
  const leavingId = stage.leaving?.id

  useEffect(() => {
    if (!activeRemote || !isRemoteHttpUrl(activeRemote)) return
    retainImageUrl(activeRemote)
    return () => releaseImageUrl(activeRemote)
  }, [activeRemote])

  useEffect(() => {
    if (!leavingRemote || !isRemoteHttpUrl(leavingRemote)) return
    retainImageUrl(leavingRemote)
    return () => releaseImageUrl(leavingRemote)
  }, [leavingRemote])

  useEffect(() => {
    if (!leavingId) return
    const timer = window.setTimeout(() => {
      setStage((prev) => (prev.leaving?.id === leavingId ? { ...prev, leaving: null } : prev))
    }, 640)
    return () => window.clearTimeout(timer)
  }, [leavingId])

  useEffect(() => {
    const ctrl = new AbortController()
    let rafId = 0

    if (!src || isImageMarkedFailed(src)) {
      rafId = window.requestAnimationFrame(() => {
        if (ctrl.signal.aborted) return
        setStage((prev) => {
          if (!prev.active && prev.failed === Boolean(src)) return prev
          return {
            active: null,
            leaving: prev.active,
            failed: Boolean(src),
          }
        })
      })
      return () => {
        ctrl.abort()
        if (rafId) window.cancelAnimationFrame(rafId)
      }
    }

    const loadCover = async () => {
      const remote = isRemoteHttpUrl(src)
      let displayUrl: string | null = remote ? getCachedImageUrl(src) : src

      if (!displayUrl) {
        try {
          displayUrl = await loadPrioritizedImage(src, 'high', ctrl.signal, 480)
        } catch (err: unknown) {
          if (ctrl.signal.aborted) return
          if (err instanceof DOMException && err.name === 'AbortError') return
          if (!window.electronAPI) {
            displayUrl = src
          } else {
            markImageFailed(src)
            setStage((prev) => ({
              active: null,
              leaving: prev.active,
              failed: true,
            }))
            return
          }
        }
      }

      if (ctrl.signal.aborted || !displayUrl) return

      try {
        await decodeOffscreen(displayUrl, ctrl.signal)
      } catch (err: unknown) {
        if (ctrl.signal.aborted) return
        if (err instanceof DOMException && err.name === 'AbortError') return
        markImageFailed(src)
        setStage((prev) => ({
          active: null,
          leaving: prev.active,
          failed: true,
        }))
        return
      }

      if (ctrl.signal.aborted) return

      setStage((prev) => {
        if (prev.active?.remoteSrc === src && prev.active.displaySrc === displayUrl) {
          return prev
        }
        const hadPrev = Boolean(prev.active)
        return {
          active: {
            id: nextLayerId++,
            remoteSrc: src,
            displaySrc: displayUrl,
            animMode: hadPrev ? 'enter' : 'bloom',
          },
          leaving: prev.active,
          failed: false,
        }
      })
    }

    void loadCover()

    return () => {
      ctrl.abort()
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [src])

  const showShimmer = Boolean(src && !stage.active && !stage.failed)
  const showFallbackIcon = !src || (stage.failed && !stage.active)

  return (
    <div
      className={`relative w-full aspect-square overflow-hidden rounded-[clamp(14px,1.8vw,22px)] bg-white/[0.06] shadow-[0_26px_68px_rgba(0,0,0,0.58)] ring-1 ring-white/15 mb-[clamp(16px,2.4vh,26px)] transition-[transform,scale,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] transform-gpu ${
        !drawerVisible
          ? 'scale-[0.94] opacity-0'
          : isPlaying
            ? 'scale-100 opacity-100'
            : 'scale-[0.94] opacity-85'
      }`}
    >
      {showShimmer && <div className="absolute inset-0 am-shimmer pointer-events-none" />}
      {showFallbackIcon && (
        <div className="absolute inset-0 flex items-center justify-center text-white/30">
          <Disc3 className="w-12 h-12" />
        </div>
      )}
      {stage.leaving && (
        <img
          key={`leave-${stage.leaving.id}`}
          src={stage.leaving.displaySrc}
          alt=""
          aria-hidden="true"
          onAnimationEnd={() => {
            const id = stage.leaving?.id
            setStage((prev) => (prev.leaving?.id === id ? { ...prev, leaving: null } : prev))
          }}
          className="absolute inset-0 z-10 w-full h-full object-cover pointer-events-none am-cover-leave will-change-[transform,opacity,filter]"
        />
      )}
      {stage.active && (
        <img
          key={`active-${stage.active.id}`}
          src={stage.active.displaySrc}
          alt={alt}
          className={`absolute inset-0 z-20 w-full h-full object-cover will-change-[transform,opacity,filter] ${
            stage.active.animMode === 'enter' ? 'am-cover-enter' : 'am-cover-bloom'
          }`}
        />
      )}
    </div>
  )
}
