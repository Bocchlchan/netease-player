const { app, ipcMain, session } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

function readUserData(fileName) {
  try {
    const file = path.join(app.getPath('userData'), fileName)
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf-8')) || {}
  } catch (error) {
    console.error('Failed to load', fileName, error)
  }
  return {}
}

function writeUserData(fileName, value) {
  try {
    const file = path.join(app.getPath('userData'), fileName)
    fs.writeFileSync(file, JSON.stringify(value, null, 2), 'utf-8')
  } catch (error) {
    console.error('Failed to save', fileName, error)
  }
}

const loadConfig = () => readUserData('netease_config.json')
const saveConfig = (config) => writeUserData('netease_config.json', config)
const loadCookies = () => readUserData('netease_cookies.json')
const saveCookies = (cookies) => writeUserData('netease_cookies.json', cookies)

function getVideoDecodeMode(config) {
  return config.videoDecodeMode === 'software' ? 'software' : 'hardware'
}

function getDesktopLyricStyle(cfg) {
  const style = cfg.desktopLyricStyle
  return {
    fontSize: style?.fontSize ?? 26,
    colorIndex: style?.colorIndex ?? 0,
    showTranslation: style?.showTranslation !== false,
    locked: Boolean(style?.locked),
  }
}

function getDesktopSettings() {
  const cfg = loadConfig()
  const loginSettings = app.getLoginItemSettings ? app.getLoginItemSettings() : { openAtLogin: false }
  return {
    closeToTray: cfg.closeToTray !== false,
    openAtLogin: Boolean(loginSettings.openAtLogin),
    proxyRules: typeof cfg.proxyRules === 'string' ? cfg.proxyRules : '',
    videoDecodeMode: getVideoDecodeMode(cfg),
    desktopLyricStyle: getDesktopLyricStyle(cfg),
  }
}

function applyProxyRules(proxyRules) {
  const rules = String(proxyRules || '').trim()
  if (!rules) {
    return session.defaultSession.setProxy({ mode: 'system' }).catch(() => {})
  }
  return session.defaultSession.setProxy({ proxyRules: rules }).catch(() => {})
}

function registerSettingsIpc(startupVideoDecodeMode) {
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
}

module.exports = {
  loadConfig, saveConfig, loadCookies, saveCookies, getVideoDecodeMode,
  getDesktopSettings, getDesktopLyricStyle, applyProxyRules, registerSettingsIpc,
}
