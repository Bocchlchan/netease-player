import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Channel, invoke } from '@tauri-apps/api/core'
import { X } from '../icons'
import { getSongAvailableQualities, getSongUrl, QUALITY_OPTIONS, type AudioQualityLevel } from '../api/netease'

const qualityOrder: AudioQualityLevel[] = [
  'jymaster', 'hires', 'lossless', 'sky', 'jyeffect', 'dolby', 'exhigh', 'higher', 'standard',
]

const judgments = {
  genuine: '真高音质',
  fake: '假高音质',
}

interface SpectrumImage {
  sampleRate: number
  bitDepth: number
  channels: number
  codec: string
  seconds: number
  rows: number
  columns: number
  pixels: string
}

interface Spectrogram extends SpectrumImage {
  edge: { hz: number; kind: 'cutoff' | 'gap'; matchingBlocks: number; activeBlocks: number } | null
  verdict: keyof typeof judgments
}

type SpectrogramResult = Spectrogram & { quality: string }
type SpectrumProgress = Omit<Spectrogram, 'verdict'> & {
  duration: number
  verdict: Spectrogram['verdict'] | null
}
type Preview = SpectrumProgress & { quality: string }
let previous: { epoch: number; result: SpectrogramResult } | null = null

const palette = Array.from({ length: 256 }, (_, i) => {
  const strength = (i / 255) ** 1.2
  return [Math.round(8 + strength * 245), Math.round(10 + strength * 138), Math.round(14 + strength * 75), 255]
})
const ticks = [0, 0.25, 0.5, 0.75, 1]

function timestamp(seconds: number) {
  const whole = Math.floor(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

export function TrackSpectrogram({
  epoch, songId, songName, localUrl, qualities, playback, onClose,
}: {
  epoch: number
  songId: number
  songName: string
  localUrl: string | null
  qualities: AudioQualityLevel[]
  playback: { url: string; level: string } | null
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [result, setResult] = useState(() => previous?.epoch === epoch ? previous.result : null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState('')
  const [closing, setClosing] = useState(false)
  const spectrum = result ?? preview

  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])

  useEffect(() => {
    if (previous?.epoch === epoch || closing) return
    let active = true
    let analyzing = false
    let receivedPreview = false
    const job = crypto.getRandomValues(new Uint32Array(4)).join('-')

    async function analyze() {
      const isLocal = songId < 0
      let source: string
      let quality = '本地音源'
      let reused = false
      if (isLocal) {
        const path = localUrl && new URL(localUrl).searchParams.get('path')
        if (!path) throw new Error('本地音源不可用')
        source = path
      } else {
        let bestRank = qualityOrder.findIndex((item) => item === playback?.level)
        let best = bestRank < 0 ? null : playback
        if (!best) bestRank = qualityOrder.length
        if (bestRank > 0) {
          const advertised = qualities.length > 1 ? qualities : await getSongAvailableQualities(songId)
          if (!active) return
          const candidates = qualityOrder.slice(0, bestRank).filter((level) =>
            advertised.includes(level) || level === 'hires' || level === 'lossless',
          )
          const highQuality = candidates.filter((level) => qualityOrder.indexOf(level) < 3)
            .map((level) => getSongUrl(songId, level).catch(() => null))
          for (const [index, level] of candidates.entries()) {
            if (!active || qualityOrder.indexOf(level) >= bestRank) break
            const stream = await (highQuality[index] ?? getSongUrl(songId, level).catch(() => null))
            if (!stream?.url || stream.isPreview) continue
            const rank = qualityOrder.findIndex((item) => item === stream.level)
            if (rank < 0 || rank >= bestRank) continue
            best = { url: stream.url, level: stream.level }
            bestRank = rank
          }
        }
        if (!best) throw new Error('没有可分析的完整音源')
        source = best.url
        quality = QUALITY_OPTIONS.find((option) => option.value === best.level)?.shortLabel ?? best.level
        reused = best === playback
      }
      if (!active) return
      analyzing = true

      function decode(url: string) {
        const channel = new Channel<SpectrumProgress>((value) => {
          receivedPreview = true
          if (active) setPreview({ ...value, quality })
        })
        return invoke<Spectrogram>('hifi_analyze_track', { source: url, isLocal, job, progress: channel })
      }

      let spectrum: Spectrogram
      try {
        spectrum = await decode(source)
      } catch (err) {
        if (!active || receivedPreview || !reused || !playback) throw err
        const level = qualityOrder.find((item) => item === playback.level)!
        const fresh = await getSongUrl(songId, level)
        if (!active) return
        if (!fresh.url || fresh.isPreview || fresh.level !== level) throw err
        spectrum = await decode(fresh.url)
      }
      if (active) {
        const result = { ...spectrum, quality }
        previous = { epoch, result }
        setResult(result)
        setPreview(null)
      }
    }

    void analyze().catch((err: unknown) => {
      if (active) setError(err instanceof Error ? err.message : String(err))
    })
    return () => {
      active = false
      if (analyzing) void invoke('hifi_cancel_analysis', { job }).catch(() => {})
    }
  }, [closing, epoch, songId, localUrl, qualities, playback])

  useLayoutEffect(() => {
    if (!spectrum) return
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const { columns, rows, pixels } = spectrum
    const bytes = atob(pixels)
    const frame = ctx.createImageData(columns, rows)
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        const power = bytes.charCodeAt(x * rows + rows - y - 1)
        frame.data.set(palette[power], 4 * (y * columns + x))
      }
    }
    ctx.putImageData(frame, 0, 0)
  }, [spectrum])

  const edge = spectrum?.edge
  const completed = result !== null
  const progressLabel = preview
    ? `已分析 ${preview.seconds < 1 ? `${preview.seconds.toFixed(1)} 秒` : timestamp(preview.seconds)}${preview.duration > preview.seconds ? ` / ${timestamp(preview.duration)}` : ''}`
    : ''
  const status = error
    ? (preview ? '分析中断 · 保留已生成的片段' : '无法分析音源')
    : completed
      ? judgments[result.verdict]
      : preview?.verdict
        ? `${judgments[preview.verdict]} · 初判`
        : progressLabel || '正在读取音源…'

  return (
    <dialog
      ref={dialog}
      aria-labelledby="spectrogram-title"
      onCancel={(event) => { event.preventDefault(); setClosing(true) }}
      onClick={(event) => { if (event.target === event.currentTarget) setClosing(true) }}
      onAnimationEnd={(event) => {
        if (closing && event.target === event.currentTarget && event.animationName === 'am-spectrogram-out') onClose()
      }}
      className="am-spectrogram am-shell app-no-drag m-auto max-h-[88vh] w-[min(94vw,58rem)] overflow-auto bg-[var(--am-bg-modal)] text-[var(--am-text-primary)] p-0"
      data-closing={closing}
    >
      <header className="am-shell-header px-5 sm:px-7 py-4 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="spectrogram-title" className="text-lg font-semibold">声谱图</h2>
          <p className="mt-0.5 truncate text-xs text-[var(--am-text-muted)]">{songName}</p>
        </div>
        <button type="button" onClick={() => setClosing(true)} aria-label="关闭"
          className="cursor-pointer rounded-full w-8 h-8 inline-flex items-center justify-center text-[var(--am-text-muted)] transition-colors hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)] shrink-0">
          <X className="size-4" />
        </button>
      </header>
      <div className="space-y-5 p-5 sm:p-7">
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-[var(--am-text-muted)]">最高音质</dt>
            <dd className="mt-1 min-h-5 font-medium">
              {spectrum ? [
                spectrum.quality, spectrum.codec, spectrum.bitDepth ? `${spectrum.bitDepth} bit` : '',
                `${spectrum.sampleRate / 1000} kHz`, `${spectrum.channels} 声道`,
              ].filter(Boolean).join(' · ') : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--am-text-muted)]">最高音质判断</dt>
            <dd role="status" className="mt-1 min-h-5 font-medium tabular-nums">{status}</dd>
          </div>
        </dl>

        <figure className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-2 gap-y-2">
          <div aria-hidden="true" className="flex flex-col-reverse justify-between text-right text-xs tabular-nums text-[var(--am-text-muted)]">
            {ticks.map((ratio) => (
              <span key={ratio}>{spectrum ? `${+(spectrum.sampleRate * ratio / 2000).toFixed(2)} kHz` : ''}</span>
            ))}
          </div>
          <div className="relative overflow-hidden rounded-[12px] bg-[#080a0e]">
            <canvas
              ref={canvas}
              width={spectrum?.columns || 1}
              height={spectrum?.rows || 1}
              role={spectrum ? 'img' : undefined}
              aria-label={spectrum ? `${completed ? '整曲' : '片段'}声谱图，时长 ${timestamp(spectrum.seconds)}，频率 0 至 ${spectrum.sampleRate / 2000} 千赫` : undefined}
              className="block h-[clamp(10rem,38vh,22rem)] w-full"
            />
            {edge && spectrum && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 border-t border-dashed border-white/60"
                style={{ top: `${(1 - edge.hz * 2 / spectrum.sampleRate) * 100}%` }}
              />
            )}
          </div>
          <div aria-hidden="true" className="col-start-2 flex min-h-4 justify-between text-xs tabular-nums text-[var(--am-text-muted)]">
            {spectrum && ticks.map((ratio) => (
              <span key={ratio}>{spectrum.seconds < 5 ? `${(spectrum.seconds * ratio).toFixed(2)} s` : timestamp(spectrum.seconds * ratio)}</span>
            ))}
          </div>
          <figcaption className="col-start-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums text-[var(--am-text-muted)]">
            {spectrum && (
              <>
                <span>−120</span><span aria-hidden="true" className="h-1.5 w-16 rounded-full bg-linear-to-r from-[#080a0e] to-[#fd9459]" /><span>0 dBFS</span>
              </>
            )}
            {edge && (
              <span className="sm:ml-auto">
                {edge.kind === 'cutoff' ? '持续截断' : '频带断层及高频恢复'} ≈ {edge.hz / 1000} kHz · {Math.round(100 * edge.matchingBlocks / edge.activeBlocks)}% 有效片段
              </span>
            )}
            {!error && preview?.verdict && <span className="ml-auto">{progressLabel}</span>}
          </figcaption>
        </figure>
        {error && <p role="alert" className="text-xs text-[var(--am-text-muted)]">{error}</p>}
      </div>
    </dialog>
  )
}
