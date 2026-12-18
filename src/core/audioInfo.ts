import type { AudioStreamInfo } from '../api/types'

export function formatAudioInfo(info: AudioStreamInfo | null, includeSize = false): string {
  if (!info) return ''
  return [
    info.type,
    info.br > 0 ? `${Math.round(info.br / 1000)} kbps` : null,
    info.bitDepth ? `${info.bitDepth} bit` : null,
    info.sr > 0 ? `${info.sr / 1000} kHz` : null,
    includeSize && info.size > 0 ? `${(info.size / 1024 / 1024).toFixed(1)} MB` : null,
  ].filter(Boolean).join(' · ')
}
