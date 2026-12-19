import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  getMvSource,
  getSongArtists,
  getSongUrl,
  type AudioQualityLevel,
  type DownloadedFileInfo,
  type DownloadMetadata,
  type DownloadProgressPayload,
  type Song,
} from '../api/netease'
import { buildDownloadMetadata } from '../core/downloadMetadata'
import { showToastMessage } from '../store/toastStore'

export interface WebDownloadRecord {
  id: number
  fileName: string
  title: string
  kind: 'song' | 'mv'
  quality?: string
  timestamp: number
}

const WEB_DOWNLOAD_HISTORY_KEY = 'ctunes_web_downloads_v1'
const WEB_DOWNLOAD_HISTORY_MAX = 50

function readWebDownloadHistory(): WebDownloadRecord[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(WEB_DOWNLOAD_HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.slice(0, WEB_DOWNLOAD_HISTORY_MAX) : []
  } catch {
    return []
  }
}

function saveWebDownloadHistory(items: WebDownloadRecord[]): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(
      WEB_DOWNLOAD_HISTORY_KEY,
      JSON.stringify(items.slice(0, WEB_DOWNLOAD_HISTORY_MAX)),
    )
  } catch {
    // Ignore storage quota errors
  }
}

export function buildWebDownloadUrl(sourceUrl: string, fileName: string): string {
  const params = new URLSearchParams({ url: sourceUrl, name: fileName })
  return `/api/download?${params.toString()}`
}

function triggerBrowserDownload(sourceUrl: string, fileName: string): void {
  const href = buildWebDownloadUrl(sourceUrl, fileName)
  if (typeof document === 'undefined') {
    window.open(href, '_blank')
    return
  }
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.download = fileName
  anchor.rel = 'noopener'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
}

type DownloadSource = { url: string | null; fileName: string; metadata?: DownloadMetadata; qualityLabel?: string }
type Task = { requestId: string; stopResolving?: () => void }

// Keep a task alive from the first click, including the URL lookup. A late reply
// or progress event from a cancelled request cannot mutate a replacement task.
export function createDownloadManager(
  update: (id: number, payload?: DownloadProgressPayload) => void,
  setLibrary: (dir: string, files: DownloadedFileInfo[]) => void,
  onWebDownload?: (record: WebDownloadRecord) => void,
) {
  const active = new Map<number, Task>()
  let scanVersion = 0

  async function refresh() {
    if (!window.electronAPI) return
    const version = ++scanVersion
    try {
      const [dir, files] = await Promise.all([
        window.electronAPI.getDownloadDir(),
        window.electronAPI.listLocalMusic(),
      ])
      if (version === scanVersion) setLibrary(dir, files)
    } catch {
      if (version === scanVersion) showToastMessage('读取本地音乐失败，请检查目录权限')
    }
  }

  function progress(payload: DownloadProgressPayload) {
    if (active.get(payload.id)?.requestId !== payload.requestId) return
    update(payload.id, payload)
  }

  async function cancel(id: number) {
    const task = active.get(id)
    if (!task) return
    if (task.stopResolving) {
      active.delete(id)
      task.stopResolving()
      update(id)
      showToastMessage('已取消下载')
      return
    }
    try {
      // The asynchronous download command may still be entering the Rust task registry.
      const api = window.electronAPI
      if (await api?.cancelDownload(id, task.requestId)) return
      await new Promise((resolve) => window.setTimeout(resolve, 100))
      if (active.get(id) !== task || await api?.cancelDownload(id, task.requestId)) return
    } catch {
      // Leave the task visible so the user can try again.
    }
    if (active.get(id) === task) showToastMessage('取消下载未生效，请稍后重试')
  }

  async function run(id: number, title: string, fileName: string, resolve: () => Promise<DownloadSource>) {
    if (active.has(id)) return
    const requestId = crypto.randomUUID()
    const task: Task = { requestId }
    const cancelled = new Promise<null>((stop) => { task.stopResolving = () => stop(null) })
    active.set(id, task)
    const initial = { id, requestId, fileName, received: 0, total: 0, percent: 0 }
    update(id, { ...initial, status: 'downloading' })
    showToastMessage(`开始下载《${title}》，可在菜单「下载管理」查看`)
    try {
      const source = await Promise.race([resolve(), cancelled])
      if (active.get(id) !== task || !source) return
      if (!source.url) throw new Error(`《${title}》暂无可用下载源`)
      task.stopResolving = undefined
      if (!window.electronAPI?.downloadFile) {
        triggerBrowserDownload(source.url, source.fileName)
        onWebDownload?.({
          id,
          fileName: source.fileName,
          title,
          kind: id < 0 ? 'mv' : 'song',
          quality: source.qualityLabel,
          timestamp: Date.now(),
        })
        update(id)
        showToastMessage(`已开始浏览器下载：${source.fileName}`)
        return
      }
      const res = await window.electronAPI.downloadFile(
        id, source.url, source.fileName, requestId, source.metadata,
      )
      update(id)
      if (!res.ok) {
        showToastMessage('已取消下载')
        return
      }
      const savedName = res.filePath?.split(/[\\/]/).pop() || source.fileName
      showToastMessage(res.warning ? `已下载，${res.warning}` : `已下载完成：${savedName}`)
      void refresh()
    } catch (err) {
      if (active.get(id) !== task) return
      const error = err instanceof Error ? err.message : String(err || '下载失败')
      update(id, { ...initial, status: 'error', error })
      showToastMessage(error)
    } finally {
      if (active.get(id) === task) active.delete(id)
    }
  }

  function song(song: Song, quality: AudioQualityLevel) {
    const songId = song.neteaseId ?? song.id
    const name = `${song.name} - ${getSongArtists(song)}`
    return run(songId, song.name, name, async () => {
      const [{ url, type, br, sr, level }, metadata] = await Promise.all([
        getSongUrl(songId, quality),
        window.electronAPI ? buildDownloadMetadata(song) : undefined,
      ])
      const title = metadata ? `${metadata.title} - ${metadata.artist}` : name
      return {
        url,
        fileName: `${title}.${(type || 'mp3').toLowerCase()}`,
        metadata: metadata && { ...metadata, br: br || undefined, sr: sr || undefined, level },
        qualityLabel: level || quality,
      }
    })
  }

  function mv(mv: { mvId: number; title: string; artist: string; br: number; url?: string }) {
    const label = mv.artist ? `${mv.title} - ${mv.artist}` : mv.title
    const fileName = `${label} (${mv.br}P).mp4`
    return run(-Math.abs(mv.mvId), mv.title, fileName, async () => {
      if (mv.url) return { url: mv.url, fileName, qualityLabel: `${mv.br}P` }
      const source = await getMvSource(mv.mvId, mv.br)
      if (!source) return { url: null, fileName }
      return { url: source.url, fileName: `${label} (${source.br}P).mp4`, qualityLabel: `${source.br}P` }
    })
  }

  return { song, mv, progress, cancel, refresh }
}

export function useDownloads(downloadQuality: AudioQualityLevel) {
  const [downloads, setDownloads] = useState<Record<number, DownloadProgressPayload>>({})
  const [downloadDir, setDownloadDir] = useState('')
  const [localFiles, setLocalFiles] = useState<DownloadedFileInfo[]>([])
  const [webHistory, setWebHistory] = useState<WebDownloadRecord[]>(() => readWebDownloadHistory())
  const downloadedFiles = useMemo(() => localFiles.filter((file) => file.managedDownload), [localFiles])

  const appendWebHistory = useCallback((record: WebDownloadRecord) => {
    setWebHistory((prev) => {
      const next = [record, ...prev.filter((r) => !(r.id === record.id && r.fileName === record.fileName))]
        .slice(0, WEB_DOWNLOAD_HISTORY_MAX)
      saveWebDownloadHistory(next)
      return next
    })
  }, [])

  const clearWebHistory = useCallback(() => {
    setWebHistory([])
    saveWebDownloadHistory([])
  }, [])

  const [manager] = useState(() => createDownloadManager((id, payload) => {
    setDownloads((prev) => {
      const next = { ...prev }
      if (payload) next[id] = payload
      else delete next[id]
      return next
    })
  }, (dir, files) => {
    setDownloadDir(dir)
    setLocalFiles(files)
  }, appendWebHistory))
  const refreshDownloads = manager.refresh

  useEffect(() => window.electronAPI?.onDownloadProgress?.(manager.progress), [manager])

  const downloadSong = useCallback(
    (song: Song) => manager.song(song, downloadQuality),
    [manager, downloadQuality],
  )

  const downloadBatch = useCallback(
    async (songs: Song[]) => {
      if (songs.length === 0) return
      showToastMessage(`开始依次下载 ${songs.length} 首歌曲`)
      for (const s of songs) await downloadSong(s)
    },
    [downloadSong],
  )

  const chooseDownloadDir = useCallback(async () => {
    if (!window.electronAPI?.chooseDownloadDir) return
    const res = await window.electronAPI.chooseDownloadDir()
    if (res.ok) {
      await refreshDownloads()
      showToastMessage(`已更改下载目录为：${res.dir}`)
    }
  }, [refreshDownloads])

  const deleteDownloaded = useCallback(
    async (file: DownloadedFileInfo) => {
      if (!file.managedDownload || !window.electronAPI?.deleteDownload) return
      try {
        if (await window.electronAPI.deleteDownload(file.filePath)) {
          showToastMessage(`已移到回收站：${file.fileName}`)
          await refreshDownloads()
        }
      } catch (err) {
        showToastMessage(err instanceof Error ? err.message : String(err || '移动到回收站失败'))
        await refreshDownloads()
      }
    },
    [refreshDownloads],
  )

  return {
    downloads,
    downloadDir,
    localFiles,
    downloadedFiles,
    webHistory,
    clearWebHistory,
    refreshDownloads,
    downloadSong,
    downloadMv: manager.mv,
    cancelDownload: manager.cancel,
    downloadBatch,
    chooseDownloadDir,
    deleteDownloaded,
  }
}
