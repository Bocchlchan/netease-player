import type {
  BingTranslationItem,
  DesktopConfig,
  DownloadedFileInfo,
  DownloadMetadata,
  DownloadProgressPayload,
  DownloadUpdateResult,
  ExternalLyricCandidatePayload,
  GpuDecodeStatus,
  HifiOutputDevice,
  HifiSpectrumPayload,
  HifiStatus,
  InstallUpdateResult,
  LocalAudioMetaPayload,
  OutputEngineMode,
  SavedAccountSummary,
  UpdateCheckResult,
  UpdateDownloadProgress,
} from '../api/types'

interface DesktopLyricWordPayload {
  start: number
  duration: number
  text: string
}

interface DesktopLyricPayload {
  text: string
  translation: string
  isPlaying: boolean
  words?: DesktopLyricWordPayload[]
  playbackTime?: number
  playbackRate?: number
  lineKey?: string
  syncSeq?: number
}

declare global {
  interface Window {
    queryLocalFonts?: () => Promise<Array<{ family: string }>>
    electronAPI?: {
      prepareFonts?: () => Promise<Array<{ weight: string } & ({ url: string } | { bytes: Uint8Array })> | null>
      neteasePost: (
        path: string,
        body: string,
        customCookies?: Record<string, string>,
      ) => Promise<unknown>
      neteaseEapiPost?: (
        host: string,
        apiPath: string,
        payload: Record<string, unknown>,
        headerOverride?: {
          os?: string
          appver?: string
          osver?: string
          checkToken?: string
          useWatchman?: boolean
        },
      ) => Promise<unknown>
      neteaseXeapiPost?: (
        apiPath: string,
        payload: Record<string, unknown>,
        useWatchman?: boolean,
      ) => Promise<unknown>
      refreshLoginToken?: () => Promise<boolean>
      importOfficialSession?: () => Promise<{
        account: { code?: number; profile?: import('../api/types').UserProfile | null }
        sourcePath: string
        cookieCount: number
        hasRefreshToken: boolean
      }>
      uploadImageNos?: (params: {
        objectKey: string
        nosToken: string
        mime: string
        dataBase64: string
      }) => Promise<boolean>
      encodeAudioFingerprint?: (samples: number[]) => Promise<string>
      decodeSoundEffect?: (params: {
        url: string
        expectedMd5?: string
        style?: string
      }) => Promise<import('../api/types').DecodedSoundEffect>
      unblockResolve?: (song: {
        id: number
        name: string
        artists: string[]
        durationMs: number
        level: string
      }) => Promise<import('../api/types').UnblockResult | null>
      getCheckToken?: () => Promise<string>
      getCsrfToken: () => Promise<string>
      exportCookie?: () => Promise<string>
      importCookie?: (cookie: string, body: string) => Promise<unknown>
      openWebLogin?: () => Promise<boolean>
      onWebLoginState?: (
        cb: (payload: {
          status: 'waiting' | 'verifying' | 'success' | 'cancelled' | 'error'
          message?: string
        }) => void,
      ) => () => void
      clearCookies: () => Promise<boolean>
      listSavedAccounts?: () => Promise<SavedAccountSummary[]>
      saveCurrentAccount?: (params: {
        userId: number
        nickname: string
        avatarUrl: string
      }) => Promise<SavedAccountSummary[]>
      switchAccount?: (userId: number) => Promise<boolean>
      removeSavedAccount?: (userId: number) => Promise<SavedAccountSummary[]>
      downloadFile: (
        id: number,
        url: string,
        fileName: string,
        requestId: string,
        metadata?: DownloadMetadata,
      ) => Promise<{ ok: boolean; filePath?: string; dir?: string; warning?: string }>
      repairDownloadMetadata: (filePath: string, metadata: DownloadMetadata) => Promise<{ warning?: string }>
      readLocalLyrics?: (filePath: string) => Promise<string | null>
      cancelDownload: (id: number, requestId: string) => Promise<boolean>
      getDownloadDir: () => Promise<string>
      chooseDownloadDir: () => Promise<{ ok: boolean; dir: string }>
      getLocalMusicDirs?: () => Promise<string[]>
      addLocalMusicDir?: () => Promise<{ ok: boolean; dirs: string[] }>
      removeLocalMusicDir?: (dir: string) => Promise<string[]>
      listLocalMusic: () => Promise<DownloadedFileInfo[]>
      showItemInFolder: (filePath: string) => Promise<boolean>
      deleteDownload: (filePath: string) => Promise<boolean>
      openDownloadDir: () => Promise<boolean>
      saveImageFile?: (
        dataUrl: string,
        suggestedName: string,
      ) => Promise<{ ok: boolean; filePath?: string; error?: string }>
      saveTextFile?: (
        content: string,
        suggestedName: string,
        ext: string,
      ) => Promise<{ ok: boolean; filePath?: string; error?: string }>
      inspectLocalFiles?: (paths: string[]) => Promise<LocalAudioMetaPayload[]>
      pickCloudAudioFiles?: () => Promise<
        Array<{
          filePath: string
          fileName: string
          sanitizedName: string
          ext: string
          mimeType: string
          size: number
          md5: string
          title: string
          artist: string
          album: string
        }>
      >
      uploadNosFile?: (params: {
        filePath: string
        bucket: string
        objectKey: string
        token: string
        md5Hex: string
        contentType: string
      }) => Promise<void>
      checkForUpdate?: () => Promise<UpdateCheckResult>
      downloadUpdate?: (params: {
        url: string
        fileName: string
        expectedSha256?: string
        expectedSize?: number
      }) => Promise<DownloadUpdateResult>
      installUpdate?: (path: string, silent?: boolean) => Promise<InstallUpdateResult>
      onUpdateProgress?: (cb: (payload: UpdateDownloadProgress) => void) => () => void
      downloadAndOpenUpdate?: (url: string, fileName: string) => Promise<{ ok: boolean; error?: string }>
      onFilesDropped?: (cb: (event: { type: 'enter' | 'over' | 'drop' | 'leave'; paths?: string[] }) => void) => () => void
      onDownloadProgress: (cb: (payload: DownloadProgressPayload) => void) => () => void
      windowMinimize: () => Promise<void>
      windowToggleMaximize: () => Promise<boolean>
      windowIsMaximized: () => Promise<boolean>
      windowClose: () => Promise<void>
      onWindowMaximizedChange: (cb: (isMax: boolean) => void) => () => void
      getDisplayInfo?: () => Promise<{
        scaleFactor: number
        width: number
        height: number
        availWidth: number
        availHeight: number
      } | null>
      setWindowZoom?: (factor: number) => Promise<number>
      setMiniMode?: (enabled: boolean) => Promise<boolean>
      onMiniModeChange?: (cb: (enabled: boolean) => void) => () => void
      onDisplayChange?: (
        cb: (info: {
          scaleFactor: number
          width: number
          height: number
          availWidth: number
          availHeight: number
        }) => void,
      ) => () => void
      setPowerSaveBlocker?: (active: boolean) => Promise<boolean>
      getDesktopConfig?: () => Promise<DesktopConfig>
      updateDesktopConfig?: (
        patch: Partial<DesktopConfig>,
      ) => Promise<{ config: DesktopConfig }>
      getGpuStatus?: () => Promise<GpuDecodeStatus>
      relaunchApp?: () => Promise<void>
      getCacheSize?: () => Promise<number>
      clearCache?: () => Promise<{ ok: boolean; size: number }>
      syncPlaybackState?: (state: { title: string; artist: string; isPlaying: boolean }) => void
      toggleDesktopLyric?: (visible?: boolean) => Promise<boolean>
      updateDesktopLyric?: (payload: DesktopLyricPayload) => void
      updateDesktopLyricStyle?: (style: Partial<DesktopConfig['desktopLyricStyle']>) => void
      getDesktopLyricData?: () => Promise<DesktopLyricPayload & DesktopConfig['desktopLyricStyle']>
      fitDesktopLyricHeight?: (height: number) => void
      setDesktopLyricIgnoreMouse?: (ignore: boolean) => void
      onDesktopLyricData?: (
        cb: (payload: DesktopLyricPayload & DesktopConfig['desktopLyricStyle']) => void,
      ) => () => void
      setDesktopLyricLocked?: (locked: boolean) => Promise<boolean>
      sendPlayerCommand?: (cmd: string) => void
      openExternal?: (url: string) => Promise<boolean>
      readLocalLrc?: (
        audioPath: string,
      ) => Promise<{ ok: boolean; lrc: string; fileName?: string; format?: string }>
      scrapeExternalLyric?: (params: {
        title: string
        artist: string
        durationSec: number
        neteaseId?: number
        includePlain?: boolean
        sources: {
          amll?: boolean
          qq?: boolean
          kugou?: boolean
          kuwo?: boolean
          lrclib?: boolean
          youtube?: boolean
        }
      }) => Promise<{ ok: boolean; candidates: ExternalLyricCandidatePayload[] }>
      translateLyricsBing?: (params: {
        texts: string[]
        to?: string
      }) => Promise<{ ok: boolean; items: BingTranslationItem[] }>
      onPlayerCommand?: (cb: (cmd: string) => void) => () => void
      onDesktopLyricStateChange?: (cb: (visible: boolean) => void) => () => void
      hifiListOutputDevices?: () => Promise<HifiOutputDevice[]>
      hifiPlay?: (request: {
        source: string
        isLocal: boolean
        trackId: string
        mode: 'exclusive' | 'shared'
        deviceId: string
        bitPerfect: boolean
        volume: number
        startSec: number
        eqEnabled: boolean
        eqBands: import('../core/equalizer').EqBand[]
        eqGain: number
        loudnessNormalize: boolean
        fxMode?: 'off' | 'slowed_reverb' | 'nightcore'
        fxReverb?: boolean
      }) => Promise<void>
      hifiPreload?: (request: {
        forTrackId: string
        source: string
        isLocal: boolean
        trackId: string
      }) => Promise<void>
      hifiClearPreload?: () => Promise<void>
      hifiPause?: () => Promise<void>
      hifiResume?: () => Promise<void>
      hifiStop?: () => Promise<void>
      hifiSeek?: (positionSec: number) => Promise<void>
      hifiSetVolume?: (volume: number) => Promise<void>
      hifiSetEq?: (enabled: boolean, bands: import('../core/equalizer').EqBand[], gain: number) => Promise<void>
      hifiSetBitPerfect?: (bitPerfect: boolean) => Promise<void>
      hifiSetLoudnessNormalize?: (enabled: boolean) => Promise<void>
      hifiSetFx?: (mode: 'off' | 'slowed_reverb' | 'nightcore', reverb?: boolean) => Promise<void>
      getHotkeys?: () => Promise<import('../api/types').HotkeyStatus>
      setHotkeys?: (config: import('../api/types').HotkeyConfig) => Promise<import('../api/types').HotkeyStatus>
      onHifiState?: (cb: (status: HifiStatus) => void) => () => void
      onHifiSpectrum?: (cb: (payload: HifiSpectrumPayload) => void) => () => void
      onHifiEnded?: (cb: (payload: { trackId: string }) => void) => () => void
      onHifiGapless?: (cb: (payload: { trackId: string }) => void) => () => void
      onHifiError?: (cb: (payload: { trackId: string; message: string }) => void) => () => void
    }
  }
}
