export type FxEngine =
  | 'kaleidoscope'
  | 'melt'
  | 'plasma'
  | 'aurora'
  | 'tunnel'
  | 'voronoi'
  | 'waveform'
  | 'caustics'
  | 'nebula'
  | 'matrix'

export interface FxPreset {
  id: string
  label: string
  group: string
  engine: FxEngine
  c0: readonly [number, number, number]
  c1: readonly [number, number, number]
  c2: readonly [number, number, number]
  c3: readonly [number, number, number]
  params: readonly [number, number, number, number]
}

export const FX_GROUPS: readonly string[] = [
  '万花筒',
  '液态融化',
  '极坐标光环',
  '极光幕帘',
  '霓虹隧道',
  '流体晶格',
  '声波山脉',
  '水波焦散',
  '深空星云',
  '数字律动',
]

export const FX_PRESETS: readonly FxPreset[] = [
  // 1. 万花筒 (p0: segments, p1: spinSpeed, p2: zoomScale, p3: glow)
  { id: 'kaleidoscope', label: '幻彩万花', group: '万花筒', engine: 'kaleidoscope', c0: [0.42, 0.40, 0.48], c1: [0.45, 0.42, 0.46], c2: [0.00, 0.33, 0.67], c3: [1.0, 1.0, 1.0], params: [8, 0.16, 1.18, 0.34] },
  { id: 'kal_rose', label: '圣殿花窗', group: '万花筒', engine: 'kaleidoscope', c0: [0.50, 0.24, 0.36], c1: [0.48, 0.36, 0.32], c2: [0.08, 0.24, 0.56], c3: [1.0, 0.85, 0.9], params: [6, 0.10, 1.08, 0.38] },
  { id: 'kal_prism', label: '棱镜裂变', group: '万花筒', engine: 'kaleidoscope', c0: [0.22, 0.42, 0.55], c1: [0.42, 0.46, 0.45], c2: [0.52, 0.66, 0.88], c3: [0.95, 1.0, 1.0], params: [4, 0.22, 1.32, 0.32] },
  { id: 'kal_lotus', label: '莲华曼陀', group: '万花筒', engine: 'kaleidoscope', c0: [0.48, 0.34, 0.26], c1: [0.44, 0.30, 0.48], c2: [0.12, 0.44, 0.72], c3: [1.0, 0.92, 0.8], params: [10, 0.12, 1.14, 0.36] },
  { id: 'kal_quantum', label: '量子万象', group: '万花筒', engine: 'kaleidoscope', c0: [0.26, 0.38, 0.52], c1: [0.50, 0.38, 0.50], c2: [0.18, 0.54, 0.84], c3: [1.0, 1.0, 1.0], params: [12, 0.26, 1.26, 0.30] },

  // 2. 液态融化 (p0: noiseFreq, p1: warpAmp, p2: rgbSplit, p3: tintMix)
  { id: 'melt', label: '原色流体', group: '液态融化', engine: 'melt', c0: [0.0, 0.0, 0.0], c1: [1.0, 1.0, 1.0], c2: [0.9, 0.4, 0.8], c3: [0.2, 0.8, 1.0], params: [1.45, 0.025, 0.0015, 0.0] },
  { id: 'melt_oil', label: '油彩漩涡', group: '液态融化', engine: 'melt', c0: [0.9, 0.65, 0.25], c1: [0.25, 0.45, 0.95], c2: [0.95, 0.35, 0.55], c3: [0.2, 0.8, 0.75], params: [2.10, 0.045, 0.0022, 0.18] },
  { id: 'melt_rgb', label: '故障色散', group: '液态融化', engine: 'melt', c0: [1.0, 0.15, 0.45], c1: [0.1, 0.95, 1.0], c2: [0.9, 0.9, 1.0], c3: [0.4, 0.2, 1.0], params: [1.75, 0.032, 0.0065, 0.12] },
  { id: 'melt_glass', label: '琉璃水波', group: '液态融化', engine: 'melt', c0: [0.55, 0.85, 1.0], c1: [0.6, 0.75, 0.95], c2: [0.85, 0.92, 1.0], c3: [0.3, 0.55, 0.85], params: [1.05, 0.014, 0.0008, 0.10] },
  { id: 'melt_dream', label: '迷幻梦境', group: '液态融化', engine: 'melt', c0: [0.95, 0.35, 0.78], c1: [0.45, 0.25, 0.98], c2: [0.25, 0.88, 0.92], c3: [0.98, 0.65, 0.35], params: [1.30, 0.036, 0.0030, 0.28] },

  // 3. 极坐标光环 (p0: ringBase, p1: spikeScale, p2: waveFreq, p3: barTicks)
  { id: 'plasma', label: '极坐标光环', group: '极坐标光环', engine: 'plasma', c0: [0.50, 0.48, 0.50], c1: [0.48, 0.46, 0.48], c2: [0.00, 0.33, 0.67], c3: [1.0, 1.0, 1.0], params: [0.26, 0.23, 4.2, 32] },
  { id: 'pls_corona', label: '日冕脉冲', group: '极坐标光环', engine: 'plasma', c0: [0.65, 0.25, 0.10], c1: [0.45, 0.32, 0.18], c2: [0.00, 0.10, 0.22], c3: [1.0, 0.82, 0.45], params: [0.23, 0.28, 3.6, 24] },
  { id: 'pls_sonar', label: '电子声呐', group: '极坐标光环', engine: 'plasma', c0: [0.10, 0.45, 0.62], c1: [0.18, 0.42, 0.46], c2: [0.50, 0.62, 0.74], c3: [0.65, 1.0, 1.0], params: [0.30, 0.19, 5.2, 40] },
  { id: 'pls_hole', label: '黑洞吸积', group: '极坐标光环', engine: 'plasma', c0: [0.42, 0.16, 0.52], c1: [0.50, 0.36, 0.22], c2: [0.78, 0.12, 0.42], c3: [1.0, 0.78, 0.48], params: [0.19, 0.26, 4.8, 28] },
  { id: 'pls_vinyl', label: '赛博音盘', group: '极坐标光环', engine: 'plasma', c0: [0.46, 0.22, 0.58], c1: [0.48, 0.42, 0.52], c2: [0.85, 0.38, 0.62], c3: [0.45, 1.0, 0.96], params: [0.28, 0.21, 6.0, 48] },

  // 4. 极光幕帘 (p0: freqBase, p1: amp, p2: rayFreq, p3: starThresh)
  { id: 'aurora', label: '翡翠极光', group: '极光幕帘', engine: 'aurora', c0: [0.08, 0.88, 0.66], c1: [0.24, 0.48, 0.98], c2: [0.84, 0.22, 0.92], c3: [0.015, 0.024, 0.055], params: [2.6, 0.075, 18.0, 0.945] },
  { id: 'aur_azure', label: '苍穹丝带', group: '极光幕帘', engine: 'aurora', c0: [0.15, 0.75, 1.0], c1: [0.12, 0.38, 0.92], c2: [0.52, 0.92, 0.95], c3: [0.012, 0.028, 0.075], params: [2.1, 0.09, 14.0, 0.935] },
  { id: 'aur_dusk', label: '暮色云海', group: '极光幕帘', engine: 'aurora', c0: [1.0, 0.46, 0.32], c1: [0.95, 0.24, 0.58], c2: [0.48, 0.26, 0.82], c3: [0.055, 0.022, 0.055], params: [3.1, 0.068, 12.0, 0.960] },
  { id: 'aur_violet', label: '幽紫天帷', group: '极光幕帘', engine: 'aurora', c0: [0.62, 0.28, 1.0], c1: [0.96, 0.22, 0.72], c2: [0.26, 0.52, 1.0], c3: [0.025, 0.015, 0.065], params: [2.9, 0.085, 22.0, 0.940] },
  { id: 'aur_ice', label: '幻彩冰晶', group: '极光幕帘', engine: 'aurora', c0: [0.65, 0.98, 0.95], c1: [0.38, 0.72, 1.0], c2: [0.85, 0.65, 1.0], c3: [0.02, 0.032, 0.062], params: [3.4, 0.060, 26.0, 0.928] },

  // 5. 霓虹隧道 (p0: spokes, p1: ringDens, p2: twist, p3: speed)
  { id: 'tunnel', label: '霓虹虫洞', group: '霓虹隧道', engine: 'tunnel', c0: [0.50, 0.48, 0.50], c1: [0.48, 0.46, 0.50], c2: [0.00, 0.33, 0.67], c3: [0.90, 0.95, 1.0], params: [14, 0.95, 0.28, 1.25] },
  { id: 'tun_warp', label: '超光跃迁', group: '霓虹隧道', engine: 'tunnel', c0: [0.25, 0.45, 0.62], c1: [0.45, 0.48, 0.48], c2: [0.48, 0.58, 0.78], c3: [0.95, 0.98, 1.0], params: [24, 0.45, 0.08, 2.25] },
  { id: 'tun_hex', label: '赛博管道', group: '霓虹隧道', engine: 'tunnel', c0: [0.55, 0.20, 0.50], c1: [0.48, 0.45, 0.48], c2: [0.84, 0.20, 0.52], c3: [0.40, 1.0, 0.95], params: [6, 1.15, 0.14, 1.10] },
  { id: 'tun_vortex', label: '螺旋深渊', group: '霓虹隧道', engine: 'tunnel', c0: [0.46, 0.28, 0.56], c1: [0.46, 0.44, 0.48], c2: [0.68, 0.18, 0.42], c3: [1.0, 0.78, 0.95], params: [10, 1.35, 0.85, 1.45] },
  { id: 'tun_hall', label: '镜像回廊', group: '霓虹隧道', engine: 'tunnel', c0: [0.38, 0.42, 0.48], c1: [0.38, 0.40, 0.46], c2: [0.10, 0.24, 0.55], c3: [1.0, 0.96, 0.88], params: [4, 0.65, 0.04, 0.95] },

  // 6. 流体晶格 (p0: scale, p1: edgeExp, p2: mode(0=membrane/1=facet), p3: speed)
  { id: 'voronoi', label: '虹彩晶格', group: '流体晶格', engine: 'voronoi', c0: [0.50, 0.48, 0.50], c1: [0.48, 0.46, 0.48], c2: [0.02, 0.34, 0.69], c3: [0.92, 0.96, 1.0], params: [3.6, 15.0, 0.0, 0.85] },
  { id: 'vor_lava', label: '熔岩气泡', group: '流体晶格', engine: 'voronoi', c0: [0.55, 0.16, 0.06], c1: [0.48, 0.30, 0.08], c2: [0.00, 0.10, 0.25], c3: [1.0, 0.75, 0.25], params: [2.8, 11.0, 0.0, 0.65] },
  { id: 'vor_bio', label: '深海磷光', group: '流体晶格', engine: 'voronoi', c0: [0.06, 0.36, 0.52], c1: [0.12, 0.46, 0.44], c2: [0.48, 0.62, 0.74], c3: [0.55, 1.0, 0.95], params: [4.4, 18.0, 0.0, 0.95] },
  { id: 'vor_diamond', label: '钻石切面', group: '流体晶格', engine: 'voronoi', c0: [0.45, 0.48, 0.56], c1: [0.35, 0.38, 0.44], c2: [0.55, 0.62, 0.72], c3: [1.0, 1.0, 1.0], params: [4.8, 22.0, 1.0, 0.55] },
  { id: 'vor_amber', label: '琥珀蜜蜡', group: '流体晶格', engine: 'voronoi', c0: [0.62, 0.40, 0.12], c1: [0.44, 0.28, 0.12], c2: [0.05, 0.14, 0.32], c3: [1.0, 0.88, 0.55], params: [3.1, 13.0, 1.0, 0.72] },

  // 7. 声波山脉 (p0: showSun, p1: gridSpeed, p2: ridgeAmp, p3: waveDens)
  { id: 'waveform', label: '落日山脉', group: '声波山脉', engine: 'waveform', c0: [0.98, 0.30, 0.58], c1: [0.45, 0.24, 0.95], c2: [0.12, 0.88, 0.96], c3: [0.18, 0.05, 0.22], params: [1.0, 1.25, 0.11, 7.0] },
  { id: 'wav_canyon', label: '霓虹峡谷', group: '声波山脉', engine: 'waveform', c0: [0.14, 0.95, 0.88], c1: [0.32, 0.36, 1.0], c2: [0.96, 0.22, 0.86], c3: [0.04, 0.06, 0.18], params: [1.0, 1.65, 0.13, 9.5] },
  { id: 'wav_night', label: '暗夜脉动', group: '声波山脉', engine: 'waveform', c0: [0.58, 0.65, 1.0], c1: [0.42, 0.28, 0.88], c2: [0.22, 0.85, 0.92], c3: [0.03, 0.03, 0.08], params: [0.0, 0.95, 0.14, 6.0] },
  { id: 'wav_magma', label: '炽焰荒原', group: '声波山脉', engine: 'waveform', c0: [1.0, 0.55, 0.15], c1: [0.98, 0.18, 0.35], c2: [0.52, 0.12, 0.42], c3: [0.16, 0.03, 0.06], params: [1.0, 1.35, 0.12, 8.2] },
  { id: 'wav_arctic', label: '冰原电波', group: '声波山脉', engine: 'waveform', c0: [0.72, 0.96, 1.0], c1: [0.34, 0.62, 1.0], c2: [0.68, 0.52, 1.0], c3: [0.03, 0.06, 0.14], params: [0.0, 0.85, 0.11, 10.5] },

  // 8. 水波焦散 (p0: scale, p1: speed, p2: contrast, p3: tintShift)
  { id: 'cau_ocean', label: '蔚蓝焦散', group: '水波焦散', engine: 'caustics', c0: [0.03, 0.14, 0.28], c1: [0.14, 0.72, 0.98], c2: [0.55, 0.98, 1.0], c3: [0.05, 0.36, 0.72], params: [3.2, 0.65, 3.2, 0.0] },
  { id: 'cau_berry', label: '绯色涟漪', group: '水波焦散', engine: 'caustics', c0: [0.20, 0.03, 0.14], c1: [0.98, 0.25, 0.62], c2: [1.0, 0.78, 0.88], c3: [0.58, 0.12, 0.72], params: [3.6, 0.78, 3.0, 0.2] },
  { id: 'cau_jade', label: '翡翠潭影', group: '水波焦散', engine: 'caustics', c0: [0.02, 0.16, 0.12], c1: [0.12, 0.85, 0.58], c2: [0.72, 1.0, 0.82], c3: [0.08, 0.55, 0.68], params: [2.9, 0.58, 3.4, 0.4] },
  { id: 'cau_gold', label: '暗金箔影', group: '水波焦散', engine: 'caustics', c0: [0.10, 0.06, 0.02], c1: [0.95, 0.68, 0.22], c2: [1.0, 0.92, 0.68], c3: [0.68, 0.32, 0.10], params: [3.4, 0.52, 3.6, 0.1] },
  { id: 'cau_soap', label: '幻梦肥皂', group: '水波焦散', engine: 'caustics', c0: [0.06, 0.05, 0.14], c1: [0.52, 0.78, 1.0], c2: [1.0, 0.62, 0.92], c3: [0.42, 1.0, 0.85], params: [4.1, 0.72, 2.8, 1.0] },

  // 9. 深空星云 (p0: scale, p1: swirl, p2: starThresh, p3: coreGlow)
  { id: 'neb_deep', label: '紫蓝星云', group: '深空星云', engine: 'nebula', c0: [0.02, 0.02, 0.07], c1: [0.22, 0.38, 0.96], c2: [0.78, 0.22, 0.95], c3: [0.25, 0.92, 0.98], params: [2.4, 1.2, 0.945, 0.55] },
  { id: 'neb_pillar', label: '创生之柱', group: '深空星云', engine: 'nebula', c0: [0.03, 0.04, 0.06], c1: [0.92, 0.58, 0.22], c2: [0.14, 0.72, 0.62], c3: [1.0, 0.86, 0.58], params: [2.8, 0.9, 0.938, 0.62] },
  { id: 'neb_nova', label: '红移超新星', group: '深空星云', engine: 'nebula', c0: [0.06, 0.01, 0.03], c1: [0.98, 0.18, 0.32], c2: [1.0, 0.62, 0.18], c3: [0.68, 0.16, 0.78], params: [2.1, 1.5, 0.950, 0.75] },
  { id: 'neb_pluto', label: '冥王寒雾', group: '深空星云', engine: 'nebula', c0: [0.02, 0.03, 0.05], c1: [0.32, 0.55, 0.72], c2: [0.62, 0.82, 0.92], c3: [0.42, 0.48, 0.78], params: [3.2, 0.7, 0.932, 0.42] },
  { id: 'neb_rainbow', label: '虹彩星河', group: '深空星云', engine: 'nebula', c0: [0.02, 0.02, 0.05], c1: [0.98, 0.28, 0.72], c2: [0.22, 0.86, 1.0], c3: [0.98, 0.84, 0.28], params: [2.6, 1.4, 0.940, 0.65] },

  // 10. 数字律动 (p0: style(0=rain/1=laser/2=grid), p1: cols, p2: speed, p3: sharpness)
  { id: 'mat_fall', label: '音瀑流光', group: '数字律动', engine: 'matrix', c0: [0.02, 0.04, 0.09], c1: [0.16, 0.92, 0.82], c2: [0.58, 0.30, 1.0], c3: [0.95, 0.98, 1.0], params: [0.0, 34, 1.15, 0.8] },
  { id: 'mat_laser', label: '量子扫频', group: '数字律动', engine: 'matrix', c0: [0.02, 0.02, 0.06], c1: [0.98, 0.22, 0.64], c2: [0.22, 0.84, 1.0], c3: [1.0, 1.0, 1.0], params: [1.0, 18, 1.35, 1.0] },
  { id: 'mat_grid', label: '律动方阵', group: '数字律动', engine: 'matrix', c0: [0.03, 0.02, 0.06], c1: [0.28, 0.98, 0.65], c2: [0.98, 0.78, 0.22], c3: [0.98, 0.25, 0.55], params: [2.0, 22, 0.95, 0.7] },
  { id: 'mat_rain', label: '赛博雨夜', group: '数字律动', engine: 'matrix', c0: [0.015, 0.03, 0.07], c1: [0.12, 0.78, 0.98], c2: [0.42, 0.48, 0.95], c3: [0.82, 0.95, 1.0], params: [0.0, 48, 1.55, 1.2] },
  { id: 'mat_pulse', label: '炽红节拍', group: '数字律动', engine: 'matrix', c0: [0.05, 0.01, 0.02], c1: [1.0, 0.16, 0.28], c2: [1.0, 0.52, 0.18], c3: [1.0, 0.90, 0.82], params: [2.0, 16, 1.10, 0.9] },
]

export const FX_PRESET_MAP: ReadonlyMap<string, FxPreset> = new Map(
  FX_PRESETS.map((p) => [p.id, p]),
)

export function isConcreteFxId(id: string): boolean {
  return FX_PRESET_MAP.has(id)
}

export function shuffleBagIds(
  ids: readonly string[],
  avoidFirst?: string | null,
  rand: () => number = Math.random,
): string[] {
  const bag = [...ids]
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    const tmp = bag[i]
    bag[i] = bag[j]
    bag[j] = tmp
  }
  if (avoidFirst && bag.length > 1 && bag[0] === avoidFirst) {
    const swapIdx = 1 + Math.floor(rand() * (bag.length - 1))
    const tmp = bag[0]
    bag[0] = bag[swapIdx]
    bag[swapIdx] = tmp
  }
  return bag
}

export function drawNextFromShuffleBag(
  currentBag: readonly string[],
  lastId?: string | null,
  rand: () => number = Math.random,
): { nextId: string; remainingBag: string[] } {
  const allIds = FX_PRESETS.map((p) => p.id)
  const validBag = currentBag.filter((id) => FX_PRESET_MAP.has(id) && id !== lastId)
  const bag = validBag.length > 0 ? [...validBag] : shuffleBagIds(allIds, lastId, rand)
  const nextId = bag.shift() ?? allIds[0]
  return { nextId, remainingBag: bag }
}
