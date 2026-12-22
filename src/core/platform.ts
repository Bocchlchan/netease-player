export const isMac = typeof navigator !== 'undefined' && /Macintosh|Mac OS X/.test(navigator.userAgent)
export const isMacDesktop = isMac && typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
export const localAssetOrigin = 'ctunes-asset://localhost'
export const nativeAudioName = 'CoreAudio'
