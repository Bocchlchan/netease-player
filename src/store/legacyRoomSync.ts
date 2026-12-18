import { resolveSongList } from '../api/catalog'
import {
  reportListenTogetherPlayCommand,
  reportListenTogetherPlaylist,
  type ListenTogetherSyncPlaylistResult,
} from '../api/listenTogether'
import type { Song } from '../api/types'
import { usePlayerStore } from './playerStore'

const QUEUE_LIMIT = 200

function onlineIds(queue: Song[]) {
  return queue.filter((song) => song.id > 0).map((song) => song.id)
}

function includeTarget(ids: number[], target: number) {
  return ids.includes(target) ? ids : [target, ...ids]
}

// One session per two-person room. Remote playback changes must not be reported back as user input.
export function createLegacyRoomSync(roomId: string, userId: number) {
  let closed = false
  let clientSeq = 0
  let playlistVersion = 1
  let localCommandUntil = 0
  let suppressUntil = 0
  let applyingRemote = false
  let initial = true
  let lastServerSeq: number | undefined
  let lastCommand = ''
  let lastRemoteQueue = ''
  let lastLocalQueue = onlineIds(usePlayerStore.getState().queue).join(',')
  let roomSongIds = new Set<number>()

  const suppressed = () => closed || applyingRemote || Date.now() <= suppressUntil

  async function publishQueue(ids: number[], anchor: number) {
    const targets = includeTarget(ids.slice(0, QUEUE_LIMIT), anchor).slice(0, QUEUE_LIMIT)
    lastLocalQueue = ids.join(',')
    roomSongIds = new Set(targets)
    await reportListenTogetherPlaylist(roomId, userId, targets, anchor, ++playlistVersion).catch(() => {})
  }

  async function publishTrack(target: number, former: number, first = false) {
    const state = usePlayerStore.getState()
    localCommandUntil = Date.now() + 3000
    if (first) suppressUntil = Date.now() + 1500
    if (first || !roomSongIds.has(target)) await publishQueue(onlineIds(state.queue), target)
    if (closed || (!first && usePlayerStore.getState().currentSong?.id !== target)) return
    await reportListenTogetherPlayCommand(roomId, {
      commandType: 'GOTO',
      progressMs: first ? state.currentTime * 1000 : 0,
      playStatus: first && !state.isPlaying ? 'PAUSE' : 'PLAY',
      formerSongId: former > 0 ? former : -1,
      targetSongId: target,
      clientSeq: ++clientSeq,
    }).catch(() => {})
  }

  function publishPosition(seekTime?: number) {
    const { currentSong, currentTime, isPlaying } = usePlayerStore.getState()
    if (suppressed() || !currentSong || currentSong.id <= 0) return
    const playStatus = isPlaying ? 'PLAY' : 'PAUSE'
    localCommandUntil = Date.now() + (seekTime === undefined ? 2500 : 3000)
    void reportListenTogetherPlayCommand(roomId, {
      commandType: seekTime === undefined ? playStatus : 'PROGRESS',
      progressMs: (seekTime ?? currentTime) * 1000,
      playStatus,
      formerSongId: currentSong.id,
      targetSongId: currentSong.id,
      clientSeq: ++clientSeq,
    }).catch(() => {})
  }

  function subscribe() {
    closed = false
    let seekTimer: number | undefined
    let queueTimer: number | undefined
    const unsubscribe = usePlayerStore.subscribe((state, prev) => {
      if (suppressed()) return
      const id = state.currentSong?.id
      const former = prev.currentSong?.id
      if (id !== former) {
        window.clearTimeout(seekTimer)
        if (id && id > 0 && former) void publishTrack(id, former)
      }
      if (state.isPlaying !== prev.isPlaying && !state.isLoadingUrl) publishPosition()
      if (state.manualSeekEvent && state.manualSeekEvent !== prev.manualSeekEvent) {
        const { time } = state.manualSeekEvent
        window.clearTimeout(seekTimer)
        seekTimer = window.setTimeout(() => publishPosition(time), 250)
      }
      if (state.queue !== prev.queue) {
        window.clearTimeout(queueTimer)
        queueTimer = window.setTimeout(() => {
          if (suppressed()) return
          const { queue, currentSong } = usePlayerStore.getState()
          const ids = onlineIds(queue)
          if (!ids.length || ids.join(',') === lastLocalQueue) return
          void publishQueue(ids, currentSong && currentSong.id > 0 ? currentSong.id : ids[0])
        }, 300)
      }
    })
    return () => {
      closed = true
      unsubscribe()
      window.clearTimeout(seekTimer)
      window.clearTimeout(queueTimer)
    }
  }

  function newCommand(cmd: ListenTogetherSyncPlaylistResult['playCommand']) {
    if (!cmd) return null
    if (cmd.serverSeq !== undefined && lastServerSeq !== undefined && cmd.serverSeq <= lastServerSeq) return null
    const key = [cmd.serverSeq, cmd.clientSeq, cmd.commandType, cmd.targetSongId, cmd.playStatus,
      cmd.progress, cmd.userId].join('|')
    if (key === lastCommand) return null
    lastCommand = key
    if (cmd.serverSeq !== undefined) lastServerSeq = cmd.serverSeq
    if (!initial && cmd.userId === userId && Date.now() <= localCommandUntil) return null
    return cmd
  }

  async function apply(sync: ListenTogetherSyncPlaylistResult) {
    if (closed) return
    const ids = sync.songIds.slice(0, QUEUE_LIMIT)
    const version = sync.versionList.length
      ? sync.versionList.map((entry) => entry.userId + ':' + entry.version).join(',')
      : sync.version
    const key = [version, sync.anchorSongId, ids.join(',')].join('|')
    const changed = ids.length > 0 && lastRemoteQueue !== key
    if (changed) {
      roomSongIds = new Set(ids)
      lastRemoteQueue = key
    }

    const cmd = newCommand(sync.playCommand)
    const anchor = initial && !sync.playCommand && ids.length ? sync.anchorSongId ?? ids[0] : undefined
    initial = false
    const target = cmd?.targetSongId ?? anchor
    const { queue, currentSong } = usePlayerStore.getState()
    const switchTrack = target && target > 0 && target !== currentSong?.id
    if (!cmd && !switchTrack && !changed) return

    const localIds = onlineIds(queue)
    const reorder = changed && ids.join(',') !== localIds.slice(0, QUEUE_LIMIT).join(',')
    if (changed && !reorder) lastLocalQueue = localIds.join(',')
    if (!cmd && !switchTrack && !reorder) return

    applyingRemote = true
    suppressUntil = Date.now() + 4000
    try {
      if (switchTrack) {
        const cached = queue.find((song) => song.id === target)
        const replaceQueue = ids.length > 0 && (changed || !cached)
        const ordered = await resolveSongList(replaceQueue ? includeTarget(ids, target) : [target], queue)
        const song = ordered.find((item) => item.id === target)
        if (closed || !song) return
        if (replaceQueue) lastLocalQueue = onlineIds(ordered).join(',')
        await usePlayerStore.getState().playSong(song, replaceQueue ? ordered : undefined, {
          initialTime: cmd && cmd.progress > 0 ? cmd.progress / 1000 : undefined,
          autoPlay: cmd?.playStatus !== 'PAUSE',
        })
        return
      }

      if (reorder) {
        const ordered = await resolveSongList(ids, queue)
        if (closed) return
        if (ordered.length) {
          lastLocalQueue = onlineIds(ordered).join(',')
          usePlayerStore.getState().syncQueueOnly(ordered)
        }
      }
      if (!cmd) return
      const player = usePlayerStore.getState()
      const playing = cmd.playStatus === 'PLAY'
      if (playing !== player.isPlaying) player.setIsPlaying(playing)
      if (cmd.commandType === 'PROGRESS' || cmd.commandType === 'PAUSE' ||
          Math.abs(cmd.progress - player.currentTime * 1000) > 1800) {
        player.seekTo(cmd.progress / 1000)
      }
    } finally {
      applyingRemote = false
      suppressUntil = Math.max(suppressUntil, Date.now() + 1200)
    }
  }

  return {
    roomId,
    userId,
    subscribe,
    apply,
    publishInitial: (songId: number) => publishTrack(songId, -1, true),
  }
}
