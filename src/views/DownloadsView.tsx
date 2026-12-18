import { FolderOpen, X } from 'lucide-react'
import {
  QUALITY_OPTIONS,
  type AudioQualityLevel,
  type DownloadProgressPayload,
} from '../api/netease'
import { LocalFileList, type LocalFileListProps } from '../components/LocalFileList'

interface DownloadsViewProps extends LocalFileListProps {
  downloadQuality: AudioQualityLevel
  downloads: Record<number, DownloadProgressPayload>
  onGoToSettings: () => void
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
          <LocalFileList
            downloadedFiles={downloadedFiles}
            onPlayLocal={onPlayLocal}
            onDeleteFile={onDeleteFile}
          />
        )}
      </section>
    </div>
  )
}
