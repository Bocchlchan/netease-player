import { useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Play } from '../icons'
import { normalizeImgUrl, type PlaylistSummary } from '../api/netease'
import { getDprCoverSize } from '../core/dpr'
import { SmoothImage } from './SmoothImage'

const VISIBLE_STEPS = 5
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'

interface PlaylistSpiralStackProps {
  playlists: PlaylistSummary[]
  onSelectPlaylist: (id: number) => void
  animationDelayMs?: number
}

function getSpiralCardStyle(
  depth: number,
  expanded: boolean,
  tiltX: number,
  tiltY: number,
): CSSProperties {
  if (depth < 0) {
    return {
      transform: `translate3d(${(-14 + tiltX * 6).toFixed(2)}%, ${(10 + tiltY * 4).toFixed(2)}%, 56px) rotateZ(-7deg) rotateY(10deg) scale(1.06)`,
      opacity: 0,
      zIndex: VISIBLE_STEPS + 2,
      filter: 'blur(4.5px) brightness(1.03) saturate(0.92)',
      boxShadow: '0 16px 32px rgba(0, 0, 0, 0.24)',
      pointerEvents: 'none',
    }
  }

  const isEntering = depth >= VISIBLE_STEPS
  const clamped = Math.min(depth, VISIBLE_STEPS)
  const stepDeg = expanded ? 27 : 22
  const rad = (clamped * stepDeg * Math.PI) / 180
  const radiusPct = expanded ? 42 : 34
  const risePct = expanded ? 12 : 10
  const depthStepPx = expanded ? 26 : 20
  const scaleStep = expanded ? 0.085 : 0.075
  const twistDeg = expanded ? 8.5 : 5.6
  const yawDeg = expanded ? 22 : 15

  const tx = Math.sin(rad) * radiusPct
  const ty = -clamped * risePct
  const tz = -clamped * depthStepPx
  const scale = Math.max(0.52, 1 - clamped * scaleStep)
  const rotX = (expanded ? 8 : 5.5) + clamped * 1.3
  const rotY = -Math.sin(rad) * yawDeg
  const rotZ = clamped * twistDeg

  // Subtle depth parallax: foreground drifts slightly with pointer, deep layers oppose it.
  const parallaxPx = (1.5 - clamped) * 3.4
  const px = tiltX * parallaxPx
  const py = tiltY * parallaxPx * 0.75

  const blurPx = clamped === 0 ? 0 : isEntering ? 3.4 : Math.min(2.6, clamped * 0.65)
  const brightness = clamped === 0 ? 1 : Math.max(0.76, 1 - clamped * 0.055)
  const saturate = clamped === 0 ? 1 : Math.max(0.8, 1 - clamped * 0.045)

  return {
    transform: `translate3d(calc(${tx.toFixed(2)}% + ${px.toFixed(1)}px), calc(${ty.toFixed(2)}% + ${py.toFixed(1)}px), ${tz.toFixed(1)}px) rotateX(${rotX.toFixed(1)}deg) rotateY(${rotY.toFixed(1)}deg) rotateZ(${rotZ.toFixed(1)}deg) scale(${scale.toFixed(3)})`,
    opacity: isEntering ? 0 : 1,
    zIndex: Math.max(0, VISIBLE_STEPS - clamped),
    filter: `blur(${blurPx.toFixed(2)}px) brightness(${brightness.toFixed(2)}) saturate(${saturate.toFixed(2)})`,
    boxShadow:
      clamped === 0
        ? '0 12px 26px rgba(0, 0, 0, 0.24)'
        : '0 5px 14px rgba(0, 0, 0, 0.16)',
    pointerEvents: isEntering ? 'none' : 'auto',
  }
}

export function PlaylistSpiralStack({
  playlists,
  onSelectPlaylist,
  animationDelayMs,
}: PlaylistSpiralStackProps) {
  const [activeIndex, setActiveIndex] = useState(0)
  const [hovered, setHovered] = useState(false)
  const [tilt, setTilt] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const stageRef = useRef<HTMLDivElement | null>(null)
  const rafRef = useRef<number>(0)
  const coverSize = getDprCoverSize(196)

  const ordered = useMemo(() => {
    const seen = new Set<number>()
    const unique = playlists.filter((pl) => {
      if (seen.has(pl.id)) return false
      seen.add(pl.id)
      return true
    })
    const withCover = unique.filter((pl) => Boolean(pl.picUrl ?? pl.coverImgUrl))
    return withCover.length > 0 ? withCover : unique
  }, [playlists])

  const count = ordered.length
  if (count === 0) return null

  const safeIndex = ((activeIndex % count) + count) % count
  const active = ordered[safeIndex]

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const el = stageRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const nx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1))
    const ny = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1))
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0
      setTilt({ x: nx, y: ny })
    })
  }

  const handlePointerLeave = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
    }
    setHovered(false)
    setTilt({ x: 0, y: 0 })
  }

  const stepBy = (delta: number) => {
    if (count <= 1) return
    setActiveIndex((prev) => ((prev + delta) % count + count) % count)
  }

  const added = new Set<number>()
  const stackItems: Array<{ playlist: PlaylistSummary; depth: number }> = []
  const pushSlot = (idx: number, depth: number) => {
    const wrapped = ((idx % count) + count) % count
    if (added.has(wrapped)) return
    added.add(wrapped)
    stackItems.push({ playlist: ordered[wrapped], depth })
  }

  if (count > VISIBLE_STEPS) pushSlot(safeIndex + VISIBLE_STEPS, VISIBLE_STEPS)
  for (let depth = Math.min(VISIBLE_STEPS, count) - 1; depth >= 0; depth--) {
    pushSlot(safeIndex + depth, depth)
  }
  if (count > VISIBLE_STEPS + 1) pushSlot(safeIndex - 1, -1)

  const cardSize = hovered ? '72%' : '78%'

  return (
    <div
      tabIndex={0}
      role="group"
      aria-label={`歌单堆叠：${active.name}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={handlePointerLeave}
      onPointerMove={handlePointerMove}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault()
          stepBy(1)
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault()
          stepBy(-1)
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelectPlaylist(active.id)
        }
      }}
      className={`group outline-none focus-visible:ring-1 focus-visible:ring-[var(--am-accent)] rounded-xl ${
        animationDelayMs !== undefined ? 'am-grid-item-enter' : ''
      }`}
      style={animationDelayMs !== undefined ? { animationDelay: `${animationDelayMs}ms` } : undefined}
    >
      <div
        ref={stageRef}
        className="relative aspect-square mb-2.5 select-none"
        style={{ perspective: '860px' }}
      >
        {stackItems.map(({ playlist, depth }) => {
          const isFront = depth === 0
          const cover = normalizeImgUrl(playlist.picUrl ?? playlist.coverImgUrl, coverSize)
          return (
            <button
              key={playlist.id}
              type="button"
              tabIndex={-1}
              aria-label={isFront ? `打开歌单 ${playlist.name}` : `切换到歌单 ${playlist.name}`}
              title={playlist.name}
              onClick={() => {
                if (isFront) onSelectPlaylist(playlist.id)
                else stepBy(depth)
              }}
              style={{
                left: 0,
                bottom: 0,
                width: cardSize,
                height: cardSize,
                transformOrigin: 'center center',
                willChange: 'transform, filter, opacity',
                transition: `width 460ms ${EASE}, height 460ms ${EASE}, transform 540ms ${EASE}, filter 480ms ${EASE}, opacity 400ms ${EASE}, box-shadow 420ms ${EASE}`,
                ...getSpiralCardStyle(depth, hovered, tilt.x, tilt.y),
              }}
              className={`absolute rounded-xl overflow-hidden bg-[var(--am-bg-surface)] ring-1 ${
                isFront ? 'ring-[var(--am-border)]' : 'ring-white/25'
              } cursor-pointer focus:outline-none`}
            >
              <SmoothImage
                src={cover}
                alt={playlist.name}
                thumbSize={196}
                wrapperClassName="w-full h-full"
                className="w-full h-full object-cover"
              />
              {isFront && (
                <div className="absolute bottom-2 right-2 w-7 h-7 rounded-full bg-black/60 flex items-center justify-center opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100 transition-all duration-200">
                  <Play className="w-3 h-3 text-white fill-current ml-0.5" />
                </div>
              )}
            </button>
          )
        })}

        {count > 1 && (
          <div className="absolute bottom-0 right-0 z-20 flex flex-col gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-200">
            <button
              type="button"
              aria-label="上一个歌单"
              title="上一个歌单"
              onClick={(e) => {
                e.stopPropagation()
                stepBy(-1)
              }}
              className="w-6 h-6 rounded-full bg-[var(--am-bg-popover)]/90 border border-[var(--am-border)] text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] flex items-center justify-center backdrop-blur-sm cursor-pointer shadow-sm"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="下一个歌单"
              title="下一个歌单"
              onClick={(e) => {
                e.stopPropagation()
                stepBy(1)
              }}
              className="w-6 h-6 rounded-full bg-[var(--am-bg-popover)]/90 border border-[var(--am-border)] text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] flex items-center justify-center backdrop-blur-sm cursor-pointer shadow-sm"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      <p
        onClick={() => onSelectPlaylist(active.id)}
        className="text-[13px] font-medium text-[var(--am-text-primary)] tracking-[-0.01em] truncate cursor-pointer hover:text-[var(--am-accent)] transition-colors"
      >
        {active.name}
      </p>
      <p className="text-[12px] text-[var(--am-text-muted)] truncate mt-0.5 tabular-nums">
        歌单 · {safeIndex + 1}/{count}
      </p>
    </div>
  )
}
