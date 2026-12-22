import type { Song } from '../../api/types'
import { clearLastSession, saveLastSession } from './persistence'
import type { PlayerGet, PlayerSet, PlayerState } from './types'

function nextIndex({ queue, currentIndex: index, playMode, queuedNext }: PlayerState) {
  const priority = queuedNext ? queue.indexOf(queuedNext) : -1
  if (priority >= 0 && priority !== index) return priority
  if (playMode !== 'shuffle' || queue.length <= 1) return (index + 1) % queue.length
  if (index < 0) return Math.floor(Math.random() * queue.length)
  const choice = Math.floor(Math.random() * (queue.length - 1))
  return choice < index ? choice : choice + 1
}

export function queuePosition(queue: Song[], song: Song, preferred?: number) {
  if (preferred !== undefined && queue[preferred]?.id === song.id) return preferred
  const exact = queue.indexOf(song)
  return exact >= 0 ? exact : queue.findIndex((entry) => entry.id === song.id)
}

export function canAutoMix(state: PlayerState, candidateId?: number) {
  const { queue, currentIndex, currentSong, playMode } = state
  if (!state.automixEnabled || state.sleepTimerMode === 'afterTrack' || state.isLoadingUrl ||
      playMode === 'loop' || queue.length < 2 || currentIndex < 0 || !currentSong ||
      currentSong.id <= 0 || currentIndex >= queue.length) return false
  if (candidateId === undefined) return true
  if (state.queuedNext) return state.queuedNext.id === candidateId
  return playMode === 'sequence'
    ? queue[(currentIndex + 1) % queue.length].id === candidateId
    : queue.some((song, index) => song.id === candidateId && index !== currentIndex)
}

type QueueActions = Pick<PlayerState,
  | 'nextSong' | 'prevSong' | 'pickNextQueueSong' | 'playNext'
  | 'syncQueueOnly' | 'removeFromQueue' | 'reorderQueue'
>

export function createQueueActions(set: PlayerSet, get: PlayerGet): QueueActions {
  return {
    nextSong: async (autoAdvance = false, consecutiveErrors = 0) => {
      const state = get()
      const { queue, playSong } = state
      if (queue.length === 0) {
        if (autoAdvance) set({ isPlaying: false })
        return
      }
      const queueIndex = nextIndex(state)
      await playSong(queue[queueIndex], queue, { autoAdvance, consecutiveErrors, queueIndex })
    },

    prevSong: async () => {
      const { queue, currentIndex, playSong } = get()
      if (queue.length === 0) return
      const prevIdx = currentIndex <= 0 ? queue.length - 1 : currentIndex - 1
      await playSong(queue[prevIdx], queue, { queueIndex: prevIdx })
    },

    pickNextQueueSong: () => {
      const state = get()
      return canAutoMix(state) ? state.queue[nextIndex(state)] : null
    },

    syncQueueOnly: (nextQueue) => {
      if (nextQueue.length === 0) return
      const { currentSong, currentIndex } = get()
      const nextIndex = currentSong ? queuePosition(nextQueue, currentSong, currentIndex) : -1
      saveLastSession(currentSong ?? nextQueue[0], nextQueue, nextIndex)
      set({
        queue: nextQueue,
        currentIndex: nextIndex,
        queuedNext: null,
      })
    },

    removeFromQueue: (index) => {
      const { queue, currentIndex, currentSong, isHeartbeatMode, playSong, clearQueue, queuedNext } = get()
      if (index < 0 || index >= queue.length) return
      const nextQueue = queue.filter((_, i) => i !== index)
      if (nextQueue.length === 0) {
        if (currentSong && currentIndex < 0) {
          clearLastSession()
          set({ queue: nextQueue, queuedNext: null })
          return
        }
        clearQueue()
        return
      }
      if (index === currentIndex) {
        const nextIdx = Math.min(index, nextQueue.length - 1)
        void playSong(nextQueue[nextIdx], nextQueue, { heartbeat: isHeartbeatMode, queueIndex: nextIdx })
        return
      }
      const nextCurrentIndex = index < currentIndex ? currentIndex - 1 : currentIndex
      saveLastSession(nextQueue[nextCurrentIndex] ?? nextQueue[0], nextQueue, nextCurrentIndex)
      set({
        queue: nextQueue,
        currentIndex: nextCurrentIndex,
        queuedNext: queue[index] === queuedNext ? null : queuedNext,
      })
    },

    playNext: (song) => {
      const state = get()
      if (!state.currentSong) {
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
      saveLastSession(state.currentSong, nextQueue, nextCurrentIdx)
      set({ queue: nextQueue, currentIndex: nextCurrentIdx, queuedNext: song })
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
        saveLastSession(state.currentSong, nextQueue, nextCurrentIdx)
      }
      set({ queue: nextQueue, currentIndex: nextCurrentIdx, queuedNext: null })
    },
  }
}
