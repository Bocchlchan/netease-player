import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Mic2, Play, Square, X } from '../icons'
import {
  getSongArtists,
  getSongCover,
  recognizeAudioFingerprint,
  type AudioMatchItem,
  type Song,
} from '../api/netease'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { SmoothImage } from './SmoothImage'

const TARGET_RATE = 8000
const CAPTURE_SECONDS = 6

function resampleLinear(input: Float32Array, fromRate: number, toRate: number): number[] {
  if (fromRate === toRate) return Array.from(input)
  const ratio = fromRate / toRate
  const length = Math.max(1, Math.floor(input.length / ratio))
  const out = new Array<number>(length)
  for (let i = 0; i < length; i++) {
    const pos = i * ratio
    const idx = Math.floor(pos)
    const frac = pos - idx
    const a = input[idx] ?? 0
    const b = input[idx + 1] ?? a
    out[i] = a + (b - a) * frac
  }
  return out
}

export function RecognizeModal({
  open,
  onClose,
  onPlaySong,
}: {
  open: boolean
  onClose: () => void
  onPlaySong: (song: Song, queue: Song[]) => void
}) {
  const { rendered, closing } = useAnimatedPresence(open, 170)
  const [phase, setPhase] = useState<'idle' | 'recording' | 'matching' | 'done' | 'error'>('idle')
  const [progress, setProgress] = useState(0)
  const [message, setMessage] = useState('点击开始聆听，靠近音源识别正在播放的歌曲')
  const [matches, setMatches] = useState<AudioMatchItem[]>([])
  const cleanupRef = useRef<(() => void) | null>(null)

  const stopCapture = useCallback(() => {
    cleanupRef.current?.()
    cleanupRef.current = null
  }, [])

  useEffect(() => {
    if (!open) {
      stopCapture()
      return
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      stopCapture()
    }
  }, [open, onClose, stopCapture])

  const startRecognize = async () => {
    if (!window.electronAPI?.encodeAudioFingerprint) {
      setPhase('error')
      setMessage('听歌识曲仅支持桌面端')
      return
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setPhase('error')
      setMessage('当前环境无法访问麦克风')
      return
    }
    stopCapture()
    setMatches([])
    setProgress(0)
    setPhase('recording')
    setMessage('正在聆听环境音频…')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const ctx = new AudioContext()
      const source = ctx.createMediaStreamSource(stream)
      const processor = ctx.createScriptProcessor(4096, 1, 1)
      const chunks: Float32Array[] = []
      let collected = 0
      const targetSamples = Math.floor(ctx.sampleRate * CAPTURE_SECONDS)
      let finished = false

      const finish = async () => {
        if (finished) return
        finished = true
        stopCapture()
        const merged = new Float32Array(collected)
        let offset = 0
        for (const chunk of chunks) {
          merged.set(chunk, offset)
          offset += chunk.length
        }
        setPhase('matching')
        setMessage('正在生成声学指纹并匹配…')
        try {
          const resampled = resampleLinear(merged, ctx.sampleRate, TARGET_RATE)
          const fp = await window.electronAPI!.encodeAudioFingerprint!(resampled)
          const found = await recognizeAudioFingerprint(fp, resampled.length / TARGET_RATE)
          setMatches(found)
          setPhase('done')
          setMessage(found.length > 0 ? `识别到 ${found.length} 首候选曲目` : '未识别到匹配歌曲，请重试')
        } catch (err) {
          setPhase('error')
          setMessage(err instanceof Error ? err.message : '识别失败，请重试')
        }
      }

      processor.onaudioprocess = (event) => {
        if (finished) return
        const input = event.inputBuffer.getChannelData(0)
        chunks.push(new Float32Array(input))
        collected += input.length
        setProgress(Math.min(100, Math.round((collected / targetSamples) * 100)))
        if (collected >= targetSamples) void finish()
      }

      source.connect(processor)
      processor.connect(ctx.destination)
      cleanupRef.current = () => {
        processor.disconnect()
        source.disconnect()
        stream.getTracks().forEach((t) => t.stop())
        void ctx.close().catch(() => {})
      }
    } catch {
      setPhase('error')
      setMessage('无法获取麦克风权限，请在系统设置中允许访问')
    }
  }

  if (!rendered) return null

  return (
    <div
      onClick={() => {
        stopCapture()
        onClose()
      }}
      className={`fixed inset-0 z-[80] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 ${
        closing ? 'am-modal-backdrop-exit' : 'am-modal-backdrop'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[400px] am-shell overflow-hidden bg-[var(--am-bg-modal)] relative ${
          closing ? 'am-modal-card-exit' : 'am-modal-card'
        }`}
      >
        <div className="am-shell-header px-5 py-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--am-text-primary)]">听歌识曲</h2>
            <p className="text-xs text-[var(--am-text-muted)] mt-0.5">{message}</p>
          </div>
          <button
            type="button"
            aria-label="关闭听歌识曲"
            onClick={() => {
              stopCapture()
              onClose()
            }}
            className="w-7 h-7 rounded-none inline-flex items-center justify-center hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] am-press cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="py-6 px-5 flex flex-col items-center gap-3">
          {phase === 'recording' ? (
            <button
              type="button"
              onClick={stopCapture}
              className="w-16 h-16 rounded-full bg-[var(--am-accent)] text-[var(--am-accent-fg)] inline-flex items-center justify-center am-press cursor-pointer"
              aria-label="停止聆听"
            >
              <Square className="w-5 h-5 fill-current" />
            </button>
          ) : phase === 'matching' ? (
            <div className="w-16 h-16 rounded-full bg-[var(--am-bg-surface)] inline-flex items-center justify-center text-[var(--am-text-muted)]">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void startRecognize()}
              className="w-16 h-16 rounded-full bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-accent)] inline-flex items-center justify-center am-press cursor-pointer transition"
              aria-label="开始识曲"
            >
              <Mic2 className="w-6 h-6" />
            </button>
          )}
          {phase === 'recording' && (
            <progress className="am-roam-progress w-48 h-[3px] block" max={100} value={progress} aria-label="采样进度" />
          )}
        </div>

        {matches.length > 0 && (
          <div className="border-t border-[var(--am-border-subtle)] bg-[var(--am-bg-card)] divide-y divide-[var(--am-border-subtle)]">
            {matches.slice(0, 5).map((item) => (
              <button
                key={item.song.id}
                type="button"
                onClick={() => {
                  onPlaySong(item.song, matches.map((m) => m.song))
                  onClose()
                }}
                className="w-full px-5 py-2.5 rounded-none flex items-center gap-3 text-left hover:bg-[var(--am-bg-surface-hover)] cursor-pointer transition"
              >
                <SmoothImage
                  src={getSongCover(item.song, '96y96')}
                  alt={item.song.name}
                  wrapperClassName="w-10 h-10 rounded-[4px] overflow-hidden shrink-0"
                  className="w-full h-full object-cover"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium text-[var(--am-text-primary)] truncate">
                    {item.song.name}
                  </div>
                  <div className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5">
                    {getSongArtists(item.song)}
                  </div>
                </div>
                <Play className="w-3.5 h-3.5 text-[var(--am-text-muted)] shrink-0" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
