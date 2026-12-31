import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import type { HifiStatus, OutputEngineMode } from '../api/types'
import { setLoudnessNormalize } from '../core/audioReactive'
import { setUnblockEnabled as syncUnblockEnabled } from './player/tracks'
import { usePlayerStore } from './playerStore'
import type { PlayerState } from './player/types'

function needsSystemDecoder({ actualLevel, audioInfo }: PlayerState) {
  const type = audioInfo?.type
  return actualLevel === 'dolby' || type === 'MP4' || type === 'EC3' || type === 'EAC3'
}

export function useWasapiPlayback() {
  const mode = useAudioPrefsStore((s) => s.outputEngine)
  const systemDecoder = usePlayerStore(needsSystemDecoder)
  return Boolean(window.electronAPI?.hifiPlay) && (mode !== 'webview' || systemDecoder)
}

const STORAGE_KEY = 'netease_player_audio_prefs'

interface AudioPrefsData {
  outputDeviceId: string
  outputDeviceLabel: string
  fadeOnPause: boolean
  loudnessNormalize: boolean
  outputEngine: OutputEngineMode
  wasapiDeviceId: string
  wasapiDeviceLabel: string
  bitPerfect: boolean
  unblockEnabled: boolean
}

const DEFAULT_PREFS: AudioPrefsData = {
  outputDeviceId: '',
  outputDeviceLabel: '',
  fadeOnPause: true,
  loudnessNormalize: false,
  outputEngine: 'webview',
  wasapiDeviceId: '',
  wasapiDeviceLabel: '',
  bitPerfect: false,
  unblockEnabled: true,
}

function normalizeEngine(raw: unknown): OutputEngineMode {
  return raw === 'wasapi-exclusive' || raw === 'wasapi-shared' ? raw : 'webview'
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
      wasapiDeviceId: typeof parsed.wasapiDeviceId === 'string' ? parsed.wasapiDeviceId : '',
      wasapiDeviceLabel:
        typeof parsed.wasapiDeviceLabel === 'string' ? parsed.wasapiDeviceLabel : '',
      bitPerfect: parsed.bitPerfect === true,
      unblockEnabled: parsed.unblockEnabled !== false,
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
  setWasapiDevice: (id: string, label?: string) => void
  setBitPerfect: (enabled: boolean) => void
  setUnblockEnabled: (enabled: boolean) => void
  setHifiStatus: (status: HifiStatus | null, allowFallback?: boolean) => void
}

const initial = loadPrefs()
setLoudnessNormalize(initial.loudnessNormalize)
syncUnblockEnabled(initial.unblockEnabled)

export const useAudioPrefsStore = create<AudioPrefsStore>((set, get) => {
  function update(patch: Partial<AudioPrefsData>) {
    const prev = get()
    const outputChanged =
      (patch.outputEngine !== undefined && patch.outputEngine !== prev.outputEngine) ||
      (patch.wasapiDeviceId !== undefined && patch.wasapiDeviceId !== prev.wasapiDeviceId)
    set(outputChanged ? { ...patch, hifiStatus: null } : patch)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(get(), Object.keys(DEFAULT_PREFS)))
    } catch {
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
    setWasapiDevice: (id, label = '') =>
      update({ wasapiDeviceId: id, wasapiDeviceLabel: id ? label : '' }),
    setLoudnessNormalize: (loudnessNormalize) => {
      if (get().loudnessNormalize === loudnessNormalize) return
      update({ loudnessNormalize })
      setLoudnessNormalize(loudnessNormalize)
      if (typeof window !== 'undefined' &&
          (get().outputEngine !== 'webview' || needsSystemDecoder(usePlayerStore.getState()))) {
        void window.electronAPI?.hifiSetLoudnessNormalize?.(loudnessNormalize)
      }
    },
    setBitPerfect: (bitPerfect) => {
      if (get().bitPerfect === bitPerfect) return
      update({ bitPerfect })
      if (get().outputEngine === 'wasapi-exclusive' && typeof window !== 'undefined') {
        void window.electronAPI?.hifiSetBitPerfect?.(bitPerfect)
      }
    },
    setUnblockEnabled: (unblockEnabled) => {
      if (get().unblockEnabled === unblockEnabled) return
      update({ unblockEnabled })
      syncUnblockEnabled(unblockEnabled)
    },
    setHifiStatus: (hifiStatus, allowFallback = false) => {
      if (get().outputEngine !== 'webview' || allowFallback) set({ hifiStatus })
    },
  }
})

function formatSignal(rate: number, bits: number, format?: string) {
  const depth = format?.endsWith('f') ? `${bits} bit 浮点` : format || (bits > 0 && `${bits} bit`)
  return [rate > 0 && `${rate / 1000} kHz`, depth].filter(Boolean).join(' / ')
}

export function selectHifiOutput({ hifiStatus: status }: AudioPrefsStore) {
  if (!status?.active) return null
  const exclusive = status.mode === 'exclusive'
  const mode = exclusive ? 'WASAPI 独占' : 'WASAPI 共享'
  const signal = formatSignal(status.outputSampleRate, status.outputBitDepth, status.outputFormat)
  const output = exclusive ? signal : `Windows 混音 ${signal}`
  const decodeMode = status.decodeMode || ''
  const decoderName = status.decoderName || ''
  const decodeTag =
    decodeMode === 'hardware' ? '硬解' : decodeMode === 'software' ? '软解' : ''
  const decodeLabel = [decodeTag, decoderName].filter(Boolean).join(' · ')
  return {
    mode,
    output,
    source: formatSignal(status.sourceSampleRate, status.sourceBitDepth),
    summary: [mode, output, status.bitPerfect && 'Bit-Perfect'].filter(Boolean).join(' · '),
    bitPerfect: status.bitPerfect,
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
