import { useCallback, useEffect, useRef, useState } from 'react'
import {
  acceptListenTogetherInvite,
  buildMultiShareUrl,
  checkListenTogetherRoom,
  createListenTogetherRoom,
  createMultiListenTogetherRoom,
  endListenTogetherRoom,
  exitMultiListenTogetherRoom,
  getListenTogetherStatus,
  getListenTogetherSyncPlaylist,
  getMultiChatHistory,
  getMultiPlayedSongs,
  getMultiRoomMembers,
  getMultiRoomStatus,
  getMultiWaitSongs,
  getSongsByIds,
  joinMultiListenTogetherRoom,
  operateMultiSong,
  parseListenTogetherInvite,
  reportListenTogetherPlayCommand,
  reportListenTogetherPlaylist,
  sendListenTogetherHeartbeat,
  sendMultiChatMessage,
  sendMultiHeartbeat,
  type ListenTogetherMode,
  type ListenTogetherRoomInfo,
  type ListenTogetherSyncPlaylistResult,
  type MultiChatMessage,
  type MultiPlaybackSnapshot,
  type MultiWaitSongItem,
  type Song,
  type UserProfile,
} from '../api/netease'
import { useListenTogetherStore } from '../store/listenTogetherStore'
import { usePlayerStore } from '../store/playerStore'
import { showToastMessage } from '../store/toastStore'

function buildLegacyShareUrl(roomId: string, inviterId?: number, songId?: number): string {
  const params = new URLSearchParams({ roomId })
  if (inviterId && inviterId > 0) params.set('inviterId', String(inviterId))
  if (songId && songId > 0) params.set('songId', String(songId))
  return `https://st.music.163.com/listen-together/share/?${params.toString()}`
}

function computeMultiTargetMs(snapshot: MultiPlaybackSnapshot): number {
  const raw = snapshot.playedTimeMs + Math.max(0, Date.now() - snapshot.sampledAt)
  if (snapshot.durationMs > 0) {
    return Math.max(0, Math.min(raw, Math.max(0, snapshot.durationMs - 100)))
  }
  return Math.max(0, raw)
}

export interface HeartbeatStatusInfo {
  ok: boolean
  code: number
  message?: string
  at: number
  latencyMs?: number
}

export interface UseListenTogetherReturn {
  inRoom: boolean
  roomMode: ListenTogetherMode | null
  roomId: string | null
  roomInfo: ListenTogetherRoomInfo | null
  shareUrl: string
  busy: boolean
  syncing: boolean
  lastSyncAt: number | null
  heartbeatStatus: HeartbeatStatusInfo | null
  multiPlayback: MultiPlaybackSnapshot | null
  waitSongs: MultiWaitSongItem[]
  playedSongs: MultiWaitSongItem[]
  chatMessages: MultiChatMessage[]
  onlineCount: number
  currentRoomSong: Song | null
  createRoom: (
    options?: { mode?: 'dual' | 'multi'; allowStrangerMatch?: boolean } | boolean,
  ) => Promise<void>
  joinByInput: (rawInput: string, manualInviterId?: string) => Promise<boolean>
  leaveRoom: () => Promise<void>
  refreshStatus: (silent?: boolean) => Promise<void>
  pushSongToRoom: (song: Song) => Promise<void>
  topRoomSong: (songId: number, bizId: string) => Promise<void>
  likeCurrentRoomSong: () => Promise<void>
  skipCurrentRoomSong: () => Promise<void>
  removeRoomSong: (songId: number, bizId: string) => Promise<void>
  sendChat: (text: string) => Promise<boolean>
}

export function useListenTogether(
  user: UserProfile | null,
  onRequireLogin: () => void,
): UseListenTogetherReturn {
  const [inRoom, setInRoom] = useState(false)
  const [roomMode, setRoomMode] = useState<ListenTogetherMode | null>(null)
  const [roomId, setRoomId] = useState<string | null>(null)
  const [roomInfo, setRoomInfo] = useState<ListenTogetherRoomInfo | null>(null)
  const [shareUrl, setShareUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null)
  const [heartbeatStatus, setHeartbeatStatus] = useState<HeartbeatStatusInfo | null>(null)
  const [multiPlayback, setMultiPlayback] = useState<MultiPlaybackSnapshot | null>(null)
  const [waitSongs, setWaitSongs] = useState<MultiWaitSongItem[]>([])
  const [playedSongs, setPlayedSongs] = useState<MultiWaitSongItem[]>([])
  const [chatMessages, setChatMessages] = useState<MultiChatMessage[]>([])
  const [onlineCount, setOnlineCount] = useState(0)
  const [currentRoomSong, setCurrentRoomSong] = useState<Song | null>(null)

  const currentSong = usePlayerStore((s) => s.currentSong)
  const queue = usePlayerStore((s) => s.queue)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const manualSeekEvent = usePlayerStore((s) => s.manualSeekEvent)

  const localQueueSig = queue
    .filter((s) => s.id > 0)
    .map((s) => s.id)
    .join(',')

  const clientSeqRef = useRef(0)
  const playlistVersionRef = useRef(1)
  const suppressReportUntilRef = useRef(0)
  const localCommandUntilRef = useRef(0)
  const prevSongIdRef = useRef<number | null>(null)
  const prevIsPlayingRef = useRef<boolean | null>(null)
  const prevManualSeekNonceRef = useRef<number | null>(null)
  const fetchingSongIdRef = useRef<number | null>(null)
  const lastAppliedServerSeqRef = useRef<number | null>(null)
  const lastAppliedLegacyCmdSigRef = useRef<string | null>(null)
  const lastAppliedPlaylistVerRef = useRef<string | null>(null)
  const lastSyncedLocalQueueSigRef = useRef<string | null>(null)
  const roomPlaylistIdsRef = useRef<Set<number>>(new Set())
  const applyingRemoteCountRef = useRef(0)
  const lastAppliedMultiSongKeyRef = useRef<string | null>(null)
  const heartbeatFailCountRef = useRef(0)
  const multiPlaybackRef = useRef<MultiPlaybackSnapshot | null>(null)
  const syncTokenRef = useRef(0)
  const userIdRef = useRef<number | undefined>(user?.userId)

  useEffect(() => {
    userIdRef.current = user?.userId
  }, [user?.userId])

  const handleApiError = useCallback(
    (err: unknown, fallbackMessage: string) => {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToastMessage('登录已过期，请重新登录')
        onRequireLogin()
        return
      }
      showToastMessage(err instanceof Error ? err.message : fallbackMessage)
    },
    [onRequireLogin],
  )

  const resetRoomState = useCallback(() => {
    syncTokenRef.current += 1
    fetchingSongIdRef.current = null
    multiPlaybackRef.current = null
    setInRoom(false)
    setRoomMode(null)
    setRoomId(null)
    setRoomInfo(null)
    setShareUrl('')
    setLastSyncAt(null)
    setHeartbeatStatus(null)
    setMultiPlayback(null)
    setWaitSongs([])
    setPlayedSongs([])
    setChatMessages([])
    setOnlineCount(0)
    setCurrentRoomSong(null)
    lastAppliedServerSeqRef.current = null
    lastAppliedLegacyCmdSigRef.current = null
    lastAppliedPlaylistVerRef.current = null
    lastSyncedLocalQueueSigRef.current = null
    roomPlaylistIdsRef.current = new Set()
    applyingRemoteCountRef.current = 0
    lastAppliedMultiSongKeyRef.current = null
    heartbeatFailCountRef.current = 0
  }, [])

  const refreshMultiAuxiliary = useCallback(
    async (targetRoomId: string, liveBizId = '', includeMembersAndChat = true) => {
      const waitPromise = getMultiWaitSongs(targetRoomId, liveBizId).catch(() => null)
      const playedPromise = getMultiPlayedSongs(targetRoomId).catch(() => null)
      if (!includeMembersAndChat) {
        const [waitList, playedList] = await Promise.all([waitPromise, playedPromise])
        if (waitList) setWaitSongs(waitList)
        if (playedList) setPlayedSongs(playedList)
        return
      }
      const [waitList, playedList, membersRes, chatList] = await Promise.all([
        waitPromise,
        playedPromise,
        getMultiRoomMembers(targetRoomId).catch(() => null),
        getMultiChatHistory(targetRoomId, userIdRef.current).catch(() => null),
      ])
      if (waitList) setWaitSongs(waitList)
      if (playedList) setPlayedSongs(playedList)
      if (membersRes) {
        setOnlineCount(membersRes.onlineCount)
        setRoomInfo((prev) =>
          prev
            ? {
                ...prev,
                roomUsers: membersRes.users,
                onlineCount: membersRes.onlineCount,
              }
            : prev,
        )
      }
      if (chatList) setChatMessages(chatList)
    },
    [],
  )

  const applyMultiSnapshot = useCallback(
    async (
      targetRoomId: string,
      next: MultiPlaybackSnapshot,
      forceAlign = false,
    ) => {
      const prev = multiPlaybackRef.current
      const isZeroVersionNewer =
        next.version === 0 && Boolean(prev) && next.sampledAt > (prev?.sampledAt ?? 0)
      if (
        !forceAlign &&
        !isZeroVersionNewer &&
        prev &&
        (next.version < prev.version ||
          (next.version === prev.version && next.sampledAt < prev.sampledAt))
      ) {
        return
      }
      multiPlaybackRef.current = next
      setMultiPlayback(next)

      const songItem = next.song
      if (!songItem || songItem.songId <= 0) return

      const state = usePlayerStore.getState()
      const targetSongId = songItem.songId
      const songKey = `${songItem.songId}:${songItem.songBizId}`
      const bizChanged =
        lastAppliedMultiSongKeyRef.current !== null &&
        lastAppliedMultiSongKeyRef.current !== songKey &&
        state.currentSong?.id === targetSongId

      if (state.currentSong?.id !== targetSongId) {
        if (fetchingSongIdRef.current === targetSongId) return
        const token = ++syncTokenRef.current
        fetchingSongIdRef.current = targetSongId
        try {
          let targetSong: Song | undefined = state.queue.find((s) => s.id === targetSongId)
          if (!targetSong) {
            const fetched = await getSongsByIds([targetSongId])
            targetSong = fetched.find((s) => s.id === targetSongId) ?? fetched[0]
          }
          if (token !== syncTokenRef.current || !targetSong) return
          lastAppliedMultiSongKeyRef.current = songKey
          setCurrentRoomSong(targetSong)
          const latestSnap = multiPlaybackRef.current ?? next
          const targetPosMs = computeMultiTargetMs(latestSnap)
          await usePlayerStore
            .getState()
            .playSong(targetSong, undefined, { initialTime: targetPosMs / 1000 })
          if (token !== syncTokenRef.current) return
          void refreshMultiAuxiliary(targetRoomId, songItem.songBizId, false)
        } finally {
          if (fetchingSongIdRef.current === targetSongId) {
            fetchingSongIdRef.current = null
          }
        }
        return
      }

      lastAppliedMultiSongKeyRef.current = songKey
      if (state.currentSong) {
        setCurrentRoomSong(state.currentSong)
      }
      const targetMs = computeMultiTargetMs(next)
      if (forceAlign || bizChanged) {
        if (!state.isPlaying) {
          state.setIsPlaying(true)
        }
        state.seekTo(targetMs / 1000)
        if (bizChanged) {
          void refreshMultiAuxiliary(targetRoomId, songItem.songBizId, false)
        }
        return
      }
      if (state.isPlaying) {
        if (next.forceSync || Math.abs(targetMs - state.currentTime * 1000) > 2800) {
          state.seekTo(targetMs / 1000)
        }
      }
    },
    [refreshMultiAuxiliary],
  )

  const triggerSingleMultiHeartbeat = useCallback(
    async (targetRoomId: string, forceAlign = false) => {
      const t0 = Date.now()
      const hb = await sendMultiHeartbeat(targetRoomId)
      const latencyMs = Math.max(0, Date.now() - t0)
      setHeartbeatStatus({
        ok: hb.ok,
        code: hb.code,
        message: hb.message,
        at: Date.now(),
        latencyMs,
      })
      setLastSyncAt(Date.now())
      if (hb.roomEnded) {
        resetRoomState()
        showToastMessage('一起听房间已结束')
        return hb
      }
      if (hb.playback) {
        await applyMultiSnapshot(targetRoomId, hb.playback, forceAlign)
      }
      return hb
    },
    [applyMultiSnapshot, resetRoomState],
  )

  useEffect(() => {
    let cancelled = false
    void Promise.resolve().then(async () => {
      if (cancelled) return
      if (!user) {
        resetRoomState()
        return
      }
      if (!window.electronAPI?.neteaseEapiPost) return
      try {
        const status = await getListenTogetherStatus()
        if (cancelled) return
        if (status.inRoom && status.roomInfo?.roomId) {
          const detectedMode: ListenTogetherMode = status.mode ?? status.roomInfo.mode ?? 'legacy'
          if (detectedMode === 'legacy') {
            lastSyncedLocalQueueSigRef.current = usePlayerStore
              .getState()
              .queue.filter((s) => s.id > 0)
              .map((s) => s.id)
              .join(',')
          }
          setInRoom(true)
          setRoomMode(detectedMode)
          setRoomId(status.roomInfo.roomId)
          setRoomInfo(status.roomInfo)
          setOnlineCount(
            status.roomInfo.onlineCount ?? status.roomInfo.roomUsers?.length ?? 1,
          )
          setShareUrl(
            status.roomInfo.shareUrl ||
              (detectedMode === 'multi'
                ? buildMultiShareUrl(
                    status.roomInfo.roomId,
                    status.roomInfo.creatorId ?? user.userId,
                  )
                : buildLegacyShareUrl(
                    status.roomInfo.roomId,
                    status.roomInfo.creatorId ?? user.userId,
                    usePlayerStore.getState().currentSong?.id,
                  )),
          )
          setLastSyncAt(Date.now())
          if (detectedMode === 'multi' && status.multiPlayback) {
            void applyMultiSnapshot(status.roomInfo.roomId, status.multiPlayback, false)
          }
        } else {
          resetRoomState()
        }
      } catch {
      }
    })
    return () => {
      cancelled = true
    }
  }, [user, resetRoomState, applyMultiSnapshot])

  useEffect(() => {
    if (!inRoom || !roomId || roomMode !== 'multi') return
    let cancelled = false
    let timerId: number | null = null
    let tickCount = 0

    const runLoop = async () => {
      if (cancelled) return
      tickCount += 1
      let nextDelayMs = 4500
      try {
        const t0 = Date.now()
        const hb = await sendMultiHeartbeat(roomId)
        if (cancelled) return
        const latencyMs = Math.max(0, Date.now() - t0)
        setHeartbeatStatus({
          ok: hb.ok,
          code: hb.code,
          message: hb.message,
          at: Date.now(),
          latencyMs,
        })
        setLastSyncAt(Date.now())
        if (hb.roomEnded) {
          resetRoomState()
          showToastMessage('一起听房间已结束')
          return
        }
        nextDelayMs = Math.min(8000, Math.max(3000, hb.heartBeatDurationSec * 1000))
        if (hb.ok) {
          heartbeatFailCountRef.current = 0
        } else {
          heartbeatFailCountRef.current += 1
        }
        if (hb.playback) {
          await applyMultiSnapshot(roomId, hb.playback, false)
        }
        if (!cancelled && (tickCount === 1 || tickCount % 3 === 0)) {
          const liveBizId =
            hb.playback?.song?.songBizId ?? multiPlaybackRef.current?.song?.songBizId ?? ''
          void refreshMultiAuxiliary(roomId, liveBizId, true)
        }
      } catch (err) {
        if (!cancelled) {
          heartbeatFailCountRef.current += 1
          setHeartbeatStatus({
            ok: false,
            code: -1,
            message: err instanceof Error ? err.message : '心跳请求失败',
            at: Date.now(),
          })
        }
      } finally {
        if (!cancelled) {
          timerId = window.setTimeout(() => {
            void runLoop()
          }, nextDelayMs)
        }
      }
    }

    void runLoop()

    return () => {
      cancelled = true
      if (timerId !== null) {
        window.clearTimeout(timerId)
      }
    }
  }, [inRoom, roomId, roomMode, resetRoomState, applyMultiSnapshot, refreshMultiAuxiliary])

  const applyLegacySyncResult = useCallback(
    async (
      synced: ListenTogetherSyncPlaylistResult,
      isInitialAlign: boolean,
      isCancelled: () => boolean,
    ) => {
      const remoteIds = synced.songIds.slice(0, 200)
      const remoteSig = remoteIds.join(',')
      const verPart =
        synced.versionList.length > 0
          ? synced.versionList.map((v) => `${v.userId}:${v.version}`).join(',')
          : String(synced.version ?? '')
      const playlistVerKey = `${verPart}|${synced.anchorSongId ?? ''}|${remoteSig}`
      const playlistChanged =
        remoteIds.length > 0 && playlistVerKey !== lastAppliedPlaylistVerRef.current
      if (remoteIds.length > 0) {
        roomPlaylistIdsRef.current = new Set(remoteIds)
        lastAppliedPlaylistVerRef.current = playlistVerKey
      }

      const syncRemoteQueueSilently = async () => {
        if (!playlistChanged || remoteIds.length === 0) return
        const state = usePlayerStore.getState()
        const currentLocalSig = state.queue
          .filter((s) => s.id > 0)
          .map((s) => s.id)
          .slice(0, 200)
          .join(',')
        if (remoteSig === currentLocalSig) {
          lastSyncedLocalQueueSigRef.current = state.queue
            .filter((s) => s.id > 0)
            .map((s) => s.id)
            .join(',')
          return
        }
        applyingRemoteCountRef.current += 1
        suppressReportUntilRef.current = Date.now() + 4000
        try {
          const existingMap = new Map<number, Song>()
          for (const s of state.queue) {
            existingMap.set(s.id, s)
          }
          const missingIds = remoteIds.filter((id) => !existingMap.has(id))
          if (missingIds.length > 0) {
            const fetched = await getSongsByIds(missingIds).catch(() => [] as Song[])
            if (isCancelled()) return
            for (const s of fetched) {
              existingMap.set(s.id, s)
            }
          }
          const ordered = remoteIds
            .map((id) => existingMap.get(id))
            .filter((s): s is Song => Boolean(s))
          if (ordered.length > 0 && !isCancelled()) {
            suppressReportUntilRef.current = Date.now() + 4000
            lastSyncedLocalQueueSigRef.current = ordered.map((s) => s.id).join(',')
            usePlayerStore.getState().syncQueueOnly(ordered)
          }
        } finally {
          applyingRemoteCountRef.current = Math.max(0, applyingRemoteCountRef.current - 1)
          suppressReportUntilRef.current = Math.max(
            suppressReportUntilRef.current,
            Date.now() + 1200,
          )
        }
      }

      const resolveSongAndQueue = async (
        targetSongId: number,
        songIds: number[],
        currentQueue: Song[],
      ): Promise<{ targetSong: Song | undefined; nextQueue: Song[] | undefined }> => {
        const existingMap = new Map<number, Song>()
        for (const s of currentQueue) {
          existingMap.set(s.id, s)
        }
        const inCurrentQueue = existingMap.get(targetSongId)
        if (inCurrentQueue && !playlistChanged) {
          return { targetSong: inCurrentQueue, nextQueue: undefined }
        }
        if (songIds.length > 0) {
          const targetIds = songIds.slice(0, 200)
          if (!targetIds.includes(targetSongId)) {
            targetIds.unshift(targetSongId)
          }
          const missingIds = targetIds.filter((id) => !existingMap.has(id))
          if (missingIds.length > 0) {
            const fetched = await getSongsByIds(missingIds).catch(() => [] as Song[])
            for (const s of fetched) {
              existingMap.set(s.id, s)
            }
          }
          const ordered = targetIds
            .map((id) => existingMap.get(id))
            .filter((s): s is Song => Boolean(s))
          return {
            targetSong: existingMap.get(targetSongId),
            nextQueue: ordered.length > 0 ? ordered : undefined,
          }
        }
        if (inCurrentQueue) {
          return { targetSong: inCurrentQueue, nextQueue: undefined }
        }
        const fetched = await getSongsByIds([targetSongId]).catch(() => [] as Song[])
        return {
          targetSong: fetched.find((s) => s.id === targetSongId) ?? fetched[0],
          nextQueue: undefined,
        }
      }

      const cmd = synced.playCommand
      if (cmd) {
        const sig = `${cmd.serverSeq ?? ''}|${cmd.clientSeq ?? ''}|${cmd.commandType}|${cmd.targetSongId ?? ''}|${cmd.playStatus}|${cmd.progress}|${cmd.userId ?? ''}`
        if (
          cmd.serverSeq !== undefined &&
          lastAppliedServerSeqRef.current !== null &&
          cmd.serverSeq <= lastAppliedServerSeqRef.current
        ) {
          await syncRemoteQueueSilently()
          return
        }
        if (sig === lastAppliedLegacyCmdSigRef.current) {
          await syncRemoteQueueSilently()
          return
        }
        if (
          !isInitialAlign &&
          cmd.userId !== undefined &&
          cmd.userId === userIdRef.current &&
          Date.now() <= localCommandUntilRef.current
        ) {
          if (cmd.serverSeq !== undefined) {
            lastAppliedServerSeqRef.current = cmd.serverSeq
          }
          lastAppliedLegacyCmdSigRef.current = sig
          await syncRemoteQueueSilently()
          return
        }

        if (cmd.serverSeq !== undefined) {
          lastAppliedServerSeqRef.current = cmd.serverSeq
        }
        lastAppliedLegacyCmdSigRef.current = sig
        applyingRemoteCountRef.current += 1
        suppressReportUntilRef.current = Date.now() + 4000
        try {
          const state = usePlayerStore.getState()
          const targetSongId = cmd.targetSongId
          if (targetSongId && targetSongId > 0 && targetSongId !== state.currentSong?.id) {
            const token = ++syncTokenRef.current
            fetchingSongIdRef.current = targetSongId
            try {
              const { targetSong, nextQueue } = await resolveSongAndQueue(
                targetSongId,
                synced.songIds,
                state.queue,
              )
              if (isCancelled() || token !== syncTokenRef.current || !targetSong) return
              suppressReportUntilRef.current = Date.now() + 4000
              if (nextQueue) {
                lastSyncedLocalQueueSigRef.current = nextQueue
                  .filter((s) => s.id > 0)
                  .map((s) => s.id)
                  .join(',')
              }
              await usePlayerStore.getState().playSong(targetSong, nextQueue, {
                initialTime: cmd.progress > 0 ? cmd.progress / 1000 : undefined,
                autoPlay: cmd.playStatus !== 'PAUSE',
              })
            } finally {
              if (fetchingSongIdRef.current === targetSongId) {
                fetchingSongIdRef.current = null
              }
            }
          } else {
            await syncRemoteQueueSilently()
            if (isCancelled()) return
            const latest = usePlayerStore.getState()
            if (cmd.playStatus === 'PAUSE' && latest.isPlaying) {
              latest.setIsPlaying(false)
            } else if (cmd.playStatus === 'PLAY' && !latest.isPlaying) {
              latest.setIsPlaying(true)
            }
            if (
              cmd.progress >= 0 &&
              (cmd.commandType === 'PROGRESS' ||
                cmd.commandType === 'PAUSE' ||
                Math.abs(cmd.progress - latest.currentTime * 1000) > 1800)
            ) {
              latest.seekTo(cmd.progress / 1000)
            }
          }
        } finally {
          applyingRemoteCountRef.current = Math.max(0, applyingRemoteCountRef.current - 1)
          suppressReportUntilRef.current = Math.max(
            suppressReportUntilRef.current,
            Date.now() + 1200,
          )
        }
        return
      }

      if (isInitialAlign && synced.songIds.length > 0) {
        const anchorId = synced.anchorSongId ?? synced.songIds[0]
        const state = usePlayerStore.getState()
        if (anchorId && anchorId > 0 && anchorId !== state.currentSong?.id) {
          const token = ++syncTokenRef.current
          applyingRemoteCountRef.current += 1
          suppressReportUntilRef.current = Date.now() + 4000
          try {
            const { targetSong, nextQueue } = await resolveSongAndQueue(
              anchorId,
              synced.songIds,
              state.queue,
            )
            if (!isCancelled() && token === syncTokenRef.current && targetSong) {
              if (nextQueue) {
                lastSyncedLocalQueueSigRef.current = nextQueue
                  .filter((s) => s.id > 0)
                  .map((s) => s.id)
                  .join(',')
              }
              await usePlayerStore.getState().playSong(targetSong, nextQueue)
            }
          } finally {
            applyingRemoteCountRef.current = Math.max(0, applyingRemoteCountRef.current - 1)
            suppressReportUntilRef.current = Math.max(
              suppressReportUntilRef.current,
              Date.now() + 1200,
            )
          }
          return
        }
      }

      await syncRemoteQueueSilently()
    },
    [],
  )

  useEffect(() => {
    if (!inRoom || !roomId || roomMode !== 'legacy') return
    let cancelled = false
    let timerId: number | null = null
    let tickCount = 0
    let initialAligned = false

    const runLoop = async () => {
      if (cancelled) return
      tickCount += 1
      try {
        const synced = await getListenTogetherSyncPlaylist(roomId).catch(() => null)
        if (cancelled) return
        if (synced) {
          setLastSyncAt(Date.now())
          const isInitial = !initialAligned
          initialAligned = true
          await applyLegacySyncResult(synced, isInitial, () => cancelled)
        }
        if (cancelled) return

        if (tickCount === 1 || tickCount % 6 === 0) {
          const status = await getListenTogetherStatus().catch(() => null)
          if (cancelled) return
          if (status) {
            if (!status.inRoom || !status.roomInfo?.roomId) {
              resetRoomState()
              showToastMessage('一起听房间已结束')
              return
            }
            setRoomInfo(status.roomInfo)
            setOnlineCount(status.roomInfo.roomUsers?.length ?? 1)
            if (status.roomInfo.shareUrl) {
              setShareUrl(status.roomInfo.shareUrl)
            }
          }

          const state = usePlayerStore.getState()
          const activeSong = state.currentSong
          if (activeSong && activeSong.id > 0) {
            try {
              const t0 = Date.now()
              const hb = await sendListenTogetherHeartbeat(
                roomId,
                activeSong.id,
                state.isPlaying ? 'PLAY' : 'PAUSE',
                state.currentTime * 1000,
              )
              if (cancelled) return
              setHeartbeatStatus({
                ok: hb.ok,
                code: hb.code,
                message: hb.message,
                at: Date.now(),
                latencyMs: Math.max(0, Date.now() - t0),
              })
              if (hb.roomEnded) {
                resetRoomState()
                showToastMessage('一起听房间已结束')
                return
              }
              if (hb.ok) {
                heartbeatFailCountRef.current = 0
              } else {
                heartbeatFailCountRef.current += 1
              }
            } catch (err) {
              if (!cancelled) {
                heartbeatFailCountRef.current += 1
                setHeartbeatStatus({
                  ok: false,
                  code: -1,
                  message: err instanceof Error ? err.message : '心跳请求失败',
                  at: Date.now(),
                })
              }
            }
          }
        }
      } catch {
      } finally {
        if (!cancelled) {
          timerId = window.setTimeout(() => {
            void runLoop()
          }, 1500)
        }
      }
    }

    void runLoop()

    return () => {
      cancelled = true
      if (timerId !== null) {
        window.clearTimeout(timerId)
      }
    }
  }, [inRoom, roomId, roomMode, resetRoomState, applyLegacySyncResult])

  useEffect(() => {
    const nextSongId = currentSong?.id ?? null
    const formerSongId = prevSongIdRef.current
    prevSongIdRef.current = nextSongId

    if (!inRoom || !roomId || roomMode !== 'legacy' || !nextSongId || nextSongId <= 0) return
    if (formerSongId === null || formerSongId === nextSongId) return
    if (applyingRemoteCountRef.current > 0 || Date.now() <= suppressReportUntilRef.current) return

    void (async () => {
      const state = usePlayerStore.getState()
      localCommandUntilRef.current = Date.now() + 3000
      if (!roomPlaylistIdsRef.current.has(nextSongId) && userIdRef.current) {
        const queueIds = state.queue.map((s) => s.id).filter((id) => id > 0)
        const targetIds = queueIds.includes(nextSongId)
          ? queueIds.slice(0, 200)
          : [nextSongId, ...queueIds].slice(0, 200)
        playlistVersionRef.current += 1
        roomPlaylistIdsRef.current = new Set(targetIds)
        lastSyncedLocalQueueSigRef.current = queueIds.join(',')
        await reportListenTogetherPlaylist(
          roomId,
          userIdRef.current,
          targetIds,
          nextSongId,
          playlistVersionRef.current,
        ).catch(() => {})
      }
      clientSeqRef.current += 1
      await reportListenTogetherPlayCommand(roomId, {
        commandType: 'GOTO',
        progressMs: 0,
        playStatus: 'PLAY',
        formerSongId: formerSongId > 0 ? formerSongId : -1,
        targetSongId: nextSongId,
        clientSeq: clientSeqRef.current,
      }).catch(() => {})
    })()
  }, [inRoom, roomId, roomMode, currentSong?.id])

  useEffect(() => {
    const prevPlaying = prevIsPlayingRef.current
    prevIsPlayingRef.current = isPlaying

    if (!inRoom || !roomId || prevPlaying === null || prevPlaying === isPlaying) return

    if (roomMode === 'multi') {
      if (!prevPlaying && isPlaying) {
        const snap = multiPlaybackRef.current
        if (snap?.song && snap.song.songId > 0) {
          void applyMultiSnapshot(roomId, snap, true)
        }
      }
      return
    }

    if (roomMode !== 'legacy') return
    if (applyingRemoteCountRef.current > 0 || Date.now() <= suppressReportUntilRef.current) return

    const state = usePlayerStore.getState()
    if (state.isLoadingUrl) return
    const activeSong = state.currentSong
    if (!activeSong || activeSong.id <= 0) return

    localCommandUntilRef.current = Date.now() + 2500
    clientSeqRef.current += 1
    void reportListenTogetherPlayCommand(roomId, {
      commandType: isPlaying ? 'PLAY' : 'PAUSE',
      progressMs: state.currentTime * 1000,
      playStatus: isPlaying ? 'PLAY' : 'PAUSE',
      formerSongId: activeSong.id,
      targetSongId: activeSong.id,
      clientSeq: clientSeqRef.current,
    }).catch(() => {})
  }, [inRoom, roomId, roomMode, isPlaying, applyMultiSnapshot])

  useEffect(() => {
    const nextNonce = manualSeekEvent?.nonce ?? null
    const prevNonce = prevManualSeekNonceRef.current
    prevManualSeekNonceRef.current = nextNonce

    if (
      !inRoom ||
      !roomId ||
      roomMode !== 'legacy' ||
      !manualSeekEvent ||
      nextNonce === prevNonce
    ) {
      return
    }
    if (applyingRemoteCountRef.current > 0 || Date.now() <= suppressReportUntilRef.current) return

    const seekTime = manualSeekEvent.time
    const timer = window.setTimeout(() => {
      if (applyingRemoteCountRef.current > 0 || Date.now() <= suppressReportUntilRef.current) {
        return
      }
      const state = usePlayerStore.getState()
      const activeSong = state.currentSong
      if (!activeSong || activeSong.id <= 0) return
      localCommandUntilRef.current = Date.now() + 3000
      clientSeqRef.current += 1
      void reportListenTogetherPlayCommand(roomId, {
        commandType: 'PROGRESS',
        progressMs: seekTime * 1000,
        playStatus: state.isPlaying ? 'PLAY' : 'PAUSE',
        formerSongId: activeSong.id,
        targetSongId: activeSong.id,
        clientSeq: clientSeqRef.current,
      }).catch(() => {})
    }, 250)

    return () => window.clearTimeout(timer)
  }, [inRoom, roomId, roomMode, manualSeekEvent])

  useEffect(() => {
    if (!inRoom || !roomId || roomMode !== 'legacy') return
    if (lastSyncedLocalQueueSigRef.current === null) {
      lastSyncedLocalQueueSigRef.current = localQueueSig
      return
    }
    if (!localQueueSig || localQueueSig === lastSyncedLocalQueueSigRef.current) return
    if (applyingRemoteCountRef.current > 0 || Date.now() <= suppressReportUntilRef.current) return

    const timer = window.setTimeout(() => {
      if (applyingRemoteCountRef.current > 0 || Date.now() <= suppressReportUntilRef.current) {
        return
      }
      const uid = userIdRef.current
      if (!uid) return
      const state = usePlayerStore.getState()
      const queueIds = state.queue.filter((s) => s.id > 0).map((s) => s.id)
      const latestSig = queueIds.join(',')
      if (!latestSig || latestSig === lastSyncedLocalQueueSigRef.current) return
      const targetIds = queueIds.slice(0, 200)
      const anchorSongId =
        state.currentSong && state.currentSong.id > 0 ? state.currentSong.id : targetIds[0]
      playlistVersionRef.current += 1
      roomPlaylistIdsRef.current = new Set(targetIds)
      lastSyncedLocalQueueSigRef.current = latestSig
      void reportListenTogetherPlaylist(
        roomId,
        uid,
        targetIds,
        anchorSongId,
        playlistVersionRef.current,
      ).catch(() => {})
    }, 300)

    return () => window.clearTimeout(timer)
  }, [inRoom, roomId, roomMode, localQueueSig])

  const createRoom = useCallback(
    async (
      options?: { mode?: 'dual' | 'multi'; allowStrangerMatch?: boolean } | boolean,
    ) => {
      if (!user) {
        onRequireLogin()
        return
      }
      const mode: 'dual' | 'multi' =
        typeof options === 'boolean' ? 'multi' : (options?.mode ?? 'dual')
      const allowStrangerMatch =
        typeof options === 'boolean' ? options : Boolean(options?.allowStrangerMatch)
      const state = usePlayerStore.getState()

      if (mode === 'dual') {
        setBusy(true)
        try {
          const created = await createListenTogetherRoom()
          const activeSong =
            state.currentSong && state.currentSong.id > 0
              ? state.currentSong
              : state.queue.find((s) => s.id > 0)
          const resolvedShareUrl = buildLegacyShareUrl(
            created.roomId,
            user.userId,
            activeSong?.id,
          )
          lastAppliedServerSeqRef.current = null
          lastAppliedLegacyCmdSigRef.current = null
          lastAppliedPlaylistVerRef.current = null
          lastSyncedLocalQueueSigRef.current = state.queue
            .filter((s) => s.id > 0)
            .map((s) => s.id)
            .join(',')
          roomPlaylistIdsRef.current = new Set()

          const nextRoomInfo: ListenTogetherRoomInfo = {
            ...created.roomInfo,
            mode: 'legacy',
            creatorId: created.roomInfo.creatorId ?? user.userId,
            shareUrl: resolvedShareUrl,
          }
          setInRoom(true)
          setRoomMode('legacy')
          setRoomId(created.roomId)
          setRoomInfo(nextRoomInfo)
          setOnlineCount(nextRoomInfo.roomUsers?.length || 1)
          setShareUrl(resolvedShareUrl)
          setLastSyncAt(Date.now())

          const songIds = state.queue.map((s) => s.id).filter((id) => id > 0)
          if (activeSong && activeSong.id > 0 && !songIds.includes(activeSong.id)) {
            songIds.unshift(activeSong.id)
          }
          if (songIds.length > 0) {
            const targetIds = songIds.slice(0, 200)
            const anchorSongId = activeSong?.id ?? targetIds[0]
            playlistVersionRef.current += 1
            roomPlaylistIdsRef.current = new Set(targetIds)
            localCommandUntilRef.current = Date.now() + 3000
            suppressReportUntilRef.current = Date.now() + 1500
            await reportListenTogetherPlaylist(
              created.roomId,
              user.userId,
              targetIds,
              anchorSongId,
              playlistVersionRef.current,
            ).catch(() => {})
            clientSeqRef.current += 1
            await reportListenTogetherPlayCommand(created.roomId, {
              commandType: 'GOTO',
              progressMs: state.currentTime * 1000,
              playStatus: state.isPlaying ? 'PLAY' : 'PAUSE',
              formerSongId: -1,
              targetSongId: anchorSongId,
              clientSeq: clientSeqRef.current,
            }).catch(() => {})
          }
          showToastMessage('已创建双人一起听房间')
        } catch (err) {
          handleApiError(err, '创建一起听房间失败')
        } finally {
          setBusy(false)
        }
        return
      }

      const candidateSong =
        state.currentSong && state.currentSong.id > 0
          ? state.currentSong
          : state.queue.find((s) => s.id > 0)
      if (!candidateSong || candidateSong.id <= 0) {
        showToastMessage('请先播放一首在线歌曲再创建多人一起听房间')
        return
      }
      setBusy(true)
      try {
        const created = await createMultiListenTogetherRoom(
          candidateSong.id,
          user.userId,
          allowStrangerMatch,
        )
        const status = await getMultiRoomStatus().catch(() => null)
        const mergedInfo: ListenTogetherRoomInfo = status?.roomInfo
          ? {
              ...status.roomInfo,
              shareUrl: created.shareUrl,
            }
          : created.roomInfo
        setInRoom(true)
        setRoomMode('multi')
        setRoomId(created.roomId)
        setRoomInfo(mergedInfo)
        setOnlineCount(mergedInfo.onlineCount ?? mergedInfo.roomUsers?.length ?? 1)
        setShareUrl(created.shareUrl)
        setCurrentRoomSong(candidateSong)
        setLastSyncAt(Date.now())
        if (status?.multiPlayback) {
          void applyMultiSnapshot(created.roomId, status.multiPlayback, false)
        }
        showToastMessage('已创建多人一起听房间')
      } catch (err) {
        handleApiError(err, '创建一起听房间失败')
      } finally {
        setBusy(false)
      }
    },
    [user, onRequireLogin, handleApiError, applyMultiSnapshot],
  )

  const joinByInput = useCallback(
    async (rawInput: string, manualInviterId?: string): Promise<boolean> => {
      if (!user) {
        onRequireLogin()
        return false
      }
      const parsed = parseListenTogetherInvite(rawInput)
      if (!parsed) {
        showToastMessage('请输入有效的房间号或网易云邀请链接')
        return false
      }
      if (parsed.isFollowListen) {
        showToastMessage('暂不支持「跟听」链接，请使用普通多人一起听邀请链接')
        return false
      }
      const inviterId = manualInviterId?.trim() || parsed.inviterId
      setBusy(true)
      try {
        if (parsed.mode === 'multi') {
          if (!inviterId) {
            showToastMessage('请填写邀请人 ID 或粘贴完整的网易云分享链接')
            return false
          }
          await joinMultiListenTogetherRoom(parsed.roomId, inviterId)
          const status = await getMultiRoomStatus().catch(() => null)
          const inviterNum = Number(inviterId)
          const resolvedShareUrl = buildMultiShareUrl(
            parsed.roomId,
            Number.isFinite(inviterNum) && inviterNum > 0 ? inviterNum : user.userId,
          )
          const nextRoomInfo: ListenTogetherRoomInfo = status?.roomInfo
            ? {
                ...status.roomInfo,
                shareUrl: status.roomInfo.shareUrl || resolvedShareUrl,
              }
            : {
                roomId: parsed.roomId,
                mode: 'multi',
                creatorId: Number.isFinite(inviterNum) ? inviterNum : undefined,
                shareUrl: resolvedShareUrl,
                onlineCount: 1,
                roomUsers: [],
              }
          setInRoom(true)
          setRoomMode('multi')
          setRoomId(parsed.roomId)
          setRoomInfo(nextRoomInfo)
          setOnlineCount(nextRoomInfo.onlineCount ?? nextRoomInfo.roomUsers?.length ?? 1)
          setShareUrl(nextRoomInfo.shareUrl || resolvedShareUrl)
          setLastSyncAt(Date.now())
          if (status?.multiPlayback) {
            void applyMultiSnapshot(parsed.roomId, status.multiPlayback, true)
          }
          showToastMessage('已加入一起听房间')
          return true
        }

        const check = await checkListenTogetherRoom(parsed.roomId)
        if (!check.joinable) {
          showToastMessage(check.message || '该房间当前无法加入')
          return false
        }
        if (!inviterId) {
          showToastMessage('请填写邀请人 ID 或粘贴完整的网易云分享链接')
          return false
        }
        await acceptListenTogetherInvite(parsed.roomId, inviterId)
        const status = await getListenTogetherStatus().catch(() => null)
        const nextRoomInfo: ListenTogetherRoomInfo = status?.roomInfo ?? {
          roomId: parsed.roomId,
          mode: 'legacy',
          shareUrl: buildLegacyShareUrl(parsed.roomId),
        }
        lastAppliedServerSeqRef.current = null
        lastAppliedLegacyCmdSigRef.current = null
        lastAppliedPlaylistVerRef.current = null
        lastSyncedLocalQueueSigRef.current = usePlayerStore
          .getState()
          .queue.filter((s) => s.id > 0)
          .map((s) => s.id)
          .join(',')
        roomPlaylistIdsRef.current = new Set()
        setInRoom(true)
        setRoomMode('legacy')
        setRoomId(parsed.roomId)
        setRoomInfo(nextRoomInfo)
        setOnlineCount(nextRoomInfo.roomUsers?.length ?? 1)
        setShareUrl(nextRoomInfo.shareUrl || buildLegacyShareUrl(parsed.roomId))
        setLastSyncAt(Date.now())
        showToastMessage('已加入一起听房间')
        return true
      } catch (err) {
        handleApiError(err, '加入一起听房间失败')
        return false
      } finally {
        setBusy(false)
      }
    },
    [user, onRequireLogin, handleApiError, applyMultiSnapshot],
  )

  const leaveRoom = useCallback(async () => {
    if (!roomId) {
      resetRoomState()
      return
    }
    setBusy(true)
    try {
      if (roomMode === 'multi') {
        await exitMultiListenTogetherRoom(roomId)
      } else {
        await endListenTogetherRoom(roomId)
      }
      resetRoomState()
      showToastMessage('已退出一起听房间')
    } catch (err) {
      handleApiError(err, '退出一起听房间失败')
    } finally {
      setBusy(false)
    }
  }, [roomId, roomMode, resetRoomState, handleApiError])

  const refreshStatus = useCallback(
    async (silent = false) => {
      if (!user) {
        if (!silent) onRequireLogin()
        return
      }
      setSyncing(true)
      try {
        const status = await getListenTogetherStatus()
        if (status.inRoom && status.roomInfo?.roomId) {
          const detectedMode: ListenTogetherMode = status.mode ?? status.roomInfo.mode ?? 'legacy'
          if (detectedMode === 'legacy' && lastSyncedLocalQueueSigRef.current === null) {
            lastSyncedLocalQueueSigRef.current = usePlayerStore
              .getState()
              .queue.filter((s) => s.id > 0)
              .map((s) => s.id)
              .join(',')
          }
          setInRoom(true)
          setRoomMode(detectedMode)
          setRoomId(status.roomInfo.roomId)
          setRoomInfo(status.roomInfo)
          setOnlineCount(
            status.roomInfo.onlineCount ?? status.roomInfo.roomUsers?.length ?? 1,
          )
          setShareUrl(
            status.roomInfo.shareUrl ||
              (detectedMode === 'multi'
                ? buildMultiShareUrl(
                    status.roomInfo.roomId,
                    status.roomInfo.creatorId ?? user.userId,
                  )
                : buildLegacyShareUrl(
                    status.roomInfo.roomId,
                    status.roomInfo.creatorId ?? user.userId,
                    usePlayerStore.getState().currentSong?.id,
                  )),
          )
          setLastSyncAt(Date.now())
          if (detectedMode === 'multi') {
            if (status.multiPlayback) {
              await applyMultiSnapshot(status.roomInfo.roomId, status.multiPlayback, false)
            }
            const liveBizId =
              status.multiPlayback?.song?.songBizId ??
              multiPlaybackRef.current?.song?.songBizId ??
              ''
            await refreshMultiAuxiliary(status.roomInfo.roomId, liveBizId, true)
          }
          if (!silent) showToastMessage('已同步一起听房间状态')
        } else {
          resetRoomState()
          if (!silent) showToastMessage('当前未加入任何一起听房间')
        }
      } catch (err) {
        if (!silent) handleApiError(err, '检测房间状态失败')
      } finally {
        setSyncing(false)
      }
    },
    [user, onRequireLogin, resetRoomState, handleApiError, applyMultiSnapshot, refreshMultiAuxiliary],
  )

  const pushSongToRoom = useCallback(
    async (song: Song) => {
      if (!user) {
        onRequireLogin()
        return
      }
      if (!inRoom || !roomId || roomMode !== 'multi') {
        showToastMessage('当前未加入多人一起听房间')
        return
      }
      if (!song || song.id <= 0) {
        showToastMessage('仅支持推荐在线歌曲到一起听房间')
        return
      }
      setSyncing(true)
      try {
        await operateMultiSong(roomId, song.id, '0', 1)
        showToastMessage(`已推荐《${song.name}》到房间待播`)
        const liveBizId = multiPlaybackRef.current?.song?.songBizId ?? ''
        await refreshMultiAuxiliary(roomId, liveBizId, false)
      } catch (err) {
        handleApiError(err, '推荐歌曲失败')
      } finally {
        setSyncing(false)
      }
    },
    [user, inRoom, roomId, roomMode, onRequireLogin, handleApiError, refreshMultiAuxiliary],
  )

  const topRoomSong = useCallback(
    async (songId: number, bizId: string) => {
      if (!inRoom || !roomId || roomMode !== 'multi') return
      setSyncing(true)
      try {
        await operateMultiSong(roomId, songId, bizId, 2)
        showToastMessage('已顶歌')
        const liveBizId = multiPlaybackRef.current?.song?.songBizId ?? ''
        await refreshMultiAuxiliary(roomId, liveBizId, false)
      } catch (err) {
        handleApiError(err, '顶歌失败')
      } finally {
        setSyncing(false)
      }
    },
    [inRoom, roomId, roomMode, handleApiError, refreshMultiAuxiliary],
  )

  const likeCurrentRoomSong = useCallback(async () => {
    if (!inRoom || !roomId || roomMode !== 'multi') return
    const cur = multiPlaybackRef.current?.song
    if (!cur || cur.songId <= 0) {
      showToastMessage('当前房间暂无正在播放的歌曲')
      return
    }
    setSyncing(true)
    try {
      await operateMultiSong(roomId, cur.songId, cur.songBizId, 3)
      showToastMessage('已点赞当前歌曲')
      await triggerSingleMultiHeartbeat(roomId, false)
    } catch (err) {
      handleApiError(err, '点赞失败')
    } finally {
      setSyncing(false)
    }
  }, [inRoom, roomId, roomMode, handleApiError, triggerSingleMultiHeartbeat])

  const skipCurrentRoomSong = useCallback(async () => {
    if (!inRoom || !roomId || roomMode !== 'multi') return
    const cur = multiPlaybackRef.current?.song
    if (!cur || cur.songId <= 0) {
      showToastMessage('当前房间暂无正在播放的歌曲')
      return
    }
    setSyncing(true)
    try {
      await operateMultiSong(roomId, cur.songId, cur.songBizId, 4)
      showToastMessage('已切到下一首')
      const hb = await triggerSingleMultiHeartbeat(roomId, true)
      const liveBizId = hb.playback?.song?.songBizId ?? ''
      await refreshMultiAuxiliary(roomId, liveBizId, false)
    } catch (err) {
      handleApiError(err, '切歌失败')
    } finally {
      setSyncing(false)
    }
  }, [inRoom, roomId, roomMode, handleApiError, triggerSingleMultiHeartbeat, refreshMultiAuxiliary])

  const removeRoomSong = useCallback(
    async (songId: number, bizId: string) => {
      if (!inRoom || !roomId || roomMode !== 'multi') return
      setSyncing(true)
      try {
        await operateMultiSong(roomId, songId, bizId, 7)
        showToastMessage('已删除推荐歌曲')
        const liveBizId = multiPlaybackRef.current?.song?.songBizId ?? ''
        await refreshMultiAuxiliary(roomId, liveBizId, false)
      } catch (err) {
        handleApiError(err, '删除推荐歌曲失败')
      } finally {
        setSyncing(false)
      }
    },
    [inRoom, roomId, roomMode, handleApiError, refreshMultiAuxiliary],
  )

  const sendChat = useCallback(
    async (text: string): Promise<boolean> => {
      if (!user) {
        onRequireLogin()
        return false
      }
      if (!inRoom || !roomId || roomMode !== 'multi') return false
      const trimmed = text.trim()
      if (!trimmed) return false
      setSyncing(true)
      try {
        let chatRoomId = roomInfo?.chatRoomId
        if (!chatRoomId) {
          const status = await getMultiRoomStatus().catch(() => null)
          chatRoomId = status?.roomInfo?.chatRoomId
          if (status?.roomInfo) {
            setRoomInfo((prev) => (prev ? { ...prev, chatRoomId } : status.roomInfo))
          }
        }
        await sendMultiChatMessage(roomId, chatRoomId ?? '', trimmed)
        const history = await getMultiChatHistory(roomId, user.userId).catch(() => null)
        if (history) setChatMessages(history)
        return true
      } catch (err) {
        handleApiError(err, '发送消息失败')
        return false
      } finally {
        setSyncing(false)
      }
    },
    [user, inRoom, roomId, roomMode, roomInfo, onRequireLogin, handleApiError],
  )

  const handleMultiTrackEnded = useCallback(() => {
    if (!inRoom || !roomId || roomMode !== 'multi') return
    void triggerSingleMultiHeartbeat(roomId, true).catch(() => {})
  }, [inRoom, roomId, roomMode, triggerSingleMultiHeartbeat])

  useEffect(() => {
    useListenTogetherStore
      .getState()
      .setListenTogetherBridge(
        inRoom,
        roomMode,
        inRoom && roomMode === 'multi' ? pushSongToRoom : null,
        inRoom && roomMode === 'multi' ? handleMultiTrackEnded : null,
      )
    return () => {
      useListenTogetherStore.getState().setListenTogetherBridge(false, null, null, null)
    }
  }, [inRoom, roomMode, pushSongToRoom, handleMultiTrackEnded])

  return {
    inRoom,
    roomMode,
    roomId,
    roomInfo,
    shareUrl,
    busy,
    syncing,
    lastSyncAt,
    heartbeatStatus,
    multiPlayback,
    waitSongs,
    playedSongs,
    chatMessages,
    onlineCount,
    currentRoomSong,
    createRoom,
    joinByInput,
    leaveRoom,
    refreshStatus,
    pushSongToRoom,
    topRoomSong,
    likeCurrentRoomSong,
    skipCurrentRoomSong,
    removeRoomSong,
    sendChat,
  }
}
