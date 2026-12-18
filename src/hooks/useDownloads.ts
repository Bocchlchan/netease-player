import { useCallback, useEffect, useState } from 'react'
import {
  getMvUrl,
  getSongArtists,
  getSongUrl,
  type AudioQualityLevel,
  type DownloadedFileInfo,
  type DownloadProgressPayload,
  type Song,
} from '../api/netease'
import { showToastMessage } from '../store/toastStore'

export function useDownloads(downloadQuality: AudioQualityLevel) {
  const [downloads, setDownloads] = useState<Record<number, DownloadProgressPayload>>({})
  const [downloadDir, setDownloadDir] = useState('')
  const [downloadedFiles, setDownloadedFiles] = useState<DownloadedFileInfo[]>([])

  const refreshDownloads = useCallback(async () => {
    if (!window.electronAPI) return
    const [dir, files] = await Promise.all([
      window.electronAPI.getDownloadDir(),
      window.electronAPI.listDownloads(),
    ])
    setDownloadDir(dir)
    setDownloadedFiles(files)
  }, [])

  useEffect(() => {
    if (!window.electronAPI?.onDownloadProgress) return
    return window.electronAPI.onDownloadProgress((payload) => {
      setDownloads((prev) => ({ ...prev, [payload.id]: payload }))
      if (payload.status === 'done') void refreshDownloads()
    })
  }, [refreshDownloads])

  const downloadSong = useCallback(
    async (song: Song) => {
      try {
        setDownloads((prev) => ({
          ...prev,
          [song.id]: {
            id: song.id,
            fileName: `${song.name} - ${getSongArtists(song)}`,
            received: 0,
            total: 0,
            percent: 0,
            status: 'downloading',
          },
        }))
        showToastMessage(`开始下载《${song.name}》，可在菜单「下载管理」查看`)

        const { url, type } = await getSongUrl(song.id, downloadQuality)
        if (!url) {
          setDownloads((prev) => {
            const next = { ...prev }
            delete next[song.id]
            return next
          })
          showToastMessage(`《${song.name}》暂无可用下载源`)
          return
        }
        const ext = (type || 'mp3').toLowerCase()
        const fileName = `${song.name} - ${getSongArtists(song)}.${ext}`
        if (window.electronAPI) {
          const res = await window.electronAPI.downloadFile(song.id, url, fileName)
          if (res.ok) {
            showToastMessage(`已下载完成：${fileName}`)
          }
        } else {
          window.open(url, '_blank')
        }
      } catch (err) {
        setDownloads((prev) => ({
          ...prev,
          [song.id]: {
            ...(prev[song.id] ?? {
              id: song.id,
              fileName: song.name,
              received: 0,
              total: 0,
              percent: 0,
            }),
            status: 'error',
          },
        }))
        showToastMessage(err instanceof Error ? err.message : '下载失败')
      }
    },
    [downloadQuality],
  )

  const downloadMv = useCallback(
    async (mv: { mvId: number; title: string; artist: string; br: number; url?: string }) => {
      // Negative task ID prevents colliding with positive NetEase song IDs.
      const taskId = -Math.abs(mv.mvId)
      const label = mv.artist ? `${mv.title} - ${mv.artist}` : mv.title
      const fileName = `${label} (${mv.br}P).mp4`
      try {
        setDownloads((prev) => ({
          ...prev,
          [taskId]: {
            id: taskId,
            fileName,
            received: 0,
            total: 0,
            percent: 0,
            status: 'downloading',
          },
        }))
        showToastMessage(`开始下载 MV《${mv.title}》，可在菜单「下载管理」查看`)

        const targetUrl = mv.url || (await getMvUrl(mv.mvId, mv.br).catch(() => ''))
        if (!targetUrl) {
          setDownloads((prev) => {
            const next = { ...prev }
            delete next[taskId]
            return next
          })
          showToastMessage(`《${mv.title}》暂无可用下载源`)
          return
        }
        if (window.electronAPI) {
          const res = await window.electronAPI.downloadFile(taskId, targetUrl, fileName)
          if (res.ok) {
            showToastMessage(`已下载完成：${fileName}`)
          }
        } else {
          window.open(targetUrl, '_blank')
        }
      } catch (err) {
        setDownloads((prev) => ({
          ...prev,
          [taskId]: {
            ...(prev[taskId] ?? {
              id: taskId,
              fileName,
              received: 0,
              total: 0,
              percent: 0,
            }),
            status: 'error',
          },
        }))
        showToastMessage(err instanceof Error ? err.message : '下载失败')
      }
    },
    [],
  )

  const downloadBatch = useCallback(
    async (songs: Song[]) => {
      if (songs.length === 0) return
      showToastMessage(`开始依次下载 ${songs.length} 首歌曲`)
      for (const s of songs) {
        await downloadSong(s)
      }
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
      if (!window.electronAPI?.deleteDownload) return
      if (await window.electronAPI.deleteDownload(file.filePath)) {
        await refreshDownloads()
        showToastMessage(`已删除：${file.fileName}`)
      }
    },
    [refreshDownloads],
  )

  return {
    downloads,
    downloadDir,
    downloadedFiles,
    refreshDownloads,
    downloadSong,
    downloadMv,
    downloadBatch,
    chooseDownloadDir,
    deleteDownloaded,
  }
}
