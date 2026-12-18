import { create } from 'zustand'

interface MvState {
  activeMvId: number | null
  videoUrl: string
  title: string
  artistName: string
  currentTime: number
  isPlaying: boolean
  miniVisible: boolean
  volume: number | null
  muted: boolean

  setMvSession: (payload: {
    mvId: number
    videoUrl: string
    title: string
    artistName: string
    isPlaying?: boolean
  }) => void
  updateMvTime: (time: number) => void
  setMvPlaying: (playing: boolean) => void
  setMvVolume: (volume: number, muted: boolean) => void
  setMiniVisible: (visible: boolean) => void
  clearMvSession: () => void
}

function clampVolume(raw: number): number {
  return Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 1
}

export const useMvStore = create<MvState>((set) => ({
  activeMvId: null,
  videoUrl: '',
  title: '',
  artistName: '',
  currentTime: 0,
  isPlaying: false,
  miniVisible: false,
  volume: null,
  muted: false,

  setMvSession: ({ mvId, videoUrl, title, artistName, isPlaying = true }) =>
    set((s) => ({
      activeMvId: mvId,
      videoUrl,
      title,
      artistName,
      currentTime: s.activeMvId === mvId ? s.currentTime : 0,
      isPlaying,
      miniVisible: false,
    })),

  updateMvTime: (currentTime) => set({ currentTime }),
  setMvPlaying: (isPlaying) => set({ isPlaying }),
  setMvVolume: (volume, muted) => set({ volume: clampVolume(volume), muted }),
  setMiniVisible: (miniVisible) => set({ miniVisible }),
  clearMvSession: () =>
    set({
      activeMvId: null,
      videoUrl: '',
      title: '',
      artistName: '',
      currentTime: 0,
      isPlaying: false,
      miniVisible: false,
    }),
}))

export function resolveMvVolume(fallbackVolume: number): { volume: number; muted: boolean } {
  const { volume, muted } = useMvStore.getState()
  return { volume: clampVolume(volume ?? fallbackVolume), muted }
}
