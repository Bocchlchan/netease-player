import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FolderOpen, X } from 'lucide-react'
import type { DownloadedFileInfo } from '../api/types'
import { resolveMvVolume, useMvStore } from '../store/mvStore'
import { usePlayerStore } from '../store/playerStore'
import { toLocalAssetUrl } from '../tauriBridge'

export type LocalVideoTarget = Pick<DownloadedFileInfo, 'fileName' | 'filePath' | 'title' | 'artist'>

function parseVideoLabels(file: LocalVideoTarget) {
  const baseName = file.fileName.replace(/\.[^.]+$/, '')
  const sepIdx = baseName.lastIndexOf(' - ')
  const title = file.title || (sepIdx > 0 ? baseName.slice(0, sepIdx) : baseName)
  const artist = file.artist || (sepIdx > 0 ? baseName.slice(sepIdx + 3) : '本地视频')
  return { title, artist }
}

export function LocalVideoModal({
  file,
  onClose,
}: {
  file: LocalVideoTarget
  onClose: () => void
}) {
  return <LocalVideoDialog key={file.filePath} file={file} onClose={onClose} />
}

function LocalVideoDialog({
  file,
  onClose,
}: {
  file: LocalVideoTarget
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const volumeReadyRef = useRef(false)
  const [failed, setFailed] = useState(false)
  const { title, artist } = parseVideoLabels(file)
  const videoUrl = toLocalAssetUrl(file.filePath)

  useEffect(() => {
    const el = dialogRef.current!
    el.showModal()
    return () => el.close()
  }, [])

  useLayoutEffect(() => {
    volumeReadyRef.current = false
    const el = videoRef.current
    if (!el) return
    const { volume, muted } = resolveMvVolume(usePlayerStore.getState().volume)
    el.volume = volume
    el.muted = muted
    volumeReadyRef.current = true
  }, [videoUrl])

  return (
    <dialog
      ref={dialogRef}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="m-auto w-[min(92vw,60rem)] rounded-2xl border border-[var(--am-border)] bg-[var(--am-bg-modal)] text-[var(--am-text-primary)] shadow-[var(--am-shadow-popover)] backdrop:bg-black/70 backdrop:backdrop-blur-xs am-popover-enter overflow-hidden"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--am-border-subtle)]">
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold truncate">{title}</div>
          <div className="text-[11.5px] text-[var(--am-text-muted)] truncate">{artist}</div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {window.electronAPI?.showItemInFolder && (
            <button
              type="button"
              onClick={() => void window.electronAPI?.showItemInFolder(file.filePath)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-secondary)] am-press cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>在文件夹中显示</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="w-8 h-8 rounded-lg hover:bg-[var(--am-bg-surface-hover)] inline-flex items-center justify-center text-[var(--am-text-secondary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
      <div className="aspect-video w-full bg-black flex items-center justify-center">
        {failed ? (
          <div className="px-6 text-center space-y-2">
            <p className="text-sm text-white/80">无法播放该视频文件</p>
            <p className="text-xs text-white/50">
              可能是编码不受支持，可点击右上角「在文件夹中显示」用系统播放器打开
            </p>
          </div>
        ) : (
          <video
            ref={videoRef}
            src={videoUrl}
            controls
            controlsList="nodownload"
            autoPlay
            playsInline
            preload="metadata"
            onLoadedMetadata={(e) => {
              const el = e.currentTarget
              const { volume, muted } = resolveMvVolume(usePlayerStore.getState().volume)
              el.volume = volume
              el.muted = muted
              volumeReadyRef.current = true
            }}
            onVolumeChange={(e) => {
              if (!volumeReadyRef.current) return
              useMvStore.getState().setMvVolume(e.currentTarget.volume, e.currentTarget.muted)
            }}
            onError={() => setFailed(true)}
            className="w-full h-full object-contain"
          />
        )}
      </div>
    </dialog>
  )
}
