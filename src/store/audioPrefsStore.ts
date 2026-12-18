import { create } from 'zustand'
import { setAudioOutputDevice, setLoudnessNormalize } from '../core/audioReactive'

const STORAGE_KEY = 'netease_player_audio_prefs'

interface AudioPrefsData {
  outputDeviceId: string
  outputDeviceLabel: string
  fadeOnPause: boolean
  loudnessNormalize: boolean
}

function loadPrefs(): AudioPrefsData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return {
        outputDeviceId: '',
        outputDeviceLabel: '',
        fadeOnPause: true,
        loudnessNormalize: false,
      }
    }
    const parsed = JSON.parse(raw) as Partial<AudioPrefsData>
    return {
      outputDeviceId: typeof parsed.outputDeviceId === 'string' ? parsed.outputDeviceId : '',
      outputDeviceLabel:
        typeof parsed.outputDeviceLabel === 'string' ? parsed.outputDeviceLabel : '',
      fadeOnPause: parsed.fadeOnPause !== false,
      loudnessNormalize: Boolean(parsed.loudnessNormalize),
    }
  } catch {
    return {
      outputDeviceId: '',
      outputDeviceLabel: '',
      fadeOnPause: true,
      loudnessNormalize: false,
    }
  }
}

function savePrefs(next: AudioPrefsData) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
  }
  setLoudnessNormalize(next.loudnessNormalize)
  setAudioOutputDevice(next.outputDeviceId)
}

interface AudioPrefsStore extends AudioPrefsData {
  setOutputDevice: (id: string, label?: string) => void
  setOutputDeviceId: (id: string) => void
  setFadeOnPause: (enabled: boolean) => void
  setLoudnessNormalize: (enabled: boolean) => void
}

const initial = loadPrefs()
setLoudnessNormalize(initial.loudnessNormalize)
setAudioOutputDevice(initial.outputDeviceId)

export const useAudioPrefsStore = create<AudioPrefsStore>((set, get) => ({
  ...initial,

  setOutputDevice: (outputDeviceId, outputDeviceLabel = '') => {
    const cur = get()
    const next: AudioPrefsData = {
      outputDeviceId,
      outputDeviceLabel: outputDeviceId ? outputDeviceLabel : '',
      fadeOnPause: cur.fadeOnPause,
      loudnessNormalize: cur.loudnessNormalize,
    }
    savePrefs(next)
    set(next)
  },

  setOutputDeviceId: (outputDeviceId) => {
    get().setOutputDevice(outputDeviceId, outputDeviceId ? get().outputDeviceLabel : '')
  },

  setFadeOnPause: (fadeOnPause) => {
    const cur = get()
    const next: AudioPrefsData = {
      outputDeviceId: cur.outputDeviceId,
      outputDeviceLabel: cur.outputDeviceLabel,
      fadeOnPause,
      loudnessNormalize: cur.loudnessNormalize,
    }
    savePrefs(next)
    set({ fadeOnPause })
  },

  setLoudnessNormalize: (loudnessNormalize) => {
    const cur = get()
    const next: AudioPrefsData = {
      outputDeviceId: cur.outputDeviceId,
      outputDeviceLabel: cur.outputDeviceLabel,
      fadeOnPause: cur.fadeOnPause,
      loudnessNormalize,
    }
    savePrefs(next)
    set({ loudnessNormalize })
  },
}))
