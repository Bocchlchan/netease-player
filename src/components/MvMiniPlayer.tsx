import { useEffect, useLayoutEffect, useRef } from 'react'
import { Maximize2, Pause, Play, X } from 'lucide-react'
import { resolveMvVolume, useMvStore } from '../store/mvStore'
import { usePlayerStore } from '../store/playerStore'

export function MvMiniPlayer({
  onReturnToMv,
}: {
  onReturnToMv: (mvId: number) => void
}) {
  const activeMvId = useMvStore((s) => s.activeMvId)
  const videoUrl = useMvStore((s) => s.videoUrl)
  const title = useMvStore((s) => s.title)
  const artistName = useMvStore((s) => s.artistName)
  const isPlaying = useMvStore((s) => s.isPlaying)
  const miniVisible = useMvStore((s) => s.miniVisible)
  const updateMvTime = useMvStore((s) => s.updateMvTime)
  const setMvPlaying = useMvStore((s) => s.setMvPlaying)
  const clearMvSession = useMvStore((s) => s.clearMvSession)

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const initialSeekAppliedRef = useRef<string>('')
  const volumeReadyRef = useRef(false)

  useLayoutEffect(() => {
    volumeReadyRef.current = false
    if (!miniVisible || !activeMvId || !videoUrl) return
    const el = videoRef.current
    if (!el) return
    const { volume, muted } = resolveMvVolume(usePlayerStore.getState().volume)
    el.volume = volume
    el.muted = muted
    volumeReadyRef.current = true
  }, [miniVisible, activeMvId, videoUrl])

  useEffect(() => {
    if (!miniVisible || !videoUrl) {
      initialSeekAppliedRef.current = ''
      return
    }
    const el = videoRef.current
    if (!el) return
    if (isPlaying && el.paused) {
      void el.play().catch(() => {})
    } else if (!isPlaying && !el.paused) {
      el.pause()
    }
  }, [miniVisible, videoUrl, isPlaying])

  if (!miniVisible || !activeMvId || !videoUrl) return null

  const togglePlay = () => {
    const el = videoRef.current
    if (!el) return
    if (el.paused) {
      void el.play().catch(() => {})
      setMvPlaying(true)
    } else {
      el.pause()
      setMvPlaying(false)
    }
  }

  return (
    <div className="fixed right-6 bottom-6 z-40 w-[300px] aspect-video rounded-xl overflow-hidden bg-black border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] group select-none">
      <video
        ref={videoRef}
        key={`${activeMvId}-${videoUrl}`}
        src={videoUrl}
        autoPlay={isPlaying}
        playsInline
        preload="auto"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget
          const { volume, muted } = resolveMvVolume(usePlayerStore.getState().volume)
          el.volume = volume
          el.muted = muted
          volumeReadyRef.current = true
          const key = `${activeMvId}-${videoUrl}`
          if (initialSeekAppliedRef.current !== key) {
            initialSeekAppliedRef.current = key
            const saved = useMvStore.getState().currentTime
            if (saved > 0.5 && Number.isFinite(el.duration) && saved < el.duration) {
              el.currentTime = saved
            }
          }
          if (useMvStore.getState().isPlaying) {
            void el.play().catch(() => {})
          }
        }}
        onVolumeChange={(e) => {
          if (!volumeReadyRef.current) return
          useMvStore.getState().setMvVolume(e.currentTarget.volume, e.currentTarget.muted)
        }}
        onTimeUpdate={(e) => updateMvTime(e.currentTarget.currentTime)}
        onPlay={() => setMvPlaying(true)}
        onPause={() => setMvPlaying(false)}
        onEnded={() => setMvPlaying(false)}
        onClick={togglePlay}
        className="w-full h-full object-contain cursor-pointer"
      />

      <div className="pointer-events-none absolute inset-x-0 top-0 p-2 bg-gradient-to-b from-black/75 via-black/35 to-transparent flex items-start justify-between gap-2 opacity-0 group-hover:opacity-100 transition-opacity duration-150">
        <div className="min-w-0 flex-1">
          <div className="text-[11.5px] font-semibold text-white truncate">
            {title || 'MV 播放'}
          </div>
          {artistName && (
            <div className="text-[10px] text-white/70 truncate">{artistName}</div>
          )}
        </div>
        <div className="pointer-events-auto flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onReturnToMv(activeMvId)}
            title="回到 MV 页面"
            aria-label="回到 MV 页面"
            className="w-6 h-6 rounded-md bg-black/55 hover:bg-black/80 text-white/90 hover:text-white inline-flex items-center justify-center cursor-pointer transition"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={clearMvSession}
            title="关闭小窗"
            aria-label="关闭小窗"
            className="w-6 h-6 rounded-md bg-black/55 hover:bg-black/80 text-white/90 hover:text-white inline-flex items-center justify-center cursor-pointer transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={togglePlay}
        title={isPlaying ? '暂停' : '播放'}
        aria-label={isPlaying ? '暂停' : '播放'}
        className="absolute left-2.5 bottom-2.5 w-7 h-7 rounded-full bg-black/60 hover:bg-black/85 text-white inline-flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150 cursor-pointer"
      >
        {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
      </button>
    </div>
  )
}
