const { BrowserWindow, ipcMain, Menu, nativeImage, Notification, screen, Tray } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { getDesktopLyricStyle, loadConfig, saveConfig } = require('./config.cjs')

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

function registerDesktopControls({ getMainWindow, showMainWindow, quit }) {
  let desktopLyricWindow = null
  let lyricStyle = getDesktopLyricStyle({})
  let desktopLyricBaseHeight = 124
  let desktopLyricProgrammaticResize = null
  let tray = null

  let lastPlaybackState = { title: 'cTunes', artist: '', isPlaying: false }
  let lastLyricPayload = { text: 'cTunes · 桌面歌词', translation: '', isPlaying: false }

  let thumbarIcons = null

  function updateThumbarButtons() {
    const mainWindow = getMainWindow()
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
    const mainWindow = getMainWindow()
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('desktop:player-command', cmd)
    }
  }

  function updateTrayMenu() {
    if (!tray) return
    const titleLine = lastPlaybackState.artist
      ? `${lastPlaybackState.title} - ${lastPlaybackState.artist}`
      : lastPlaybackState.title || 'cTunes'
    tray.setToolTip(titleLine.slice(0, 120))
    const lyricOpen = Boolean(desktopLyricWindow && !desktopLyricWindow.isDestroyed())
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
              label: lyricStyle.locked ? '解锁桌面歌词' : '锁定桌面歌词',
              click: () => setDesktopLyricLocked(!lyricStyle.locked),
            },
          ]
        : []),
      { label: '显示主窗口', click: () => showMainWindow() },
      { type: 'separator' },
      {
        label: '退出 cTunes',
        click: quit,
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

  function emitDesktopLyricData() {
    if (!desktopLyricWindow || desktopLyricWindow.isDestroyed()) return
    desktopLyricWindow.webContents.send('desktop:lyric-data', {
      ...lastLyricPayload,
      ...lyricStyle,
    })
  }

  function saveLyricStyle(patch) {
    const cfg = loadConfig()
    cfg.desktopLyricStyle = { ...cfg.desktopLyricStyle, ...patch }
    saveConfig(cfg)
    lyricStyle = getDesktopLyricStyle(cfg)
  }

  function setDesktopLyricLocked(locked) {
    saveLyricStyle({ locked: Boolean(locked) })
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
    const mainWindow = getMainWindow()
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
    lyricStyle = getDesktopLyricStyle(cfg)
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
    const devUrl = process.env.VITE_DEV_SERVER_URL
    if (devUrl) {
      desktopLyricWindow.loadURL(new URL('/electron/desktop-lyric.html', devUrl).href)
    } else {
      desktopLyricWindow.loadFile(path.join(__dirname, '../dist/electron/desktop-lyric.html'))
    }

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
      if (desktopLyricWindow && !desktopLyricWindow.isDestroyed()) {
        desktopLyricWindow.setIgnoreMouseEvents(lyricStyle.locked, { forward: true })
      }
      emitDesktopLyricData()
    })
    desktopLyricWindow.on('closed', () => {
      const mainWindow = getMainWindow()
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
    saveLyricStyle(style)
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

  ipcMain.handle('desktop:showNotification', (_event, payload) => {
    if (!Notification || !Notification.isSupported()) {
      return { shown: false, reason: 'unsupported' }
    }
    const mainWindow = getMainWindow()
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

  return { setupTray, updateThumbarButtons }
}

module.exports = { loadBundledIcon, registerDesktopControls }
