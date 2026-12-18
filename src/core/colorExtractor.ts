interface ThemePalette {
  accent: string
  accentRgb: string
  accentFg: string
  ambientRgb: string
}

export interface AdaptiveTheme {
  dark: ThemePalette
  light: ThemePalette
}

export const DEFAULT_THEME: AdaptiveTheme = {
  dark: {
    accent: '#fa2d48',
    accentRgb: '250, 45, 72',
    accentFg: '#ffffff',
    ambientRgb: '250, 45, 72',
  },
  light: {
    accent: '#d61e3c',
    accentRgb: '214, 30, 60',
    accentFg: '#ffffff',
    ambientRgb: '214, 30, 60',
  },
}

export const DEFAULT_FLUID_PALETTE: [number, number, number][] = [
  [250, 45, 72],
  [120, 40, 140],
  [35, 90, 190],
  [220, 80, 110],
]

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  let h = 0
  let s = 0

  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0)
        break
      case gn:
        h = (bn - rn) / d + 2
        break
      case bn:
        h = (rn - gn) / d + 4
        break
    }
    h /= 6
  }
  return [h, s, l]
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255)
    return [v, v, v]
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tn = t
    if (tn < 0) tn += 1
    if (tn > 1) tn -= 1
    if (tn < 1 / 6) return p + (q - p) * 6 * tn
    if (tn < 1 / 2) return q
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6
    return p
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ]
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

function relLuminance(r: number, g: number, b: number): number {
  const toLin = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b)
}

function contrastRatio(l1: number, l2: number): number {
  const hi = Math.max(l1, l2)
  const lo = Math.min(l1, l2)
  return (hi + 0.05) / (lo + 0.05)
}

let overrideAmbientIntensity = 1
let lastAdaptiveTheme: AdaptiveTheme = DEFAULT_THEME
let lastResolvedTheme: 'light' | 'dark' = 'dark'

export function setAmbientIntensityOverride(ambientIntensity: number): void {
  overrideAmbientIntensity = Number.isFinite(ambientIntensity)
    ? Math.max(0, Math.min(2, ambientIntensity))
    : 1
}

export function reapplyCurrentAdaptiveTheme(): void {
  if (typeof document === 'undefined') return
  applyAdaptiveTheme(lastAdaptiveTheme, lastResolvedTheme)
}

export function applyAdaptiveTheme(
  theme: AdaptiveTheme,
  resolvedTheme: 'light' | 'dark' = 'dark',
): void {
  lastAdaptiveTheme = theme
  lastResolvedTheme = resolvedTheme
  const root = document.documentElement
  const palette = resolvedTheme === 'light' ? theme.light : theme.dark
  root.style.setProperty('--am-accent', palette.accent)
  root.style.setProperty('--am-accent-rgb', palette.accentRgb)
  root.style.setProperty('--am-accent-fg', palette.accentFg)
  root.style.setProperty('--am-ambient-rgb', palette.ambientRgb)
  const ambientOpacity =
    resolvedTheme === 'light'
      ? 0.06
      : Number((0.12 * overrideAmbientIntensity).toFixed(4))
  root.style.setProperty('--am-ambient-opacity', String(ambientOpacity))
}

interface ColorBucket {
  rSum: number
  gSum: number
  bSum: number
  count: number
}

function analyzeCoverBuckets(coverUrl: string): Promise<ColorBucket[]> {
  if (!coverUrl) return Promise.resolve([])
  const smallUrl = coverUrl.replace(/(param=|thumbnail=)\d+y\d+/, '$164y64')

  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'

    img.onload = () => {
      try {
        const size = 48
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) {
          resolve([])
          return
        }

        ctx.drawImage(img, 0, 0, size, size)
        const { data } = ctx.getImageData(0, 0, size, size)
        const buckets = new Map<number, ColorBucket>()

        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 128) continue
          const r = data[i]
          const g = data[i + 1]
          const b = data[i + 2]
          const [, , l] = rgbToHsl(r, g, b)
          if (l < 0.08 || l > 0.92) continue

          const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
          const bucket = buckets.get(key)
          if (bucket) {
            bucket.rSum += r
            bucket.gSum += g
            bucket.bSum += b
            bucket.count += 1
          } else {
            buckets.set(key, { rSum: r, gSum: g, bSum: b, count: 1 })
          }
        }

        resolve([...buckets.values()])
      } catch {
        resolve([])
      }
    }

    img.onerror = () => resolve([])
    img.src = smallUrl
  })
}

export async function extractThemeFromCover(coverUrl: string): Promise<AdaptiveTheme> {
  const buckets = await analyzeCoverBuckets(coverUrl)
  if (buckets.length === 0) return DEFAULT_THEME

  let bestAccent: [number, number, number] | null = null
  let bestAccentScore = -1
  let bestAmbient: [number, number, number] | null = null
  let bestAmbientCount = -1

  for (const bucket of buckets) {
    const r = Math.round(bucket.rSum / bucket.count)
    const g = Math.round(bucket.gSum / bucket.count)
    const b = Math.round(bucket.bSum / bucket.count)
    const [, s, l] = rgbToHsl(r, g, b)

    if (bucket.count > bestAmbientCount) {
      bestAmbientCount = bucket.count
      bestAmbient = [r, g, b]
    }

    const lumaScore = 1 - Math.abs(l - 0.52) * 1.4
    const score = (s * 0.68 + Math.max(0, lumaScore) * 0.32) * Math.sqrt(bucket.count)
    if (score > bestAccentScore) {
      bestAccentScore = score
      bestAccent = [r, g, b]
    }
  }

  const [ar, ag, ab] = bestAccent ?? [250, 45, 72]
  const [ah, as, al] = rgbToHsl(ar, ag, ab)

  if (as < 0.14) {
    return DEFAULT_THEME
  }

  const darkS = clamp(as, 0.62, 0.88)
  const darkL = clamp(al, 0.54, 0.66)
  const [dR, dG, dB] = hslToRgb(ah, darkS, darkL)
  const darkFg = contrastRatio(relLuminance(dR, dG, dB), 1) >= 2.8 ? '#ffffff' : '#111111'

  let lightL = clamp(al, 0.34, 0.46)
  const lightS = clamp(as, 0.68, 0.92)
  let [lR, lG, lB] = hslToRgb(ah, lightS, lightL)
  while (lightL > 0.24 && contrastRatio(relLuminance(lR, lG, lB), 1) < 4.5) {
    lightL -= 0.03
    ;[lR, lG, lB] = hslToRgb(ah, lightS, lightL)
  }

  const [mr, mg, mb] = bestAmbient ?? [dR, dG, dB]
  const [mh, ms, ml] = rgbToHsl(mr, mg, mb)
  const [ambDR, ambDG, ambDB] = hslToRgb(
    mh,
    ms < 0.1 ? ms : clamp(ms, 0.35, 0.72),
    clamp(ml, 0.38, 0.55),
  )
  const [ambLR, ambLG, ambLB] = hslToRgb(
    mh,
    ms < 0.1 ? ms : clamp(ms, 0.45, 0.78),
    clamp(ml, 0.42, 0.58),
  )

  return {
    dark: {
      accent: `rgb(${dR}, ${dG}, ${dB})`,
      accentRgb: `${dR}, ${dG}, ${dB}`,
      accentFg: darkFg,
      ambientRgb: `${ambDR}, ${ambDG}, ${ambDB}`,
    },
    light: {
      accent: `rgb(${lR}, ${lG}, ${lB})`,
      accentRgb: `${lR}, ${lG}, ${lB}`,
      accentFg: '#ffffff',
      ambientRgb: `${ambLR}, ${ambLG}, ${ambLB}`,
    },
  }
}

export async function extractFluidPalette(coverUrl: string): Promise<[number, number, number][]> {
  const buckets = await analyzeCoverBuckets(coverUrl)
  if (buckets.length === 0) return DEFAULT_FLUID_PALETTE

  const scored = buckets
    .map((b) => {
      const r = Math.round(b.rSum / b.count)
      const g = Math.round(b.gSum / b.count)
      const bb = Math.round(b.bSum / b.count)
      const [h, s, l] = rgbToHsl(r, g, bb)
      const score = (s * 0.6 + 0.4) * Math.sqrt(b.count)
      return { r, g, b: bb, h, s, l, score }
    })
    .sort((a, b) => b.score - a.score)

  const picked: typeof scored = []
  for (const cand of scored) {
    if (picked.length >= 4) break
    const distinct = picked.every((p) => {
      const dh = Math.min(Math.abs(p.h - cand.h), 1 - Math.abs(p.h - cand.h))
      return dh > 0.08 || Math.abs(p.l - cand.l) > 0.18
    })
    if (distinct || picked.length === 0) {
      picked.push(cand)
    }
  }

  while (picked.length < 4) {
    const base = picked[picked.length - 1] ?? { h: 0.95, s: 0.7, l: 0.45 }
    const shiftedH = (base.h + 0.12 * picked.length) % 1
    const [r, g, b] = hslToRgb(shiftedH, clamp(base.s, 0.45, 0.8), clamp(base.l, 0.3, 0.52))
    picked.push({ r, g, b, h: shiftedH, s: base.s, l: base.l, score: 0 })
  }

  return picked.map((p) => {
    const [r, g, b] = hslToRgb(
      p.h,
      p.s < 0.1 ? p.s : clamp(p.s, 0.45, 0.85),
      clamp(p.l, 0.28, 0.54),
    )
    return [r, g, b]
  })
}
