import { useEffect, useState } from 'react'
import { FolderOpen, FolderPlus, X } from 'lucide-react'
import { LocalFileList, type LocalFileListProps } from '../components/LocalFileList'

export function LocalMusicView({
  downloadDir,
  downloadedFiles,
  onChooseDownloadDir,
  onRefreshLocal,
  onPlayLocal,
  onPlayVideo,
}: Omit<LocalFileListProps, 'onDeleteFile'> & {
  downloadDir: string
  onChooseDownloadDir: () => void
  onRefreshLocal?: () => void
}) {
  const [scanDirs, setScanDirs] = useState<string[]>([])

  useEffect(() => {
    if (!window.electronAPI?.getLocalMusicDirs) return
    void window.electronAPI.getLocalMusicDirs().then(setScanDirs)
  }, [downloadDir])

  const handleAddDir = async () => {
    if (!window.electronAPI?.addLocalMusicDir) return
    const res = await window.electronAPI.addLocalMusicDir()
    if (res.ok) {
      setScanDirs(res.dirs)
      onRefreshLocal?.()
    }
  }

  const handleRemoveDir = async (dir: string) => {
    if (!window.electronAPI?.removeLocalMusicDir) return
    const dirs = await window.electronAPI.removeLocalMusicDir(dir)
    setScanDirs(dirs)
    onRefreshLocal?.()
  }

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
            本地音乐
          </h1>
          <p className="text-xs text-[var(--am-text-muted)] mt-1 font-mono truncate">
            {downloadDir || '未设置目录'}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {window.electronAPI?.addLocalMusicDir && (
            <button
              onClick={() => void handleAddDir()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-semibold text-[var(--am-text-primary)] am-press cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" /> 添加扫描目录
            </button>
          )}
          <button
            onClick={onChooseDownloadDir}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] am-press cursor-pointer"
          >
            更改默认目录
          </button>
          {window.electronAPI?.openDownloadDir && (
            <button
              onClick={() => void window.electronAPI?.openDownloadDir()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" /> 打开文件夹
            </button>
          )}
        </div>
      </div>

      {scanDirs.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          {scanDirs.map((dir) => {
            const isDefault = dir === downloadDir
            return (
              <span
                key={dir}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] text-[11px] text-[var(--am-text-secondary)] font-mono max-w-xs"
              >
                <span className="truncate">{dir}</span>
                {!isDefault && (
                  <button
                    type="button"
                    onClick={() => void handleRemoveDir(dir)}
                    title="移除扫描目录"
                    className="text-[var(--am-text-muted)] hover:text-rose-500 cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            )
          })}
        </div>
      )}

      {downloadedFiles.length === 0 ? (
        <p className="text-sm text-[var(--am-text-faint)] py-14 text-center rounded-xl border border-dashed border-[var(--am-border)]">
          当前目录暂无本地音频文件
        </p>
      ) : (
        <LocalFileList
          downloadedFiles={downloadedFiles}
          onPlayLocal={onPlayLocal}
          onPlayVideo={onPlayVideo}
          showAlbum
        />
      )}
    </div>
  )
}
