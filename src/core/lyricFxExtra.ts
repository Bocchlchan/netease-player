import type { FxEngine, FxPreset } from './lyricFxPresets'
import { LAB_ENGINE_SPECS, type LabEngineSpec } from './shaderLab'

type Rgb = readonly [number, number, number]

interface ThemeSpec {
  readonly key: string
  readonly name: string
  readonly bg: Rgb
  readonly a: Rgb
  readonly b: Rgb
  readonly c: Rgb
  readonly c2: Rgb
}

interface EngineSpec {
  readonly id: FxEngine
  readonly group: string
  readonly kind: 'cos' | 'aur' | 'melt' | 'dark'
  readonly noun: string
  readonly extra: number
  readonly params: (i: number) => readonly [number, number, number, number]
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000
const mix = (a: Rgb, b: Rgb, t: number): [number, number, number] => [
  r3(a[0] + (b[0] - a[0]) * t),
  r3(a[1] + (b[1] - a[1]) * t),
  r3(a[2] + (b[2] - a[2]) * t),
]
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

// 40 distinct vivid color palettes -> zero duplicate names inside any engine group!
const THEMES: readonly ThemeSpec[] = [
  { key: 'acid',    name: '酸蚀',   bg: [0.02, 0.015, 0.04],  a: [0.98, 0.14, 0.72], b: [0.10, 0.98, 0.82], c: [0.96, 0.98, 0.24], c2: [0.00, 0.33, 0.67] },
  { key: 'vapor',   name: '蒸汽',   bg: [0.04, 0.015, 0.07],  a: [1.00, 0.36, 0.78], b: [0.22, 0.86, 1.00], c: [0.76, 0.44, 1.00], c2: [0.85, 0.25, 0.55] },
  { key: 'magma',   name: '熔核',   bg: [0.05, 0.01, 0.01],   a: [1.00, 0.18, 0.12], b: [1.00, 0.62, 0.08], c: [1.00, 0.92, 0.52], c2: [0.00, 0.10, 0.26] },
  { key: 'cyber',   name: '赛博',   bg: [0.015, 0.02, 0.06],  a: [0.08, 0.94, 1.00], b: [0.96, 0.16, 0.58], c: [0.92, 0.98, 1.00], c2: [0.50, 0.84, 0.16] },
  { key: 'jade',    name: '碧玉',   bg: [0.01, 0.04, 0.03],   a: [0.08, 0.92, 0.62], b: [0.16, 0.68, 0.96], c: [0.80, 1.00, 0.82], c2: [0.28, 0.56, 0.78] },
  { key: 'ultra',   name: '极紫',   bg: [0.03, 0.01, 0.06],   a: [0.58, 0.18, 1.00], b: [0.98, 0.24, 0.86], c: [0.46, 0.88, 1.00], c2: [0.68, 0.20, 0.52] },
  { key: 'solar',   name: '曜金',   bg: [0.04, 0.025, 0.01],  a: [1.00, 0.74, 0.16], b: [0.96, 0.34, 0.14], c: [1.00, 0.96, 0.76], c2: [0.03, 0.14, 0.34] },
  { key: 'glacial', name: '冰裂',   bg: [0.01, 0.025, 0.05],  a: [0.56, 0.90, 1.00], b: [0.22, 0.52, 1.00], c: [0.94, 0.98, 1.00], c2: [0.46, 0.64, 0.88] },
  { key: 'sakura',  name: '绯樱',   bg: [0.045, 0.015, 0.035],a: [1.00, 0.52, 0.74], b: [0.98, 0.78, 0.88], c: [0.68, 0.36, 0.96], c2: [0.88, 0.38, 0.64] },
  { key: 'venom',   name: '毒莹',   bg: [0.01, 0.035, 0.015], a: [0.48, 1.00, 0.16], b: [0.06, 0.94, 0.68], c: [0.98, 1.00, 0.36], c2: [0.22, 0.66, 0.88] },
  { key: 'sunset',  name: '暮焰',   bg: [0.045, 0.015, 0.04], a: [1.00, 0.42, 0.24], b: [0.96, 0.18, 0.56], c: [0.52, 0.26, 0.96], c2: [0.06, 0.18, 0.44] },
  { key: 'abyss',   name: '渊蓝',   bg: [0.01, 0.018, 0.05],  a: [0.12, 0.36, 0.98], b: [0.14, 0.82, 0.92], c: [0.56, 0.44, 1.00], c2: [0.52, 0.68, 0.90] },
  { key: 'rose',    name: '玫红',   bg: [0.04, 0.01, 0.025],  a: [0.98, 0.14, 0.38], b: [1.00, 0.56, 0.72], c: [1.00, 0.88, 0.66], c2: [0.92, 0.14, 0.42] },
  { key: 'opal',    name: '欧泊',   bg: [0.02, 0.025, 0.04],  a: [0.64, 0.96, 0.92], b: [0.98, 0.62, 0.94], c: [0.98, 0.92, 0.62], c2: [0.18, 0.52, 0.82] },
  { key: 'blood',   name: '猩红',   bg: [0.045, 0.008, 0.012],a: [0.96, 0.08, 0.18], b: [0.66, 0.08, 0.48], c: [1.00, 0.68, 0.46], c2: [0.96, 0.06, 0.24] },
  { key: 'prism',   name: '全息',   bg: [0.02, 0.02, 0.045],  a: [0.24, 0.88, 1.00], b: [0.98, 0.28, 0.86], c: [0.98, 0.86, 0.22], c2: [0.00, 0.33, 0.67] },
  { key: 'neon',    name: '霓光',   bg: [0.02, 0.01, 0.05],   a: [0.16, 1.00, 0.92], b: [1.00, 0.22, 0.70], c: [0.52, 0.32, 1.00], c2: [0.12, 0.45, 0.78] },
  { key: 'sky',     name: '苍穹',   bg: [0.012, 0.028, 0.06], a: [0.24, 0.68, 1.00], b: [0.66, 0.92, 1.00], c: [0.42, 0.48, 0.96], c2: [0.44, 0.60, 0.82] },
  { key: 'scarlet', name: '赤霞',   bg: [0.05, 0.015, 0.02],  a: [1.00, 0.36, 0.26], b: [1.00, 0.72, 0.36], c: [0.94, 0.22, 0.56], c2: [0.04, 0.16, 0.38] },
  { key: 'amber',   name: '琥珀',   bg: [0.04, 0.02, 0.01],   a: [0.96, 0.58, 0.14], b: [0.84, 0.32, 0.10], c: [1.00, 0.88, 0.52], c2: [0.02, 0.12, 0.30] },
  { key: 'emerald', name: '翠影',   bg: [0.01, 0.04, 0.02],   a: [0.16, 0.96, 0.48], b: [0.08, 0.66, 0.58], c: [0.76, 1.00, 0.58], c2: [0.26, 0.58, 0.72] },
  { key: 'dusk',    name: '幽冥',   bg: [0.015, 0.01, 0.035], a: [0.44, 0.28, 0.88], b: [0.18, 0.56, 0.82], c: [0.78, 0.42, 0.96], c2: [0.58, 0.24, 0.62] },
  { key: 'frost',   name: '银霜',   bg: [0.02, 0.025, 0.035], a: [0.78, 0.86, 0.96], b: [0.46, 0.62, 0.82], c: [1.00, 1.00, 1.00], c2: [0.48, 0.58, 0.72] },
  { key: 'blaze',   name: '烈阳',   bg: [0.05, 0.02, 0.008],  a: [1.00, 0.84, 0.18], b: [1.00, 0.42, 0.08], c: [1.00, 0.98, 0.80], c2: [0.00, 0.08, 0.22] },
  { key: 'berry',   name: '蓝莓',   bg: [0.02, 0.012, 0.055], a: [0.42, 0.28, 1.00], b: [0.88, 0.26, 0.68], c: [0.36, 0.78, 1.00], c2: [0.64, 0.18, 0.48] },
  { key: 'mint',    name: '薄荷',   bg: [0.01, 0.035, 0.032], a: [0.38, 1.00, 0.82], b: [0.22, 0.82, 0.96], c: [0.88, 1.00, 0.92], c2: [0.36, 0.62, 0.74] },
  { key: 'coral',   name: '珊瑚',   bg: [0.045, 0.018, 0.02], a: [1.00, 0.46, 0.42], b: [1.00, 0.76, 0.54], c: [0.96, 0.28, 0.62], c2: [0.06, 0.20, 0.42] },
  { key: 'amethyst',name: '紫晶',   bg: [0.028, 0.012, 0.05], a: [0.74, 0.36, 1.00], b: [0.46, 0.22, 0.88], c: [0.96, 0.68, 1.00], c2: [0.72, 0.26, 0.58] },
  { key: 'lime',    name: '青柠',   bg: [0.015, 0.038, 0.012],a: [0.76, 1.00, 0.18], b: [0.18, 0.96, 0.52], c: [1.00, 0.98, 0.56], c2: [0.16, 0.52, 0.78] },
  { key: 'peach',   name: '桃夭',   bg: [0.048, 0.02, 0.028], a: [1.00, 0.64, 0.58], b: [1.00, 0.38, 0.66], c: [1.00, 0.90, 0.72], c2: [0.94, 0.32, 0.56] },
  { key: 'caramel', name: '焦糖',   bg: [0.04, 0.02, 0.01],   a: [0.92, 0.54, 0.24], b: [0.68, 0.34, 0.16], c: [1.00, 0.82, 0.56], c2: [0.08, 0.22, 0.42] },
  { key: 'stardust',name: '星砂',   bg: [0.015, 0.018, 0.04], a: [0.84, 0.76, 1.00], b: [0.44, 0.78, 1.00], c: [1.00, 0.92, 0.74], c2: [0.32, 0.48, 0.78] },
  { key: 'ink',     name: '墨染',   bg: [0.015, 0.015, 0.02], a: [0.46, 0.50, 0.62], b: [0.26, 0.32, 0.44], c: [0.86, 0.90, 0.98], c2: [0.42, 0.48, 0.56] },
  { key: 'indigo',  name: '靛蓝',   bg: [0.01, 0.012, 0.05],  a: [0.26, 0.34, 0.98], b: [0.52, 0.22, 0.94], c: [0.38, 0.82, 1.00], c2: [0.56, 0.42, 0.84] },
  { key: 'plum',    name: '绛紫',   bg: [0.038, 0.01, 0.035], a: [0.76, 0.18, 0.52], b: [0.98, 0.34, 0.64], c: [1.00, 0.78, 0.88], c2: [0.82, 0.16, 0.44] },
  { key: 'feather', name: '绯羽',   bg: [0.04, 0.012, 0.028], a: [1.00, 0.28, 0.48], b: [0.54, 0.32, 1.00], c: [1.00, 0.86, 0.62], c2: [0.90, 0.22, 0.54] },
  { key: 'crystal', name: '琉璃',   bg: [0.012, 0.026, 0.048],a: [0.32, 0.86, 1.00], b: [0.86, 0.62, 1.00], c: [0.76, 1.00, 0.96], c2: [0.34, 0.58, 0.88] },
  { key: 'mist',    name: '霓雾',   bg: [0.022, 0.018, 0.04], a: [0.72, 0.44, 0.98], b: [0.28, 0.88, 0.82], c: [1.00, 0.56, 0.78], c2: [0.22, 0.54, 0.82] },
  { key: 'tide',    name: '炽潮',   bg: [0.042, 0.012, 0.025],a: [1.00, 0.24, 0.32], b: [0.16, 0.84, 1.00], c: [1.00, 0.82, 0.34], c2: [0.04, 0.38, 0.72] },
  { key: 'mirage',  name: '幻虹',   bg: [0.018, 0.018, 0.045],a: [1.00, 0.32, 0.88], b: [0.24, 1.00, 0.64], c: [0.28, 0.76, 1.00], c2: [0.00, 0.33, 0.67] },
]

// 110 base presets + 86 flagship extras (11*4 + 14*3) + 700 lab extras (175*4) = EXACTLY 896 presets across ALL 200 GLSL engines!
const ENGINE_SPECS: readonly EngineSpec[] = [
  { id: 'kaleidoscope', group: '万花筒',     kind: 'cos',  noun: '万花', extra: 4, params: (i) => [3 + (i % 10), r3(0.08 + (i % 9) * 0.032), r3(1.04 + (i % 6) * 0.07), r3(0.26 + (i % 4) * 0.04)] },
  { id: 'melt',         group: '液态融化',   kind: 'melt', noun: '融流', extra: 4, params: (i) => [r3(0.9 + (i % 9) * 0.18), r3(0.012 + (i % 6) * 0.008), r3(0.0008 + (i % 5) * 0.0016), r3(0.06 + (i % 5) * 0.07)] },
  { id: 'plasma',       group: '极坐标光环', kind: 'cos',  noun: '光环', extra: 4, params: (i) => [r3(0.18 + (i % 5) * 0.035), r3(0.16 + (i % 5) * 0.035), r3(3.0 + (i % 8) * 0.55), 16 + (i % 9) * 4] },
  { id: 'aurora',       group: '极光幕帘',   kind: 'aur',  noun: '极光', extra: 4, params: (i) => [r3(1.9 + (i % 8) * 0.25), r3(0.05 + (i % 5) * 0.013), r3(11 + (i % 8) * 2.2), r3(0.922 + (i % 6) * 0.007)] },
  { id: 'tunnel',       group: '霓虹隧道',   kind: 'cos',  noun: '隧道', extra: 4, params: (i) => [4 + (i % 10) * 2, r3(0.45 + (i % 6) * 0.22), r3(0.04 + (i % 7) * 0.14), r3(0.85 + (i % 6) * 0.28)] },
  { id: 'voronoi',      group: '流体晶格',   kind: 'cos',  noun: '晶格', extra: 4, params: (i) => [r3(2.5 + (i % 8) * 0.36), r3(9.5 + (i % 7) * 2.1), i % 2, r3(0.48 + (i % 6) * 0.12)] },
  { id: 'waveform',     group: '声波山脉',   kind: 'aur',  noun: '山脉', extra: 4, params: (i) => [i % 2, r3(0.72 + (i % 8) * 0.14), r3(0.09 + (i % 5) * 0.016), r3(5.5 + (i % 7) * 0.9)] },
  { id: 'caustics',     group: '水波焦散',   kind: 'dark', noun: '焦散', extra: 4, params: (i) => [r3(2.4 + (i % 8) * 0.26), r3(0.42 + (i % 6) * 0.09), r3(2.5 + (i % 5) * 0.34), r3((i % 5) * 0.25)] },
  { id: 'nebula',       group: '深空星云',   kind: 'dark', noun: '星云', extra: 4, params: (i) => [r3(1.9 + (i % 8) * 0.2), r3(0.6 + (i % 6) * 0.2), r3(0.925 + (i % 6) * 0.006), r3(0.4 + (i % 5) * 0.1)] },
  { id: 'matrix',       group: '数字律动',   kind: 'dark', noun: '律动', extra: 4, params: (i) => [i % 3, 14 + (i % 8) * 5, r3(0.78 + (i % 6) * 0.16), r3(0.58 + (i % 5) * 0.18)] },
  { id: 'metaball',     group: '熔光球',     kind: 'dark', noun: '光球', extra: 4, params: (i) => [4 + (i % 5), r3(0.092 + (i % 5) * 0.013), r3(0.38 + (i % 6) * 0.08), r3(0.62 + (i % 4) * 0.12)] },
  { id: 'marble',       group: '流光大理石', kind: 'dark', noun: '石纹', extra: 3, params: (i) => [r3(0.9 + (i % 7) * 0.14), r3(1.0 + (i % 6) * 0.16), r3(0.32 + (i % 5) * 0.08), r3(0.55 + (i % 5) * 0.11)] },
  { id: 'rays',         group: '圣光辐射',   kind: 'dark', noun: '辐射', extra: 3, params: (i) => [8 + (i % 10) * 2, r3(0.06 + (i % 6) * 0.04), r3(0.04 + (i % 5) * 0.016), r3(0.26 + (i % 5) * 0.14)] },
  { id: 'silk',         group: '丝绸波浪',   kind: 'dark', noun: '绸浪', extra: 3, params: (i) => [4 + (i % 5), r3(0.042 + (i % 6) * 0.012), r3(0.28 + (i % 6) * 0.08), r3(0.012 + (i % 5) * 0.003)] },
  { id: 'bokeh',        group: '光斑浮游',   kind: 'dark', noun: '光斑', extra: 3, params: (i) => [r3(3.5 + (i % 8) * 0.38), r3(0.52 + (i % 6) * 0.11), r3(0.28 + (i % 6) * 0.09), 0] },
  { id: 'moire',        group: '莫尔迷宫',   kind: 'cos',  noun: '莫尔', extra: 3, params: (i) => [22 + (i % 10) * 2.5, r3(0.55 + (i % 6) * 0.14), r3(0.55 + (i % 8) * 0.16), r3(0.14 + (i % 5) * 0.055)] },
  { id: 'fractal',      group: '曼德拉分形', kind: 'cos',  noun: '分形', extra: 3, params: (i) => [r3(1.75 + (i % 6) * 0.16), r3(0.28 + (i % 6) * 0.07), r3(0.7 + (i % 5) * 0.028), [0, 4, 5, 6, 8, 10, 12][i % 7]] },
  { id: 'hypergrid',    group: '超维褶皱',   kind: 'cos',  noun: '超维', extra: 3, params: (i) => [r3(1.18 + (i % 6) * 0.16), r3(0.54 + (i % 6) * 0.06), r3(0.38 + (i % 6) * 0.09), r3(0.26 + (i % 8) * 0.12)] },
  { id: 'ferro',        group: '彩虹铁磁',   kind: 'dark', noun: '铁磁', extra: 3, params: (i) => [r3(3.8 + (i % 8) * 0.45), r3(0.45 + (i % 6) * 0.11), r3(1.65 + (i % 6) * 0.28), r3(0.06 + (i % 5) * 0.11)] },
  { id: 'warp',         group: '迷幻漩涡',   kind: 'cos',  noun: '漩涡', extra: 3, params: (i) => [3 + (i % 9), r3(2.2 + (i % 8) * 0.42), r3(0.45 + (i % 6) * 0.1), r3(1.0 + (i % 6) * 0.3)] },
  { id: 'gyroid',       group: '陀螺虫洞',   kind: 'cos',  noun: '陀螺', extra: 3, params: (i) => [r3(0.62 + (i % 6) * 0.14), r3(1.9 + (i % 6) * 0.18), r3(1.4 + (i % 4) * 0.12), r3(0.8 + (i % 5) * 0.09)] },
  { id: 'singularity',  group: '奇点视界',   kind: 'dark', noun: '奇点', extra: 3, params: (i) => [r3(0.14 + (i % 6) * 0.036), r3(1.25 + (i % 5) * 0.07), r3(0.48 + (i % 6) * 0.1), r3(2.85 + (i % 5) * 0.22)] },
  { id: 'prismcube',    group: '无限镜塔',   kind: 'cos',  noun: '镜塔', extra: 3, params: (i) => [r3(0.7 + (i % 6) * 0.16), r3(1.95 + (i % 5) * 0.18), r3(0.05 + (i % 6) * 0.05), r3(0.82 + (i % 5) * 0.08)] },
  { id: 'protean',      group: '极幻云渊',   kind: 'dark', noun: '云渊', extra: 3, params: (i) => [r3(0.48 + (i % 6) * 0.09), r3(0.86 + (i % 6) * 0.09), r3(1.18 + (i % 5) * 0.12), r3(0.35 + (i % 5) * 0.14)] },
  { id: 'truchet',      group: '碎镜回路',   kind: 'cos',  noun: '回路', extra: 3, params: (i) => [r3(2.4 + (i % 7) * 0.34), r3(0.48 + (i % 6) * 0.11), r3(16 + (i % 5) * 2.4), r3(0.03 + (i % 5) * 0.028)] },
]

function buildPreset(eng: EngineSpec, ei: number, i: number): FxPreset {
  const t = THEMES[(ei * 7 + i) % THEMES.length]
  let c0: Rgb
  let c1: Rgb
  let c2: Rgb
  let c3: Rgb
  if (eng.kind === 'cos') {
    const mid = mix(t.a, t.b, 0.5)
    c0 = [clamp(mid[0], 0.28, 0.62), clamp(mid[1], 0.28, 0.62), clamp(mid[2], 0.28, 0.62)]
    c1 = [0, 1, 2].map((k) => {
      const h = (t.a[k] - t.b[k]) * 0.5
      return r3(Math.abs(h) < 0.24 ? (h >= 0 ? 0.34 : -0.34) : clamp(h, -0.5, 0.5))
    }) as [number, number, number]
    c2 = [r3(t.c2[0] + (i % 4) * 0.06), r3(t.c2[1] + (i % 3) * 0.05), r3(t.c2[2] + (i % 5) * 0.04)]
    c3 = eng.id === 'kaleidoscope' ? [1.0, 1.0, 1.0] : t.c
  } else if (eng.kind === 'aur') {
    c0 = t.a
    c1 = t.b
    c2 = t.c
    c3 = t.bg
  } else if (eng.kind === 'melt') {
    c0 = t.a
    c1 = t.b
    c2 = t.c
    c3 = mix(t.a, t.c, 0.5)
  } else {
    c0 = t.bg
    c1 = t.a
    c2 = t.b
    c3 = t.c
  }
  const rawP = eng.params(i)
  // Small coprime jitter ensures zero identical params tuples within any engine.
  const jitter = ((i * 7 + ei * 3) % 31) * 0.003
  const params: readonly [number, number, number, number] = [
    rawP[0],
    r3(rawP[1] + (eng.id === 'matrix' ? 0 : jitter)),
    r3(rawP[2] + (eng.id === 'voronoi' ? 0 : jitter * 0.8)),
    rawP[3],
  ]
  const label = eng.id === 'moire' && t.key === 'acid' ? '强酸莫尔' : `${t.name}${eng.noun}`
  return {
    id: `x_${eng.id.slice(0, 3)}_${t.key}_${i + 1}`,
    label,
    group: eng.group,
    engine: eng.id,
    c0,
    c1,
    c2,
    c3,
    params,
  }
}

function buildLabPreset(spec: LabEngineSpec, li: number, i: number): FxPreset {
  const t = THEMES[(li * 5 + i * 9) % THEMES.length]
  let c0: Rgb
  let c1: Rgb
  let c2: Rgb
  let c3: Rgb
  if (spec.kind === 'cos') {
    const mid = mix(t.a, t.b, 0.5)
    c0 = [clamp(mid[0], 0.28, 0.62), clamp(mid[1], 0.28, 0.62), clamp(mid[2], 0.28, 0.62)]
    c1 = [0, 1, 2].map((k) => {
      const h = (t.a[k] - t.b[k]) * 0.5
      return r3(Math.abs(h) < 0.24 ? (h >= 0 ? 0.34 : -0.34) : clamp(h, -0.5, 0.5))
    }) as [number, number, number]
    c2 = [r3(t.c2[0] + i * 0.07), r3(t.c2[1] + i * 0.05), r3(t.c2[2] + i * 0.04)]
    c3 = t.c
  } else {
    c0 = t.bg
    c1 = t.a
    c2 = t.b
    c3 = t.c
  }
  const jitter = ((li * 3 + i * 11) % 29) * 0.004
  const params: readonly [number, number, number, number] = [
    r3(0.55 + ((spec.warpIndex + i * 2) % 6) * 0.22 + jitter),
    r3(0.65 + ((spec.patternIndex + i * 3) % 7) * 0.24 + jitter),
    r3(0.45 + ((spec.pipeIndex + i * 2) % 5) * 0.19 + jitter * 0.7),
    r3(0.58 + ((li + i * 3) % 5) * 0.16),
  ]
  return {
    id: `l_${spec.id.slice(4)}_${t.key}_${i + 1}`,
    label: `${t.name}${spec.code}`,
    group: spec.group,
    engine: spec.id,
    c0,
    c1,
    c2,
    c3,
    params,
  }
}

export const FX_EXTRA_PRESETS: readonly FxPreset[] = [
  ...ENGINE_SPECS.flatMap((eng, ei) =>
    Array.from({ length: eng.extra }, (_, i) => buildPreset(eng, ei, i)),
  ),
  ...LAB_ENGINE_SPECS.flatMap((spec, li) =>
    Array.from({ length: 4 }, (_, i) => buildLabPreset(spec, li, i)),
  ),
]
