import { create } from 'zustand'
import type { ListenTogetherMode, Song } from '../api/netease'

interface ListenTogetherStoreState {
  inRoom: boolean
  roomMode: ListenTogetherMode | null
  pushSong: ((song: Song) => Promise<void>) | null
  onMultiTrackEnded: (() => void) | null
  setListenTogetherBridge: (
    inRoom: boolean,
    roomMode: ListenTogetherMode | null,
    pushSong: ((song: Song) => Promise<void>) | null,
    onMultiTrackEnded: (() => void) | null,
  ) => void
}

export const useListenTogetherStore = create<ListenTogetherStoreState>((set) => ({
  inRoom: false,
  roomMode: null,
  pushSong: null,
  onMultiTrackEnded: null,
  setListenTogetherBridge: (inRoom, roomMode, pushSong, onMultiTrackEnded) =>
    set({ inRoom, roomMode, pushSong, onMultiTrackEnded }),
}))
