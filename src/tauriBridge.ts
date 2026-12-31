import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import type {
  BingTranslationItem,
  DesktopConfig,
  DownloadedFileInfo,
  DownloadProgressPayload,
  DownloadUpdateResult,
  ExternalLyricCandidatePayload,
  GpuDecodeStatus,
  HifiOutputDevice,
  HifiSpectrumPayload,
  HifiStatus,
  HotkeyConfig,
  HotkeyStatus,
  InstallUpdateResult,
  LocalAudioMetaPayload,
  SavedAccountSummary,
  UpdateCheckResult,
  UpdateDownloadProgress,
} from './api/types'

type DesktopLyricData = {
  text: string
  translation: string
  isPlaying: boolean
} & DesktopConfig['desktopLyricStyle']

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export function toLocalCoverUrl(filePath: string, version = 0): string {
  return `http://ctunes-asset.localhost/cover?path=${encodeURIComponent(filePath)}&v=${version}`
}

export function openExternalUrl(url: string): void {
  if (!url) return
  if (window.electronAPI?.openExternal) {
    void window.electronAPI.openExternal(url)
  } else {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

export function toLocalAssetUrl(filePath: string): string {
  if (isTauriRuntime()) {
    return `http://ctunes-asset.localhost/local?path=${encodeURIComponent(filePath)}`
  }
  return `file:///${filePath.replace(/\\/g, '/')}`
}

function subscribe<T>(eventName: string, callback: (payload: T) => void): () => void {
  let unlisten: (() => void) | null = null
  let cancelled = false
  void listen<T>(eventName, (event) => {
    if (!cancelled) callback(event.payload)
  }).then((fn) => {
    if (cancelled) fn()
    else unlisten = fn
  })
  return () => {
    cancelled = true
    unlisten?.()
  }
}

function installDragRegionHandler() {
  document.addEventListener('mousedown', (event) => {
    if (event.button !== 0 || event.detail > 1) return
    const target = event.target instanceof Element ? event.target : null
    if (!target) return
    const inDragZone = target.closest('.app-drag, [data-tauri-drag-region]')
    if (!inDragZone) return
    if (target.closest('.app-no-drag, button, input, select, textarea, a, [role="button"], [role="slider"]')) {
      return
    }
    event.preventDefault()
    void getCurrentWindow().startDragging()
  })

  document.addEventListener('dblclick', (event) => {
    if (event.button !== 0) return
    const target = event.target instanceof Element ? event.target : null
    if (!target) return
    const inHeaderDrag = target.closest('.app-drag')
    if (!inHeaderDrag) return
    if (target.closest('.app-no-drag, button, input, select, textarea, a, [role="button"]')) {
      return
    }
    void invoke<boolean>('window_toggle_maximize')
  })
}

function initTauriBridge(): void {
  if (!isTauriRuntime() || window.electronAPI) return

  window.electronAPI = {
    prepareFonts: () =>
      invoke<Array<{ weight: string; url: string }> | null>('fonts_prepare'),
    neteasePost: (apiPath, body, customCookies) =>
      invoke('netease_post', { apiPath, body, customCookies: customCookies ?? null }),
    neteaseEapiPost: (host, apiPath, payload, headerOverride) =>
      invoke('netease_eapi_post', {
        host,
        apiPath,
        payload,
        headerOverride: headerOverride ?? null,
      }),
    neteaseXeapiPost: (apiPath, payload, useWatchman) =>
      invoke('netease_xeapi_post', {
        apiPath,
        payload,
        useWatchman: Boolean(useWatchman),
      }),
    refreshLoginToken: () => invoke<boolean>('netease_refresh_login_token'),
    importOfficialSession: () => invoke('netease_import_official_session'),
    uploadImageNos: ({ objectKey, nosToken, mime, dataBase64 }) =>
      invoke<boolean>('netease_upload_image_nos', { objectKey, nosToken, mime, dataBase64 }),
    encodeAudioFingerprint: (samples) => invoke<string>('audio_encode_fingerprint', { samples }),
    decodeSoundEffect: ({ url, expectedMd5, style }) =>
      invoke('netease_decode_sound_effect', {
        url,
        expectedMd5: expectedMd5 ?? null,
        style: style ?? null,
      }),
    unblockResolve: (song) => invoke('unblock_resolve', { song }),
    getCheckToken: () => invoke<string>('netease_get_check_token'),
    getCsrfToken: () => invoke<string>('netease_get_csrf'),
    exportCookie: () => invoke<string>('netease_export_cookie'),
    importCookie: (cookie, body) => invoke('netease_import_cookie', { cookie, body }),
    openWebLogin: () => invoke<boolean>('netease_open_web_login'),
    onWebLoginState: (cb) =>
      subscribe<{
        status: 'waiting' | 'verifying' | 'success' | 'cancelled' | 'error'
        message?: string
      }>('netease:web-login-state', cb),
    clearCookies: () => invoke<boolean>('netease_clear_cookies'),
    listSavedAccounts: () => invoke<SavedAccountSummary[]>('netease_list_saved_accounts'),
    saveCurrentAccount: ({ userId, nickname, avatarUrl }) =>
      invoke<SavedAccountSummary[]>('netease_save_current_account', {
        userId,
        nickname,
        avatarUrl,
      }),
    switchAccount: (userId) => invoke<boolean>('netease_switch_account', { userId }),
    removeSavedAccount: (userId) =>
      invoke<SavedAccountSummary[]>('netease_remove_saved_account', { userId }),
    downloadFile: (id, url, fileName, requestId, metadata) =>
      invoke<{ ok: boolean; filePath?: string; warning?: string }>('netease_download', {
        id,
        url,
        fileName,
        requestId,
        metadata,
      }),
    repairDownloadMetadata: (filePath, metadata) =>
      invoke<{ warning?: string }>('netease_repair_download_metadata', { filePath, metadata }),
    readLocalLyrics: (filePath) => invoke<string | null>('netease_read_local_lyrics', { filePath }),
    cancelDownload: (id, requestId) => invoke<boolean>('netease_cancel_download', { id, requestId }),
    getDownloadDir: () => invoke<string>('netease_get_download_dir'),
    chooseDownloadDir: () => invoke<{ ok: boolean; dir: string }>('netease_choose_download_dir'),
    getLocalMusicDirs: () => invoke<string[]>('netease_get_local_music_dirs'),
    addLocalMusicDir: () =>
      invoke<{ ok: boolean; dirs: string[] }>('netease_add_local_music_dir'),
    removeLocalMusicDir: (dir) =>
      invoke<string[]>('netease_remove_local_music_dir', { dirToRemove: dir }),
    listLocalMusic: () => invoke<DownloadedFileInfo[]>('netease_list_local_music'),
    showItemInFolder: (filePath) =>
      invoke<boolean>('netease_show_item_in_folder', { filePath }),
    deleteDownload: (filePath) => invoke<boolean>('netease_delete_download', { filePath }),
    openDownloadDir: () => invoke<boolean>('netease_open_download_dir'),
    saveImageFile: (dataUrl, suggestedName) =>
      invoke<{ ok: boolean; filePath?: string; error?: string }>('desktop_save_image', {
        dataUrl,
        suggestedName,
      }),
    saveTextFile: (content, suggestedName, ext) =>
      invoke<{ ok: boolean; filePath?: string; error?: string }>('desktop_save_text_file', {
        content,
        suggestedName,
        ext,
      }),
    inspectLocalFiles: (paths) =>
      invoke<LocalAudioMetaPayload[]>('netease_inspect_local_files', { paths }),
    pickCloudAudioFiles: () => invoke('netease_pick_cloud_audio_files'),
    uploadNosFile: (params) =>
      invoke<void>('netease_upload_nos_file', {
        filePath: params.filePath,
        bucket: params.bucket,
        objectKey: params.objectKey,
        token: params.token,
        md5Hex: params.md5Hex,
        contentType: params.contentType,
      }),
    checkForUpdate: () => invoke<UpdateCheckResult>('app_check_update'),
    downloadUpdate: (params) =>
      invoke<DownloadUpdateResult>('app_download_update', {
        url: params.url,
        fileName: params.fileName,
        expectedSha256: params.expectedSha256 ?? null,
        expectedSize: params.expectedSize ?? null,
      }),
    installUpdate: (path, silent = true) =>
      invoke<InstallUpdateResult>('app_install_update', {
        path,
        silent,
      }),
    onUpdateProgress: (cb) =>
      subscribe<UpdateDownloadProgress>('update:download-progress', cb),
    downloadAndOpenUpdate: (url, fileName) =>
      invoke<{ ok: boolean; error?: string }>('app_download_and_open_update', {
        url,
        fileName,
      }),
    onFilesDropped: (cb) => {
      let unlisten: (() => void) | null = null
      let cancelled = false
      void getCurrentWindow()
        .onDragDropEvent((event) => {
          if (cancelled) return
          const payload = event.payload
          if (payload.type === 'enter' || payload.type === 'drop') {
            cb({ type: payload.type, paths: payload.paths })
          } else {
            cb({ type: payload.type })
          }
        })
        .then((fn) => {
          if (cancelled) fn()
          else unlisten = fn
        })
        .catch(() => {})
      return () => {
        cancelled = true
        unlisten?.()
      }
    },
    onDownloadProgress: (cb) =>
      subscribe<DownloadProgressPayload>('netease:download-progress', cb),
    windowMinimize: () => invoke<void>('window_minimize'),
    windowToggleMaximize: () => invoke<boolean>('window_toggle_maximize'),
    windowIsMaximized: () => invoke<boolean>('window_is_maximized'),
    windowClose: () => invoke<void>('window_close'),
    onWindowMaximizedChange: (cb) => subscribe<boolean>('window:maximized-change', cb),
    getDisplayInfo: () =>
      invoke<{
        scaleFactor: number
        width: number
        height: number
        availWidth: number
        availHeight: number
      } | null>('window_get_display_info'),
    setWindowZoom: (factor) => invoke<number>('window_set_zoom', { factor }),
    setMiniMode: (enabled) => invoke<boolean>('window_set_mini_mode', { enabled }),
    onMiniModeChange: (cb) => subscribe<boolean>('window:mini-mode-change', cb),
    onDisplayChange: (cb) =>
      subscribe<{
        scaleFactor: number
        width: number
        height: number
        availWidth: number
        availHeight: number
      }>('window:display-change', cb),
    setPowerSaveBlocker: (active) => invoke<boolean>('app_set_power_save', { active }),
    getDesktopConfig: () => invoke<DesktopConfig>('desktop_get_config'),
    updateDesktopConfig: (patch) =>
      invoke<{ config: DesktopConfig }>('desktop_update_config', { patch }),
    getGpuStatus: () => invoke<GpuDecodeStatus>('desktop_get_gpu_status'),
    relaunchApp: () => invoke<void>('app_relaunch'),
    getCacheSize: () => invoke<number>('desktop_get_cache_size'),
    clearCache: () => invoke<{ ok: boolean; size: number }>('desktop_clear_cache'),
    syncPlaybackState: (playback) => {
      void invoke('desktop_sync_playback_state', { playback })
    },
    toggleDesktopLyric: (visible) =>
      invoke<boolean>('desktop_toggle_lyric', {
        visible: typeof visible === 'boolean' ? visible : null,
      }),
    updateDesktopLyric: (payload) => {
      void invoke('desktop_update_lyric', { payload })
    },
    updateDesktopLyricStyle: (style) => {
      void invoke('desktop_update_lyric_style', { style })
    },
    getDesktopLyricData: () => invoke<DesktopLyricData>('desktop_get_lyric_data'),
    fitDesktopLyricHeight: (height) => {
      void invoke('desktop_fit_lyric_height', { height })
    },
    setDesktopLyricIgnoreMouse: (ignore) => {
      void invoke('desktop_set_lyric_ignore_mouse', { ignore })
    },
    setDesktopLyricLocked: (locked) =>
      invoke<boolean>('desktop_set_lyric_locked', { locked }),
    sendPlayerCommand: (cmd) => {
      void invoke('desktop_player_command', { cmd })
    },
    openExternal: (url) => invoke<boolean>('app_open_external', { url }),
    readLocalLrc: (audioPath) =>
      invoke<{ ok: boolean; lrc: string; fileName?: string }>('lyric_read_local_lrc', {
        audioPath,
      }),
    scrapeExternalLyric: (params) =>
      invoke<{ ok: boolean; candidates: ExternalLyricCandidatePayload[] }>(
        'lyric_scrape_external',
        { params },
      ),
    translateLyricsBing: (params) =>
      invoke<{ ok: boolean; items: BingTranslationItem[] }>('lyric_translate_bing', { params }),
    onPlayerCommand: (cb) => subscribe<string>('desktop:player-command', cb),
    onDesktopLyricStateChange: (cb) => subscribe<boolean>('desktop:lyric-visible-change', cb),
    onDesktopLyricData: (cb) => subscribe<DesktopLyricData>('desktop:lyric-data', cb),
    hifiListOutputDevices: () => invoke<HifiOutputDevice[]>('hifi_list_output_devices'),
    hifiPlay: (request) => invoke<void>('hifi_play', { request }),
    hifiPreload: (request) => invoke<void>('hifi_preload', { request }),
    hifiClearPreload: () => invoke<void>('hifi_clear_preload'),
    hifiPause: () => invoke<void>('hifi_pause'),
    hifiResume: () => invoke<void>('hifi_resume'),
    hifiStop: () => invoke<void>('hifi_stop'),
    hifiSeek: (positionSec) => invoke<void>('hifi_seek', { positionSec }),
    hifiSetVolume: (volume) => invoke<void>('hifi_set_volume', { volume }),
    hifiSetEq: (enabled, bands, gain) => invoke<void>('hifi_set_eq', { enabled, bands, gain }),
    hifiSetBitPerfect: (bitPerfect) => invoke<void>('hifi_set_bit_perfect', { bitPerfect }),
    hifiSetLoudnessNormalize: (enabled) =>
      invoke<void>('hifi_set_loudness_normalize', { enabled }),
    hifiSetFx: (mode, reverb) =>
      invoke<void>('hifi_set_fx', { mode, reverb: typeof reverb === 'boolean' ? reverb : null }),
    getHotkeys: () => invoke<HotkeyStatus>('desktop_get_hotkeys'),
    setHotkeys: (config: HotkeyConfig) => invoke<HotkeyStatus>('desktop_set_hotkeys', { config }),
    onHifiState: (cb) => subscribe<HifiStatus>('hifi:state', cb),
    onHifiSpectrum: (cb) => subscribe<HifiSpectrumPayload>('hifi:spectrum', cb),
    onHifiEnded: (cb) => subscribe<{ trackId: string }>('hifi:ended', cb),
    onHifiGapless: (cb) => subscribe<{ trackId: string }>('hifi:gapless', cb),
    onHifiError: (cb) => subscribe<{ trackId: string; message: string }>('hifi:error', cb),
  }

  installDragRegionHandler()
}

initTauriBridge()
