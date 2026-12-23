export const FILTER_TYPES = [
  { value: 'peaking', label: '峰值 PK' },
  { value: 'lowpass', label: '低通 LP' },
  { value: 'highpass', label: '高通 HP' },
  { value: 'lowshelf', label: '低频搁架 LS' },
  { value: 'highshelf', label: '高频搁架 HS' },
] as const

export type FilterType = typeof FILTER_TYPES[number]['value']
export interface EqBand {
  enabled: boolean
  type: FilterType
  frequency: number
  gain: number
  q: number
}
export interface EqConfig {
  enabled: boolean
  bands: EqBand[]
  globalGain: number
  globalGainEnabled?: boolean
  preGain: number | null
}
export type ResponsePoint = [number, number]
export const EQ_MIN_DB = -18
export const EQ_MAX_DB = 12
export const MAX_BANDS = 32
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const round = (value: number, digits: number) => Number(value.toFixed(digits))

export function flatBands(count = 8): EqBand[] {
  return Array.from({ length: count }, (_, i) => ({
    enabled: true, type: 'peaking', frequency: Math.round(20 * 1000 ** (i / Math.max(1, count - 1))), gain: 0, q: 0.71,
  }))
}

export const flatConfig = (): EqConfig => ({ enabled: false, bands: flatBands(), globalGain: 0, globalGainEnabled: true, preGain: null })

export function normalizeBand(band: EqBand): EqBand {
  return {
    enabled: band.enabled !== false,
    type: FILTER_TYPES.some(t => t.value === band.type) ? band.type : 'peaking',
    frequency: round(clamp(Number(band.frequency) || 20, 20, 20000), 0),
    gain: round(clamp(Number(band.gain) || 0, EQ_MIN_DB, EQ_MAX_DB), 1),
    q: round(clamp(Number(band.q) || 0.71, 0.1, 10), 2),
  }
}

export function coefficients(band: EqBand, sampleRate = 48000): [number[], number[]] {
  const { enabled, type, frequency, gain, q } = band
  if (!enabled || (gain === 0 && type !== 'lowpass' && type !== 'highpass') || frequency >= sampleRate * 0.49) return [[1, 0, 0], [1, 0, 0]]
  const w = 2 * Math.PI * frequency / sampleRate
  const c = Math.cos(w), alpha = Math.sin(w) / (2 * q), a = 10 ** (gain / 40)
  const s = 2 * Math.sqrt(a) * alpha
  switch (type) {
    case 'lowpass': return [[(1 - c) / 2, 1 - c, (1 - c) / 2], [1 + alpha, -2 * c, 1 - alpha]]
    case 'highpass': return [[(1 + c) / 2, -(1 + c), (1 + c) / 2], [1 + alpha, -2 * c, 1 - alpha]]
    case 'lowshelf': return [[a * (a + 1 - (a - 1) * c + s), 2 * a * (a - 1 - (a + 1) * c), a * (a + 1 - (a - 1) * c - s)], [a + 1 + (a - 1) * c + s, -2 * (a - 1 + (a + 1) * c), a + 1 + (a - 1) * c - s]]
    case 'highshelf': return [[a * (a + 1 + (a - 1) * c + s), -2 * a * (a - 1 + (a + 1) * c), a * (a + 1 + (a - 1) * c - s)], [a + 1 - (a - 1) * c + s, 2 * (a - 1 - (a + 1) * c), a + 1 - (a - 1) * c - s]]
    default: return [[1 + alpha * a, -2 * c, 1 - alpha * a], [1 + alpha / a, -2 * c, 1 - alpha / a]]
  }
}

export function responseAt(band: EqBand, frequency: number, sampleRate = 48000): number {
  const [b, a] = coefficients(band, sampleRate)
  const w = 2 * Math.PI * frequency / sampleRate
  const magnitude = (v: number[]) => Math.hypot(v[0] + v[1] * Math.cos(w) + v[2] * Math.cos(2 * w), v[1] * Math.sin(w) + v[2] * Math.sin(2 * w))
  return 20 * Math.log10(Math.max(1e-12, magnitude(b) / magnitude(a)))
}

export const frequencies = (count = 240, min = 20, max = 20000) =>
  Array.from({ length: count }, (_, i) => min * (max / min) ** (i / (count - 1)))
export const eqResponse = (bands: EqBand[], frequency: number) => bands.reduce((sum, band) => sum + responseAt(band, frequency), 0)
export const automaticPreGain = (bands: EqBand[]) => -Math.ceil(Math.max(0, ...frequencies(600).map(f => eqResponse(bands, f))) * 10) / 10
export const outputGain = (config: EqConfig) => config.enabled ? (config.preGain ?? automaticPreGain(config.bands)) + (config.globalGainEnabled !== false ? config.globalGain : 0) : 0

export function parseResponse(text: string): ResponsePoint[] {
  const points = text.split(/\r?\n/).map(line => line.trim().split(/[\s,;\t]+/).map(Number))
    .filter(([f, db]) => f > 0 && Number.isFinite(db)).map(([f, db]): ResponsePoint => [f, db])
    .sort((a, b) => a[0] - b[0])
  if (new Set(points.map(p => p[0])).size < 2) throw new Error('频响文件至少需要两组频率和声压数据')
  return points.filter((p, i) => i === 0 || p[0] !== points[i - 1][0])
}

export function interpolate(points: ResponsePoint[], frequency: number): number {
  if (frequency <= points[0][0]) return points[0][1]
  if (frequency >= points[points.length - 1][0]) return points[points.length - 1][1]
  let low = 1, high = points.length - 1
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (points[mid][0] < frequency) low = mid + 1
    else high = mid
  }
  const index = low
  const [f1, y1] = points[index - 1], [f2, y2] = points[index]
  return y1 + (y2 - y1) * Math.log(frequency / f1) / Math.log(f2 / f1)
}

export function parseConfig(text: string): EqConfig {
  const trimmed = text.trim()
  const base = { ...flatConfig(), enabled: true }
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const data = JSON.parse(trimmed)
    const raw = Array.isArray(data) ? data : data.bands
    if (!Array.isArray(raw) || !raw.length || raw.length > MAX_BANDS) throw new Error('无效的滤波器配置')
    const bands = raw.map(b => normalizeBand({ ...b, type: typeof b.filter === 'number' || typeof b.filter === 'string' ? FILTER_TYPES[Number(b.filter)]?.value : b.type }))
    return { ...base, bands, enabled: data.enabled ?? true, globalGain: clamp(Number(data.globalGain) || 0, -18, 0), globalGainEnabled: data.globalGainEnabled !== false, preGain: data.preGain == null ? null : clamp(Number(data.preGain) || 0, -128, 0) }
  }
  const types: Record<string, FilterType> = { PK: 'peaking', PEQ: 'peaking', LP: 'lowpass', LPQ: 'lowpass', HP: 'highpass', HPQ: 'highpass', LS: 'lowshelf', LSC: 'lowshelf', LSQ: 'lowshelf', HS: 'highshelf', HSC: 'highshelf', HSQ: 'highshelf' }
  const bands: EqBand[] = []
  for (const line of trimmed.split(/\r?\n/)) {
    const preamp = line.match(/^Preamp:\s*([-+\d.]+)/i)
    if (preamp) base.preGain = clamp(Number(preamp[1]), -128, 0)
    const filter = line.match(/^Filter\s+\d+:\s+(ON|OFF)\s+(\w+)\s+Fc\s+([-+\d.]+)\s*Hz/i)
    if (!filter || !types[filter[2].toUpperCase()]) continue
    bands.push(normalizeBand({ enabled: filter[1].toUpperCase() === 'ON', type: types[filter[2].toUpperCase()], frequency: Number(filter[3]), gain: Number(line.match(/Gain\s+([-+\d.]+)/i)?.[1] ?? 0), q: Number(line.match(/Q\s+([-+\d.]+)/i)?.[1] ?? 0.71) }))
  }
  if (!bands.length || bands.length > MAX_BANDS) throw new Error('无效的 EQ 文本配置')
  return { ...base, bands }
}

export function exportConfig(config: EqConfig): string {
  const types = { peaking: 'PK', lowpass: 'LPQ', highpass: 'HPQ', lowshelf: 'LSQ', highshelf: 'HSQ' }
  return ['Preamp: ' + outputGain(config).toFixed(1) + ' dB', ...config.bands.map((b, i) =>
    `Filter ${i + 1}: ${config.enabled && b.enabled ? 'ON' : 'OFF'} ${types[b.type]} Fc ${b.frequency} Hz Gain ${b.gain.toFixed(1)} dB Q ${b.q.toFixed(3)}`)].join('\n')
}

export interface AutoEqOptions {
  filterCount: number
  minFreq: number
  maxFreq: number
  minQ: number
  maxQ: number
  minGain: number
  maxGain: number
  smoothN: number
  fillValley: boolean
  precision: number
}
export const autoEqDefaults: AutoEqOptions = { filterCount: 8, minFreq: 20, maxFreq: 6000, minQ: 0.1, maxQ: 10, minGain: -18, maxGain: 12, smoothN: 12, fillValley: false, precision: 2 }

export function autoEqualize(original: ResponsePoint[], target: ResponsePoint[], anchor: number, options: AutoEqOptions): EqBand[] {
  const { filterCount, minFreq, maxFreq, minQ, maxQ, minGain, maxGain, smoothN, fillValley, precision } = options
  const grid = frequencies(140, minFreq, maxFreq)
  const offset = interpolate(target, anchor) - interpolate(original, anchor)
  const desired = grid.map(f => {
    const values = Array.from({ length: 5 }, (_, i) => {
      const hz = f * 2 ** ((i - 2) / (2 * Math.max(1, smoothN)))
      return interpolate(target, hz) - interpolate(original, hz) - offset
    })
    const diff = smoothN ? values.reduce((sum, v) => sum + v, 0) / values.length : values[2]
    return fillValley ? diff : Math.min(diff, interpolate(target, f) - interpolate(original, f) - offset)
  })
  const result: EqBand[] = []
  let residual = desired.slice()
  const score = (values: number[]) => values.reduce((sum, v) => sum + v * v, 0)
  for (let i = 0; i < filterCount; i++) {
    let best = score(residual)
    let band = normalizeBand({ enabled: true, type: 'peaking', frequency: grid[i % grid.length], gain: clamp(0, minGain, maxGain), q: clamp(0.71, minQ, maxQ) })
    const tryBand = (candidate: EqBand) => {
      const next = grid.map((f, j) => residual[j] - responseAt(candidate, f))
      const error = score(next)
      if (error < best) { best = error; band = candidate }
    }
    for (let j = 0; j < grid.length; j += Math.max(1, 4 - precision)) {
      for (const q of [minQ, 0.5, 0.71, 1.4, 2.8, 5.6, maxQ]) {
        if (q < minQ || q > maxQ) continue
        tryBand(normalizeBand({ enabled: true, type: 'peaking', frequency: grid[j], gain: clamp(residual[j], minGain, maxGain), q }))
      }
    }
    for (let iteration = 0; iteration < precision * 2; iteration++) {
      const { frequency, q, gain } = band
      for (const factor of [0.9, 1.1]) {
        tryBand(normalizeBand({ ...band, frequency: clamp(frequency * factor, minFreq, maxFreq) }))
        tryBand(normalizeBand({ ...band, q: clamp(q * factor, minQ, maxQ) }))
        tryBand(normalizeBand({ ...band, gain: clamp(gain * factor, minGain, maxGain) }))
      }
    }
    result.push(band)
    residual = grid.map((f, j) => residual[j] - responseAt(band, f))
  }
  return result
}

const MOONDROP_API = 'https://cdn-service.moondroplab.tech/api'
const MOONDROP_CDN = 'https://cdn.moondroplab.tech/'
export interface RemoteCurve { uuid: string; name: string; file: string; tags: string[] }
export interface HuiItem { uuid: string; title: string; article?: { publishTime: number } }

async function tuningApi<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(MOONDROP_API + path, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : undefined)
  const data = await response.json()
  if (!response.ok || data.code !== 0) throw new Error(data.desc || '频响数据获取失败')
  return data.data
}

export async function fetchCurveLibrary() {
  const [official, standard, featured, hui] = await Promise.all([
    tuningApi<{ list: RemoteCurve[] }>('/v2/refresponse/list?pageSize=999&type=OFFICIAL'),
    tuningApi<RemoteCurve[]>('/v1/responselib/all'),
    tuningApi<{ list: RemoteCurve[] }>('/v2/refresponse/list?pageSize=999&type=STAR'),
    tuningApi<HuiItem[]>('/v1/huihifi/brands/all'),
  ])
  return { original: [...official.list, ...featured.list], target: standard, hui }
}

export async function fetchHuiProducts(brand: string) {
  const result: HuiItem[] = []
  let cursor: HuiItem | undefined
  do {
    const data = await tuningApi<{ list: HuiItem[] }>('/v1/huihifi/evaluations', {
      brandUuids: [brand], pageSize: 100, ...(cursor ? { lastId: cursor.uuid, lastKey: String(cursor.article?.publishTime ?? '') } : {}),
    })
    result.push(...data.list)
    if (data.list.length < 100) break
    const last = data.list.at(-1)
    if (last?.uuid === cursor?.uuid) break
    cursor = last
  } while (cursor)
  return result
}

export async function fetchHuiCurves(product: string) {
  const data = await tuningApi<{ rawFrDataList: { group?: string; name: string; dataSet: [string, string][] }[] }>(`/v1/huihifi/evaluations/${encodeURIComponent(product)}/raw-fr`)
  return data.rawFrDataList.map(curve => ({ name: curve.group || curve.name, points: parseResponse(curve.dataSet.map(p => p.join(' ')).join('\n')) }))
}

export async function fetchRemoteCurve(curve: RemoteCurve) {
  const response = await fetch(MOONDROP_CDN + curve.file.split('/').map(encodeURIComponent).join('/'))
  if (!response.ok) throw new Error('频响文件获取失败')
  return { name: curve.name, points: parseResponse(await response.text()) }
}

export async function fetchSharedConfig(url: string): Promise<EqConfig> {
  const id = url.match(/moondrop:\/\/([\da-f-]+)/i)?.[1]
  if (!id) throw new Error('无效的水月雨配置分享链接')
  const data = await tuningApi<{ file: string }>(`/v2/peq-configs/${encodeURIComponent(id)}`)
  const response = await fetch(MOONDROP_CDN + data.file.split('/').map(encodeURIComponent).join('/'))
  if (!response.ok) throw new Error('调音配置获取失败')
  return parseConfig(await response.text())
}
