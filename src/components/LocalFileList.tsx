import { FolderOpen, Trash2 } from 'lucide-react'
import type { DownloadedFileInfo } from '../api/types'
import type { PlayerState } from '../store/player/types'

export interface LocalFileListProps {
  downloadedFiles: DownloadedFileInfo[]
  onPlayLocal: PlayerState['playLocalFile']
  onDeleteFile?: (file: DownloadedFileInfo) => void
}

export function LocalFileList({
  downloadedFiles,
  onPlayLocal,
  onDeleteFile,
  showAlbum = false,
}: LocalFileListProps & { showAlbum?: boolean }) {
  return (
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
                {artist}{showAlbum && file.album ? ` · ${file.album}` : ''}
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
              {onDeleteFile && file.managedDownload && (
                <button
                  onClick={() => onDeleteFile(file)}
                  title="将下载文件移到回收站"
                  className="p-1.5 rounded-md text-[var(--am-text-muted)] hover:text-rose-500 hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
