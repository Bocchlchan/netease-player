import { create } from 'zustand'

interface MvState {
  activeMvId: number | null
  videoUrl: string
  title: string
  artistName: string
  currentTime: number
  isPlaying: boolean
  miniVisible: boolean

  setMvSession: (payload: {
    mvId: number
    videoUrl: string
    title: string
    artistName: string
    isPlaying?: boolean
  }) => void
  updateMvTime: (time: number) => void
  setMvPlaying: (playing: boolean) => void
  setMiniVisible: (visible: boolean) => void
  clearMvSession: () => void
}

export const useMvStore = create<MvState>((set) => ({
  activeMvId: null,
  videoUrl: '',
  title: '',
  artistName: '',
  currentTime: 0,
  isPlaying: false,
  miniVisible: false,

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
