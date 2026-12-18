export type PosterThemeId = 'fluid' | 'paper' | 'vinyl'

export interface PosterLyricItem {
  text: string
  translation?: string
}

export interface PosterRenderOptions {
  songName: string
  artistsText: string
  albumName?: string
  coverUrl?: string
  lines: PosterLyricItem[]
  theme: PosterThemeId
  showTranslation: boolean
  showCoverMeta: boolean
  accentRgb?: string
  dateLabel?: string
}

export const POSTER_THEMES: readonly { id: PosterThemeId; label: string; desc: string }[] = [
  { id: 'fluid', label: '沉浸流光', desc: '提取封面色调晕染深色背景' },
  { id: 'paper', label: '极简白纸', desc: 'Apple Music 浅色留白排版' },
  { id: 'vinyl', label: '黑胶深夜', desc: '哑光暗黑搭配黑胶纹理' },
]

export function wrapPosterText(
  text: string,
  maxWidth: number,
  measure: (segment: string) => number,
): string[] {
  const result: string[] = []
  const paragraphs = text.split(/\r?\n/)
  for (const para of paragraphs) {
    const trimmed = para.trim()
    if (!trimmed) continue
    let current = ''
    for (const ch of Array.from(trimmed)) {
      const candidate = current + ch
      if (current && measure(candidate) > maxWidth) {
        result.push(current.trimEnd())
        current = ch === ' ' ? '' : ch
      } else {
        current = candidate
      }
    }
    if (current.trimEnd()) result.push(current.trimEnd())
  }
  return result
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function loadCoverImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    let settled = false
    const finish = (res: HTMLImageElement | null) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      resolve(res)
    }
    const timer = window.setTimeout(() => finish(null), 5000)
    img.crossOrigin = 'anonymous'
    img.onload = () => finish(img)
    img.onerror = () => finish(null)
    img.src = url
  })
}

function sampleDominantRgb(img: HTMLImageElement | null): [number, number, number] {
  if (!img) return [250, 45, 72]
  try {
    const probe = document.createElement('canvas')
    probe.width = 24
    probe.height = 24
    const pctx = probe.getContext('2d')
    if (!pctx) return [250, 45, 72]
    pctx.drawImage(img, 0, 0, 24, 24)
    const { data } = pctx.getImageData(0, 0, 24, 24)
    let rSum = 0
    let gSum = 0
    let bSum = 0
    let totalW = 0
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      const max = Math.max(r, g, b)
      const min = Math.min(r, g, b)
      const weight = 1 + (max - min) / 64
      rSum += r * weight
      gSum += g * weight
      bSum += b * weight
      totalW += weight
    }
    if (totalW <= 0) return [250, 45, 72]
    return [
      Math.round(rSum / totalW),
      Math.round(gSum / totalW),
      Math.round(bSum / totalW),
    ]
  } catch {
    return [250, 45, 72]
  }
}

function formatPosterDate(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`
}

export async function renderLyricPosterToDataUrl(
  options: PosterRenderOptions,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const logicalW = 480
  const padX = 36
  const padTop = 36
  const padBottom = 32
  const contentW = logicalW - padX * 2
  const coverSize = 86

  const coverImg = options.showCoverMeta && options.coverUrl
    ? await loadCoverImage(options.coverUrl)
    : null
  const [domR, domG, domB] = sampleDominantRgb(coverImg)

  const measureCanvas = document.createElement('canvas')
  const mctx = measureCanvas.getContext('2d')
  if (!mctx) throw new Error('无法创建海报画布')

  const fontStack =
    getComputedStyle(document.documentElement).getPropertyValue('--am-font-lyrics').trim() ||
    '"PingFang SC", "Microsoft YaHei", system-ui, sans-serif'

  const wrappedBlocks = options.lines.map((line) => {
    mctx.font = `700 22px ${fontStack}`
    const main = wrapPosterText(line.text, contentW, (s) => mctx.measureText(s).width)
    mctx.font = `500 13.5px ${fontStack}`
    const trans =
      options.showTranslation && line.translation
        ? wrapPosterText(line.translation, contentW, (s) => mctx.measureText(s).width)
        : []
    return { main, trans }
  })

  const headerH = options.showCoverMeta ? coverSize + 28 : 0
  const quoteH = wrappedBlocks.length > 0 ? 34 : 0
  let lyricsH = 0
  for (let i = 0; i < wrappedBlocks.length; i++) {
    const blk = wrappedBlocks[i]
    lyricsH += blk.main.length * 32
    if (blk.trans.length > 0) {
      lyricsH += 6 + blk.trans.length * 20
    }
    if (i < wrappedBlocks.length - 1) lyricsH += 18
  }
  if (wrappedBlocks.length === 0) {
    lyricsH = 44
  }
  const footerH = 74
  const logicalH = Math.max(380, padTop + headerH + quoteH + lyricsH + 34 + footerH + padBottom)

  const scale = 2
  const canvas = document.createElement('canvas')
  canvas.width = logicalW * scale
  canvas.height = logicalH * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法初始化海报画布')
  ctx.scale(scale, scale)

  const isLight = options.theme === 'paper'
  const textPrimary = isLight ? '#18181b' : '#ffffff'
  const textSecondary = isLight ? 'rgba(24, 24, 27, 0.62)' : 'rgba(255, 255, 255, 0.66)'
  const textFaint = isLight ? 'rgba(24, 24, 27, 0.42)' : 'rgba(255, 255, 255, 0.42)'
  const accentHex = isLight ? `rgb(${domR}, ${domG}, ${domB})` : '#ff4d67'

  if (options.theme === 'paper') {
    ctx.fillStyle = '#f7f6f2'
    ctx.fillRect(0, 0, logicalW, logicalH)
    const paperGlow = ctx.createRadialGradient(
      logicalW * 0.85,
      50,
      10,
      logicalW * 0.85,
      50,
      logicalW * 0.75,
    )
    paperGlow.addColorStop(0, `rgba(${domR}, ${domG}, ${domB}, 0.14)`)
    paperGlow.addColorStop(1, 'rgba(247, 246, 242, 0)')
    ctx.fillStyle = paperGlow
    ctx.fillRect(0, 0, logicalW, logicalH)
  } else if (options.theme === 'vinyl') {
    ctx.fillStyle = '#121215'
    ctx.fillRect(0, 0, logicalW, logicalH)
    ctx.save()
    const cx = logicalW - 54
    const cy = 78
    for (let r = 34; r <= 190; r += 16) {
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.strokeStyle = r % 32 === 0 ? 'rgba(255, 255, 255, 0.055)' : 'rgba(255, 255, 255, 0.025)'
      ctx.lineWidth = 1
      ctx.stroke()
    }
    ctx.restore()
  } else {
    const bgGrad = ctx.createLinearGradient(0, 0, logicalW, logicalH)
    bgGrad.addColorStop(0, `rgb(${Math.max(14, Math.round(domR * 0.24))}, ${Math.max(14, Math.round(domG * 0.22))}, ${Math.max(18, Math.round(domB * 0.28))})`)
    bgGrad.addColorStop(1, '#101014')
    ctx.fillStyle = bgGrad
    ctx.fillRect(0, 0, logicalW, logicalH)

    const glow1 = ctx.createRadialGradient(80, 90, 12, 80, 90, 320)
    glow1.addColorStop(0, `rgba(${domR}, ${domG}, ${domB}, 0.42)`)
    glow1.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = glow1
    ctx.fillRect(0, 0, logicalW, logicalH)

    const glow2 = ctx.createRadialGradient(logicalW - 40, logicalH - 80, 10, logicalW - 40, logicalH - 80, 280)
    glow2.addColorStop(0, `rgba(${Math.min(255, domB + 45)}, ${Math.min(255, domR + 20)}, ${Math.min(255, domG + 40)}, 0.24)`)
    glow2.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = glow2
    ctx.fillRect(0, 0, logicalW, logicalH)
  }

  let cursorY = padTop

  if (options.showCoverMeta) {
    ctx.save()
    ctx.shadowColor = isLight ? 'rgba(0, 0, 0, 0.16)' : 'rgba(0, 0, 0, 0.48)'
    ctx.shadowBlur = 22
    ctx.shadowOffsetY = 8
    drawRoundedRectPath(ctx, padX, cursorY, coverSize, coverSize, 14)
    ctx.fillStyle = isLight ? '#e4e4e7' : '#27272a'
    ctx.fill()
    ctx.restore()

    if (coverImg) {
      ctx.save()
      drawRoundedRectPath(ctx, padX, cursorY, coverSize, coverSize, 14)
      ctx.clip()
      ctx.drawImage(coverImg, padX, cursorY, coverSize, coverSize)
      ctx.restore()
    }
    ctx.save()
    drawRoundedRectPath(ctx, padX, cursorY, coverSize, coverSize, 14)
    ctx.strokeStyle = isLight ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.16)'
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.restore()

    const metaX = padX + coverSize + 18
    const metaMaxW = logicalW - metaX - padX
    ctx.fillStyle = textPrimary
    ctx.font = `700 18px ${fontStack}`
    const titleLines = wrapPosterText(options.songName, metaMaxW, (s) => ctx.measureText(s).width)
    ctx.fillText(titleLines[0] ?? options.songName, metaX, cursorY + 32)

    ctx.fillStyle = textSecondary
    ctx.font = `500 13px ${fontStack}`
    const artistLines = wrapPosterText(
      options.artistsText + (options.albumName ? ` · ${options.albumName}` : ''),
      metaMaxW,
      (s) => ctx.measureText(s).width,
    )
    ctx.fillText(artistLines[0] ?? options.artistsText, metaX, cursorY + 56)

    cursorY += coverSize + 28
  }

  if (wrappedBlocks.length > 0) {
    ctx.fillStyle = accentHex
    ctx.font = `700 34px Georgia, serif`
    ctx.fillText('“', padX - 2, cursorY + 22)
    cursorY += quoteH

    for (let i = 0; i < wrappedBlocks.length; i++) {
      const blk = wrappedBlocks[i]
      ctx.fillStyle = textPrimary
      ctx.font = `700 22px ${fontStack}`
      for (const line of blk.main) {
        ctx.fillText(line, padX, cursorY + 22)
        cursorY += 32
      }
      if (blk.trans.length > 0) {
        cursorY += 6
        ctx.fillStyle = textSecondary
        ctx.font = `500 13.5px ${fontStack}`
        for (const tline of blk.trans) {
          ctx.fillText(tline, padX, cursorY + 14)
          cursorY += 20
        }
      }
      if (i < wrappedBlocks.length - 1) cursorY += 18
    }
  } else {
    ctx.fillStyle = textSecondary
    ctx.font = `500 15px ${fontStack}`
    ctx.fillText('纯粹聆听 · 当下节拍与旋律同样动人', padX, cursorY + 24)
    cursorY += 44
  }

  cursorY += 26
  ctx.strokeStyle = isLight ? 'rgba(0, 0, 0, 0.09)' : 'rgba(255, 255, 255, 0.12)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(padX, cursorY)
  ctx.lineTo(logicalW - padX, cursorY)
  ctx.stroke()
  cursorY += 24

  ctx.fillStyle = textPrimary
  ctx.font = `600 14px ${fontStack}`
  const footerTitle = wrapPosterText(
    `${options.songName} — ${options.artistsText}`,
    contentW - 90,
    (s) => ctx.measureText(s).width,
  )[0]
  ctx.fillText(footerTitle ?? options.songName, padX, cursorY + 12)

  ctx.fillStyle = textFaint
  ctx.font = `500 11.5px ${fontStack}`
  ctx.fillText(options.dateLabel ?? formatPosterDate(), padX, cursorY + 34)

  ctx.textAlign = 'right'
  ctx.fillStyle = isLight ? 'rgba(24, 24, 27, 0.72)' : 'rgba(255, 255, 255, 0.78)'
  ctx.font = `700 13px ${fontStack}`
  ctx.fillText('cTunes', logicalW - padX, cursorY + 24)
  ctx.textAlign = 'left'

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: canvas.width,
    height: canvas.height,
  }
}

export function dataUrlToPngBlob(dataUrl: string): Blob {
  const base64 = dataUrl.split(',')[1] ?? ''
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i)
  }
  return new Blob([bytes], { type: 'image/png' })
}
