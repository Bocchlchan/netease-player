import { useEffect, useRef, useState } from 'react'
import { Disc3 } from 'lucide-react'
import { getClampedDpr } from '../core/dpr'
import {
  getCachedImageUrl,
  isImageMarkedFailed,
  isRemoteHttpUrl,
  loadPrioritizedImage,
  markImageFailed,
  releaseImageUrl,
  retainImageUrl,
  type ImagePriority,
} from '../core/imageLoader'

interface SmoothImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'loading'> {
  wrapperClassName?: string
  priority?: ImagePriority
  deferMs?: number
  thumbSize?: number
  onImageError?: () => void
}

interface ZoneState {
  visible: boolean
  buffered: boolean
}

interface ObserverPair {
  visibleObserver: IntersectionObserver
  bufferObserver: IntersectionObserver
}

const elementCallbacks = new WeakMap<Element, (patch: Partial<ZoneState>) => void>()
const rootObserverPairs = new WeakMap<HTMLElement, ObserverPair>()
let viewportObserverPair: ObserverPair | null = null

function findScrollRoot(el: Element): HTMLElement | null {
  let parent = el.parentElement
  while (parent) {
    const oy = getComputedStyle(parent).overflowY
    if (oy === 'auto' || oy === 'scroll') return parent
    parent = parent.parentElement
  }
  return null
}

function createObserverPair(root: HTMLElement | null): ObserverPair {
  const visibleObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        elementCallbacks.get(entry.target)?.({ visible: entry.isIntersecting })
      }
    },
    { root, rootMargin: '48px 0px' },
  )
  const bufferObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        elementCallbacks.get(entry.target)?.({ buffered: entry.isIntersecting })
      }
    },
    { root, rootMargin: '180px 0px 680px 0px' },
  )
  return { visibleObserver, bufferObserver }
}

function getObserverPair(root: HTMLElement | null): ObserverPair {
  if (!root) {
    if (!viewportObserverPair) {
      viewportObserverPair = createObserverPair(null)
    }
    return viewportObserverPair
  }
  let pair = rootObserverPairs.get(root)
  if (!pair) {
    pair = createObserverPair(root)
    rootObserverPairs.set(root, pair)
  }
  return pair
}

function observeImageElement(el: Element, onZoneChange: (state: ZoneState) => void): () => void {
  const state: ZoneState = { visible: false, buffered: false }
  elementCallbacks.set(el, (patch) => {
    const nextVisible = patch.visible ?? state.visible
    const nextBuffered = patch.buffered ?? state.buffered
    if (nextVisible === state.visible && nextBuffered === state.buffered) return
    state.visible = nextVisible
    state.buffered = nextBuffered
    onZoneChange({ visible: state.visible, buffered: state.buffered })
  })

  const pair = getObserverPair(findScrollRoot(el))
  pair.visibleObserver.observe(el)
  pair.bufferObserver.observe(el)

  return () => {
    pair.visibleObserver.unobserve(el)
    pair.bufferObserver.unobserve(el)
    elementCallbacks.delete(el)
  }
}

function SmoothImageInner({
  src,
  alt = '',
  className = '',
  wrapperClassName = '',
  onClick,
  priority = 'normal',
  deferMs,
  thumbSize,
  decoding = 'async',
  onImageError,
  ...rest
}: SmoothImageProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const shouldObserve = priority !== 'high'
  const baseThumb = thumbSize ?? (priority === 'high' ? 480 : priority === 'low' ? 120 : 240)
  const effectiveThumbSize = Math.min(960, Math.round(baseThumb * getClampedDpr(2)))
  const initialCached = isRemoteHttpUrl(src) ? getCachedImageUrl(src) : src || null
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(() => initialCached)
  const [loaded, setLoaded] = useState(() => Boolean(initialCached))
  const [failed, setFailed] = useState(() => Boolean(src && isImageMarkedFailed(src)))
  const [directFallback, setDirectFallback] = useState(false)
  const [zone, setZone] = useState<ZoneState>(() =>
    shouldObserve ? { visible: false, buffered: false } : { visible: true, buffered: true },
  )

  const activeCtrlRef = useRef<AbortController | null>(null)
  const activePriorityRef = useRef<ImagePriority | null>(null)
  const timerRef = useRef<number>(0)

  useEffect(() => {
    if (!src || !isRemoteHttpUrl(src)) return
    retainImageUrl(src)
    return () => releaseImageUrl(src)
  }, [src])

  useEffect(() => {
    if (!shouldObserve || resolvedSrc || failed) return
    const el = wrapperRef.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      const id = window.requestAnimationFrame(() => setZone({ visible: true, buffered: true }))
      return () => window.cancelAnimationFrame(id)
    }
    return observeImageElement(el, setZone)
  }, [shouldObserve, resolvedSrc, failed])

  useEffect(() => {
    const clearPending = () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current)
        timerRef.current = 0
      }
      if (activeCtrlRef.current) {
        activeCtrlRef.current.abort()
        activeCtrlRef.current = null
        activePriorityRef.current = null
      }
    }

    if (!src || !isRemoteHttpUrl(src) || resolvedSrc || failed || directFallback) {
      clearPending()
      return
    }

    const desiredPriority: ImagePriority | null = zone.visible
      ? priority
      : zone.buffered
        ? 'low'
        : null

    if (!desiredPriority) {
      clearPending()
      return
    }

    const cached = getCachedImageUrl(src)
    if (cached) {
      clearPending()
      const id = window.requestAnimationFrame(() => {
        setResolvedSrc(cached)
        setLoaded(true)
      })
      return () => window.cancelAnimationFrame(id)
    }

    if (activeCtrlRef.current) {
      if (
        activePriorityRef.current === desiredPriority ||
        activePriorityRef.current === 'high' ||
        (activePriorityRef.current === 'normal' && desiredPriority === 'low')
      ) {
        return
      }
    }

    if (timerRef.current) {
      window.clearTimeout(timerRef.current)
      timerRef.current = 0
    }

    const startFetch = () => {
      timerRef.current = 0
      const prevCtrl = activeCtrlRef.current
      const ctrl = new AbortController()
      activeCtrlRef.current = ctrl
      activePriorityRef.current = desiredPriority

      loadPrioritizedImage(src, desiredPriority, ctrl.signal, effectiveThumbSize)
        .then((blobUrl) => {
          if (ctrl.signal.aborted) return
          if (activeCtrlRef.current === ctrl) {
            activeCtrlRef.current = null
            activePriorityRef.current = null
          }
          setResolvedSrc(blobUrl)
        })
        .catch((err: unknown) => {
          if (ctrl.signal.aborted) return
          if (err instanceof DOMException && err.name === 'AbortError') return
          if (activeCtrlRef.current === ctrl) {
            activeCtrlRef.current = null
            activePriorityRef.current = null
          }
          if (!window.electronAPI) {
            setDirectFallback(true)
            return
          }
          markImageFailed(src)
          setFailed(true)
          onImageError?.()
        })

      if (prevCtrl) {
        prevCtrl.abort()
      }
    }

    const delay =
      deferMs !== undefined
        ? deferMs
        : desiredPriority === 'high'
          ? 0
          : zone.visible
            ? 16
            : 80

    if (delay <= 0) {
      startFetch()
    } else {
      timerRef.current = window.setTimeout(startFetch, delay)
    }
  }, [src, resolvedSrc, failed, directFallback, zone, priority, deferMs, effectiveThumbSize, onImageError])

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current)
        timerRef.current = 0
      }
      if (activeCtrlRef.current) {
        activeCtrlRef.current.abort()
        activeCtrlRef.current = null
        activePriorityRef.current = null
      }
    }
  }, [])

  const displaySrc = directFallback ? src : resolvedSrc
  const showFallback = !src || failed

  return (
    <div
      ref={wrapperRef}
      onClick={onClick}
      className={`relative overflow-hidden bg-[var(--am-bg-surface)] ${wrapperClassName}`}
    >
      {!loaded && !showFallback && (
        <div className="absolute inset-0 am-shimmer pointer-events-none" />
      )}
      {showFallback && (
        <div className="absolute inset-0 flex items-center justify-center text-[var(--am-text-faint)]">
          <Disc3 className="w-5 h-5" />
        </div>
      )}
      {displaySrc && !failed && (
        <img
          src={displaySrc}
          loading={priority === 'high' ? 'eager' : 'lazy'}
          alt={alt}
          decoding={decoding}
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => {
            markImageFailed(src)
            setFailed(true)
            onImageError?.()
          }}
          className={`transition-opacity duration-200 ease-out ${
            loaded ? 'opacity-100' : 'opacity-0'
          } ${className}`}
          {...rest}
        />
      )}
    </div>
  )
}

export function SmoothImage(props: SmoothImageProps) {
  return <SmoothImageInner key={props.src ?? 'empty'} {...props} />
}
