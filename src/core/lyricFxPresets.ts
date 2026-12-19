import { FX_EXTRA_PRESETS } from './lyricFxExtra'
import { getLabEngineSpec, LAB_ENGINE_IDS, LAB_GROUPS } from './shaderLab'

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
  '熔光球',
  '流光大理石',
  '圣光辐射',
  '丝绸波浪',
  '光斑浮游',
  '莫尔迷宫',
  '曼德拉分形',
  '超维褶皱',
  '彩虹铁磁',
  '迷幻漩涡',
  '陀螺虫洞',
  '奇点视界',
  '无限镜塔',
  '极幻云渊',
  '碎镜回路',
  ...LAB_GROUPS,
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

  // 11. 熔光球 (p0: ballCount, p1: ballSize, p2: speed, p3: ambientGlow)
  { id: 'meta_lava', label: '熔岩灯', group: '熔光球', engine: 'metaball', c0: [0.04, 0.01, 0.02], c1: [1.0, 0.30, 0.18], c2: [1.0, 0.62, 0.15], c3: [1.0, 0.85, 0.55], params: [6, 0.12, 0.55, 0.8] },
  { id: 'meta_ocean', label: '深海水母', group: '熔光球', engine: 'metaball', c0: [0.01, 0.03, 0.07], c1: [0.15, 0.55, 1.0], c2: [0.35, 0.90, 0.95], c3: [0.70, 0.55, 1.0], params: [5, 0.13, 0.45, 0.9] },
  { id: 'meta_candy', label: '糖果泡泡', group: '熔光球', engine: 'metaball', c0: [0.05, 0.02, 0.08], c1: [1.0, 0.40, 0.75], c2: [0.45, 0.55, 1.0], c3: [0.55, 1.0, 0.85], params: [7, 0.10, 0.65, 0.7] },
  { id: 'meta_toxic', label: '荧光毒液', group: '熔光球', engine: 'metaball', c0: [0.01, 0.05, 0.03], c1: [0.45, 1.0, 0.25], c2: [0.15, 0.85, 0.70], c3: [0.95, 1.0, 0.40], params: [5, 0.14, 0.5, 0.85] },

  // 12. 流光大理石 (p0: scale, p1: warpAmount, p2: speed, p3: veinDensity)
  { id: 'mar_ink', label: '水墨流云', group: '流光大理石', engine: 'marble', c0: [0.02, 0.02, 0.03], c1: [0.22, 0.24, 0.30], c2: [0.45, 0.50, 0.60], c3: [0.90, 0.92, 1.0], params: [1.1, 1.2, 0.5, 0.7] },
  { id: 'mar_jade', label: '翡翠云纹', group: '流光大理石', engine: 'marble', c0: [0.01, 0.06, 0.04], c1: [0.06, 0.38, 0.28], c2: [0.20, 0.70, 0.50], c3: [0.85, 1.0, 0.80], params: [1.2, 1.4, 0.45, 0.8] },
  { id: 'mar_gold', label: '鎏金大理石', group: '流光大理石', engine: 'marble', c0: [0.04, 0.03, 0.02], c1: [0.35, 0.18, 0.08], c2: [0.80, 0.50, 0.20], c3: [1.0, 0.88, 0.55], params: [1.3, 1.3, 0.4, 0.9] },
  { id: 'mar_rose', label: '玫瑰流沙', group: '流光大理石', engine: 'marble', c0: [0.05, 0.01, 0.04], c1: [0.55, 0.12, 0.38], c2: [0.90, 0.35, 0.60], c3: [1.0, 0.80, 0.85], params: [1.0, 1.5, 0.5, 0.7] },

  // 13. 圣光辐射 (p0: rayCount (even), p1: rotateSpeed, p2: sunSize, p3: sharpness)
  { id: 'ray_holy', label: '圣光降临', group: '圣光辐射', engine: 'rays', c0: [0.03, 0.03, 0.07], c1: [0.55, 0.65, 1.0], c2: [1.0, 0.85, 0.55], c3: [1.0, 0.97, 0.85], params: [14, 0.12, 0.06, 0.5] },
  { id: 'ray_sunset', label: '落日余晖', group: '圣光辐射', engine: 'rays', c0: [0.05, 0.02, 0.04], c1: [0.95, 0.30, 0.35], c2: [1.0, 0.65, 0.25], c3: [1.0, 0.90, 0.60], params: [18, 0.08, 0.09, 0.4] },
  { id: 'ray_neon', label: '霓虹聚光', group: '圣光辐射', engine: 'rays', c0: [0.02, 0.01, 0.06], c1: [0.95, 0.20, 0.80], c2: [0.20, 0.85, 1.0], c3: [1.0, 1.0, 1.0], params: [24, 0.25, 0.04, 0.8] },
  { id: 'ray_ice', label: '极昼寒光', group: '圣光辐射', engine: 'rays', c0: [0.01, 0.04, 0.08], c1: [0.40, 0.80, 1.0], c2: [0.80, 0.95, 1.0], c3: [1.0, 1.0, 1.0], params: [10, 0.06, 0.07, 0.3] },

  // 14. 丝绸波浪 (p0: layers, p1: amplitude, p2: speed, p3: thickness)
  { id: 'silk_aurora', label: '流光绸缎', group: '丝绸波浪', engine: 'silk', c0: [0.02, 0.03, 0.07], c1: [0.20, 0.80, 0.90], c2: [0.60, 0.40, 1.0], c3: [1.0, 0.50, 0.80], params: [6, 0.07, 0.55, 0.018] },
  { id: 'silk_ember', label: '余烬丝带', group: '丝绸波浪', engine: 'silk', c0: [0.05, 0.01, 0.01], c1: [1.0, 0.25, 0.15], c2: [1.0, 0.60, 0.20], c3: [1.0, 0.90, 0.50], params: [5, 0.09, 0.45, 0.022] },
  { id: 'silk_mist', label: '薄雾轻纱', group: '丝绸波浪', engine: 'silk', c0: [0.03, 0.04, 0.06], c1: [0.55, 0.70, 0.95], c2: [0.80, 0.85, 1.0], c3: [0.95, 0.80, 0.90], params: [8, 0.05, 0.35, 0.014] },
  { id: 'silk_forest', label: '林间暮光', group: '丝绸波浪', engine: 'silk', c0: [0.01, 0.04, 0.03], c1: [0.20, 0.80, 0.50], c2: [0.70, 0.90, 0.30], c3: [0.40, 0.90, 0.90], params: [6, 0.08, 0.5, 0.02] },

  // 15. 光斑浮游 (p0: density, p1: bokehSize, p2: driftSpeed, p3: unused)
  { id: 'bok_city', label: '都市夜景', group: '光斑浮游', engine: 'bokeh', c0: [0.02, 0.02, 0.05], c1: [1.0, 0.60, 0.25], c2: [0.30, 0.60, 1.0], c3: [1.0, 0.30, 0.60], params: [4.5, 0.85, 0.5, 0] },
  { id: 'bok_snow', label: '暖冬雪光', group: '光斑浮游', engine: 'bokeh', c0: [0.04, 0.03, 0.04], c1: [1.0, 0.85, 0.60], c2: [1.0, 0.95, 0.90], c3: [0.90, 0.55, 0.55], params: [5.5, 0.7, 0.35, 0] },
  { id: 'bok_dream', label: '梦幻泡影', group: '光斑浮游', engine: 'bokeh', c0: [0.04, 0.02, 0.08], c1: [0.70, 0.40, 1.0], c2: [0.40, 0.80, 1.0], c3: [1.0, 0.60, 0.90], params: [4.0, 1.0, 0.6, 0] },
  { id: 'bok_firefly', label: '萤火之森', group: '光斑浮游', engine: 'bokeh', c0: [0.01, 0.04, 0.02], c1: [0.70, 1.0, 0.30], c2: [0.90, 1.0, 0.60], c3: [0.40, 0.90, 0.50], params: [6.0, 0.55, 0.4, 0] },

  // 16. 莫尔迷宫 (p0: freq, p1: speed, p2: angleSpread, p3: chromaShift)
  { id: 'moi_acid', label: '酸蚀莫尔', group: '莫尔迷宫', engine: 'moire', c0: [0.50, 0.48, 0.50], c1: [0.48, 0.48, 0.48], c2: [0.00, 0.33, 0.67], c3: [1.0, 0.96, 0.85], params: [30, 0.85, 0.95, 0.22] },
  { id: 'moi_violet', label: '紫电干涉', group: '莫尔迷宫', engine: 'moire', c0: [0.42, 0.26, 0.58], c1: [0.50, 0.42, 0.44], c2: [0.68, 0.22, 0.52], c3: [0.70, 0.95, 1.0], params: [36, 1.05, 1.25, 0.28] },
  { id: 'moi_crimson', label: '赤焰波纹', group: '莫尔迷宫', engine: 'moire', c0: [0.58, 0.20, 0.24], c1: [0.42, 0.34, 0.28], c2: [0.02, 0.14, 0.42], c3: [1.0, 0.82, 0.45], params: [26, 0.72, 0.75, 0.20] },
  { id: 'moi_opart', label: '赛博迷阵', group: '莫尔迷宫', engine: 'moire', c0: [0.22, 0.46, 0.56], c1: [0.52, 0.46, 0.46], c2: [0.48, 0.82, 0.16], c3: [1.0, 0.55, 0.95], params: [42, 1.15, 1.55, 0.32] },

  // 17. 曼德拉分形 (p0: zoom, p1: speed, p2: orbitRadius, p3: foldSegments)
  { id: 'frc_julia', label: '朱利亚幻境', group: '曼德拉分形', engine: 'fractal', c0: [0.50, 0.46, 0.52], c1: [0.48, 0.48, 0.46], c2: [0.05, 0.38, 0.72], c3: [1.0, 0.95, 1.0], params: [2.2, 0.48, 0.788, 0] },
  { id: 'frc_gold', label: '黄金螺旋', group: '曼德拉分形', engine: 'fractal', c0: [0.54, 0.34, 0.18], c1: [0.46, 0.38, 0.28], c2: [0.00, 0.12, 0.30], c3: [1.0, 0.90, 0.55], params: [1.95, 0.36, 0.74, 0] },
  { id: 'frc_toxic', label: '毒液分形', group: '曼德拉分形', engine: 'fractal', c0: [0.22, 0.52, 0.34], c1: [0.46, 0.48, 0.44], c2: [0.30, 0.62, 0.92], c3: [0.85, 1.0, 0.35], params: [2.35, 0.58, 0.77, 6] },
  { id: 'frc_lotus', label: '涅槃莲界', group: '曼德拉分形', engine: 'fractal', c0: [0.52, 0.30, 0.48], c1: [0.48, 0.46, 0.48], c2: [0.80, 0.15, 0.48], c3: [1.0, 0.85, 0.92], params: [2.05, 0.42, 0.76, 8] },

  // 18. 超维褶皱 (p0: scale, p1: foldOffset, p2: speed, p3: twistAngle)
  { id: 'hyp_dmt', label: 'DMT超空间', group: '超维褶皱', engine: 'hypergrid', c0: [0.50, 0.46, 0.50], c1: [0.48, 0.48, 0.48], c2: [0.00, 0.33, 0.67], c3: [1.0, 0.98, 0.85], params: [1.45, 0.72, 0.62, 0.55] },
  { id: 'hyp_temple', label: '霓虹神殿', group: '超维褶皱', engine: 'hypergrid', c0: [0.48, 0.24, 0.54], c1: [0.48, 0.42, 0.46], c2: [0.76, 0.14, 0.48], c3: [0.40, 1.0, 0.95], params: [1.65, 0.64, 0.48, 0.35] },
  { id: 'hyp_chrome', label: '铬银棱面', group: '超维褶皱', engine: 'hypergrid', c0: [0.36, 0.42, 0.52], c1: [0.44, 0.46, 0.48], c2: [0.42, 0.58, 0.82], c3: [1.0, 1.0, 1.0], params: [1.30, 0.80, 0.52, 0.78] },
  { id: 'hyp_hive', label: '幻紫虫巢', group: '超维褶皱', engine: 'hypergrid', c0: [0.40, 0.26, 0.56], c1: [0.50, 0.40, 0.44], c2: [0.62, 0.34, 0.08], c3: [1.0, 0.55, 0.88], params: [1.85, 0.58, 0.74, 1.05] },

  // 19. 彩虹铁磁 (p0: waveFreq, p1: speed, p2: bumpHeight, p3: tintMix)
  { id: 'fer_mercury', label: '液态汞虹', group: '彩虹铁磁', engine: 'ferro', c0: [0.03, 0.03, 0.05], c1: [0.95, 0.32, 0.85], c2: [0.22, 0.92, 1.0], c3: [1.0, 0.86, 0.35], params: [5.5, 0.75, 2.2, 0.28] },
  { id: 'fer_oil', label: '油膜迷幻', group: '彩虹铁磁', engine: 'ferro', c0: [0.02, 0.02, 0.04], c1: [0.35, 0.95, 0.62], c2: [0.65, 0.28, 1.0], c3: [1.0, 0.42, 0.32], params: [6.8, 0.62, 2.6, 0.12] },
  { id: 'fer_foil', label: '棱光锡箔', group: '彩虹铁磁', engine: 'ferro', c0: [0.04, 0.04, 0.06], c1: [0.75, 0.88, 1.0], c2: [1.0, 0.68, 0.92], c3: [0.62, 1.0, 0.92], params: [4.4, 0.52, 1.9, 0.45] },
  { id: 'fer_molten', label: '炽热霓虹汞', group: '彩虹铁磁', engine: 'ferro', c0: [0.05, 0.015, 0.02], c1: [1.0, 0.22, 0.42], c2: [1.0, 0.72, 0.18], c3: [0.45, 0.95, 1.0], params: [6.0, 0.92, 2.8, 0.42] },

  // 20. 迷幻漩涡 (p0: arms, p1: twist, p2: speed, p3: waveAmp)
  { id: 'wrp_acid', label: '迷幻漩涡', group: '迷幻漩涡', engine: 'warp', c0: [0.50, 0.48, 0.50], c1: [0.48, 0.48, 0.48], c2: [0.00, 0.33, 0.67], c3: [1.0, 0.98, 0.9], params: [6, 3.2, 0.68, 1.6] },
  { id: 'wrp_rave', label: '荧光迷途', group: '迷幻漩涡', engine: 'warp', c0: [0.28, 0.48, 0.56], c1: [0.50, 0.48, 0.46], c2: [0.45, 0.78, 0.12], c3: [1.0, 0.35, 0.85], params: [8, 4.4, 0.92, 2.2] },
  { id: 'wrp_candy', label: '糖果旋风', group: '迷幻漩涡', engine: 'warp', c0: [0.56, 0.36, 0.54], c1: [0.44, 0.44, 0.46], c2: [0.88, 0.22, 0.58], c3: [0.65, 1.0, 0.96], params: [5, 2.6, 0.56, 1.3] },
  { id: 'wrp_pupil', label: '黑洞幻瞳', group: '迷幻漩涡', engine: 'warp', c0: [0.42, 0.18, 0.36], c1: [0.48, 0.38, 0.32], c2: [0.02, 0.20, 0.56], c3: [1.0, 0.78, 0.32], params: [10, 5.2, 0.78, 1.9] },

  // 21. 陀螺虫洞 (p0: speed, p1: gyroidScale, p2: carveRadius, p3: glow)
  { id: 'gyr_cyber', label: '霓虹陀螺穴', group: '陀螺虫洞', engine: 'gyroid', c0: [0.46, 0.44, 0.52], c1: [0.50, 0.46, 0.48], c2: [0.00, 0.33, 0.67], c3: [0.95, 0.98, 1.0], params: [1.15, 2.35, 1.55, 0.95] },
  { id: 'gyr_magma', label: '熔岩菌窟', group: '陀螺虫洞', engine: 'gyroid', c0: [0.55, 0.20, 0.12], c1: [0.45, 0.34, 0.18], c2: [0.00, 0.10, 0.28], c3: [1.0, 0.88, 0.42], params: [0.90, 2.65, 1.48, 1.05] },
  { id: 'gyr_coral', label: '幽蓝珊瑚洞', group: '陀螺虫洞', engine: 'gyroid', c0: [0.18, 0.46, 0.58], c1: [0.40, 0.46, 0.44], c2: [0.46, 0.68, 0.84], c3: [0.65, 1.0, 0.98], params: [0.80, 2.15, 1.68, 0.90] },
  { id: 'gyr_gold', label: '黄金圣骸窟', group: '陀螺虫洞', engine: 'gyroid', c0: [0.52, 0.36, 0.20], c1: [0.46, 0.38, 0.32], c2: [0.04, 0.16, 0.40], c3: [1.0, 0.94, 0.72], params: [0.75, 2.45, 1.58, 0.92] },

  // 22. 奇点视界 (p0: tilt, p1: gravityMass, p2: diskSpin, p3: diskRadius)
  { id: 'sng_gargantua', label: '卡冈图雅', group: '奇点视界', engine: 'singularity', c0: [0.02, 0.015, 0.03], c1: [1.0, 0.56, 0.18], c2: [0.92, 0.18, 0.08], c3: [1.0, 0.94, 0.74], params: [0.22, 1.38, 0.68, 3.25] },
  { id: 'sng_neon', label: '霓虹奇点', group: '奇点视界', engine: 'singularity', c0: [0.02, 0.01, 0.05], c1: [0.98, 0.22, 0.78], c2: [0.22, 0.55, 1.0], c3: [0.62, 1.0, 0.98], params: [0.28, 1.42, 0.82, 3.40] },
  { id: 'sng_cryo', label: '冰蓝视界', group: '奇点视界', engine: 'singularity', c0: [0.01, 0.02, 0.05], c1: [0.28, 0.78, 1.0], c2: [0.16, 0.32, 0.95], c3: [0.92, 0.98, 1.0], params: [0.19, 1.34, 0.58, 3.15] },
  { id: 'sng_void', label: '紫曜吞星', group: '奇点视界', engine: 'singularity', c0: [0.025, 0.01, 0.04], c1: [0.76, 0.26, 1.0], c2: [0.98, 0.28, 0.45], c3: [1.0, 0.84, 0.96], params: [0.25, 1.45, 0.74, 3.50] },

  // 23. 无限镜塔 (p0: speed, p1: cellSize, p2: corridorTwist, p3: glow)
  { id: 'prc_core', label: '超维晶廊', group: '无限镜塔', engine: 'prismcube', c0: [0.46, 0.44, 0.50], c1: [0.50, 0.46, 0.48], c2: [0.00, 0.33, 0.67], c3: [1.0, 0.98, 1.0], params: [1.15, 2.35, 0.14, 0.95] },
  { id: 'prc_cathedral', label: '赛博圣堂', group: '无限镜塔', engine: 'prismcube', c0: [0.48, 0.22, 0.52], c1: [0.48, 0.42, 0.48], c2: [0.78, 0.16, 0.50], c3: [0.42, 1.0, 0.96], params: [0.95, 2.55, 0.08, 1.00] },
  { id: 'prc_emerald', label: '翡翠矩阵', group: '无限镜塔', engine: 'prismcube', c0: [0.18, 0.50, 0.38], c1: [0.42, 0.48, 0.42], c2: [0.28, 0.60, 0.85], c3: [0.85, 1.0, 0.72], params: [1.30, 2.20, 0.20, 0.92] },
  { id: 'prc_reactor', label: '赤红反应堆', group: '无限镜塔', engine: 'prismcube', c0: [0.58, 0.20, 0.24], c1: [0.42, 0.36, 0.28], c2: [0.02, 0.12, 0.34], c3: [1.0, 0.86, 0.42], params: [1.45, 2.10, 0.26, 1.05] },

  // 24. 极幻云渊 (p0: speed, p1: freq, p2: density, p3: lightningAmt)
  { id: 'prt_storm', label: '雷暴云渊', group: '极幻云渊', engine: 'protean', c0: [0.02, 0.025, 0.06], c1: [0.28, 0.46, 0.98], c2: [0.82, 0.24, 0.95], c3: [0.78, 0.96, 1.0], params: [0.75, 1.05, 1.45, 0.75] },
  { id: 'prt_ember', label: '火烧天穹', group: '极幻云渊', engine: 'protean', c0: [0.06, 0.015, 0.02], c1: [1.0, 0.28, 0.18], c2: [1.0, 0.68, 0.20], c3: [1.0, 0.95, 0.68], params: [0.62, 1.15, 1.55, 0.62] },
  { id: 'prt_prism', label: '极光幻雾', group: '极幻云渊', engine: 'protean', c0: [0.015, 0.03, 0.05], c1: [0.18, 0.92, 0.78], c2: [0.68, 0.32, 1.0], c3: [1.0, 0.72, 0.94], params: [0.68, 0.98, 1.38, 0.55] },
  { id: 'prt_violet', label: '幽紫星岚', group: '极幻云渊', engine: 'protean', c0: [0.03, 0.015, 0.06], c1: [0.62, 0.24, 1.0], c2: [0.98, 0.28, 0.66], c3: [0.85, 0.88, 1.0], params: [0.82, 1.12, 1.48, 0.85] },

  // 25. 碎镜回路 (p0: scale, p1: speed, p2: tubeSharpness, p3: rotSpeed)
  { id: 'tru_neon', label: '流光回路', group: '碎镜回路', engine: 'truchet', c0: [0.48, 0.46, 0.52], c1: [0.50, 0.46, 0.48], c2: [0.00, 0.33, 0.67], c3: [1.0, 0.98, 1.0], params: [3.2, 0.72, 20.0, 0.08] },
  { id: 'tru_acid', label: '毒酸电路', group: '碎镜回路', engine: 'truchet', c0: [0.24, 0.52, 0.36], c1: [0.46, 0.48, 0.44], c2: [0.34, 0.68, 0.14], c3: [0.92, 1.0, 0.35], params: [3.8, 0.88, 22.0, 0.12] },
  { id: 'tru_glass', label: '琉璃拼图', group: '碎镜回路', engine: 'truchet', c0: [0.32, 0.46, 0.58], c1: [0.44, 0.46, 0.48], c2: [0.48, 0.72, 0.92], c3: [1.0, 0.92, 0.98], params: [2.8, 0.58, 18.0, 0.05] },
  { id: 'tru_rune', label: '绯金符文', group: '碎镜回路', engine: 'truchet', c0: [0.54, 0.24, 0.22], c1: [0.46, 0.38, 0.30], c2: [0.02, 0.14, 0.36], c3: [1.0, 0.88, 0.48], params: [3.5, 0.65, 21.0, 0.07] },
  ...FX_EXTRA_PRESETS,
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
    const lifted: RgbVec = [clamp01(c[0] * k), clamp01(c[1] * k), clamp01(c[2] * k)]
    return lifted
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

  if (engine === 'kaleidoscope' || engine === 'plasma' || engine === 'tunnel' || engine === 'voronoi' || engine === 'moire' || engine === 'fractal' || engine === 'hypergrid' || engine === 'warp' || engine === 'gyroid' || engine === 'prismcube' || engine === 'truchet') {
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

  if (engine === 'metaball' || engine === 'marble' || engine === 'rays' || engine === 'silk' || engine === 'bokeh' || engine === 'ferro' || engine === 'singularity' || engine === 'protean') {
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
