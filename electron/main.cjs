const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  net,
  Notification,
  powerSaveBlocker,
  screen,
  session,
  shell,
  Tray,
} = require('electron')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

function readStartupVideoDecodeMode() {
  try {
    const file = path.join(app.getPath('userData'), 'netease_config.json')
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'))
      if (parsed && parsed.videoDecodeMode === 'software') {
        return 'software'
      }
    }
  } catch {
  }
  return 'hardware'
}

const startupVideoDecodeMode = readStartupVideoDecodeMode()

app.commandLine.appendSwitch('enable-gpu-rasterization')
app.commandLine.appendSwitch('ignore-gpu-blocklist')
app.commandLine.appendSwitch('enable-webgl')
if (startupVideoDecodeMode === 'software') {
  app.commandLine.appendSwitch('disable-accelerated-video-decode')
  app.commandLine.appendSwitch('disable-features', 'D3D11VideoDecoder,MediaFoundationVideoDecoder')
} else {
  app.commandLine.appendSwitch('enable-accelerated-video-decode')
  app.commandLine.appendSwitch(
    'enable-features',
    'D3D11VideoDecoder,DirectCompositionUseNV12DecodeSwapChain',
  )
  if (process.platform === 'win32') {
    app.commandLine.appendSwitch('use-angle', 'd3d11')
  }
}
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-background-timer-throttling')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

let mainWindow = null
let desktopLyricWindow = null
let desktopLyricBaseHeight = 124
let desktopLyricProgrammaticResize = null
let tray = null
let isQuitting = false
let cookieJar = {}
let powerSaveBlockerId = null
let lastPlaybackState = { title: 'cTunes', artist: '', isPlaying: false }
let lastLyricPayload = { text: 'cTunes · 桌面歌词', translation: '', isPlaying: false }
const activeDownloadControllers = new Map()

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    showMainWindow()
  })
}

function getCookieFilePath() {
  return path.join(app.getPath('userData'), 'netease_cookies.json')
}

function loadCookies() {
  try {
    const file = getCookieFilePath()
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf-8'))
    }
  } catch (e) {
    console.error('Failed to load cookies:', e)
  }
  return {}
}

function saveCookies(jar) {
  try {
    fs.writeFileSync(getCookieFilePath(), JSON.stringify(jar, null, 2), 'utf-8')
  } catch (e) {
    console.error('Failed to save cookies:', e)
  }
}

function getConfigFilePath() {
  return path.join(app.getPath('userData'), 'netease_config.json')
}

function loadConfig() {
  try {
    const file = getConfigFilePath()
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf-8'))
    }
  } catch (e) {
    console.error('Failed to load config:', e)
  }
  return {}
}

function saveConfig(cfg) {
  try {
    fs.writeFileSync(getConfigFilePath(), JSON.stringify(cfg, null, 2), 'utf-8')
  } catch (e) {
    console.error('Failed to save config:', e)
  }
}

function getDesktopSettings() {
  const cfg = loadConfig()
  const loginSettings = app.getLoginItemSettings ? app.getLoginItemSettings() : { openAtLogin: false }
  return {
    closeToTray: cfg.closeToTray !== false,
    openAtLogin: Boolean(loginSettings.openAtLogin),
    proxyRules: typeof cfg.proxyRules === 'string' ? cfg.proxyRules : '',
    videoDecodeMode: cfg.videoDecodeMode === 'software' ? 'software' : 'hardware',
    desktopLyricStyle: {
      fontSize: cfg.desktopLyricStyle?.fontSize ?? 26,
      colorIndex: cfg.desktopLyricStyle?.colorIndex ?? 0,
      showTranslation: cfg.desktopLyricStyle?.showTranslation !== false,
      locked: Boolean(cfg.desktopLyricStyle?.locked),
    },
  }
}

function createBitmapIcon(size, painter) {
  const buf = Buffer.alloc(size * size * 4, 0)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const rgba = painter(x, y, size)
      if (!rgba) continue
      const idx = (y * size + x) * 4
      buf[idx] = rgba[0]
      buf[idx + 1] = rgba[1]
      buf[idx + 2] = rgba[2]
      buf[idx + 3] = rgba[3]
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size })
}

function loadBundledIcon(fileName) {
  try {
    const iconPath = path.join(__dirname, 'assets', fileName)
    if (fs.existsSync(iconPath)) {
      const img = nativeImage.createFromPath(iconPath)
      if (!img.isEmpty()) return img
    }
  } catch {
  }
  return null
}

function createTrayIcon() {
  return createBitmapIcon(32, (x, y, s) => {
    const cx = s / 2 - 0.5
    const cy = s / 2 - 0.5
    const dx = x - cx
    const dy = y - cy
    const dist = Math.hypot(dx, dy)
    if (dist > 14.5) return null
    const inStem = x >= 18 && x <= 20 && y >= 8 && y <= 21
    const inBeam = y >= 8 && y <= 11 && x >= 18 && x <= 24
    const inHead = Math.hypot(x - 14.5, y - 21) <= 4
    if (inStem || inBeam || inHead) {
      return [255, 255, 255, 255]
    }
    const alpha = dist > 13.5 ? Math.max(0, Math.round((14.5 - dist) * 255)) : 255
    return [60, 30, 214, alpha]
  })
}

function createThumbarIcon(kind) {
  return createBitmapIcon(16, (x, y) => {
    const fg = [245, 245, 248, 255]
    if (kind === 'play') {
      if (x >= 4 && x <= 12) {
        const half = ((12 - x) * 5.5) / 8
        if (Math.abs(y - 7.5) <= half) return fg
      }
      return null
    }
    if (kind === 'pause') {
      if (y >= 3 && y <= 12 && ((x >= 4 && x <= 6) || (x >= 9 && x <= 11))) return fg
      return null
    }
    if (kind === 'prev') {
      if (y >= 3 && y <= 12 && x >= 3 && x <= 4) return fg
      if (x >= 6 && x <= 13) {
        const half = ((x - 6) * 5) / 7
        if (Math.abs(y - 7.5) <= half) return fg
      }
      return null
    }
    if (kind === 'next') {
      if (y >= 3 && y <= 12 && x >= 11 && x <= 12) return fg
      if (x >= 2 && x <= 9) {
        const half = ((9 - x) * 5) / 7
        if (Math.abs(y - 7.5) <= half) return fg
      }
      return null
    }
    return null
  })
}

let thumbarIcons = null

function updateThumbarButtons() {
  if (process.platform !== 'win32' || !mainWindow || mainWindow.isDestroyed()) return
  if (!thumbarIcons) {
    thumbarIcons = {
      prev: createThumbarIcon('prev'),
      play: createThumbarIcon('play'),
      pause: createThumbarIcon('pause'),
      next: createThumbarIcon('next'),
    }
  }
  try {
    mainWindow.setThumbarButtons([
      {
        tooltip: '上一首',
        icon: thumbarIcons.prev,
        click: () => sendPlayerCommand('prev'),
      },
      {
        tooltip: lastPlaybackState.isPlaying ? '暂停' : '播放',
        icon: lastPlaybackState.isPlaying ? thumbarIcons.pause : thumbarIcons.play,
        click: () => sendPlayerCommand('toggle'),
      },
      {
        tooltip: '下一首',
        icon: thumbarIcons.next,
        click: () => sendPlayerCommand('next'),
      },
    ])
  } catch {
  }
}

function sendPlayerCommand(cmd) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('desktop:player-command', cmd)
  }
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function updateTrayMenu() {
  if (!tray) return
  const titleLine = lastPlaybackState.artist
    ? `${lastPlaybackState.title} - ${lastPlaybackState.artist}`
    : lastPlaybackState.title || 'cTunes'
  tray.setToolTip(titleLine.slice(0, 120))
  const lyricOpen = Boolean(desktopLyricWindow && !desktopLyricWindow.isDestroyed())
  const cfg = getDesktopSettings()
  const menu = Menu.buildFromTemplate([
    { label: titleLine.slice(0, 42), enabled: false },
    { type: 'separator' },
    {
      label: lastPlaybackState.isPlaying ? '暂停' : '播放',
      click: () => sendPlayerCommand('toggle'),
    },
    { label: '上一首', click: () => sendPlayerCommand('prev') },
    { label: '下一首', click: () => sendPlayerCommand('next') },
    { type: 'separator' },
    {
      label: '桌面歌词',
      type: 'checkbox',
      checked: lyricOpen,
      click: () => toggleDesktopLyric(!lyricOpen),
    },
    ...(lyricOpen
      ? [
          {
            label: cfg.desktopLyricStyle.locked ? '解锁桌面歌词' : '锁定桌面歌词',
            click: () => setDesktopLyricLocked(!cfg.desktopLyricStyle.locked),
          },
        ]
      : []),
    { label: '显示主窗口', click: () => showMainWindow() },
    { type: 'separator' },
    {
      label: '退出 cTunes',
      click: () => {
        isQuitting = true
        app.quit()
      },
    },
  ])
  tray.setContextMenu(menu)
}

function setupTray() {
  if (tray) return
  tray = new Tray(loadBundledIcon('tray.png') || createTrayIcon())
  tray.on('click', () => showMainWindow())
  tray.on('double-click', () => showMainWindow())
  updateTrayMenu()
}

function applyProxyRules(proxyRules) {
  const rules = String(proxyRules || '').trim()
  if (!rules) {
    return session.defaultSession.setProxy({ mode: 'system' }).catch(() => {})
  }
  return session.defaultSession.setProxy({ proxyRules: rules }).catch(() => {})
}

function emitDesktopLyricData() {
  if (!desktopLyricWindow || desktopLyricWindow.isDestroyed()) return
  const style = getDesktopSettings().desktopLyricStyle
  desktopLyricWindow.webContents.send('desktop:lyric-data', {
    ...lastLyricPayload,
    ...style,
  })
}

function setDesktopLyricLocked(locked) {
  const cfg = loadConfig()
  cfg.desktopLyricStyle = {
    ...(cfg.desktopLyricStyle || {}),
    locked: Boolean(locked),
  }
  saveConfig(cfg)
  if (desktopLyricWindow && !desktopLyricWindow.isDestroyed()) {
    desktopLyricWindow.setIgnoreMouseEvents(Boolean(locked), { forward: true })
    emitDesktopLyricData()
  }
  updateTrayMenu()
  return Boolean(locked)
}

function fitDesktopLyricHeight(neededHeight) {
  if (!desktopLyricWindow || desktopLyricWindow.isDestroyed()) return
  const numeric = Number(neededHeight)
  if (!Number.isFinite(numeric) || numeric <= 0) return
  const targetMin = Math.max(76, Math.min(300, Math.ceil(numeric)))
  const targetHeight = Math.max(desktopLyricBaseHeight, targetMin)
  const bounds = desktopLyricWindow.getBounds()
  const workArea = screen.getDisplayMatching(bounds).workArea
  const clampedHeight = Math.min(320, targetHeight, Math.max(76, workArea.height))
  const clampedMin = Math.min(targetMin, clampedHeight)

  if (Math.abs(bounds.height - clampedHeight) <= 1) {
    desktopLyricWindow.setMinimumSize(360, clampedMin)
    return
  }

  const centerY = bounds.y + bounds.height / 2
  const maxTop = workArea.y + workArea.height - clampedHeight
  const nextY = Math.max(workArea.y, Math.min(maxTop, Math.round(centerY - clampedHeight / 2)))

  desktopLyricProgrammaticResize = {
    height: clampedHeight,
    expiresAt: Date.now() + 400,
  }
  desktopLyricWindow.setMinimumSize(360, clampedMin)
  desktopLyricWindow.setBounds({
    x: bounds.x,
    y: nextY,
    width: bounds.width,
    height: clampedHeight,
  })
}

function toggleDesktopLyric(forceVisible) {
  const currentlyOpen = Boolean(desktopLyricWindow && !desktopLyricWindow.isDestroyed())
  const target = typeof forceVisible === 'boolean' ? forceVisible : !currentlyOpen

  if (!target) {
    if (desktopLyricWindow && !desktopLyricWindow.isDestroyed()) {
      desktopLyricWindow.close()
    }
    desktopLyricWindow = null
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('desktop:lyric-visible-change', false)
    }
    updateTrayMenu()
    return false
  }

  if (currentlyOpen) {
    desktopLyricWindow.showInactive()
    emitDesktopLyricData()
    return true
  }

  const cfg = loadConfig()
  const workArea = screen.getPrimaryDisplay().workArea
  const saved = cfg.desktopLyricBounds || {}
  const width = Math.max(380, Math.min(1200, saved.width || 720))
  const height = Math.max(80, Math.min(320, saved.height || 124))
  desktopLyricBaseHeight = height
  desktopLyricProgrammaticResize = null
  const x =
    typeof saved.x === 'number'
      ? saved.x
      : Math.round(workArea.x + (workArea.width - width) / 2)
  const y =
    typeof saved.y === 'number' ? saved.y : Math.round(workArea.y + workArea.height - height - 28)

  desktopLyricWindow = new BrowserWindow({
    width,
    height,
    x,
    y,
    minWidth: 360,
    minHeight: 76,
    maxHeight: 320,
    frame: false,
    transparent: true,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  })

  desktopLyricWindow.setAlwaysOnTop(true, 'screen-saver')
  desktopLyricWindow.loadFile(path.join(__dirname, 'desktop-lyric.html'))

  const saveMovedBounds = () => {
    if (!desktopLyricWindow || desktopLyricWindow.isDestroyed()) return
    const bounds = desktopLyricWindow.getBounds()
    const currentCfg = loadConfig()
    currentCfg.desktopLyricBounds = {
      ...bounds,
      height: desktopLyricBaseHeight,
    }
    saveConfig(currentCfg)
  }

  const saveResizedBounds = () => {
    if (!desktopLyricWindow || desktopLyricWindow.isDestroyed()) return
    const bounds = desktopLyricWindow.getBounds()
    const pending = desktopLyricProgrammaticResize
    if (
      pending &&
      Date.now() < pending.expiresAt &&
      Math.abs(bounds.height - pending.height) <= 2
    ) {
      return
    }
    desktopLyricProgrammaticResize = null
    desktopLyricBaseHeight = bounds.height
    const currentCfg = loadConfig()
    currentCfg.desktopLyricBounds = bounds
    saveConfig(currentCfg)
  }

  desktopLyricWindow.on('moved', saveMovedBounds)
  desktopLyricWindow.on('resized', saveResizedBounds)
  desktopLyricWindow.webContents.on('did-finish-load', () => {
    const style = getDesktopSettings().desktopLyricStyle
    if (desktopLyricWindow && !desktopLyricWindow.isDestroyed()) {
      desktopLyricWindow.setIgnoreMouseEvents(Boolean(style.locked), { forward: true })
    }
    emitDesktopLyricData()
  })
  desktopLyricWindow.on('closed', () => {
    desktopLyricWindow = null
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('desktop:lyric-visible-change', false)
    }
    updateTrayMenu()
  })

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('desktop:lyric-visible-change', true)
  }
  updateTrayMenu()
  return true
}

function readSyncSafeInt(buf, offset) {
  return (
    ((buf[offset] & 0x7f) << 21) |
    ((buf[offset + 1] & 0x7f) << 14) |
    ((buf[offset + 2] & 0x7f) << 7) |
    (buf[offset + 3] & 0x7f)
  )
}

function decodeId3Text(encoding, slice) {
  if (slice.length === 0) return ''
  let raw = ''
  if (encoding === 0) {
    raw = slice.toString('latin1')
  } else if (encoding === 1) {
    if (slice.length >= 2 && slice[0] === 0xfe && slice[1] === 0xff) {
      const swapped = Buffer.alloc(slice.length - 2)
      for (let i = 2; i + 1 < slice.length; i += 2) {
        swapped[i - 2] = slice[i + 1]
        swapped[i - 1] = slice[i]
      }
      raw = swapped.toString('utf16le')
    } else if (slice.length >= 2 && slice[0] === 0xff && slice[1] === 0xfe) {
      raw = slice.subarray(2).toString('utf16le')
    } else {
      raw = slice.toString('utf16le')
    }
  } else if (encoding === 2) {
    const swapped = Buffer.alloc(slice.length)
    for (let i = 0; i + 1 < slice.length; i += 2) {
      swapped[i] = slice[i + 1]
      swapped[i + 1] = slice[i]
    }
    raw = swapped.toString('utf16le')
  } else {
    raw = slice.toString('utf8')
  }
  return raw.replace(/\0+$/g, '').trim()
}

function parseAudioMetadata(filePath) {
  const result = { title: '', artist: '', album: '' }
  let fd = null
  try {
    fd = fs.openSync(filePath, 'r')
    const head = Buffer.alloc(65536)
    const bytesRead = fs.readSync(fd, head, 0, head.length, 0)
    if (bytesRead < 16) return result

    if (head.toString('ascii', 0, 3) === 'ID3') {
      const version = head[3]
      const tagSize = Math.min(bytesRead - 10, readSyncSafeInt(head, 6))
      let pos = 10
      while (pos + 10 <= 10 + tagSize) {
        const frameId = head.toString('ascii', pos, pos + 4)
        if (!/^[A-Z0-9]{4}$/.test(frameId)) break
        const frameSize =
          version === 4 ? readSyncSafeInt(head, pos + 4) : head.readUInt32BE(pos + 4)
        pos += 10
        if (frameSize <= 0 || pos + frameSize > bytesRead) break
        if (frameId === 'TIT2' || frameId === 'TPE1' || frameId === 'TALB') {
          const text = decodeId3Text(head[pos], head.subarray(pos + 1, pos + frameSize))
          if (frameId === 'TIT2' && text) result.title = text
          if (frameId === 'TPE1' && text) result.artist = text
          if (frameId === 'TALB' && text) result.album = text
        }
        pos += frameSize
      }
      return result
    }

    if (head.toString('ascii', 0, 4) === 'fLaC') {
      let pos = 4
      while (pos + 4 <= bytesRead) {
        const headerByte = head[pos]
        const isLast = (headerByte & 0x80) !== 0
        const blockType = headerByte & 0x7f
        const blockLen = (head[pos + 1] << 16) | (head[pos + 2] << 8) | head[pos + 3]
        pos += 4
        if (pos + blockLen > bytesRead) break
        if (blockType === 4) {
          let cursor = pos
          const vendorLen = head.readUInt32LE(cursor)
          cursor += 4 + vendorLen
          if (cursor + 4 <= pos + blockLen) {
            const count = head.readUInt32LE(cursor)
            cursor += 4
            for (let i = 0; i < count && cursor + 4 <= pos + blockLen; i++) {
              const len = head.readUInt32LE(cursor)
              cursor += 4
              if (cursor + len > pos + blockLen) break
              const entry = head.toString('utf8', cursor, cursor + len)
              cursor += len
              const eq = entry.indexOf('=')
              if (eq <= 0) continue
              const key = entry.slice(0, eq).toUpperCase()
              const val = entry.slice(eq + 1).trim()
              if (key === 'TITLE' && val && !result.title) result.title = val
              if (key === 'ARTIST' && val && !result.artist) result.artist = val
              if (key === 'ALBUM' && val && !result.album) result.album = val
            }
          }
          break
        }
        pos += blockLen
        if (isLast) break
      }
    }
  } catch {
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd)
      } catch {
      }
    }
  }
  return result
}

ipcMain.handle('netease:clearCookies', () => {
  cookieJar = {}
  saveCookies(cookieJar)
  return true
})

ipcMain.handle('netease:getCsrf', () => cookieJar.__csrf || '')

function getDefaultDownloadDir() {
  const cfg = loadConfig()
  const dir = cfg.downloadDir || path.join(app.getPath('downloads'), 'NetEaseMusic')
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  return dir
}

function getLocalMusicDirs() {
  const cfg = loadConfig()
  const downloadDir = getDefaultDownloadDir()
  const extra = Array.isArray(cfg.localMusicDirs)
    ? cfg.localMusicDirs.filter((d) => typeof d === 'string' && d.trim())
    : []
  return Array.from(new Set([downloadDir, ...extra]))
}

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

const PC_APP_VER_WEAPI = '2.10.11.201538'
const PC_APP_VER_EAPI = '3.1.44.205670'
const PC_OS_VER = 'Microsoft-Windows-10-Home-China-build-22621-64bit'
const PC_CLIENT_SIGN =
  'A0:29:42:EA:F5:F6@@@303030305F303030305F303030305F303030315F363437395F413741305F464132305F304430462@@@@@@916b3d6e-c58d-47f7-a316-8f753e2a075a31244077e6f6945327b380d9d975dbb7'
const PC_DEFAULT_DEVICE_ID = '85AB8BCFA09AAC6B2AB29B93E50D6106B4F62F1D00FF20E0DCB8'
const PC_DEFAULT_NMTID = '00O32WKpzDkizLXCkO0in9gTPrjP8MAAAGJ3_q0hg'
const PC_DEFAULT_WNMCID = 'ymuzcu.1691681952443.01.0'
const PC_WEAPI_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.2 Safari/605.1.15'
const WATCHMAN_KEY = [31, 125, -12, 60, 32, 48]
const WATCHMAN_SALT_1 = 'dAWsBhCqtOaNLLJ25hBzWbqWXwiK99Wd'
const WATCHMAN_SALT_2 = 'WoeTpXnDDPhiAvsJUUIY3RdAo2PKaVwi'
const WATCHMAN_DEVICE_ID = 'Eyj1ZVEWep5ERQEFFVMuN0xNxLvKykXT'

function toSigned8(n) {
  return ((n & 0xff) << 24) >> 24
}

function generateWatchmanToken() {
  const nowMs = Date.now()
  const hi = Math.floor(nowMs / 4294967296)
  const lo = nowMs % 4294967296
  const cArr = [
    toSigned8(hi >> 24),
    toSigned8(hi >> 16),
    toSigned8(hi >> 8),
    toSigned8(hi),
    toSigned8(lo >> 24),
    toSigned8(lo >> 16),
    toSigned8(lo >> 8),
    toSigned8(lo),
  ]
  const rnd = crypto.randomBytes(8)
  const dRnd = Array.from(rnd, (b) => toSigned8(b))
  const editE = new Array(16)
  for (let g = 0; g < 16; g++) {
    const f = g >> 1
    if (g % 2 === 0) {
      editE[g] = toSigned8(
        ((dRnd[f] & 16) >> 4) |
          ((dRnd[f] & 32) >> 3) |
          ((dRnd[f] & 64) >> 2) |
          ((dRnd[f] & 128) >> 1) |
          ((cArr[f] & 16) >> 3) |
          ((cArr[f] & 32) >> 2) |
          ((cArr[f] & 64) >> 1) |
          (cArr[f] & 128),
      )
    } else {
      editE[g] = toSigned8(
        (dRnd[f] & 1) |
          ((dRnd[f] & 2) << 1) |
          ((dRnd[f] & 4) << 2) |
          ((dRnd[f] & 8) << 3) |
          ((cArr[f] & 1) << 1) |
          ((cArr[f] & 2) << 2) |
          ((cArr[f] & 4) << 3) |
          ((cArr[f] & 8) << 4),
      )
    }
  }
  const editHex = Buffer.from(editE.map((v) => v & 0xff)).toString('hex')
  const cHashHex = crypto
    .createHash('md5')
    .update(editHex + WATCHMAN_SALT_1)
    .digest('hex')
  const otp = Buffer.from(cHashHex.slice(0, 16) + editHex, 'hex').toString('base64')
  const tHex = crypto
    .createHash('md5')
    .update('1' + WATCHMAN_DEVICE_ID + otp + WATCHMAN_SALT_2)
    .digest('hex')
  const mappedT = Buffer.from(tHex, 'hex').toString('base64')
  const jsonStr = JSON.stringify({ r: 1, d: WATCHMAN_DEVICE_ID, b: otp, t: mappedT })
  const out = Buffer.alloc(jsonStr.length)
  for (let q = 0; q < jsonStr.length; q++) {
    const ch = toSigned8(jsonStr.charCodeAt(q))
    const k = WATCHMAN_KEY[q % WATCHMAN_KEY.length]
    const x = toSigned8(ch ^ k)
    out[q] = toSigned8(-x) & 0xff
  }
  return out.toString('hex')
}

function buildPcCookies(customCookies) {
  const deviceId = cookieJar.deviceId || getOrCreateDeviceId() || PC_DEFAULT_DEVICE_ID
  const merged = {
    __remember_me: 'true',
    deviceId,
    osver: PC_OS_VER,
    appver: PC_APP_VER_WEAPI,
    channel: 'netease',
    ntes_kaola_ad: '1',
    NMTID: PC_DEFAULT_NMTID,
    WEVNSM: '1.0.0',
    WNMCID: PC_DEFAULT_WNMCID,
    os: 'pc',
    ...cookieJar,
    ...(customCookies || {}),
  }
  if (merged.MUSIC_U) {
    delete merged.MUSIC_A
  }
  return merged
}

ipcMain.handle('netease:post', async (_event, apiPath, body, customCookies) => {
  const usePcProfile = customCookies && customCookies.os === 'pc'
  const merged = usePcProfile
    ? buildPcCookies(customCookies)
    : {
        ...cookieJar,
        os: 'android',
        appver: '9.2.70',
        ...(customCookies || {}),
      }
  const cookieHeader = Object.entries(merged)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ')

  const reqHeaders = usePcProfile
    ? {
        Accept: '*/*',
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: 'https://music.163.com',
        Cookie: cookieHeader,
        'User-Agent': PC_WEAPI_UA,
      }
    : {
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: 'https://music.163.com',
        Origin: 'https://music.163.com',
        Cookie: cookieHeader,
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      }

  const res = await fetch(`https://music.163.com${apiPath}`, {
    method: 'POST',
    headers: reqHeaders,
    body,
  })

  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : []
  if (setCookies.length > 0) {
    for (const raw of setCookies) {
      const firstPart = raw.split(';')[0]
      const eqIdx = firstPart.indexOf('=')
      if (eqIdx > 0) {
        const name = firstPart.slice(0, eqIdx).trim()
        const val = firstPart.slice(eqIdx + 1).trim()
        if (val) {
          cookieJar[name] = val
        }
      }
    }
    saveCookies(cookieJar)
  }

  if (!res.ok) {
    throw new Error(`API 请求失败 (${apiPath}): ${res.status} ${res.statusText}`)
  }

  return res.json()
})

const ALLOWED_EAPI_HOSTS = new Set([
  'clientlog3.music.163.com',
  'interface3.music.163.com',
  'interface.music.163.com',
  'interfacepc.music.163.com',
  'music.163.com',
])

function getOrCreateDeviceId() {
  const cfg = loadConfig()
  if (cfg.deviceId && typeof cfg.deviceId === 'string') {
    return cfg.deviceId
  }
  const generated = crypto.randomBytes(26).toString('hex').toUpperCase()
  cfg.deviceId = generated
  saveConfig(cfg)
  return generated
}

function encryptEapiParams(apiPath, data) {
  const text = JSON.stringify(data)
  const message = `nobody${apiPath}use${text}md5forencrypt`
  const digest = crypto.createHash('md5').update(message).digest('hex')
  const raw = `${apiPath}-36cd479b6b5-${text}-36cd479b6b5-${digest}`
  const cipher = crypto.createCipheriv('aes-128-ecb', Buffer.from('e82ckenh8dichen8'), null)
  const encrypted = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()])
    .toString('hex')
    .toUpperCase()
  return new URLSearchParams({ params: encrypted }).toString()
}

ipcMain.handle('netease:eapiPost', async (_event, host, apiPath, payload, headerOverride) => {
  const targetHost = ALLOWED_EAPI_HOSTS.has(host) ? host : 'clientlog3.music.163.com'
  const signPath = String(apiPath || '').replace(/^\/eapi\//, '/api/')
  const reqPath = signPath.replace(/^\/api\//, '/eapi/')
  const deviceId = cookieJar.deviceId || getOrCreateDeviceId()
  const nowSec = String(Math.floor(Date.now() / 1000)).slice(0, 10)
  const randSuffix = String(Math.floor(Math.random() * 1000)).padStart(4, '0')
  const ov = headerOverride && typeof headerOverride === 'object' ? headerOverride : {}
  const osVal = typeof ov.os === 'string' ? ov.os : 'osx'
  const isPcEapi = osVal === 'pc'
  const appverVal =
    typeof ov.appver === 'string' ? ov.appver : isPcEapi ? PC_APP_VER_EAPI : '3.1.10.5100'
  const osverVal = typeof ov.osver === 'string' ? ov.osver : isPcEapi ? PC_OS_VER : '15.5'
  const antiCheatToken = ov.useWatchman
    ? generateWatchmanToken()
    : typeof ov.checkToken === 'string'
      ? ov.checkToken
      : ''

  let body
  let reqHeaders

  if (isPcEapi) {
    const pcReqId = String(10000000 + Math.floor(Math.random() * 90000000))
    const eapiHeader = {
      os: 'pc',
      appver: appverVal,
      deviceId,
      requestId: pcReqId,
      clientSign: PC_CLIENT_SIGN,
      osver: osverVal,
      'Nm-GCore-Status': '1',
      ...(antiCheatToken ? { 'X-antiCheatToken': antiCheatToken } : {}),
      ...(cookieJar.MUSIC_U ? { MUSIC_U: cookieJar.MUSIC_U } : {}),
      ...(cookieJar.__csrf ? { __csrf: cookieJar.__csrf } : {}),
    }
    const mergedCookies = buildPcCookies({
      os: 'pc',
      appver: appverVal,
      osver: osverVal,
      deviceId,
    })
    const cookieHeader = Object.entries(mergedCookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ')

    body = encryptEapiParams(signPath, {
      ...(payload || {}),
      ...(antiCheatToken ? { checkToken: antiCheatToken } : {}),
      e_r: false,
      https: 'true',
      header: eapiHeader,
    })

    reqHeaders = {
      Accept: '*/*',
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: 'orpheus://orpheus',
      'MConfig-Info': `{"IuRPVVmc3WWul9fT":{"version":401408,"appver":"${appverVal}"}}`,
      'MG-Product-Name': 'music',
      'Nm-GCore-Status': '1',
      Cookie: cookieHeader,
      'User-Agent': `Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36 Chrome/91.0.4472.164 NeteaseMusicDesktop/${appverVal}`,
      ...(antiCheatToken ? { 'X-antiCheatToken': antiCheatToken } : {}),
    }
  } else {
    const eapiHeader = {
      osver: osverVal,
      deviceId,
      os: osVal,
      appver: appverVal,
      versioncode: '140',
      mobilename: '',
      buildver: nowSec,
      resolution: '1920x1080',
      __csrf: cookieJar.__csrf || '',
      channel: 'netease',
      requestId: `${Date.now()}_${randSuffix}`,
      ...(cookieJar.MUSIC_U ? { MUSIC_U: cookieJar.MUSIC_U } : {}),
      ...(cookieJar.NMTID ? { NMTID: cookieJar.NMTID } : {}),
      ...(antiCheatToken ? { 'X-antiCheatToken': antiCheatToken } : {}),
    }

    const mergedCookies = {
      ...cookieJar,
      deviceId,
      os: osVal,
      appver: appverVal,
      osver: osverVal,
      channel: 'netease',
    }
    const cookieHeader = Object.entries(mergedCookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ')

    body = encryptEapiParams(signPath, {
      ...(payload || {}),
      header: JSON.stringify(eapiHeader),
    })

    const ua =
      osVal === 'android'
        ? `NeteaseMusic/${appverVal} (Android ${osverVal})`
        : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) NeteaseMusic/3.1.10.5100'

    reqHeaders = {
      'Content-Type': 'application/x-www-form-urlencoded',
      Referer: 'https://music.163.com',
      Cookie: cookieHeader,
      'User-Agent': ua,
      ...(antiCheatToken ? { 'X-antiCheatToken': antiCheatToken } : {}),
    }
  }

  const res = await fetch(`https://${targetHost}${reqPath}`, {
    method: 'POST',
    headers: reqHeaders,
    body,
  })

  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : []
  if (setCookies.length > 0) {
    let changed = false
    for (const raw of setCookies) {
      const firstPart = raw.split(';')[0]
      const eqIdx = firstPart.indexOf('=')
      if (eqIdx > 0) {
        const name = firstPart.slice(0, eqIdx).trim()
        const val = firstPart.slice(eqIdx + 1).trim()
        if (val && cookieJar[name] !== val) {
          cookieJar[name] = val
          changed = true
        }
      }
    }
    if (changed) saveCookies(cookieJar)
  }

  if (!res.ok) {
    throw new Error(`EAPI 请求失败 (${reqPath}): ${res.status} ${res.statusText}`)
  }
  return res.json()
})

ipcMain.handle('netease:getCheckToken', async () => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await fetch('https://ac.dun.163yun.com/v3/b?pn=YD00000558929251', {
      method: 'GET',
      signal: controller.signal,
    })
    if (!res.ok) return ''
    const text = await res.text()
    const m = text.match(/null\(\[(\d+),\d+,"([^"]+)"\]\)/)
    if (m && m[1] === '200' && m[2]) {
      return m[2]
    }
    return ''
  } catch {
    return ''
  } finally {
    clearTimeout(timer)
  }
})

ipcMain.handle('window:minimize', (event) => {
  BrowserWindow.fromWebContents(event.sender)?.minimize()
})

ipcMain.handle('window:toggleMaximize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win) return false
  if (win.isMaximized()) {
    win.unmaximize()
  } else {
    win.maximize()
  }
  return win.isMaximized()
})

ipcMain.handle('window:isMaximized', (event) => {
  return Boolean(BrowserWindow.fromWebContents(event.sender)?.isMaximized())
})

function setPowerSaveBlocker(active) {
  if (active) {
    if (powerSaveBlockerId === null || !powerSaveBlocker.isStarted(powerSaveBlockerId)) {
      powerSaveBlockerId = powerSaveBlocker.start('prevent-app-suspension')
    }
    return true
  }
  if (powerSaveBlockerId !== null) {
    if (powerSaveBlocker.isStarted(powerSaveBlockerId)) {
      powerSaveBlocker.stop(powerSaveBlockerId)
    }
    powerSaveBlockerId = null
  }
  return false
}

ipcMain.handle('app:set-power-save', (_event, active) => setPowerSaveBlocker(Boolean(active)))

ipcMain.handle('window:close', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win) return
  if (win === mainWindow && getDesktopSettings().closeToTray && !isQuitting) {
    win.hide()
    return
  }
  win.close()
})

ipcMain.handle('desktop:getConfig', () => getDesktopSettings())

ipcMain.handle('desktop:updateConfig', async (_event, patch) => {
  const cfg = loadConfig()
  if (typeof patch?.closeToTray === 'boolean') {
    cfg.closeToTray = patch.closeToTray
  }
  if (typeof patch?.proxyRules === 'string') {
    cfg.proxyRules = patch.proxyRules.trim()
    await applyProxyRules(cfg.proxyRules)
  }
  if (patch?.videoDecodeMode === 'hardware' || patch?.videoDecodeMode === 'software') {
    cfg.videoDecodeMode = patch.videoDecodeMode
  }
  if (typeof patch?.openAtLogin === 'boolean' && app.setLoginItemSettings) {
    try {
      app.setLoginItemSettings({ openAtLogin: patch.openAtLogin })
    } catch {
    }
  }
  saveConfig(cfg)
  return {
    config: getDesktopSettings(),
  }
})

ipcMain.handle('desktop:getGpuStatus', () => {
  const status = app.getGPUFeatureStatus ? app.getGPUFeatureStatus() : {}
  return {
    activeMode: startupVideoDecodeMode,
    videoDecode: String(status.video_decode || 'unknown'),
    gpuCompositing: String(status.gpu_compositing || 'unknown'),
    rasterization: String(status.rasterization || 'unknown'),
  }
})

ipcMain.handle('app:relaunch', () => {
  isQuitting = true
  app.relaunch()
  app.exit(0)
})

ipcMain.handle('desktop:getCacheSize', async () => {
  try {
    return await session.defaultSession.getCacheSize()
  } catch {
    return 0
  }
})

ipcMain.handle('desktop:clearCache', async () => {
  try {
    await session.defaultSession.clearCache()
    return { ok: true, size: await session.defaultSession.getCacheSize() }
  } catch {
    return { ok: false, size: 0 }
  }
})

ipcMain.on('desktop:syncPlaybackState', (_event, state) => {
  if (!state) return
  lastPlaybackState = {
    title: String(state.title || 'cTunes'),
    artist: String(state.artist || ''),
    isPlaying: Boolean(state.isPlaying),
  }
  updateTrayMenu()
  updateThumbarButtons()
})

ipcMain.handle('desktop:toggleLyric', (_event, visible) => toggleDesktopLyric(visible))

ipcMain.on('desktop:updateLyric', (_event, payload) => {
  if (!payload) return
  lastLyricPayload = {
    text: String(payload.text || ''),
    translation: String(payload.translation || ''),
    isPlaying: Boolean(payload.isPlaying),
  }
  emitDesktopLyricData()
})

ipcMain.on('desktop:updateLyricStyle', (_event, style) => {
  if (!style || typeof style !== 'object') return
  const cfg = loadConfig()
  cfg.desktopLyricStyle = {
    ...(cfg.desktopLyricStyle || {}),
    ...style,
  }
  saveConfig(cfg)
  updateTrayMenu()
})

ipcMain.handle('desktop:setLyricLocked', (_event, locked) => setDesktopLyricLocked(locked))

ipcMain.on('desktop:fitLyricHeight', (_event, height) => {
  fitDesktopLyricHeight(height)
})

ipcMain.on('desktop:setLyricIgnoreMouse', (_event, ignore) => {
  if (desktopLyricWindow && !desktopLyricWindow.isDestroyed()) {
    desktopLyricWindow.setIgnoreMouseEvents(Boolean(ignore), { forward: true })
  }
})

function openExternalUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''))
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      void shell.openExternal(parsed.toString())
      return true
    }
  } catch {
  }
  return false
}

ipcMain.handle('app:openExternal', (_event, url) => openExternalUrl(url))

function decodeLrcBuffer(buf) {
  if (!buf || buf.length === 0) return ''
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString('utf16le')
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.alloc(buf.length - 2)
    for (let i = 2; i + 1 < buf.length; i += 2) {
      swapped[i - 2] = buf[i + 1]
      swapped[i - 1] = buf[i]
    }
    return swapped.toString('utf16le')
  }
  const cleanBuf =
    buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? buf.subarray(3) : buf
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(cleanBuf)
  } catch {
    try {
      return new TextDecoder('gb18030').decode(cleanBuf)
    } catch {
      return cleanBuf.toString('utf8')
    }
  }
}

function readLocalLrcForAudio(audioPath) {
  if (!audioPath || typeof audioPath !== 'string') return { ok: false, lrc: '' }
  const resolvedAudio = path.resolve(audioPath)
  const resolvedDir = path.dirname(resolvedAudio)
  const allowed = getLocalMusicDirs().some((dir) => {
    const baseDir = path.resolve(dir)
    const rel = path.relative(baseDir, resolvedDir)
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
  })
  if (!allowed) return { ok: false, lrc: '' }

  const stem = path.basename(resolvedAudio, path.extname(resolvedAudio))
  let targetLrc = path.join(resolvedDir, `${stem}.lrc`)
  if (!fs.existsSync(targetLrc)) {
    try {
      const targetNameLower = `${stem}.lrc`.toLowerCase()
      const entries = fs.readdirSync(resolvedDir, { withFileTypes: true })
      const hit = entries.find((e) => e.isFile() && e.name.toLowerCase() === targetNameLower)
      if (!hit) return { ok: false, lrc: '' }
      targetLrc = path.join(resolvedDir, hit.name)
    } catch {
      return { ok: false, lrc: '' }
    }
  }

  try {
    const buf = fs.readFileSync(targetLrc)
    const lrc = decodeLrcBuffer(buf).trim()
    return lrc ? { ok: true, lrc, fileName: path.basename(targetLrc) } : { ok: false, lrc: '' }
  } catch {
    return { ok: false, lrc: '' }
  }
}

async function fetchJsonWithTimeout(url, timeoutMs = 4800, headers = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const doFetch = net && typeof net.fetch === 'function' ? net.fetch.bind(net) : fetch
  try {
    const res = await doFetch(url, {
      headers: {
        'User-Agent': 'cTunes/1.0.0',
        ...headers,
      },
      signal: controller.signal,
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function unescapeLrcEntities(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

async function scrapeKugouCandidates(title, artist, durationSec) {
  const keyword = [title, artist].filter(Boolean).join(' ').trim()
  if (!keyword) return []

  const searchUrl = `https://mobileservice.kugou.com/api/v3/search/song?format=json&keyword=${encodeURIComponent(keyword)}&page=1&pagesize=8&showtype=1`
  const searchData = await fetchJsonWithTimeout(searchUrl)
  const list = Array.isArray(searchData?.data?.info) ? searchData.data.info : []
  if (list.length === 0) return []

  const normArtist = String(artist || '').toLowerCase().replace(/\s+/g, '')
  const ranked = list
    .filter((item) => item && item.hash)
    .map((item) => {
      const dur = Number(item.duration || 0)
      const durPenalty = durationSec > 0 && dur > 0 ? Math.abs(dur - durationSec) : 0
      const singerNorm = String(item.singername || '').toLowerCase().replace(/\s+/g, '')
      const songNorm = String(item.songname || '').toLowerCase().replace(/\s+/g, '')
      const artistMatched =
        normArtist &&
        (singerNorm.includes(normArtist) ||
          normArtist.includes(singerNorm) ||
          songNorm.includes(normArtist))
      const rankCost = durPenalty - (artistMatched ? 1000 : 0)
      return { item, rankCost }
    })
    .sort((a, b) => a.rankCost - b.rankCost)
    .slice(0, 3)

  const results = []
  for (const { item } of ranked) {
    const durMs = Math.max(0, Math.round(Number(item.duration || 0) * 1000))
    const candUrl = `https://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=${encodeURIComponent(keyword)}&duration=${durMs}&hash=${encodeURIComponent(item.hash)}`
    const candData = await fetchJsonWithTimeout(candUrl)
    const cands = Array.isArray(candData?.candidates) ? candData.candidates.slice(0, 2) : []
    for (const cand of cands) {
      if (!cand?.id || !cand?.accesskey) continue
      const dlUrl = `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(cand.id)}&accesskey=${encodeURIComponent(cand.accesskey)}&fmt=lrc&charset=utf8`
      const dlData = await fetchJsonWithTimeout(dlUrl)
      if (!dlData?.content) continue
      const rawLrc = unescapeLrcEntities(Buffer.from(dlData.content, 'base64').toString('utf8'))
      if (!rawLrc.trim()) continue
      results.push({
        source: 'kugou',
        sourceLabel: '酷狗音乐',
        title: String(item.songname || cand.song || title),
        artist: String(item.singername || cand.singer || artist),
        durationSec: Number(item.duration || Math.round(Number(cand.duration || 0) / 1000) || 0),
        lrc: rawLrc,
      })
      break
    }
  }
  return results
}

async function scrapeLrclibCandidates(title, artist) {
  if (!title) return []
  const urls = []
  if (artist) {
    urls.push(
      `https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}`,
    )
  }
  const q = [title, artist].filter(Boolean).join(' ').trim()
  urls.push(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`)

  const seenIds = new Set()
  const results = []
  for (const url of urls) {
    const data = await fetchJsonWithTimeout(url)
    if (!Array.isArray(data) || data.length === 0) continue
    for (const item of data.slice(0, 8)) {
      if (!item || typeof item.syncedLyrics !== 'string' || !item.syncedLyrics.trim()) continue
      if (seenIds.has(item.id)) continue
      seenIds.add(item.id)
      results.push({
        source: 'lrclib',
        sourceLabel: 'LRCLIB',
        title: String(item.trackName || title),
        artist: String(item.artistName || ''),
        durationSec: Number(item.duration || 0),
        lrc: unescapeLrcEntities(item.syncedLyrics),
      })
    }
    if (results.length >= 3) break
  }
  return results
}

ipcMain.handle('lyric:readLocalLrc', (_event, audioPath) => readLocalLrcForAudio(audioPath))

ipcMain.handle('lyric:scrapeExternal', async (_event, params) => {
  const title = String(params?.title || '').trim()
  const artist = String(params?.artist || '').trim()
  const durationSec = Number(params?.durationSec || 0)
  const sources = params?.sources || {}
  if (!title) return { ok: true, candidates: [] }

  const tasks = []
  if (sources.kugou !== false) {
    tasks.push(scrapeKugouCandidates(title, artist, durationSec))
  }
  if (sources.lrclib !== false) {
    tasks.push(scrapeLrclibCandidates(title, artist))
  }
  const settled = await Promise.allSettled(tasks)
  const candidates = []
  for (const res of settled) {
    if (res.status === 'fulfilled' && Array.isArray(res.value)) {
      candidates.push(...res.value)
    }
  }
  return { ok: true, candidates }
})

async function translateChunkWithBing(texts, targetLang = 'zh-Hans') {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 7000)
  const doFetch = net && typeof net.fetch === 'function' ? net.fetch.bind(net) : fetch
  try {
    const res = await doFetch(
      `https://edge.microsoft.com/translate/translatetext?from=&to=${encodeURIComponent(targetLang)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
        },
        body: JSON.stringify(texts),
        signal: controller.signal,
      },
    )
    if (!res.ok) return null
    const data = await res.json()
    if (!Array.isArray(data) || data.length !== texts.length) return null
    return data.map((entry) => ({
      text: String(entry?.translations?.[0]?.text || ''),
      detectedLang: String(entry?.detectedLanguage?.language || ''),
    }))
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

ipcMain.handle('lyric:translateBing', async (_event, params) => {
  const rawTexts = Array.isArray(params?.texts)
    ? params.texts.map((t) => String(t ?? ''))
    : []
  const targetLang = String(params?.to || 'zh-Hans')
  if (rawTexts.length === 0) return { ok: true, items: [] }

  const chunks = []
  let cur = []
  let curChars = 0
  for (const line of rawTexts) {
    const clipped = line.slice(0, 400)
    if (cur.length >= 35 || (cur.length > 0 && curChars + clipped.length > 2400)) {
      chunks.push(cur)
      cur = []
      curChars = 0
    }
    cur.push(clipped)
    curChars += clipped.length
  }
  if (cur.length > 0) chunks.push(cur)

  const items = []
  for (const chunk of chunks) {
    const translated = await translateChunkWithBing(chunk, targetLang)
    if (!translated) {
      return { ok: false, items: [] }
    }
    items.push(...translated)
  }
  return { ok: true, items }
})

ipcMain.handle('desktop:showNotification', (_event, payload) => {
  if (!Notification || !Notification.isSupported()) {
    return { shown: false, reason: 'unsupported' }
  }
  const onlyWhenUnfocused = Boolean(payload?.onlyWhenUnfocused)
  if (
    onlyWhenUnfocused &&
    mainWindow &&
    !mainWindow.isDestroyed() &&
    mainWindow.isVisible() &&
    mainWindow.isFocused()
  ) {
    return { shown: false, reason: 'focused' }
  }
  try {
    const icon = loadBundledIcon('icon.png')
    const notice = new Notification({
      title: String(payload?.title || 'cTunes'),
      body: String(payload?.body || ''),
      ...(icon ? { icon } : {}),
      silent: true,
    })
    notice.on('click', () => showMainWindow())
    notice.show()
    return { shown: true }
  } catch {
    return { shown: false, reason: 'error' }
  }
})

ipcMain.on('desktop:playerCommand', (_event, cmd) => {
  sendPlayerCommand(cmd)
})

function createWindow() {
  const winIcon = loadBundledIcon('icon.png')
  mainWindow = new BrowserWindow({
    width: 1160,
    height: 780,
    minWidth: 1040,
    minHeight: 680,
    backgroundColor: '#161618',
    frame: false,
    autoHideMenuBar: true,
    title: 'cTunes',
    ...(winIcon ? { icon: winIcon } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  })

  mainWindow.on('maximize', () => mainWindow?.webContents.send('window:maximized-change', true))
  mainWindow.on('unmaximize', () => mainWindow?.webContents.send('window:maximized-change', false))

  mainWindow.on('close', (event) => {
    if (!isQuitting && getDesktopSettings().closeToTray) {
      event.preventDefault()
      mainWindow.hide()
    }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalUrl(url)
    return { action: 'deny' }
  })

  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) {
    mainWindow.loadURL(devUrl)
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }

  mainWindow.once('ready-to-show', () => {
    updateThumbarButtons()
  })
}

app.whenReady().then(async () => {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.bocchichan.neteaseplayer')
  }
  cookieJar = loadCookies()

  const cfg = getDesktopSettings()
  if (cfg.proxyRules) {
    await applyProxyRules(cfg.proxyRules)
  }

  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['*://*.music.126.net/*', '*://*.126.net/*'] },
    (details, callback) => {
      details.requestHeaders['Referer'] = 'https://music.163.com/'
      callback({ requestHeaders: details.requestHeaders })
    },
  )

  session.defaultSession.webRequest.onHeadersReceived(
    { urls: ['*://*.music.126.net/*', '*://*.126.net/*'] },
    (details, callback) => {
      const isImg =
        details.resourceType === 'image' ||
        /\.(?:jpg|jpeg|png|webp|gif|bmp)(?:[?#]|$)/i.test(details.url)
      if (details.resourceType === 'media' || isImg) {
        const headers = { ...details.responseHeaders }
        headers['Access-Control-Allow-Origin'] = ['*']
        if (isImg) {
          headers['Cache-Control'] = ['public, max-age=604800']
        }
        callback({ responseHeaders: headers })
        return
      }
      callback({ responseHeaders: details.responseHeaders })
    },
  )

  createWindow()
  setupTray()

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createWindow()
    } else {
      showMainWindow()
    }
  })
})

app.on('before-quit', () => {
  isQuitting = true
  setPowerSaveBlocker(false)
})

app.on('window-all-closed', () => {
  setPowerSaveBlocker(false)
  if (process.platform !== 'darwin') app.quit()
})
