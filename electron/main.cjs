const { app, BrowserWindow, ipcMain, powerSaveBlocker, shell } = require('electron')
const path = require('node:path')
const {
  applyProxyRules, getDesktopSettings, getVideoDecodeMode, loadConfig, registerSettingsIpc,
} = require('./config.cjs')
const { loadBundledIcon, registerDesktopControls } = require('./desktop.cjs')
const { registerLibraryIpc } = require('./library.cjs')
const { registerFontIpc } = require('./fonts.cjs')
const { registerLyricsIpc } = require('./lyrics.cjs')
const { registerNeteaseIpc } = require('./netease.cjs')

const startupVideoDecodeMode = getVideoDecodeMode(loadConfig())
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
let isQuitting = false
let powerSaveBlockerId = null

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    showMainWindow()
  })
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

const { setupTray, updateThumbarButtons } = registerDesktopControls({
  getMainWindow: () => mainWindow,
  showMainWindow,
  quit: () => app.quit(),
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
  BrowserWindow.fromWebContents(event.sender)?.close()
})

ipcMain.handle('app:relaunch', () => {
  isQuitting = true
  app.relaunch()
  app.exit(0)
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

  registerSettingsIpc(startupVideoDecodeMode)
  registerFontIpc()
  registerLibraryIpc()
  registerLyricsIpc()
  registerNeteaseIpc()

  const cfg = getDesktopSettings()
  if (cfg.proxyRules) {
    await applyProxyRules(cfg.proxyRules)
  }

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
