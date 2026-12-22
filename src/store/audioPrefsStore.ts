import { isMacDesktop } from '../core/platform'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import type { HifiStatus, OutputEngineMode } from '../api/types'
import { setLoudnessNormalize } from '../core/audioReactive'
import { usePlayerStore } from './playerStore'
import type { PlayerState } from './player/types'

function needsSystemDecoder({ actualLevel, audioInfo }: PlayerState) {
  const type = audioInfo?.type
  return actualLevel === 'dolby' || type === 'EC3' || type === 'EAC3'
}

export function useNativePlayback() {
  const mode = useAudioPrefsStore((s) => s.outputEngine)
  const systemDecoder = usePlayerStore(needsSystemDecoder)
  return Boolean(window.electronAPI?.hifiPlay) && mode === 'coreaudio' && !systemDecoder
}

const STORAGE_KEY = 'netease_player_audio_prefs'

interface AudioPrefsData {
  outputDeviceId: string
  outputDeviceLabel: string
  fadeOnPause: boolean
  loudnessNormalize: boolean
  outputEngine: OutputEngineMode
  nativeDeviceId: string
  nativeDeviceLabel: string
}

const DEFAULT_PREFS: AudioPrefsData = {
  outputDeviceId: '',
  outputDeviceLabel: '',
  fadeOnPause: true,
  loudnessNormalize: false,
  outputEngine: isMacDesktop ? 'coreaudio' : 'webview',
  nativeDeviceId: '',
  nativeDeviceLabel: '',
}

function normalizeEngine(raw: unknown): OutputEngineMode {
  return raw === 'webview' ? 'webview' : raw === 'coreaudio' || isMacDesktop ? 'coreaudio' : 'webview'
}

function loadPrefs(): AudioPrefsData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PREFS }
    const parsed = JSON.parse(raw) as Partial<AudioPrefsData>
    return {
      outputDeviceId: typeof parsed.outputDeviceId === 'string' ? parsed.outputDeviceId : '',
      outputDeviceLabel:
        typeof parsed.outputDeviceLabel === 'string' ? parsed.outputDeviceLabel : '',
      fadeOnPause: parsed.fadeOnPause !== false,
      loudnessNormalize: Boolean(parsed.loudnessNormalize),
      outputEngine: normalizeEngine(parsed.outputEngine),
      nativeDeviceId: typeof parsed.nativeDeviceId === 'string' ? parsed.nativeDeviceId : '',
      nativeDeviceLabel:
        typeof parsed.nativeDeviceLabel === 'string' ? parsed.nativeDeviceLabel : '',
    }
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

interface AudioPrefsStore extends AudioPrefsData {
  hifiStatus: HifiStatus | null
  setOutputDevice: (id: string, label?: string) => void
  setOutputDeviceId: (id: string) => void
  setFadeOnPause: (enabled: boolean) => void
  setLoudnessNormalize: (enabled: boolean) => void
  setOutputEngine: (mode: OutputEngineMode) => void
  setNativeDevice: (id: string, label?: string) => void
  setHifiStatus: (status: HifiStatus | null, allowFallback?: boolean) => void
}

const initial = loadPrefs()
setLoudnessNormalize(initial.loudnessNormalize)

export const useAudioPrefsStore = create<AudioPrefsStore>((set, get) => {
  function update(patch: Partial<AudioPrefsData>) {
    const prev = get()
    const outputChanged =
      (patch.outputEngine !== undefined && patch.outputEngine !== prev.outputEngine) ||
      (patch.nativeDeviceId !== undefined && patch.nativeDeviceId !== prev.nativeDeviceId)
    set(outputChanged ? { ...patch, hifiStatus: null } : patch)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(get(), Object.keys(DEFAULT_PREFS)))
    } catch {
      // Preferences still apply to this session if storage is unavailable.
    }
  }

  return {
    ...initial,
    hifiStatus: null,
    setOutputDevice: (id, label = '') =>
      update({ outputDeviceId: id, outputDeviceLabel: id ? label : '' }),
    setOutputDeviceId: (id) => get().setOutputDevice(id, get().outputDeviceLabel),
    setFadeOnPause: (fadeOnPause) => update({ fadeOnPause }),
    setOutputEngine: (outputEngine) => update({ outputEngine }),
    setNativeDevice: (id, label = '') =>
      update({ nativeDeviceId: id, nativeDeviceLabel: id ? label : '' }),
    setLoudnessNormalize: (loudnessNormalize) => {
      if (get().loudnessNormalize === loudnessNormalize) return
      update({ loudnessNormalize })
      setLoudnessNormalize(loudnessNormalize)
      if (typeof window !== 'undefined' &&
          get().outputEngine === 'coreaudio' && !needsSystemDecoder(usePlayerStore.getState())) {
        void window.electronAPI?.hifiSetLoudnessNormalize?.(loudnessNormalize)
      }
    },
    setHifiStatus: (hifiStatus, allowFallback = false) => {
      if (get().outputEngine !== 'webview' || allowFallback) set({ hifiStatus })
    },
  }
})

// Keep clock ticks out of the settings, lyrics and player bar render paths.
export function selectHifiOutput({ hifiStatus: status }: AudioPrefsStore) {
  if (!status?.active) return null
  const mode = 'CoreAudio'
  const output = status.deviceSampleRate ? `${status.deviceSampleRate / 1000} kHz` : '未知'
  const decodeMode = status.decodeMode || ''
  const decoderName = status.decoderName || ''
  const decodeTag =
    decodeMode === 'hardware' ? '硬解' : decodeMode === 'software' ? '软解' : ''
  const decodeLabel = [decodeTag, decoderName].filter(Boolean).join(' · ')
  return {
    mode,
    output,
    source: [`${status.sourceSampleRate / 1000} kHz`, status.sourceBitDepth > 0 && `${status.sourceBitDepth} bit`].filter(Boolean).join(' / '),
    pcm: `${status.pcmSampleRate / 1000} kHz / 32 bit 浮点`,
    summary: `${mode} · 设备输出 ${output}`,
    deviceName: status.deviceName,
    decodeMode,
    decoderName,
    decodeTag,
    decodeLabel,
    warning: status.warning,
  }
}

export function useHifiOutput() {
  return useAudioPrefsStore(useShallow(selectHifiOutput))
}
