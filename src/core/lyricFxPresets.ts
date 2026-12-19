import {
  getLabEngineSpec,
  LAB_ENGINE_IDS,
  LAB_ENGINE_SPECS,
  LAB_GROUPS,
} from './shaderLab'

export const CORE_FX_ENGINES = [
  'kaleidoscope',
  'melt',
  'plasma',
  'aurora',
  'tunnel',
  'voronoi',
  'waveform',
  'caustics',
  'nebula',
  'matrix',
  'metaball',
  'marble',
  'rays',
  'silk',
  'bokeh',
  'moire',
  'fractal',
  'hypergrid',
  'ferro',
  'warp',
  'gyroid',
  'singularity',
  'prismcube',
  'protean',
  'truchet',
] as const

export type CoreFxEngine = (typeof CORE_FX_ENGINES)[number]

export type FxEngine = CoreFxEngine | `lab_${string}`

export const ALL_FX_ENGINES: readonly FxEngine[] = [...CORE_FX_ENGINES, ...LAB_ENGINE_IDS]

export interface FxEngineInfo {
  readonly id: FxEngine
  readonly label: string
  readonly group: string
  readonly params: readonly [number, number, number, number]
}

const CORE_GROUP = '旗舰引擎'

export const FX_GROUPS: readonly string[] = [CORE_GROUP, ...LAB_GROUPS]

const CORE_ENGINE_LIST: readonly FxEngineInfo[] = [
  { id: 'kaleidoscope', label: '万花筒',     group: CORE_GROUP, params: [8, 0.16, 1.18, 0.34] },
  { id: 'melt',         label: '液态融化',   group: CORE_GROUP, params: [1.45, 0.025, 0.0015, 0.0] },
  { id: 'plasma',       label: '极坐标光环', group: CORE_GROUP, params: [0.26, 0.23, 4.2, 32] },
  { id: 'aurora',       label: '极光幕帘',   group: CORE_GROUP, params: [2.6, 0.075, 18.0, 0.945] },
  { id: 'tunnel',       label: '霓虹隧道',   group: CORE_GROUP, params: [14, 0.95, 0.28, 1.25] },
  { id: 'voronoi',      label: '流体晶格',   group: CORE_GROUP, params: [3.6, 15.0, 0.0, 0.85] },
  { id: 'waveform',     label: '声波山脉',   group: CORE_GROUP, params: [1.0, 1.25, 0.11, 7.0] },
  { id: 'caustics',     label: '水波焦散',   group: CORE_GROUP, params: [3.2, 0.55, 3.0, 0.0] },
  { id: 'nebula',       label: '深空星云',   group: CORE_GROUP, params: [2.4, 1.0, 0.942, 0.6] },
  { id: 'matrix',       label: '数字律动',   group: CORE_GROUP, params: [0, 24, 1.0, 0.85] },
  { id: 'metaball',     label: '熔光球',     group: CORE_GROUP, params: [6, 0.115, 0.55, 0.8] },
  { id: 'marble',       label: '流光大理石', group: CORE_GROUP, params: [1.25, 1.35, 0.45, 0.78] },
  { id: 'rays',         label: '圣光辐射',   group: CORE_GROUP, params: [14, 0.12, 0.068, 0.52] },
  { id: 'silk',         label: '丝绸波浪',   group: CORE_GROUP, params: [6, 0.068, 0.42, 0.017] },
  { id: 'bokeh',        label: '光斑浮游',   group: CORE_GROUP, params: [4.8, 0.72, 0.48, 0] },
  { id: 'moire',        label: '莫尔迷宫',   group: CORE_GROUP, params: [30.0, 0.85, 1.05, 0.24] },
  { id: 'fractal',      label: '曼德拉分形', group: CORE_GROUP, params: [2.15, 0.44, 0.74, 6] },
  { id: 'hypergrid',    label: '超维褶皱',   group: CORE_GROUP, params: [1.52, 0.66, 0.58, 0.56] },
  { id: 'ferro',        label: '彩虹铁磁',   group: CORE_GROUP, params: [5.4, 0.72, 2.35, 0.22] },
  { id: 'warp',         label: '迷幻漩涡',   group: CORE_GROUP, params: [6, 3.6, 0.72, 1.65] },
  { id: 'gyroid',       label: '陀螺虫洞',   group: CORE_GROUP, params: [0.95, 2.35, 1.62, 0.98] },
  { id: 'singularity',  label: '奇点视界',   group: CORE_GROUP, params: [0.22, 1.42, 0.72, 3.35] },
  { id: 'prismcube',    label: '无限镜塔',   group: CORE_GROUP, params: [1.05, 2.35, 0.14, 0.98] },
  { id: 'protean',      label: '极幻云渊',   group: CORE_GROUP, params: [0.75, 1.05, 1.45, 0.75] },
  { id: 'truchet',      label: '碎镜回路',   group: CORE_GROUP, params: [3.2, 0.72, 20.0, 0.08] },
]

const LAB_ENGINE_LIST: readonly FxEngineInfo[] = LAB_ENGINE_SPECS.map((spec) => ({
  id: spec.id,
  label: spec.code,
  group: spec.group,
  params: [
    Math.round((0.78 + (spec.warpIndex % 4) * 0.18) * 1000) / 1000,
    Math.round((0.95 + (spec.patternIndex % 4) * 0.22) * 1000) / 1000,
    Math.round((0.68 + (spec.pipeIndex % 4) * 0.15) * 1000) / 1000,
    Math.round((0.84 + ((spec.warpIndex + spec.pipeIndex) % 3) * 0.14) * 1000) / 1000,
  ],
}))

export const FX_ENGINE_LIST: readonly FxEngineInfo[] = [...CORE_ENGINE_LIST, ...LAB_ENGINE_LIST]

export const FX_ENGINE_MAP: ReadonlyMap<FxEngine, FxEngineInfo> = new Map(
  FX_ENGINE_LIST.map((item) => [item.id, item]),
)

export function isConcreteFxId(id: string): id is FxEngine {
  return FX_ENGINE_MAP.has(id as FxEngine)
}

const LEGACY_PREFIX_MAP: Readonly<Record<string, CoreFxEngine>> = {
  kal: 'kaleidoscope',
  mel: 'melt',
  pls: 'plasma',
  aur: 'aurora',
  tun: 'tunnel',
  vor: 'voronoi',
  wav: 'waveform',
  cau: 'caustics',
  neb: 'nebula',
  mat: 'matrix',
  met: 'metaball',
  mar: 'marble',
  ray: 'rays',
  slk: 'silk',
  bok: 'bokeh',
  moi: 'moire',
  frc: 'fractal',
  hyp: 'hypergrid',
  fer: 'ferro',
  wrp: 'warp',
  gyr: 'gyroid',
  sng: 'singularity',
  prc: 'prismcube',
  prt: 'protean',
  tru: 'truchet',
}

export function resolveLegacyFxMode(raw: string | null): 'off' | 'random' | 'random_10s' | FxEngine {
  if (!raw || raw === 'off') return 'off'
  if (raw === 'random' || raw === 'random_10s') return raw
  if (isConcreteFxId(raw)) return raw
  if (raw.startsWith('l_')) {
    const candidate = `lab_${raw.slice(2, 13)}`
    if (isConcreteFxId(candidate)) return candidate
  }
  const trimmed = raw.startsWith('x_') ? raw.slice(2) : raw
  const prefix = trimmed.slice(0, 3)
  if (prefix in LEGACY_PREFIX_MAP) return LEGACY_PREFIX_MAP[prefix]
  return 'off'
}

export function normalizeSeenHistory(raw: readonly unknown[]): FxEngine[] {
  const deduped: FxEngine[] = []
  const seen = new Set<FxEngine>()
  for (let i = raw.length - 1; i >= 0; i--) {
    const item = raw[i]
    if (typeof item === 'string' && isConcreteFxId(item) && !seen.has(item)) {
      seen.add(item)
      deduped.push(item)
    }
  }
  deduped.reverse()
  return deduped
}

export function markEngineSeen(currentHistory: readonly FxEngine[], engine: FxEngine): FxEngine[] {
  const next = currentHistory.filter((id) => id !== engine && isConcreteFxId(id))
  next.push(engine)
  return next
}

const RECENT_BLOCK_COUNT = Math.floor(ALL_FX_ENGINES.length / 2)

/**
 * Picks a random GLSL engine that has not been seen yet.
 * - Strictly avoids every engine in `seenHistory` until all 200 engines have been visited.
 * - Prefers a different warp/group family from `avoidId` so consecutive switches feel distinct.
 * - Once all 200 have been visited, releases only the oldest 100 while keeping the most recent 100 blocked.
 */
export function drawNextUnseenEngine(
  currentHistory: readonly FxEngine[],
  avoidId?: FxEngine | null,
  rand: () => number = Math.random,
): { nextId: FxEngine; seenHistory: FxEngine[] } {
  let history = normalizeSeenHistory(currentHistory)
  let seenSet = new Set<FxEngine>(history)
  let pool = ALL_FX_ENGINES.filter((id) => !seenSet.has(id) && id !== avoidId)

  if (pool.length === 0) {
    // All 200 engines have been visited: retain the most recent 100 as blocked and recycle the oldest 100.
    const kept = history.slice(-RECENT_BLOCK_COUNT)
    if (avoidId && isConcreteFxId(avoidId) && !kept.includes(avoidId)) {
      kept.push(avoidId)
    }
    history = kept
    seenSet = new Set<FxEngine>(history)
    pool = ALL_FX_ENGINES.filter((id) => !seenSet.has(id) && id !== avoidId)
  }

  const avoidGroup = avoidId ? FX_ENGINE_MAP.get(avoidId)?.group : undefined
  const diffGroup = avoidGroup
    ? pool.filter((id) => FX_ENGINE_MAP.get(id)?.group !== avoidGroup)
    : []
  const candidates = diffGroup.length > 0 ? diffGroup : pool
  const idx = Math.min(candidates.length - 1, Math.floor(rand() * candidates.length))
  const nextId = candidates[idx] ?? ALL_FX_ENGINES[0]

  return {
    nextId,
    seenHistory: markEngineSeen(history, nextId),
  }
}

type RgbVec = [number, number, number]

export interface EngineColors {
  c0: RgbVec
  c1: RgbVec
  c2: RgbVec
  c3: RgbVec
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

function normalizeRgb(rgb: readonly [number, number, number] | undefined, fallback: RgbVec): RgbVec {
  if (!rgb) return [...fallback]
  return [clamp01(rgb[0] / 255), clamp01(rgb[1] / 255), clamp01(rgb[2] / 255)]
}

function mixRgb(a: RgbVec, b: RgbVec, t: number): RgbVec {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

function scaleRgb(c: RgbVec, factor: number, maxVal = 0.96): RgbVec {
  return [
    Math.min(maxVal, Math.max(0, c[0] * factor)),
    Math.min(maxVal, Math.max(0, c[1] * factor)),
    Math.min(maxVal, Math.max(0, c[2] * factor)),
  ]
}

function liftRgb(c: RgbVec, minLuma: number, maxLuma: number): RgbVec {
  const luma = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  if (luma < 0.001) return [minLuma, minLuma, minLuma]
  if (luma < minLuma) {
    const k = Math.min(4, minLuma / luma)
    return [clamp01(c[0] * k), clamp01(c[1] * k), clamp01(c[2] * k)]
  }
  if (luma > maxLuma) {
    const k = maxLuma / luma
    return [c[0] * k, c[1] * k, c[2] * k]
  }
  return [...c]
}

export function mapCoverPaletteToEngineUniforms(
  engine: FxEngine,
  palette: readonly [number, number, number][],
): EngineColors {
  const p0 = normalizeRgb(palette[0], [250, 45, 72])
  const p1 = normalizeRgb(palette[1], [120, 40, 140])
  const p2 = normalizeRgb(palette[2], [35, 90, 190])
  const p3 = normalizeRgb(palette[3], [220, 80, 110])

  const labSpec = getLabEngineSpec(engine)
  if (labSpec) {
    if (labSpec.kind === 'cos') {
      let a = liftRgb(p0, 0.38, 0.72)
      let b = liftRgb(p1, 0.30, 0.66)
      const spread = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]))
      if (spread < 0.14) {
        a = liftRgb(p0, 0.56, 0.80)
        b = scaleRgb(p0, 0.32, 0.42)
      }
      return {
        c0: mixRgb(a, b, 0.5),
        c1: [(a[0] - b[0]) * 0.5, (a[1] - b[1]) * 0.5, (a[2] - b[2]) * 0.5],
        c2: [0, 0, 0],
        c3: mixRgb(liftRgb(p2, 0.55, 0.88), [1, 1, 1], 0.35),
      }
    }
    return {
      c0: scaleRgb(p0, 0.10, 0.12),
      c1: liftRgb(p0, 0.46, 0.88),
      c2: liftRgb(p1, 0.44, 0.86),
      c3: mixRgb(liftRgb(p2, 0.56, 0.92), [1, 1, 1], 0.25),
    }
  }

  if (
    engine === 'kaleidoscope' ||
    engine === 'plasma' ||
    engine === 'tunnel' ||
    engine === 'voronoi' ||
    engine === 'moire' ||
    engine === 'fractal' ||
    engine === 'hypergrid' ||
    engine === 'warp' ||
    engine === 'gyroid' ||
    engine === 'prismcube' ||
    engine === 'truchet'
  ) {
    let a = liftRgb(p0, 0.38, 0.72)
    let b = liftRgb(p1, 0.30, 0.66)
    const spread = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]))
    if (spread < 0.14) {
      a = liftRgb(p0, 0.56, 0.80)
      b = scaleRgb(p0, 0.32, 0.42)
    }
    return {
      c0: mixRgb(a, b, 0.5),
      c1: [(a[0] - b[0]) * 0.5, (a[1] - b[1]) * 0.5, (a[2] - b[2]) * 0.5],
      c2: [0, 0, 0],
      c3: engine === 'kaleidoscope'
        ? [1, 1, 1]
        : mixRgb(liftRgb(p2, 0.55, 0.88), [1, 1, 1], 0.35),
    }
  }

  if (engine === 'aurora' || engine === 'waveform') {
    return {
      c0: liftRgb(p0, 0.44, 0.84),
      c1: liftRgb(p1, 0.40, 0.80),
      c2: liftRgb(p2, 0.42, 0.82),
      c3: scaleRgb(p0, 0.12, 0.14),
    }
  }

  if (engine === 'caustics') {
    return {
      c0: scaleRgb(p0, 0.20, 0.22),
      c1: liftRgb(p0, 0.48, 0.88),
      c2: liftRgb(p1, 0.60, 0.94),
      c3: scaleRgb(p2, 0.48, 0.52),
    }
  }

  if (engine === 'nebula') {
    return {
      c0: scaleRgb(p0, 0.09, 0.11),
      c1: liftRgb(p0, 0.40, 0.82),
      c2: liftRgb(p1, 0.42, 0.84),
      c3: liftRgb(p3, 0.48, 0.90),
    }
  }

  if (engine === 'matrix') {
    return {
      c0: scaleRgb(p0, 0.09, 0.11),
      c1: liftRgb(p0, 0.46, 0.88),
      c2: liftRgb(p1, 0.44, 0.86),
      c3: mixRgb(liftRgb(p2, 0.58, 0.92), [1, 1, 1], 0.35),
    }
  }

  if (
    engine === 'metaball' ||
    engine === 'marble' ||
    engine === 'rays' ||
    engine === 'silk' ||
    engine === 'bokeh' ||
    engine === 'ferro' ||
    engine === 'singularity' ||
    engine === 'protean'
  ) {
    return {
      c0: scaleRgb(p0, 0.10, 0.12),
      c1: liftRgb(p0, 0.46, 0.88),
      c2: liftRgb(p1, 0.44, 0.86),
      c3: mixRgb(liftRgb(p2, 0.56, 0.92), [1, 1, 1], 0.25),
    }
  }

  // melt
  return {
    c0: scaleRgb(p0, 0.14, 0.18),
    c1: liftRgb(p0, 0.42, 0.84),
    c2: liftRgb(p1, 0.42, 0.84),
    c3: liftRgb(p2, 0.46, 0.86),
  }
}
