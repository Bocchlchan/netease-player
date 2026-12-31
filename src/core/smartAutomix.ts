import type { SongAudioFeature } from '../api/types'

export type SmartMixStrategy = 'rhythm' | 'vocal' | 'silence' | 'crossfade' | 'none'

export interface SmartMixPlan {
  strategy: SmartMixStrategy
  triggerBeforeEndSec: number
  durationSec: number
  incomingStartSec: number
  beatSync: boolean
}

const UNSUPPORTED_GENRE_IDS = new Set([1044, 1022, 1221, 1243, 1026, 1138])
const UNSUPPORTED_GENRES = new Set(['宗教', '古典', '儿歌', '红色经典'])

const MODE_ALIASES: Record<string, string> = {
  'B:Major': 'B:Major',
  'bG:Major': 'F#:Major',
  'bD:Major': 'Db:Major',
  'bA:Major': 'Ab:Major',
  'bE:Major': 'Eb:Major',
  'bB:Major': 'Bb:Major',
  'F:Major': 'F:Major',
  'C:Major': 'C:Major',
  'G:Major': 'G:Major',
  'D:Major': 'D:Major',
  'A:Major': 'A:Major',
  'E:Major': 'E:Major',
  '#G:Minor': 'Ab:Minor',
  'bE:Minor': 'Eb:Minor',
  'bB:Minor': 'Bb:Minor',
  'F:Minor': 'F:Minor',
  'C:Minor': 'C:Minor',
  'G:Minor': 'G:Minor',
  'D:Minor': 'D:Minor',
  'A:Minor': 'A:Minor',
  'E:Minor': 'E:Minor',
  'B:Minor': 'B:Minor',
  '#F:Minor': 'F#:Minor',
  '#C:Minor': 'Db:Minor',
}

const CAMELOT_MAP: Record<string, [number, 'A' | 'B']> = {
  'B:Major': [1, 'B'],
  'F#:Major': [2, 'B'],
  'Db:Major': [3, 'B'],
  'Ab:Major': [4, 'B'],
  'Eb:Major': [5, 'B'],
  'Bb:Major': [6, 'B'],
  'F:Major': [7, 'B'],
  'C:Major': [8, 'B'],
  'G:Major': [9, 'B'],
  'D:Major': [10, 'B'],
  'A:Major': [11, 'B'],
  'E:Major': [12, 'B'],
  'Ab:Minor': [1, 'A'],
  'Eb:Minor': [2, 'A'],
  'Bb:Minor': [3, 'A'],
  'F:Minor': [4, 'A'],
  'C:Minor': [5, 'A'],
  'G:Minor': [6, 'A'],
  'D:Minor': [7, 'A'],
  'A:Minor': [8, 'A'],
  'E:Minor': [9, 'A'],
  'B:Minor': [10, 'A'],
  'F#:Minor': [11, 'A'],
  'Db:Minor': [12, 'A'],
}

export function areModesHarmonic(modeA?: string, modeB?: string): boolean {
  if (!modeA || !modeB) return false
  const a = CAMELOT_MAP[MODE_ALIASES[modeA] ?? modeA]
  const b = CAMELOT_MAP[MODE_ALIASES[modeB] ?? modeB]
  if (!a || !b) return false
  if (a[0] === b[0]) return true
  if (a[1] !== b[1]) return false
  const diff = Math.abs(a[0] - b[0])
  return diff === 1 || diff === 11
}

export function areBpmsCompatible(bpmA: number, bpmB: number, tolerance = 0.12): boolean {
  if (!Number.isFinite(bpmA) || !Number.isFinite(bpmB) || bpmA <= 0 || bpmB <= 0) return false
  const candidates = [bpmB, bpmB * 2, bpmB * 0.5]
  return candidates.some((target) => Math.abs(bpmA - target) / Math.max(bpmA, target) <= tolerance)
}

function isGenreBlocked(feat: SongAudioFeature): boolean {
  if (feat.genreId && UNSUPPORTED_GENRE_IDS.has(feat.genreId)) return true
  return Boolean(feat.genre && UNSUPPORTED_GENRES.has(feat.genre))
}

function validSec(ms?: number, maxSec = 600): number | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return null
  const s = ms / 1000
  return s <= maxSec ? s : null
}

export function planSmartAutoMix(
  from?: SongAudioFeature | null,
  to?: SongAudioFeature | null,
): SmartMixPlan {
  const fallback: SmartMixPlan = {
    strategy: 'crossfade',
    triggerBeforeEndSec: 5.5,
    durationSec: 4.2,
    incomingStartSec: 0,
    beatSync: false,
  }
  if (!from || !to || from.lengthMs <= 0 || to.lengthMs <= 0) return fallback
  if (isGenreBlocked(from) || isGenreBlocked(to)) {
    return {
      strategy: 'none',
      triggerBeforeEndSec: 1.2,
      durationSec: 1.0,
      incomingStartSec: 0,
      beatSync: false,
    }
  }

  const fromLenSec = from.lengthMs / 1000
  const fromBpm = from.bpm > 0 ? from.bpm : (from.repBpm ?? 0)
  const toBpm = to.bpm > 0 ? to.bpm : (to.repBpm ?? 0)
  const bpmOk = areBpmsCompatible(fromBpm, toBpm)
  const keyOk = areModesHarmonic(from.mode, to.mode)

  const fromVocalEnd = validSec(from.vocalTime?.end, fromLenSec)
  const fromTail = fromVocalEnd !== null ? Math.max(0, fromLenSec - fromVocalEnd) : null
  const toVocalStart = validSec(to.vocalTime?.start, to.lengthMs / 1000)
  const toSilenceStart = validSec(to.silenceTime?.start, 15) ?? 0
  const fromSilenceEnd = validSec(from.silenceTime?.end, fromLenSec)
  const fromSilenceTail =
    fromSilenceEnd !== null ? Math.max(0, fromLenSec - fromSilenceEnd) : 0

  if (bpmOk && keyOk && fromTail !== null && fromTail >= 2 && toVocalStart !== null && toVocalStart >= 2) {
    const durationSec = Math.max(3, Math.min(8, Math.min(fromTail, toVocalStart)))
    return {
      strategy: 'rhythm',
      triggerBeforeEndSec: Math.min(12, Math.max(durationSec + 0.6, fromTail)),
      durationSec,
      incomingStartSec: Math.max(0, Math.min(toSilenceStart, toVocalStart - durationSec)),
      beatSync: true,
    }
  }

  if (fromTail !== null && fromTail >= 1.5 && toVocalStart !== null && toVocalStart >= 1.5) {
    const durationSec = Math.max(2.5, Math.min(6, Math.min(fromTail, toVocalStart)))
    return {
      strategy: 'vocal',
      triggerBeforeEndSec: Math.min(10, durationSec + 0.5),
      durationSec,
      incomingStartSec: Math.max(0, toSilenceStart),
      beatSync: false,
    }
  }

  if (fromSilenceTail >= 1.2 || toSilenceStart >= 1.2) {
    return {
      strategy: 'silence',
      triggerBeforeEndSec: Math.min(10, Math.max(2.2, fromSilenceTail + 1.8)),
      durationSec: 2.0,
      incomingStartSec: Math.max(0, toSilenceStart),
      beatSync: false,
    }
  }

  return fallback
}
