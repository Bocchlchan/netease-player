import type { Song } from '../../api/types'
import { saveLastSession } from './persistence'
import type { PlayerGet, PlayerSet, PlayerState } from './types'

function nextTrack(queue: Song[], index: number, mode: PlayerState['playMode']) {
  if (mode !== 'shuffle' || queue.length <= 1) return queue[(index + 1) % queue.length]
  if (index < 0) return queue[Math.floor(Math.random() * queue.length)]
  // Draw from the other n - 1 entries without retrying the current song.
  const choice = Math.floor(Math.random() * (queue.length - 1))
  return queue[choice < index ? choice : choice + 1]
}

type QueueActions = Pick<PlayerState,
  | 'nextSong' | 'prevSong' | 'pickNextQueueSong' | 'playNext'
  | 'syncQueueOnly' | 'removeFromQueue' | 'reorderQueue'
>

export function createQueueActions(set: PlayerSet, get: PlayerGet): QueueActions {
  return {
    nextSong: async (autoAdvance = false, consecutiveErrors = 0) => {
      const { queue, currentIndex, playMode, playSong } = get()
      if (queue.length === 0) return
      await playSong(nextTrack(queue, currentIndex, playMode), queue, { autoAdvance, consecutiveErrors })
    },

    prevSong: async () => {
      const { queue, currentIndex, playSong } = get()
      if (queue.length === 0) return
      const prevIdx = (currentIndex - 1 + queue.length) % queue.length
      await playSong(queue[prevIdx], queue)
    },

    pickNextQueueSong: () => {
      const { queue, currentIndex, playMode } = get()
      if (queue.length <= 1 || playMode === 'loop' || currentIndex < 0) return null
      return nextTrack(queue, currentIndex, playMode)
    },

    syncQueueOnly: (nextQueue) => {
      if (nextQueue.length === 0) return
      const { currentSong } = get()
      const nextIndex = currentSong ? nextQueue.findIndex((s) => s.id === currentSong.id) : -1
      saveLastSession(currentSong ?? nextQueue[0], nextQueue)
      set({
        queue: nextQueue,
        currentIndex: nextIndex,
      })
    },

    removeFromQueue: (index) => {
      const { queue, currentIndex, isHeartbeatMode, playSong, clearQueue } = get()
      if (index < 0 || index >= queue.length) return
      const nextQueue = queue.filter((_, i) => i !== index)
      if (nextQueue.length === 0) {
        clearQueue()
        return
      }
      if (index === currentIndex) {
        const nextIdx = Math.min(index, nextQueue.length - 1)
        void playSong(nextQueue[nextIdx], nextQueue, { heartbeat: isHeartbeatMode })
        return
      }
      const nextCurrentIndex = index < currentIndex ? currentIndex - 1 : currentIndex
      const currentSong = nextQueue[nextCurrentIndex] ?? null
      if (currentSong) saveLastSession(currentSong, nextQueue)
      set({
        queue: nextQueue,
        currentIndex: nextCurrentIndex,
        currentSong,
      })
    },

    playNext: (song) => {
      const state = get()
      if (state.queue.length === 0 || !state.currentSong) {
        void state.playSong(song, [song])
        return 'played'
      }
      if (state.currentSong.id === song.id) {
        return 'alreadyCurrent'
      }
      const existingIdx = state.queue.findIndex((s) => s.id === song.id)
      const nextQueue = [...state.queue]
      let nextCurrentIdx = state.currentIndex
      if (existingIdx >= 0) {
        nextQueue.splice(existingIdx, 1)
        if (existingIdx < nextCurrentIdx) {
          nextCurrentIdx -= 1
        }
      }
      const insertIdx = Math.min(nextQueue.length, Math.max(0, nextCurrentIdx + 1))
      nextQueue.splice(insertIdx, 0, song)
      saveLastSession(state.currentSong, nextQueue)
      set({ queue: nextQueue, currentIndex: nextCurrentIdx })
      return 'added'
    },

    reorderQueue: (fromIndex, toIndex) => {
      const state = get()
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= state.queue.length ||
        toIndex >= state.queue.length
      ) {
        return
      }
      const nextQueue = [...state.queue]
      const [moved] = nextQueue.splice(fromIndex, 1)
      nextQueue.splice(toIndex, 0, moved)
      let nextCurrentIdx = state.currentIndex
      if (state.currentIndex === fromIndex) {
        nextCurrentIdx = toIndex
      } else if (fromIndex < state.currentIndex && toIndex >= state.currentIndex) {
        nextCurrentIdx = state.currentIndex - 1
      } else if (fromIndex > state.currentIndex && toIndex <= state.currentIndex) {
        nextCurrentIdx = state.currentIndex + 1
      }
      if (state.currentSong) {
        saveLastSession(state.currentSong, nextQueue)
      }
      set({ queue: nextQueue, currentIndex: nextCurrentIdx })
    },
  }
}
