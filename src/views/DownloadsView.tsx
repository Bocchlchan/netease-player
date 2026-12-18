import { FolderOpen, Trash2, X } from 'lucide-react'
import {
  QUALITY_OPTIONS,
  type AudioQualityLevel,
  type DownloadedFileInfo,
  type DownloadProgressPayload,
} from '../api/netease'

interface DownloadsViewProps {
  downloadQuality: AudioQualityLevel
  downloads: Record<number, DownloadProgressPayload>
  downloadedFiles: DownloadedFileInfo[]
  onGoToSettings: () => void
  onPlayLocal: (
    filePath: string,
    title: string,
    artist: string,
    ext: string,
    size: number,
    album?: string,
  ) => void
  onDeleteFile: (file: DownloadedFileInfo) => void
}

export function DownloadsView({
  downloadQuality,
  downloads,
  downloadedFiles,
  onGoToSettings,
  onPlayLocal,
  onDeleteFile,
}: DownloadsViewProps) {
  const activeTasks = Object.values(downloads).filter((d) => d.status !== 'done')

  return (
    <div className="w-full space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
            下载管理
          </h1>
          <p className="text-xs text-[var(--am-text-muted)] mt-1.5 flex items-center gap-2">
            <span>
              当前下载音质：
              <strong className="text-[var(--am-text-secondary)]">
                {QUALITY_OPTIONS.find((q) => q.value === downloadQuality)?.label}
              </strong>
            </span>
            <button
              onClick={onGoToSettings}
              className="text-[var(--am-accent)] hover:opacity-80 cursor-pointer"
            >
              前往设置修改
            </button>
          </p>
        </div>

        {window.electronAPI?.openDownloadDir && (
          <button
            onClick={() => void window.electronAPI?.openDownloadDir()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" /> 打开下载目录
          </button>
        )}
      </div>

      {activeTasks.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-[17px] font-bold text-[var(--am-text-primary)]">正在下载</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {activeTasks.map((task) => {
              const receivedMb = (task.received / 1024 / 1024).toFixed(1)
              const totalMb = task.total > 0 ? (task.total / 1024 / 1024).toFixed(1) : '--'
              return (
                <div
                  key={task.id}
                  className="p-3.5 rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border)] space-y-2"
                >
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-[var(--am-text-primary)] font-medium truncate">
                      {task.fileName}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[var(--am-accent)] font-semibold tabular-nums">
                        {task.status === 'error' ? task.error || '失败' : `${task.percent}%`}
                      </span>
                      {task.status === 'downloading' && window.electronAPI?.cancelDownload && (
                        <button
                          type="button"
                          onClick={() => void window.electronAPI?.cancelDownload?.(task.id)}
                          title="取消下载"
                          className="w-5 h-5 rounded inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-rose-500 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[var(--am-slider-track)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--am-accent)] transition-all duration-150"
                      style={{ width: `${task.percent}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-[var(--am-text-muted)] tabular-nums">
                    {receivedMb} MB / {totalMb} MB
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-[17px] font-bold text-[var(--am-text-primary)]">
          已下载音乐 ({downloadedFiles.length})
        </h2>
        {downloadedFiles.length === 0 ? (
          <p className="text-sm text-[var(--am-text-faint)] py-14 text-center rounded-xl border border-dashed border-[var(--am-border)]">
            当前目录暂无已下载音乐，在任意歌曲行点击下载图标即可直接保存至此目录
          </p>
        ) : (
          <div className="divide-y divide-[var(--am-border-subtle)]">
            {downloadedFiles.map((file, idx) => {
              const baseName = file.fileName.replace(/\.[^.]+$/, '')
              const sepIdx = baseName.lastIndexOf(' - ')
              const title = file.title || (sepIdx > 0 ? baseName.slice(0, sepIdx) : baseName)
              const artist = file.artist || (sepIdx > 0 ? baseName.slice(sepIdx + 3) : '本地音乐')
              const sizeMb = (file.size / 1024 / 1024).toFixed(1)
              return (
                <div
                  key={file.filePath}
                  onClick={() =>
                    onPlayLocal(file.filePath, title, artist, file.ext, file.size, file.album)
                  }
                  className={`group flex items-center gap-3.5 px-3 py-2.5 rounded-lg cursor-pointer transition-all duration-200 active:scale-[0.995] ${
                    idx % 2 === 1
                      ? 'bg-[var(--am-bg-stripe)] hover:bg-[var(--am-bg-surface-hover)]'
                      : 'hover:bg-[var(--am-bg-surface-hover)]'
                  }`}
                >
                  <span className="w-6 text-xs text-[var(--am-text-faint)] text-right tabular-nums shrink-0">
                    {idx + 1}
                  </span>
                  <div className="w-9 h-9 rounded-md bg-[var(--am-bg-surface)] ring-1 ring-[var(--am-border)] flex items-center justify-center text-[10px] font-bold text-[var(--am-accent)] shrink-0">
                    {file.ext}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-medium text-[var(--am-text-primary)] truncate">
                      {title}
                    </div>
                    <div className="text-xs text-[var(--am-text-muted)] truncate mt-0.5">
                      {artist}
                    </div>
                  </div>
                  <span className="text-xs text-[var(--am-text-muted)] tabular-nums shrink-0">
                    {sizeMb} MB
                  </span>
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity duration-150"
                  >
                    <button
                      onClick={() => void window.electronAPI?.showItemInFolder(file.filePath)}
                      title="在文件夹中显示"
                      className="p-1.5 rounded-md text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => onDeleteFile(file)}
                      title="删除文件"
                      className="p-1.5 rounded-md text-[var(--am-text-muted)] hover:text-rose-500 hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
