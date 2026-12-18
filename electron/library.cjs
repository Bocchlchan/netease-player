const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { loadConfig, saveConfig } = require('./config.cjs')
const { parseAudioMetadata } = require('./audioMetadata.cjs')

function getDefaultDownloadDir(cfg = loadConfig()) {
  const dir = cfg.downloadDir || path.join(app.getPath('downloads'), 'NetEaseMusic')
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  return dir
}

function getLocalMusicDirs() {
  const cfg = loadConfig()
  const downloadDir = getDefaultDownloadDir(cfg)
  const extra = Array.isArray(cfg.localMusicDirs)
    ? cfg.localMusicDirs.filter((d) => typeof d === 'string' && d.trim())
    : []
  return Array.from(new Set([downloadDir, ...extra]))
}

function registerLibraryIpc() {
  const activeDownloadControllers = new Map()

  ipcMain.handle('netease:getDownloadDir', () => getDefaultDownloadDir())

  ipcMain.handle('netease:chooseDownloadDir', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: '选择默认下载目录',
      defaultPath: getDefaultDownloadDir(),
      properties: ['openDirectory', 'createDirectory'],
    })
    if (canceled || !filePaths || filePaths.length === 0) {
      return { ok: false, dir: getDefaultDownloadDir() }
    }
    const chosen = filePaths[0]
    const cfg = loadConfig()
    cfg.downloadDir = chosen
    saveConfig(cfg)
    return { ok: true, dir: chosen }
  })

  ipcMain.handle('netease:getLocalMusicDirs', () => getLocalMusicDirs())

  ipcMain.handle('netease:addLocalMusicDir', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: '添加本地音乐目录',
      properties: ['openDirectory'],
    })
    if (canceled || !filePaths || filePaths.length === 0) {
      return { ok: false, dirs: getLocalMusicDirs() }
    }
    const chosen = filePaths[0]
    const cfg = loadConfig()
    const list = Array.isArray(cfg.localMusicDirs) ? cfg.localMusicDirs : []
    if (!list.includes(chosen)) {
      cfg.localMusicDirs = [...list, chosen]
      saveConfig(cfg)
    }
    return { ok: true, dirs: getLocalMusicDirs() }
  })

  ipcMain.handle('netease:removeLocalMusicDir', (_event, dirToRemove) => {
    const cfg = loadConfig()
    const list = Array.isArray(cfg.localMusicDirs) ? cfg.localMusicDirs : []
    cfg.localMusicDirs = list.filter((d) => d !== dirToRemove)
    saveConfig(cfg)
    return getLocalMusicDirs()
  })

  ipcMain.handle('netease:listDownloads', () => {
    const dirs = getLocalMusicDirs()
    const audioExts = new Set(['.mp3', '.flac', '.m4a', '.mp4', '.wav', '.aac', '.ogg'])
    const seen = new Set()
    const items = []
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue
      try {
        const entries = fs.readdirSync(dir, { withFileTypes: true })
        for (const e of entries) {
          if (!e.isFile()) continue
          const extLower = path.extname(e.name).toLowerCase()
          if (!audioExts.has(extLower)) continue
          const fullPath = path.join(dir, e.name)
          if (seen.has(fullPath)) continue
          seen.add(fullPath)
          const stat = fs.statSync(fullPath)
          const meta = parseAudioMetadata(fullPath)
          items.push({
            fileName: e.name,
            filePath: fullPath,
            ext: extLower.slice(1).toUpperCase(),
            size: stat.size,
            mtimeMs: stat.mtimeMs,
            title: meta.title || undefined,
            artist: meta.artist || undefined,
            album: meta.album || undefined,
          })
        }
      } catch {
      }
    }
    return items.sort((a, b) => b.mtimeMs - a.mtimeMs)
  })

  ipcMain.handle('netease:showItemInFolder', (_event, filePath) => {
    if (filePath && fs.existsSync(filePath)) {
      shell.showItemInFolder(filePath)
    }
    return true
  })

  ipcMain.handle('netease:deleteDownload', (_event, filePath) => {
    const allowedDirs = new Set(getLocalMusicDirs())
    if (filePath && allowedDirs.has(path.dirname(filePath)) && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath)
      return true
    }
    return false
  })

  ipcMain.handle('netease:openDownloadDir', async () => {
    await shell.openPath(getDefaultDownloadDir())
    return true
  })

  ipcMain.handle('desktop:saveImage', async (event, payload) => {
    const dataUrl = typeof payload?.dataUrl === 'string' ? payload.dataUrl : ''
    const match = dataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/)
    if (!match) {
      return { ok: false, error: '无效的图片数据' }
    }
    const rawName = String(payload?.suggestedName || 'lyric-poster.png').replace(/[\\/:*?"<>|]/g, '_')
    const suggestedName = rawName.toLowerCase().endsWith('.png') ? rawName : `${rawName}.png`
    const win = BrowserWindow.fromWebContents(event.sender)
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: '保存歌词卡片图片',
      defaultPath: path.join(app.getPath('pictures') || app.getPath('downloads'), suggestedName),
      filters: [{ name: 'PNG 图片', extensions: ['png'] }],
    })
    if (canceled || !filePath) {
      return { ok: false }
    }
    fs.writeFileSync(filePath, Buffer.from(match[1], 'base64'))
    return { ok: true, filePath }
  })

  ipcMain.handle('netease:cancelDownload', (_event, id) => {
    const ctrl = activeDownloadControllers.get(id)
    if (ctrl) {
      ctrl.abort()
      activeDownloadControllers.delete(id)
      return true
    }
    return false
  })

  ipcMain.handle('netease:download', async (event, { id, url, fileName }) => {
    const safeName = String(fileName || 'song.mp3').replace(/[\\/:*?"<>|]/g, '_')
    const dir = getDefaultDownloadDir()
    const filePath = path.join(dir, safeName)
    const controller = new AbortController()
    activeDownloadControllers.set(id, controller)

    try {
      const res = await fetch(url, { signal: controller.signal })
      if (!res.ok) {
        throw new Error(`下载失败: ${res.status} ${res.statusText}`)
      }

      const total = Number(res.headers.get('content-length') || 0)
      let received = 0

      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader()
        const chunks = []
        let lastEmit = 0

        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (value) {
            chunks.push(Buffer.from(value))
            received += value.length
            const now = Date.now()
            if (now - lastEmit > 80 || (total > 0 && received >= total)) {
              lastEmit = now
              const percent = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0
              event.sender.send('netease:download-progress', {
                id,
                fileName: safeName,
                received,
                total,
                percent,
                status: 'downloading',
                filePath,
              })
            }
          }
        }

        fs.writeFileSync(filePath, Buffer.concat(chunks))
      } else {
        const buf = Buffer.from(await res.arrayBuffer())
        received = buf.length
        fs.writeFileSync(filePath, buf)
      }

      event.sender.send('netease:download-progress', {
        id,
        fileName: safeName,
        received,
        total: total || received,
        percent: 100,
        status: 'done',
        filePath,
      })

      return { ok: true, filePath, dir }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        event.sender.send('netease:download-progress', {
          id,
          fileName: safeName,
          received: 0,
          total: 0,
          percent: 0,
          status: 'error',
          error: '已取消下载',
        })
        return { ok: false }
      }
      throw err
    } finally {
      activeDownloadControllers.delete(id)
    }
  })
}

module.exports = { getLocalMusicDirs, registerLibraryIpc }
