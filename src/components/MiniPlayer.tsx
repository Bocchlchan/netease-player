import { Heart, Maximize2, Pause, Play, SkipBack, SkipForward, X } from '../icons'
import { getSongArtists, getSongCover } from '../api/netease'
import { formatDisplaySongName } from '../core/lyricUncensor'
import { usePlayerStore } from '../store/playerStore'
import { MarqueeText } from './MarqueeText'
import { SmoothImage } from './SmoothImage'

export function MiniPlayer({
  isLiked,
  onToggleLike,
  onExit,
}: {
  isLiked: boolean
  onToggleLike?: () => void
  onExit: () => void
}) {
  const currentSong = usePlayerStore((s) => s.currentSong)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const currentTime = usePlayerStore((s) => s.currentTime)
  const duration = usePlayerStore((s) => s.duration)
  const autoUncensor = usePlayerStore((s) => s.autoUncensorLyricEnabled)
  const { togglePlay, prevSong, nextSong } = usePlayerStore.getState()
  const cover = currentSong ? getSongCover(currentSong, '120y120') : ''
  const title = currentSong ? formatDisplaySongName(currentSong.name, autoUncensor) : 'cTunes'
  const artist = currentSong ? getSongArtists(currentSong) : '未在播放'
  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0

  return (
    <div className="h-screen w-screen flex items-center gap-3 px-3.5 bg-[var(--am-bg-topbar)] text-[var(--am-text-primary)] app-drag relative overflow-hidden select-none border border-[var(--am-border-subtle)]">
      <div className="w-14 h-14 rounded-lg overflow-hidden bg-[var(--am-bg-surface)] ring-1 ring-[var(--am-border)] shrink-0">
        {cover ? (
          <SmoothImage src={cover} alt={title} wrapperClassName="w-full h-full" className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[10px] text-[var(--am-text-faint)]">cTunes</div>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <MarqueeText watchKey={title} className="text-[13px] font-semibold text-[var(--am-text-primary)]">
          {title}
        </MarqueeText>
        <div className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5">{artist}</div>
        <div className="flex items-center gap-1 mt-1.5 app-no-drag">
          <button
            type="button"
            onClick={() => void prevSong()}
            title="上一首"
            className="w-6 h-6 rounded-md inline-flex items-center justify-center text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5 fill-current" />
          </button>
          <button
            type="button"
            disabled={!currentSong}
            onClick={togglePlay}
            title={isPlaying ? '暂停' : '播放'}
            className="w-6 h-6 rounded-md inline-flex items-center justify-center text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] disabled:opacity-40 am-press cursor-pointer"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
          </button>
          <button
            type="button"
            onClick={() => void nextSong()}
            title="下一首"
            className="w-6 h-6 rounded-md inline-flex items-center justify-center text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5 fill-current" />
          </button>
          {onToggleLike && (
            <button
              type="button"
              onClick={onToggleLike}
              title={isLiked ? '取消喜欢' : '喜欢'}
              className={`w-6 h-6 rounded-md inline-flex items-center justify-center hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer ${
                isLiked ? 'text-[var(--am-accent)]' : 'text-[var(--am-text-muted)]'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col items-center gap-1 app-no-drag shrink-0">
        <button
          type="button"
          onClick={onExit}
          title="退出迷你模式"
          className="w-6 h-6 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer"
        >
          <Maximize2 className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={() => void window.electronAPI?.windowClose()}
          title="关闭"
          className="w-6 h-6 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-white hover:bg-[var(--am-accent)] am-press cursor-pointer"
        >
          <X className="w-3 h-3" />
        </button>
      </div>

      <div className="absolute left-0 right-0 bottom-0 h-[2px] bg-[var(--am-slider-track)] pointer-events-none">
        <div className="h-full bg-[var(--am-accent)] transition-all duration-150" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
