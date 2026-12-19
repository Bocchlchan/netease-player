import { useCallback, useEffect, useRef, useState } from 'react'
import { canUseEapi } from '../api/client'
import {
  acceptListenTogetherInvite,
  buildLegacyShareUrl,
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
  sendListenTogetherHeartbeat,
  sendMultiChatMessage,
  sendMultiHeartbeat,
  type ListenTogetherMode,
  type ListenTogetherRoomInfo,
  type MultiChatMessage,
  type MultiPlaybackSnapshot,
  type MultiWaitSongItem,
  type Song,
  type UserProfile,
} from '../api/netease'
import { createLegacyRoomSync } from '../store/legacyRoomSync'
import { useListenTogetherStore } from '../store/listenTogetherStore'
import { usePlayerStore } from '../store/playerStore'
import { showToastMessage } from '../store/toastStore'

function computeMultiTargetMs(snapshot: MultiPlaybackSnapshot): number {
  const raw = snapshot.playedTimeMs + Math.max(0, Date.now() - snapshot.sampledAt)
  if (snapshot.durationMs > 0) {
    return Math.max(0, Math.min(raw, Math.max(0, snapshot.durationMs - 100)))
  }
  return Math.max(0, raw)
}

interface HeartbeatStatusInfo {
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
    options?: { mode?: 'dual' | 'multi'; allowStrangerMatch?: boolean },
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
  const [roomInfo, setRoomInfo] = useState<ListenTogetherRoomInfo | null>(null)
  const inRoom = roomInfo !== null
  const roomMode = roomInfo?.mode ?? null
  const roomId = roomInfo?.roomId ?? null
  const shareUrl = roomInfo?.shareUrl ?? ''
  const onlineCount = roomInfo?.onlineCount ?? roomInfo?.roomUsers?.length ?? 0
  const [busy, setBusy] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null)
  const [heartbeatStatus, setHeartbeatStatus] = useState<HeartbeatStatusInfo | null>(null)
  const [multiPlayback, setMultiPlayback] = useState<MultiPlaybackSnapshot | null>(null)
  const [waitSongs, setWaitSongs] = useState<MultiWaitSongItem[]>([])
  const [playedSongs, setPlayedSongs] = useState<MultiWaitSongItem[]>([])
  const [chatMessages, setChatMessages] = useState<MultiChatMessage[]>([])
  const [currentRoomSong, setCurrentRoomSong] = useState<Song | null>(null)

  // Async room requests can finish after leaving or switching rooms.
  const activeRoom = useRef<{
    id: string
    userId: number
    mode: ListenTogetherMode
    legacy: ReturnType<typeof createLegacyRoomSync> | null
  } | null>(null)
  const fetchingSongIdRef = useRef<number | null>(null)
  const lastAppliedMultiSongKeyRef = useRef<string | null>(null)
  const multiPlaybackRef = useRef<MultiPlaybackSnapshot | null>(null)
  const syncTokenRef = useRef(0)
  const userId = user?.userId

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
    activeRoom.current = null
    setRoomInfo(null)
    setLastSyncAt(null)
    setHeartbeatStatus(null)
    setMultiPlayback(null)
    setWaitSongs([])
    setPlayedSongs([])
    setChatMessages([])
    setCurrentRoomSong(null)
    lastAppliedMultiSongKeyRef.current = null
  }, [])

  const refreshMultiAuxiliary = useCallback(
    async (targetRoomId: string, liveBizId = '', includeMembersAndChat = true) => {
      const room = activeRoom.current
      if (room?.mode !== 'multi' || room.id !== targetRoomId) return
      const [waitList, playedList, membersRes, chatList] = await Promise.all([
        getMultiWaitSongs(targetRoomId, liveBizId).catch(() => null),
        getMultiPlayedSongs(targetRoomId).catch(() => null),
        includeMembersAndChat ? getMultiRoomMembers(targetRoomId).catch(() => null) : null,
        includeMembersAndChat ? getMultiChatHistory(targetRoomId, room.userId).catch(() => null) : null,
      ])
      if (activeRoom.current !== room) return
      if (waitList) setWaitSongs(waitList)
      if (playedList) setPlayedSongs(playedList)
      if (membersRes) {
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
      if (activeRoom.current?.mode !== 'multi' || activeRoom.current.id !== targetRoomId) return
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
          if (token !== syncTokenRef.current || !targetSong ||
              multiPlaybackRef.current?.song?.songId !== targetSongId) return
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
          if (token === syncTokenRef.current) {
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
      const room = activeRoom.current
      if (room?.mode !== 'multi' || room.id !== targetRoomId) return null
      const t0 = Date.now()
      const hb = await sendMultiHeartbeat(targetRoomId)
      if (room !== activeRoom.current) return null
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

  const applyRoomInfo = useCallback((info: ListenTogetherRoomInfo, uid: number) => {
    const room = activeRoom.current
    if (room?.id !== info.roomId || room.mode !== info.mode || room.userId !== uid) {
      if (room) resetRoomState()
      activeRoom.current = {
        id: info.roomId,
        mode: info.mode,
        userId: uid,
        legacy: info.mode === 'legacy' ? createLegacyRoomSync(info.roomId, uid) : null,
      }
    }
    const creator = info.creatorId ?? uid
    const shareUrl = info.shareUrl || (info.mode === 'multi'
      ? buildMultiShareUrl(info.roomId, creator)
      : buildLegacyShareUrl(info.roomId, creator, usePlayerStore.getState().currentSong?.id))
    setRoomInfo({ ...info, shareUrl })
    setLastSyncAt(Date.now())
    return activeRoom.current?.legacy
  }, [resetRoomState])

  useEffect(() => {
    let cancelled = false
    void Promise.resolve().then(async () => {
      if (cancelled) return
      if (!userId) {
        resetRoomState()
        return
      }
      if (activeRoom.current && activeRoom.current.userId !== userId) resetRoomState()
      if (!canUseEapi()) return
      try {
        const status = await getListenTogetherStatus()
        if (cancelled) return
        if (status.inRoom && status.roomInfo?.roomId) {
          applyRoomInfo(status.roomInfo, userId)
          if (status.roomInfo.mode === 'multi' && status.multiPlayback) {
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
  }, [userId, resetRoomState, applyMultiSnapshot, applyRoomInfo])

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
        const hb = await triggerSingleMultiHeartbeat(roomId)
        if (cancelled || !hb || hb.roomEnded) return
        nextDelayMs = Math.min(8000, Math.max(3000, hb.heartBeatDurationSec * 1000))
        if (tickCount === 1 || tickCount % 3 === 0) {
          const liveBizId =
            hb.playback?.song?.songBizId ?? multiPlaybackRef.current?.song?.songBizId ?? ''
          void refreshMultiAuxiliary(roomId, liveBizId, true)
        }
      } catch (err) {
        if (!cancelled) {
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
  }, [inRoom, roomId, roomMode, triggerSingleMultiHeartbeat, refreshMultiAuxiliary])

  useEffect(() => {
    const session = activeRoom.current?.legacy
    if (roomMode !== 'legacy' || !roomId || !session || session.userId !== userId) return
    const unsubscribe = session.subscribe()
    let cancelled = false
    let timerId: number | null = null
    let tickCount = 0

    const runLoop = async () => {
      if (cancelled) return
      tickCount += 1
      try {
        const synced = await getListenTogetherSyncPlaylist(roomId).catch(() => null)
        if (cancelled) return
        if (synced) {
          setLastSyncAt(Date.now())
          await session.apply(synced)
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
            applyRoomInfo(status.roomInfo, session.userId)
            if (activeRoom.current?.legacy !== session) return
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
            } catch (err) {
              if (!cancelled) {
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
      unsubscribe()
      if (timerId !== null) {
        window.clearTimeout(timerId)
      }
    }
  }, [roomId, roomMode, userId, resetRoomState, applyRoomInfo])

  useEffect(() => {
    if (roomMode !== 'multi' || !roomId) return
    return usePlayerStore.subscribe((state, prev) => {
      if (prev.isPlaying || !state.isPlaying) return
      const snap = multiPlaybackRef.current
      if (snap?.song && snap.song.songId > 0) void applyMultiSnapshot(roomId, snap, true)
    })
  }, [roomId, roomMode, applyMultiSnapshot])

  const createRoom = useCallback(
    async (
      options?: { mode?: 'dual' | 'multi'; allowStrangerMatch?: boolean },
    ) => {
      if (!user) {
        onRequireLogin()
        return
      }
      const { mode = 'dual', allowStrangerMatch = false } = options ?? {}
      const state = usePlayerStore.getState()

      const candidateSong = state.currentSong && state.currentSong.id > 0
        ? state.currentSong
        : state.queue.find((song) => song.id > 0)
      if (mode === 'dual') {
        setBusy(true)
        try {
          const created = await createListenTogetherRoom()
          const session = applyRoomInfo({
            ...created.roomInfo,
            creatorId: created.roomInfo.creatorId ?? user.userId,
            shareUrl: buildLegacyShareUrl(created.roomId, user.userId, candidateSong?.id),
          }, user.userId)
          if (candidateSong) await session?.publishInitial(candidateSong.id)
          showToastMessage('已创建双人一起听房间')
        } catch (err) {
          handleApiError(err, '创建一起听房间失败')
        } finally {
          setBusy(false)
        }
        return
      }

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
        applyRoomInfo({
          ...(status?.roomInfo ?? created.roomInfo),
          roomId: created.roomId,
          shareUrl: created.shareUrl,
        }, user.userId)
        setCurrentRoomSong(candidateSong)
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
    [user, onRequireLogin, handleApiError, applyMultiSnapshot, applyRoomInfo],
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
          applyRoomInfo({ ...nextRoomInfo, roomId: parsed.roomId }, user.userId)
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
        applyRoomInfo({ ...nextRoomInfo, roomId: parsed.roomId, mode: 'legacy' }, user.userId)
        showToastMessage('已加入一起听房间')
        return true
      } catch (err) {
        handleApiError(err, '加入一起听房间失败')
        return false
      } finally {
        setBusy(false)
      }
    },
    [user, onRequireLogin, handleApiError, applyMultiSnapshot, applyRoomInfo],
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
          applyRoomInfo(status.roomInfo, user.userId)
          if (status.roomInfo.mode === 'multi') {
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
    [user, onRequireLogin, resetRoomState, handleApiError, applyMultiSnapshot, applyRoomInfo, refreshMultiAuxiliary],
  )

  const changeRoomSong = useCallback(
    async (
      operation: 1 | 2 | 3 | 4 | 7,
      songId: number,
      bizId: string,
      success: string,
      failure: string,
    ) => {
      if (!inRoom || !roomId || roomMode !== 'multi') return
      setSyncing(true)
      try {
        await operateMultiSong(roomId, songId, bizId, operation)
        showToastMessage(success)
        let liveBizId = multiPlaybackRef.current?.song?.songBizId ?? ''
        if (operation === 3 || operation === 4) {
          const hb = await triggerSingleMultiHeartbeat(roomId, operation === 4)
          if (operation === 3 || !hb || hb.roomEnded) return
          liveBizId = hb.playback?.song?.songBizId ?? ''
        }
        await refreshMultiAuxiliary(roomId, liveBizId, false)
      } catch (err) {
        handleApiError(err, failure)
      } finally {
        setSyncing(false)
      }
    },
    [inRoom, roomId, roomMode, handleApiError, refreshMultiAuxiliary, triggerSingleMultiHeartbeat],
  )

  const pushSongToRoom = useCallback(
    async (song: Song) => {
      if (!user) return onRequireLogin()
      if (!inRoom || !roomId || roomMode !== 'multi') {
        showToastMessage('当前未加入多人一起听房间')
        return
      }
      if (!song || song.id <= 0) {
        showToastMessage('仅支持推荐在线歌曲到一起听房间')
        return
      }
      return changeRoomSong(1, song.id, '0', `已推荐《${song.name}》到房间待播`, '推荐歌曲失败')
    },
    [user, inRoom, roomId, roomMode, onRequireLogin, changeRoomSong],
  )

  const topRoomSong = (songId: number, bizId: string) =>
    changeRoomSong(2, songId, bizId, '已顶歌', '顶歌失败')

  const removeRoomSong = (songId: number, bizId: string) =>
    changeRoomSong(7, songId, bizId, '已删除推荐歌曲', '删除推荐歌曲失败')

  async function changeCurrentSong(operation: 3 | 4) {
    if (!inRoom || !roomId || roomMode !== 'multi') return
    const cur = multiPlaybackRef.current?.song
    if (!cur || cur.songId <= 0) {
      showToastMessage('当前房间暂无正在播放的歌曲')
      return
    }
    return operation === 3
      ? changeRoomSong(3, cur.songId, cur.songBizId, '已点赞当前歌曲', '点赞失败')
      : changeRoomSong(4, cur.songId, cur.songBizId, '已切到下一首', '切歌失败')
  }

  const sendChat = useCallback(
    async (text: string): Promise<boolean> => {
      if (!user) {
        onRequireLogin()
        return false
      }
      const room = activeRoom.current
      if (!roomId || room?.mode !== 'multi' || room.id !== roomId) return false
      const trimmed = text.trim()
      if (!trimmed) return false
      setSyncing(true)
      try {
        let chatRoomId = roomInfo?.chatRoomId
        if (!chatRoomId) {
          const status = await getMultiRoomStatus().catch(() => null)
          if (room !== activeRoom.current) return false
          chatRoomId = status?.roomInfo?.chatRoomId
          if (status?.roomInfo) {
            setRoomInfo((prev) => (prev ? { ...prev, chatRoomId } : status.roomInfo))
          }
        }
        await sendMultiChatMessage(roomId, chatRoomId ?? '', trimmed)
        const history = await getMultiChatHistory(roomId, user.userId).catch(() => null)
        if (history && activeRoom.current === room) setChatMessages(history)
        return true
      } catch (err) {
        handleApiError(err, '发送消息失败')
        return false
      } finally {
        setSyncing(false)
      }
    },
    [user, roomId, roomInfo, onRequireLogin, handleApiError],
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
    likeCurrentRoomSong: () => changeCurrentSong(3),
    skipCurrentRoomSong: () => changeCurrentSong(4),
    removeRoomSong,
    sendChat,
  }
}
