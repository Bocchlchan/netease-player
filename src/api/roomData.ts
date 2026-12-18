export type ListenTogetherMode = 'multi' | 'legacy'

export interface ListenTogetherUser {
  userId: number
  nickname: string
  avatarUrl?: string
}

interface MultiRoomSongItem {
  songId: number
  songBizId: string
  songRcmdUid?: number
}

export interface MultiPlaybackSnapshot {
  song: MultiRoomSongItem | null
  nextSongs: MultiRoomSongItem[]
  version: number
  playedTimeMs: number
  durationMs: number
  sampledAt: number
  forceSync: boolean
  waitSongCount: number
  likeCount: number
}

export interface MultiWaitSongItem {
  id: number
  bizId: string
  name: string
  artists: string
  cover: string
  rcmdNickname: string
  selfRcmd: boolean
  upCnt: number
  uped: boolean
}

export interface MultiChatMessage {
  id: string
  sendUid: number
  sendTime: number
  nickname: string
  avatarUrl?: string
  text: string
  msgType: number
}

export interface ListenTogetherRoomInfo {
  roomId: string
  mode: ListenTogetherMode
  creatorId?: number
  status?: string
  roomUsers?: ListenTogetherUser[]
  shareUrl?: string
  text?: string
  chatRoomId?: string
  roomBizType?: number
  onlineCount?: number
}

export type LegacyPlayCommandType =
  | 'PLAY'
  | 'PAUSE'
  | 'PROGRESS'
  | 'NEXT'
  | 'PREVIOUS'
  | 'GOTO'

interface LegacyPlayCommand {
  commandType: LegacyPlayCommandType
  progress: number
  playStatus: 'PLAY' | 'PAUSE'
  targetSongId?: number
  clientSeq?: number
  serverSeq?: number
  userId?: number
}

export interface ListenTogetherSyncPlaylistResult {
  songIds: number[]
  anchorSongId?: number
  version?: number
  versionList: { userId: number; version: number }[]
  playCommand: LegacyPlayCommand | null
}

export interface ListenTogetherStatus {
  inRoom: boolean
  roomInfo: ListenTogetherRoomInfo | null
  multiPlayback: MultiPlaybackSnapshot | null
}

export interface MultiHeartbeatResult {
  ok: boolean
  code: number
  message?: string
  roomEnded: boolean
  heartBeatDurationSec: number
  playback: MultiPlaybackSnapshot | null
}

interface ParsedListenTogetherInvite {
  roomId: string
  inviterId?: string
  mode: ListenTogetherMode
  isFollowListen?: boolean
}

export function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
}

export function toNumber(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

export function toStringVal(val: unknown): string | undefined {
  if (typeof val === 'string' && val.trim() !== '') return val.trim()
  if (typeof val === 'number' && Number.isFinite(val)) return String(val)
  return undefined
}

function parsePlayStatus(val: unknown): 'PLAY' | 'PAUSE' | undefined {
  if (typeof val !== 'string') return undefined
  const upper = val.toUpperCase()
  if (upper === 'PLAY' || upper === 'PLAYING') return 'PLAY'
  if (upper === 'PAUSE' || upper === 'PAUSED') return 'PAUSE'
  return undefined
}

function parseLegacyCommandType(val: unknown): LegacyPlayCommandType | undefined {
  if (typeof val !== 'string') return undefined
  const upper = val.trim().toUpperCase()
  if (
    upper === 'PLAY' ||
    upper === 'PAUSE' ||
    upper === 'PROGRESS' ||
    upper === 'NEXT' ||
    upper === 'PREVIOUS' ||
    upper === 'GOTO'
  ) {
    return upper
  }
  if (upper === 'PREV') return 'PREVIOUS'
  if (upper === 'SEEK') return 'PROGRESS'
  return undefined
}

export function parseLegacyPlayCommand(raw: unknown): LegacyPlayCommand | null {
  if (!isRecord(raw)) return null
  const commandType = parseLegacyCommandType(raw.commandType ?? raw.type)
  const playStatus =
    parsePlayStatus(raw.playStatus ?? raw.status) ??
    (commandType === 'PAUSE' ? 'PAUSE' : commandType ? 'PLAY' : undefined)
  const progress = Math.max(0, toNumber(raw.progress ?? raw.progressMs) ?? 0)
  const targetSongId = toNumber(raw.targetSongId ?? raw.songId)
  const clientSeq = toNumber(raw.clientSeq)
  const serverSeq = toNumber(raw.serverSeq)
  const userId = toNumber(raw.userId ?? raw.uid)
  if (!commandType && !playStatus && targetSongId === undefined) {
    return null
  }
  return {
    commandType: commandType ?? (playStatus === 'PAUSE' ? 'PAUSE' : 'PLAY'),
    progress,
    playStatus: playStatus ?? 'PLAY',
    ...(targetSongId !== undefined ? { targetSongId } : {}),
    ...(clientSeq !== undefined ? { clientSeq } : {}),
    ...(serverSeq !== undefined ? { serverSeq } : {}),
    ...(userId !== undefined ? { userId } : {}),
  }
}

export function parseUsers(raw: unknown): ListenTogetherUser[] {
  if (!Array.isArray(raw)) return []
  const users: ListenTogetherUser[] = []
  const seen = new Set<number>()
  for (const item of raw) {
    if (!isRecord(item)) continue
    const userId = toNumber(item.uid ?? item.userId ?? item.id)
    if (userId === undefined || seen.has(userId)) continue
    seen.add(userId)
    users.push({
      userId,
      nickname: toStringVal(item.nickname) ?? `用户 ${userId}`,
      avatarUrl: toStringVal(item.avatarUrl ?? item.avatar),
    })
  }
  return users
}

function parseMultiSongItem(raw: unknown): MultiRoomSongItem | null {
  if (!isRecord(raw)) return null
  const songId = toNumber(raw.songId ?? raw.id)
  if (songId === undefined || songId <= 0) return null
  const songBizId = toStringVal(raw.songBizId ?? raw.bizId) ?? '0'
  const songRcmdUid = toNumber(raw.songRcmdUid)
  return {
    songId,
    songBizId,
    ...(songRcmdUid !== undefined ? { songRcmdUid } : {}),
  }
}

export function parseMultiPlaybackSnapshot(
  raw: unknown,
  sampledAt: number,
): MultiPlaybackSnapshot | null {
  if (!isRecord(raw)) return null
  const song = parseMultiSongItem(raw.playSong)
  const nextSongsRaw = Array.isArray(raw.nextSongs) ? raw.nextSongs : []
  const nextSongs: MultiRoomSongItem[] = []
  for (const item of nextSongsRaw) {
    const parsed = parseMultiSongItem(item)
    if (parsed) nextSongs.push(parsed)
  }
  const version = toNumber(raw.version) ?? 0
  const playedTimeMs = Math.max(0, toNumber(raw.playedTime) ?? 0)
  const durationMs = Math.max(0, toNumber(raw.songDuration) ?? 0)
  const forceSync = Boolean(raw.forceSync)
  const waitSongCount = Math.max(0, toNumber(raw.waitSongCount) ?? 0)
  const likeCount = Math.max(0, toNumber(raw.playingSongZanCnt) ?? 0)
  if (!song && nextSongs.length === 0 && version === 0 && durationMs === 0) {
    return null
  }
  return {
    song,
    nextSongs,
    version,
    playedTimeMs,
    durationMs,
    sampledAt,
    forceSync,
    waitSongCount,
    likeCount,
  }
}

export function parseWaitSongItem(raw: unknown): MultiWaitSongItem | null {
  if (!isRecord(raw)) return null
  const songInfo = isRecord(raw.songInfo) ? raw.songInfo : raw
  const id = toNumber(songInfo.resourceId ?? songInfo.songId ?? songInfo.id)
  if (id === undefined || id <= 0) return null
  const bizId = toStringVal(songInfo.bizId ?? raw.bizId) ?? '0'
  const name = toStringVal(songInfo.title ?? songInfo.name) ?? `歌曲 ${id}`
  let artists = ''
  if (Array.isArray(songInfo.artistName)) {
    artists = songInfo.artistName
      .map((a) => toStringVal(a))
      .filter((s): s is string => Boolean(s))
      .join(' / ')
  } else {
    artists = toStringVal(songInfo.artistName) ?? ''
  }
  const cover = toStringVal(songInfo.coverUrl ?? songInfo.picUrl) ?? ''
  const rcmdNickname = toStringVal(raw.nickname ?? raw.rcmdNickname) ?? ''
  const selfRcmd = Boolean(raw.selfRcmd)
  const upCnt = Math.max(0, toNumber(songInfo.upCnt ?? raw.upCnt) ?? 0)
  const uped = Boolean(raw.uped || songInfo.uped)
  return {
    id,
    bizId,
    name,
    artists,
    cover,
    rcmdNickname,
    selfRcmd,
    upCnt,
    uped,
  }
}

export function parseNumberList(raw: unknown): number[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => toNumber(item))
      .filter((n): n is number => n !== undefined && n > 0)
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    return raw
      .split(',')
      .map((part) => toNumber(part.trim()))
      .filter((n): n is number => n !== undefined && n > 0)
  }
  return []
}

export function buildLegacyShareUrl(roomId: string, inviterId?: number, songId?: number): string {
  const params = new URLSearchParams({ roomId })
  if (inviterId && inviterId > 0) params.set('inviterId', String(inviterId))
  if (songId && songId > 0) params.set('songId', String(songId))
  return `https://st.music.163.com/listen-together/share/?${params.toString()}`
}

export function buildMultiShareUrl(roomId: string, inviterUid?: number): string {
  return `https://st.music.163.com/listen-together/multishare/index.html?roomId=${encodeURIComponent(roomId)}&inviterUid=${encodeURIComponent(String(inviterUid || ''))}&isFLT=false`
}

export function parseMultiSnapshotRoomInfo(
  snapshot: Record<string, unknown>,
  fallbackRoomId?: string,
): ListenTogetherRoomInfo | null {
  const info = isRecord(snapshot.multiRoomInfoDTO)
    ? snapshot.multiRoomInfoDTO
    : isRecord(snapshot.roomInfo)
      ? snapshot.roomInfo
      : null
  const roomId = toStringVal(snapshot.roomId ?? info?.roomId ?? fallbackRoomId)
  if (!roomId) {
    return null
  }
  const chatRoomId = toStringVal(info?.chatRoomId)
  const roomBizType = toNumber(info?.roomBizType)
  const creatorId = toNumber(info?.creatorId)
  const usersAgg = isRecord(snapshot.multiLtRoomUserAgg)
    ? snapshot.multiLtRoomUserAgg
    : isRecord(snapshot.roomUserList)
      ? snapshot.roomUserList
      : null
  const roomUsers = parseUsers(
    usersAgg?.onlineUserInfos ?? usersAgg?.users ?? usersAgg?.userList,
  )
  const onlineCount = toNumber(usersAgg?.onlineNums ?? usersAgg?.onlineCount) ?? roomUsers.length
  return {
    roomId,
    mode: 'multi',
    creatorId,
    chatRoomId,
    roomBizType,
    onlineCount,
    roomUsers,
    shareUrl: buildMultiShareUrl(roomId, creatorId),
  }
}

export function parseListenTogetherInvite(
  input: string,
): ParsedListenTogetherInvite | null {
  const trimmed = input.trim()
  if (!trimmed) return null

  let candidate = trimmed
  if (/%(?:25)?3D|listenTogether/i.test(candidate)) {
    for (let i = 0; i < 2; i += 1) {
      try {
        const decoded = decodeURIComponent(candidate)
        if (decoded === candidate) break
        candidate = decoded
      } catch {
        break
      }
    }
  }

  const isFollowListen = /(?:^|[?&])isFLT=true(?:&|$)/i.test(candidate)
  const roomMatch = candidate.match(/(?:roomId|room_id)=([A-Za-z0-9_-]+)/i)
  const inviterMatch = candidate.match(/(?:inviterUid|inviterId|inviter_id|userId|userid|uid)=([0-9]+)/i)

  if (roomMatch?.[1]) {
    const isMultiUrl = /multishare|multiListenTogether\/joinRoom/i.test(candidate)
    const isLegacyUrl = /listen-together\/share\/|listenTogether\/joinRoom/i.test(candidate)
    const mode: ListenTogetherMode = isMultiUrl ? 'multi' : isLegacyUrl ? 'legacy' : 'multi'
    return {
      roomId: roomMatch[1],
      ...(inviterMatch?.[1] ? { inviterId: inviterMatch[1] } : {}),
      mode,
      ...(isFollowListen ? { isFollowListen: true } : {}),
    }
  }

  if (/^[A-Za-z0-9_-]{4,64}$/.test(trimmed)) {
    return {
      roomId: trimmed,
      mode: 'multi',
    }
  }

  return null
}
