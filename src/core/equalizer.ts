export interface EqBand {
  frequency: number
  label: string
  type: BiquadFilterType
  q: number
}

export const EQ_MIN_DB = -12
export const EQ_MAX_DB = 12
export const EQ_STEP_DB = 0.5

export const EQ_BANDS: readonly EqBand[] = [
  { frequency: 31, label: '31', type: 'lowshelf', q: 0.7 },
  { frequency: 62, label: '62', type: 'peaking', q: 1.4 },
  { frequency: 125, label: '125', type: 'peaking', q: 1.4 },
  { frequency: 250, label: '250', type: 'peaking', q: 1.4 },
  { frequency: 500, label: '500', type: 'peaking', q: 1.4 },
  { frequency: 1000, label: '1k', type: 'peaking', q: 1.4 },
  { frequency: 2000, label: '2k', type: 'peaking', q: 1.4 },
  { frequency: 4000, label: '4k', type: 'peaking', q: 1.4 },
  { frequency: 8000, label: '8k', type: 'peaking', q: 1.4 },
  { frequency: 16000, label: '16k', type: 'highshelf', q: 0.7 },
]

export type EqPresetId =
  | 'flat'
  | 'pop'
  | 'rock'
  | 'electronic'
  | 'bass'
  | 'vocal'
  | 'classical'
  | 'jazz'
  | 'hiphop'
  | 'custom'

export interface EqPreset {
  id: Exclude<EqPresetId, 'custom'>
  label: string
  gains: readonly number[]
}

export const EQ_PRESETS: readonly EqPreset[] = [
  { id: 'flat', label: '平坦', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'pop', label: '流行', gains: [1, 2, 3, 2, 0, -1, 1, 2, 2, 1] },
  { id: 'rock', label: '摇滚', gains: [4, 3, 2, 1, -1, -1, 1, 3, 4, 4] },
  { id: 'electronic', label: '电子', gains: [5, 4, 1, -1, -2, 0, 1, 3, 4, 5] },
  { id: 'bass', label: '低音增强', gains: [6, 5, 4, 2, 0, -1, -1, 0, 1, 1] },
  { id: 'vocal', label: '人声突出', gains: [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1] },
  { id: 'classical', label: '古典', gains: [3, 2, 1, 0, -1, -1, 0, 2, 3, 4] },
  { id: 'jazz', label: '爵士', gains: [2, 2, 1, 2, -1, -1, 0, 1, 2, 3] },
  { id: 'hiphop', label: '说唱 / 嘻哈', gains: [5, 4, 2, 1, -1, -1, 1, 2, 3, 2] },
]

export function clampBandDb(value: number): number {
  if (!Number.isFinite(value)) return 0
  const clamped = Math.max(EQ_MIN_DB, Math.min(EQ_MAX_DB, value))
  return Math.round(clamped / EQ_STEP_DB) * EQ_STEP_DB
}

export function normalizeGains(raw: unknown): number[] {
  if (!Array.isArray(raw) || raw.length !== EQ_BANDS.length) {
    return EQ_BANDS.map(() => 0)
  }
  return raw.map((v) => clampBandDb(Number(v)))
}

export function detectPresetId(gains: readonly number[]): EqPresetId {
  for (const preset of EQ_PRESETS) {
    if (
      gains.length === preset.gains.length &&
      preset.gains.every((g, idx) => Math.abs(gains[idx] - g) < 0.01)
    ) {
      return preset.id
    }
  }
  return 'custom'
}

export function computePreampGain(enabled: boolean, gains: readonly number[]): number {
  if (!enabled) return 1
  let maxBoost = 0
  for (const g of gains) {
    if (Number.isFinite(g) && g > maxBoost) maxBoost = g
  }
  if (maxBoost <= 0) return 1
  return Math.pow(10, (-maxBoost * 0.7) / 20)
}

export function formatDb(value: number): string {
  const rounded = clampBandDb(value)
  if (rounded === 0) return '0'
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
  return rounded > 0 ? `+${text}` : text
}
