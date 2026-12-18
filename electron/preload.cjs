const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  neteasePost: (apiPath, body, customCookies) =>
    ipcRenderer.invoke('netease:post', apiPath, body, customCookies),
  neteaseEapiPost: (host, apiPath, payload, headerOverride) =>
    ipcRenderer.invoke('netease:eapiPost', host, apiPath, payload, headerOverride),
  getCheckToken: () => ipcRenderer.invoke('netease:getCheckToken'),
  getCsrfToken: () => ipcRenderer.invoke('netease:getCsrf'),
  clearCookies: () => ipcRenderer.invoke('netease:clearCookies'),
  downloadFile: (id, url, fileName) =>
    ipcRenderer.invoke('netease:download', { id, url, fileName }),
  cancelDownload: (id) => ipcRenderer.invoke('netease:cancelDownload', id),
  getDownloadDir: () => ipcRenderer.invoke('netease:getDownloadDir'),
  chooseDownloadDir: () => ipcRenderer.invoke('netease:chooseDownloadDir'),
  getLocalMusicDirs: () => ipcRenderer.invoke('netease:getLocalMusicDirs'),
  addLocalMusicDir: () => ipcRenderer.invoke('netease:addLocalMusicDir'),
  removeLocalMusicDir: (dir) => ipcRenderer.invoke('netease:removeLocalMusicDir', dir),
  listDownloads: () => ipcRenderer.invoke('netease:listDownloads'),
  showItemInFolder: (filePath) => ipcRenderer.invoke('netease:showItemInFolder', filePath),
  deleteDownload: (filePath) => ipcRenderer.invoke('netease:deleteDownload', filePath),
  openDownloadDir: () => ipcRenderer.invoke('netease:openDownloadDir'),
  onDownloadProgress: (cb) => {
    const handler = (_event, payload) => cb(payload)
    ipcRenderer.on('netease:download-progress', handler)
    return () => ipcRenderer.removeListener('netease:download-progress', handler)
  },
  windowMinimize: () => ipcRenderer.invoke('window:minimize'),
  windowToggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize'),
  windowIsMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  windowClose: () => ipcRenderer.invoke('window:close'),
  onWindowMaximizedChange: (cb) => {
    const handler = (_event, isMax) => cb(isMax)
    ipcRenderer.on('window:maximized-change', handler)
    return () => ipcRenderer.removeListener('window:maximized-change', handler)
  },
  setPowerSaveBlocker: (active) => ipcRenderer.invoke('app:set-power-save', active),
  getDesktopConfig: () => ipcRenderer.invoke('desktop:getConfig'),
  updateDesktopConfig: (patch) => ipcRenderer.invoke('desktop:updateConfig', patch),
  getGpuStatus: () => ipcRenderer.invoke('desktop:getGpuStatus'),
  relaunchApp: () => ipcRenderer.invoke('app:relaunch'),
  getCacheSize: () => ipcRenderer.invoke('desktop:getCacheSize'),
  clearCache: () => ipcRenderer.invoke('desktop:clearCache'),
  syncPlaybackState: (state) => ipcRenderer.send('desktop:syncPlaybackState', state),
  toggleDesktopLyric: (visible) => ipcRenderer.invoke('desktop:toggleLyric', visible),
  updateDesktopLyric: (payload) => ipcRenderer.send('desktop:updateLyric', payload),
  updateDesktopLyricStyle: (style) => ipcRenderer.send('desktop:updateLyricStyle', style),
  setDesktopLyricLocked: (locked) => ipcRenderer.invoke('desktop:setLyricLocked', locked),
  fitDesktopLyricHeight: (height) => ipcRenderer.send('desktop:fitLyricHeight', height),
  setDesktopLyricIgnoreMouse: (ignore) => ipcRenderer.send('desktop:setLyricIgnoreMouse', ignore),
  sendPlayerCommand: (cmd) => ipcRenderer.send('desktop:playerCommand', cmd),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  readLocalLrc: (audioPath) => ipcRenderer.invoke('lyric:readLocalLrc', audioPath),
  scrapeExternalLyric: (params) => ipcRenderer.invoke('lyric:scrapeExternal', params),
  translateLyricsBing: (params) => ipcRenderer.invoke('lyric:translateBing', params),
  showNotification: (payload) => ipcRenderer.invoke('desktop:showNotification', payload),
  onPlayerCommand: (cb) => {
    const handler = (_event, cmd) => cb(cmd)
    ipcRenderer.on('desktop:player-command', handler)
    return () => ipcRenderer.removeListener('desktop:player-command', handler)
  },
  onDesktopLyricStateChange: (cb) => {
    const handler = (_event, visible) => cb(visible)
    ipcRenderer.on('desktop:lyric-visible-change', handler)
    return () => ipcRenderer.removeListener('desktop:lyric-visible-change', handler)
  },
  onDesktopLyricData: (cb) => {
    const handler = (_event, payload) => cb(payload)
    ipcRenderer.on('desktop:lyric-data', handler)
    return () => ipcRenderer.removeListener('desktop:lyric-data', handler)
  },
})
