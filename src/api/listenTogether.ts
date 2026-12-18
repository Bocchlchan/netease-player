import './client'

export type ListenTogetherMode = 'multi' | 'legacy'

export interface ListenTogetherUser {
  userId: number
  nickname: string
  avatarUrl?: string
}

export interface MultiRoomSongItem {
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

export interface LegacyPlayCommand {
  commandType: LegacyPlayCommandType
  progress: number
  playStatus: 'PLAY' | 'PAUSE'
  formerSongId?: number
  targetSongId?: number
  clientSeq?: number
  serverSeq?: number
  userId?: number
  commandTime?: number
}

export interface ListenTogetherSyncPlaylistResult {
  songIds: number[]
  anchorSongId?: number
  version?: number
  playMode?: string
  versionList: { userId: number; version: number }[]
  playCommand: LegacyPlayCommand | null
}

export interface ListenTogetherPlaybackSnapshot {
  songId?: number
  playStatus?: 'PLAY' | 'PAUSE'
  progress?: number
}

export interface ListenTogetherStatus {
  inRoom: boolean
  mode: ListenTogetherMode | null
  roomInfo: ListenTogetherRoomInfo | null
  multiPlayback: MultiPlaybackSnapshot | null
  playback: ListenTogetherPlaybackSnapshot | null
}

export interface MultiHeartbeatResult {
  ok: boolean
  code: number
  message?: string
  roomEnded: boolean
  heartBeatDurationSec: number
  playback: MultiPlaybackSnapshot | null
}

export interface ParsedListenTogetherInvite {
  roomId: string
  inviterId?: string
  mode: ListenTogetherMode
  isFollowListen?: boolean
}

interface EapiBaseResponse {
  code?: number
  message?: string
  msg?: string
  data?: unknown
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
}

function toNumber(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

function toStringVal(val: unknown): string | undefined {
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

function parseLegacyPlayCommand(raw: unknown): LegacyPlayCommand | null {
  if (!isRecord(raw)) return null
  const commandType = parseLegacyCommandType(raw.commandType ?? raw.type)
  const playStatus =
    parsePlayStatus(raw.playStatus ?? raw.status) ??
    (commandType === 'PAUSE' ? 'PAUSE' : commandType ? 'PLAY' : undefined)
  const progress = Math.max(0, toNumber(raw.progress ?? raw.progressMs) ?? 0)
  const formerSongId = toNumber(raw.formerSongId)
  const targetSongId = toNumber(raw.targetSongId ?? raw.songId)
  const clientSeq = toNumber(raw.clientSeq)
  const serverSeq = toNumber(raw.serverSeq)
  const userId = toNumber(raw.userId ?? raw.uid)
  const commandTime = toNumber(raw.commandTime ?? raw.updateTime ?? raw.timestamp)
  if (!commandType && !playStatus && targetSongId === undefined) {
    return null
  }
  return {
    commandType: commandType ?? (playStatus === 'PAUSE' ? 'PAUSE' : 'PLAY'),
    progress,
    playStatus: playStatus ?? 'PLAY',
    ...(formerSongId !== undefined ? { formerSongId } : {}),
    ...(targetSongId !== undefined ? { targetSongId } : {}),
    ...(clientSeq !== undefined ? { clientSeq } : {}),
    ...(serverSeq !== undefined ? { serverSeq } : {}),
    ...(userId !== undefined ? { userId } : {}),
    ...(commandTime !== undefined ? { commandTime } : {}),
  }
}

function parseUsers(raw: unknown): ListenTogetherUser[] {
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

function parsePlaybackFromObject(obj: unknown): ListenTogetherPlaybackSnapshot | null {
  if (!isRecord(obj)) return null
  const songId = toNumber(obj.songId ?? obj.targetSongId)
  const playStatus = parsePlayStatus(obj.playStatus ?? obj.status)
  const progress = toNumber(obj.progress ?? obj.progressMs)
  if (songId === undefined && playStatus === undefined && progress === undefined) {
    return null
  }
  return {
    ...(songId !== undefined ? { songId } : {}),
    ...(playStatus !== undefined ? { playStatus } : {}),
    ...(progress !== undefined ? { progress } : {}),
  }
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

function parseMultiPlaybackSnapshot(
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

function parseWaitSongItem(raw: unknown): MultiWaitSongItem | null {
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

function parseNumberList(raw: unknown): number[] {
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

function buildFallbackShareUrl(roomId: string): string {
  return `https://st.music.163.com/listen-together/share/?roomId=${encodeURIComponent(roomId)}`
}

export function buildMultiShareUrl(roomId: string, inviterUid?: number): string {
  return `https://st.music.163.com/listen-together/multishare/index.html?roomId=${encodeURIComponent(roomId)}&inviterUid=${encodeURIComponent(String(inviterUid || ''))}&isFLT=false`
}

const MOBILE_EAPI_HEADER = {
  os: 'android',
  appver: '9.2.70',
  osver: '14',
}

async function fetchCheckToken(): Promise<string> {
  try {
    const token = await window.electronAPI?.getCheckToken?.()
    return typeof token === 'string' ? token : ''
  } catch {
    return ''
  }
}

async function eapiListenTogether<T extends EapiBaseResponse = EapiBaseResponse>(
  apiPath: string,
  payload: Record<string, unknown> = {},
  checkToken?: string,
): Promise<T> {
  const eapiPost = window.electronAPI?.neteaseEapiPost
  if (!eapiPost) {
    throw new Error('一起听功能需要在桌面客户端中使用')
  }
  const res = (await eapiPost('interface.music.163.com', apiPath, payload, {
    ...MOBILE_EAPI_HEADER,
    ...(checkToken ? { checkToken } : {}),
  })) as T
  if (res?.code === 301) {
    throw new Error('NEED_LOGIN')
  }
  return res
}

function parseMultiSnapshotRoomInfo(
  snapshot: Record<string, unknown>,
  fallbackRoomId?: string,
): { roomInfo: ListenTogetherRoomInfo | null; multiPlayback: MultiPlaybackSnapshot | null } {
  const info = isRecord(snapshot.multiRoomInfoDTO)
    ? snapshot.multiRoomInfoDTO
    : isRecord(snapshot.roomInfo)
      ? snapshot.roomInfo
      : null
  const roomId = toStringVal(snapshot.roomId ?? info?.roomId ?? fallbackRoomId)
  if (!roomId) {
    return { roomInfo: null, multiPlayback: null }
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
  const roomInfo: ListenTogetherRoomInfo = {
    roomId,
    mode: 'multi',
    creatorId,
    chatRoomId,
    roomBizType,
    onlineCount,
    roomUsers,
    shareUrl: buildMultiShareUrl(roomId, creatorId),
  }
  return { roomInfo, multiPlayback: null }
}

export async function getMultiRoomStatus(): Promise<ListenTogetherStatus> {
  const t0 = Date.now()
  const res = await eapiListenTogether('/eapi/listen/together/multi/match/status/get', {})
  const t1 = Date.now()
  const sampledAt = Math.round((t0 + t1) / 2)
  const data = isRecord(res.data) ? res.data : {}
  const snapshot = isRecord(data.multiLtRoomSnapshot) ? data.multiLtRoomSnapshot : null
  if (
    !snapshot ||
    data.status === 'END' ||
    data.status === 'OUT_ROOM' ||
    snapshot.roomClosed === true
  ) {
    return {
      inRoom: false,
      mode: null,
      roomInfo: null,
      multiPlayback: null,
      playback: null,
    }
  }
  const { roomInfo } = parseMultiSnapshotRoomInfo(snapshot, toStringVal(data.roomId))
  if (!roomInfo) {
    return {
      inRoom: false,
      mode: null,
      roomInfo: null,
      multiPlayback: null,
      playback: null,
    }
  }
  const multiPlayback = parseMultiPlaybackSnapshot(snapshot.roomPlaySongInfo, sampledAt)
  return {
    inRoom: true,
    mode: 'multi',
    roomInfo,
    multiPlayback,
    playback: null,
  }
}

export async function getListenTogetherStatus(): Promise<ListenTogetherStatus> {
  try {
    const multiStatus = await getMultiRoomStatus()
    if (multiStatus.inRoom && multiStatus.roomInfo?.roomId) {
      return multiStatus
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'NEED_LOGIN') {
      throw err
    }
  }

  const res = await eapiListenTogether('/eapi/listen/together/status/get', {})
  const data = isRecord(res.data) ? res.data : {}
  const rawRoom = isRecord(data.roomInfo) ? data.roomInfo : null
  const roomId = rawRoom ? toStringVal(rawRoom.roomId) : toStringVal(data.roomId)
  const inRoom =
    typeof data.inRoom === 'boolean' ? data.inRoom : Boolean(roomId)
  const isMultiType = toStringVal(rawRoom?.roomType) === 'MULTI_MATCH_SONG'
  const detectedMode: ListenTogetherMode = isMultiType ? 'multi' : 'legacy'

  const creatorId = toNumber(rawRoom?.creatorId ?? data.creatorId)
  const roomUsers = parseUsers(rawRoom?.roomUsers ?? data.roomUsers)
  const roomInfo: ListenTogetherRoomInfo | null =
    inRoom && roomId
      ? {
          roomId,
          mode: detectedMode,
          creatorId,
          status:
            typeof rawRoom?.status === 'string'
              ? rawRoom.status
              : typeof data.status === 'string'
                ? data.status
                : undefined,
          roomUsers,
          onlineCount: roomUsers.length,
          shareUrl:
            toStringVal(rawRoom?.shareUrl ?? data.shareUrl) ??
            (isMultiType ? buildMultiShareUrl(roomId, creatorId) : undefined),
          text: toStringVal(rawRoom?.text ?? data.text),
        }
      : null

  const playback =
    parsePlaybackFromObject(data.status) ??
    parsePlaybackFromObject(rawRoom?.status) ??
    parsePlaybackFromObject(data.playback) ??
    parsePlaybackFromObject(rawRoom?.playback) ??
    parsePlaybackFromObject(data) ??
    parsePlaybackFromObject(rawRoom)

  const active = Boolean(inRoom && roomInfo)
  return {
    inRoom: active,
    mode: active ? detectedMode : null,
    roomInfo,
    multiPlayback: null,
    playback,
  }
}

export async function createMultiListenTogetherRoom(
  songId: number,
  inviterUid: number,
  allowStrangerMatch = false,
): Promise<{
  roomId: string
  shareUrl: string
  roomInfo: ListenTogetherRoomInfo
}> {
  if (!Number.isFinite(songId) || songId <= 0) {
    throw new Error('请先播放一首在线歌曲再创建房间')
  }
  const checkToken = await fetchCheckToken()
  const res = await eapiListenTogether(
    '/eapi/listen/together/multi/room/create',
    {
      type: allowStrangerMatch ? 2 : 1,
      songId: String(songId),
      groupIds: '[]',
      inviteUids: '[]',
      checkToken,
    },
    checkToken,
  )
  const data = isRecord(res.data) ? res.data : {}
  const snapshot = isRecord(data.multiLtRoomSnapshot) ? data.multiLtRoomSnapshot : null
  const rawRoom = isRecord(data.roomInfo) ? data.roomInfo : null
  const snapshotInfo =
    snapshot && isRecord(snapshot.multiRoomInfoDTO)
      ? snapshot.multiRoomInfoDTO
      : snapshot && isRecord(snapshot.roomInfo)
        ? snapshot.roomInfo
        : null
  const roomId = toStringVal(
    data.roomId ?? snapshot?.roomId ?? snapshotInfo?.roomId ?? rawRoom?.roomId,
  )
  if (res.code !== 200 || data.success === false || !roomId) {
    throw new Error(
      toStringVal(data.failedMsg ?? data.message ?? res.message ?? res.msg) ??
        '创建多人一起听房间失败',
    )
  }
  const shareUrl = buildMultiShareUrl(roomId, inviterUid)
  const parsed = snapshot ? parseMultiSnapshotRoomInfo(snapshot, roomId).roomInfo : null
  const roomInfo: ListenTogetherRoomInfo = parsed
    ? {
        ...parsed,
        creatorId: parsed.creatorId ?? inviterUid,
        shareUrl,
      }
    : {
        roomId,
        mode: 'multi',
        creatorId: inviterUid,
        chatRoomId: toStringVal(data.chatRoomId ?? rawRoom?.chatRoomId),
        roomBizType: toNumber(data.roomBizType ?? rawRoom?.roomBizType) ?? (allowStrangerMatch ? 2 : 1),
        onlineCount: 1,
        roomUsers: [],
        shareUrl,
      }
  return { roomId, shareUrl, roomInfo }
}

export async function joinMultiListenTogetherRoom(
  roomId: string,
  inviterUid: string | number,
): Promise<boolean> {
  const checkToken = await fetchCheckToken()
  const res = await eapiListenTogether(
    '/eapi/listen/together/multi/match/ack',
    {
      roomId,
      inviterUid: String(inviterUid),
      agree: true,
      checkToken,
    },
    checkToken,
  )
  const data = isRecord(res.data) ? res.data : {}
  const failedCode = toNumber(data.failedCode)
  if (
    res.code !== 200 ||
    data.success === false ||
    (failedCode !== undefined && failedCode !== 0)
  ) {
    throw new Error(
      toStringVal(data.failedMsg ?? data.message ?? res.message ?? res.msg) ??
        '加入多人一起听房间失败',
    )
  }
  return true
}

export async function sendMultiHeartbeat(roomId: string): Promise<MultiHeartbeatResult> {
  const t0 = Date.now()
  const res = await eapiListenTogether('/eapi/listen/together/multi/match/heartbeat', {
    roomId,
  })
  const t1 = Date.now()
  const sampledAt = Math.round((t0 + t1) / 2)
  const code = res.code ?? 0
  const data = isRecord(res.data) ? res.data : null
  const roomInfoDTO = isRecord(data?.roomInfoDTO) ? data.roomInfoDTO : null
  const roomEnded = code === 488 || Boolean(roomInfoDTO?.roomClosed)
  const rawDuration = toNumber(data?.heartBeatDuration)
  const heartBeatDurationSec = rawDuration !== undefined && rawDuration > 0 ? rawDuration : 5
  const snapshotObj = isRecord(data?.multiLtRoomSnapshot) ? data.multiLtRoomSnapshot : null
  const playback = parseMultiPlaybackSnapshot(
    data?.roomPlaySongInfo ?? snapshotObj?.roomPlaySongInfo,
    sampledAt,
  )
  return {
    ok: code === 200 && !roomEnded,
    code,
    message: toStringVal(res.message ?? res.msg),
    roomEnded,
    heartBeatDurationSec,
    playback,
  }
}

export async function operateMultiSong(
  roomId: string,
  songId: number,
  bizId: string,
  operate: 1 | 2 | 3 | 4 | 5 | 7,
): Promise<boolean> {
  const checkToken = await fetchCheckToken()
  const res = await eapiListenTogether(
    '/eapi/listen/together/multi/match/song/operate',
    {
      roomId,
      songId: String(songId),
      bizId: String(bizId || '0'),
      operate,
      checkToken,
    },
    checkToken,
  )
  const data = isRecord(res.data) ? res.data : {}
  const failedCode = toNumber(data.failedCode)
  if (
    res.code !== 200 ||
    data.result === false ||
    (failedCode !== undefined && failedCode !== 0)
  ) {
    throw new Error(
      toStringVal(data.failedMsg ?? res.message ?? res.msg) ?? '房间歌曲操作失败',
    )
  }
  return true
}

export async function getMultiWaitSongs(
  roomId: string,
  liveBizId = '',
): Promise<MultiWaitSongItem[]> {
  const items: MultiWaitSongItem[] = []
  const seen = new Set<string>()
  let cursor = ''

  for (let pageIdx = 0; pageIdx < 3; pageIdx += 1) {
    const res = await eapiListenTogether('/eapi/listen/together/multi/match/wait/song/list', {
      roomId,
      page: JSON.stringify({ size: 30, cursor }),
    })
    const data = isRecord(res.data) ? res.data : {}
    const list = Array.isArray(data.songLists)
      ? data.songLists
      : Array.isArray(data.songs)
        ? data.songs
        : Array.isArray(data.list)
          ? data.list
          : Array.isArray(data.records)
            ? data.records
            : []
    for (const raw of list) {
      const parsed = parseWaitSongItem(raw)
      if (!parsed) continue
      if (liveBizId && parsed.bizId !== '0' && parsed.bizId === liveBizId) continue
      const dedupeKey = parsed.bizId !== '0' ? parsed.bizId : `id_${parsed.id}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      items.push(parsed)
    }
    const pageObj = isRecord(data.page) ? data.page : null
    const nextCursor = toStringVal(pageObj?.cursor ?? data.cursor) ?? ''
    const hasMore = pageObj?.more ?? data.more
    if (!nextCursor || nextCursor === cursor || hasMore === false || list.length < 30) {
      break
    }
    cursor = nextCursor
  }

  return items
}

export async function getMultiPlayedSongs(roomId: string): Promise<MultiWaitSongItem[]> {
  const res = await eapiListenTogether('/eapi/listen/together/multi/match/played/song/list', {
    roomId,
    sort: 2,
    page: JSON.stringify({ size: 30, cursor: '' }),
  })
  const data = isRecord(res.data) ? res.data : {}
  const list = Array.isArray(data.songLists)
    ? data.songLists
    : Array.isArray(data.songs)
      ? data.songs
      : Array.isArray(data.list)
        ? data.list
        : Array.isArray(data.records)
          ? data.records
          : []
  const items: MultiWaitSongItem[] = []
  const seen = new Set<string>()
  for (const raw of list) {
    const parsed = parseWaitSongItem(raw)
    if (!parsed) continue
    const dedupeKey = parsed.bizId !== '0' ? parsed.bizId : `id_${parsed.id}_${items.length}`
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    items.push(parsed)
  }
  return items
}

export async function getMultiRoomMembers(
  roomId: string,
): Promise<{ onlineCount: number; users: ListenTogetherUser[] }> {
  const res = await eapiListenTogether('/eapi/listen/together/multi/match/room/user/list', {
    roomId,
    page: JSON.stringify({ size: 100, cursor: '' }),
  })
  const data = isRecord(res.data) ? res.data : {}
  const rawList = Array.isArray(data.multiLtRoomUserDTOList)
    ? data.multiLtRoomUserDTOList
    : Array.isArray(data.users)
      ? data.users
      : Array.isArray(data.userList)
        ? data.userList
        : Array.isArray(data.list)
          ? data.list
          : Array.isArray(data.records)
            ? data.records
            : Array.isArray(data.onlineUserInfos)
              ? data.onlineUserInfos
              : []
  const activeRaw = rawList.filter((u) => isRecord(u) && !u.leave)
  const users = parseUsers(activeRaw)
  const onlineCount =
    toNumber(data.totalUserNum ?? data.onlineNums ?? data.onlineCount ?? data.total) ??
    users.length
  return { onlineCount, users }
}

export async function exitMultiListenTogetherRoom(roomId: string): Promise<boolean> {
  const res = await eapiListenTogether('/eapi/listen/together/multi/match/exit', {
    roomId,
    exitType: 'NORMAL_END',
  })
  return res.code === 200
}

export async function getMultiChatHistory(
  roomId: string,
  currentUid?: number,
): Promise<MultiChatMessage[]> {
  const res = await eapiListenTogether('/eapi/listen/together/multi/match/msg/history', {
    roomId,
    direction: 0,
    page: JSON.stringify({ size: 30 }),
  })
  const data = isRecord(res.data) ? res.data : {}
  const records = Array.isArray(data.records) ? data.records : []
  const messages: MultiChatMessage[] = []
  const seen = new Set<string>()

  for (const rec of records) {
    if (!isRecord(rec)) continue
    if (Array.isArray(rec.onlyCanSeeUserIds) && rec.onlyCanSeeUserIds.length > 0) {
      const allowed = rec.onlyCanSeeUserIds
        .map((id) => toNumber(id))
        .filter((id): id is number => id !== undefined)
      if (currentUid === undefined || !allowed.includes(currentUid)) {
        continue
      }
    }
    const sendUid = toNumber(rec.sendUid ?? rec.fromUserId ?? rec.userId) ?? 0
    const sendTime = toNumber(rec.sendTime ?? rec.time) ?? 0
    const userInfo = isRecord(rec.userInfo) ? rec.userInfo : null
    const nickname =
      toStringVal(rec.nickname ?? userInfo?.nickname) ??
      (sendUid > 0 ? `用户 ${sendUid}` : '房间消息')
    const avatarUrl = toStringVal(
      rec.avatarUrl ?? rec.avatar ?? userInfo?.avatarUrl ?? userInfo?.avatar,
    )
    const msgType = toNumber(rec.msgType) ?? 0
    const body = isRecord(rec.imChatRoomMsgBody)
      ? rec.imChatRoomMsgBody
      : isRecord(rec.msgBody)
        ? rec.msgBody
        : null
    const text = toStringVal(body?.text ?? body?.mainStateText ?? body?.msg ?? rec.text) ?? ''
    if (!text) continue
    const id = `${sendUid}_${sendTime}`
    if (seen.has(id)) continue
    seen.add(id)
    messages.push({
      id,
      sendUid,
      sendTime,
      nickname,
      ...(avatarUrl ? { avatarUrl } : {}),
      text,
      msgType,
    })
  }

  messages.sort((a, b) => a.sendTime - b.sendTime)
  return messages
}

export async function sendMultiChatMessage(
  roomId: string,
  chatRoomId: string,
  text: string,
): Promise<boolean> {
  const trimmed = text.trim().slice(0, 100)
  if (!trimmed) {
    throw new Error('消息内容不能为空')
  }
  if (!chatRoomId) {
    throw new Error('当前房间暂不支持文字聊天')
  }
  const res = await eapiListenTogether('/eapi/middle/im/chatroom/send', {
    chatroomId: chatRoomId,
    msgType: 0,
    clientExt: JSON.stringify({
      bizType: 'listenTogether',
      ltType: 'MULTI_MATCH_SONG',
      roomId,
    }),
    msgBody: JSON.stringify({
      msg: trimmed,
      msgType: 0,
    }),
  })
  if (res.code === 405) {
    throw new Error('发送频率过快，请稍后再试')
  }
  if (res.code === 407) {
    throw new Error('消息内容未通过审核')
  }
  if (res.code !== 200) {
    throw new Error(toStringVal(res.message ?? res.msg) ?? '发送消息失败')
  }
  return true
}

export async function createListenTogetherRoom(): Promise<{
  roomId: string
  shareUrl: string
  text?: string
  roomInfo: ListenTogetherRoomInfo
}> {
  const res = await eapiListenTogether('/eapi/listen/together/room/create', {
    refer: 'songplay_more',
  })
  if (res.code !== undefined && res.code !== 200) {
    throw new Error(res.message || res.msg || '创建一起听房间失败')
  }
  const data = isRecord(res.data) ? res.data : {}
  const rawRoom = isRecord(data.roomInfo) ? data.roomInfo : null
  const roomId = toStringVal(rawRoom?.roomId ?? data.roomId)
  if (!roomId) {
    throw new Error('创建房间成功但未返回房间号')
  }
  const shareUrl =
    toStringVal(data.shareUrl ?? rawRoom?.shareUrl) ?? buildFallbackShareUrl(roomId)
  const text = toStringVal(data.text ?? rawRoom?.text)
  const roomInfo: ListenTogetherRoomInfo = {
    roomId,
    mode: 'legacy',
    creatorId: toNumber(rawRoom?.creatorId ?? data.creatorId),
    status: typeof rawRoom?.status === 'string' ? rawRoom.status : undefined,
    roomUsers: parseUsers(rawRoom?.roomUsers ?? data.roomUsers),
    shareUrl,
    text,
  }
  return { roomId, shareUrl, text, roomInfo }
}

export async function checkListenTogetherRoom(
  roomId: string,
): Promise<{ joinable: boolean; message?: string }> {
  const res = await eapiListenTogether('/eapi/listen/together/room/check', { roomId })
  const data = isRecord(res.data) ? res.data : {}
  const joinable =
    typeof data.joinable === 'boolean'
      ? data.joinable
      : res.code === 200
  const message = toStringVal(data.message ?? data.msg ?? res.message ?? res.msg)
  return { joinable, message }
}

export async function acceptListenTogetherInvite(
  roomId: string,
  inviterId: string | number,
): Promise<boolean> {
  const res = await eapiListenTogether('/eapi/listen/together/play/invitation/accept', {
    refer: 'inbox_invite',
    roomId,
    inviterId: String(inviterId),
  })
  if (res.code !== undefined && res.code !== 200) {
    throw new Error(res.message || res.msg || '加入一起听房间失败')
  }
  return true
}

export async function endListenTogetherRoom(roomId: string): Promise<boolean> {
  const res = await eapiListenTogether('/eapi/listen/together/end/v2', { roomId })
  return res.code === 200
}

export interface ListenTogetherHeartbeatResult {
  ok: boolean
  code: number
  message?: string
  roomEnded: boolean
  playback: ListenTogetherPlaybackSnapshot | null
}

export async function sendListenTogetherHeartbeat(
  roomId: string,
  songId: number,
  playStatus: 'PLAY' | 'PAUSE',
  progressMs: number,
): Promise<ListenTogetherHeartbeatResult> {
  const res = await eapiListenTogether('/eapi/listen/together/heartbeat', {
    roomId,
    songId: String(songId > 0 ? songId : 0),
    playStatus,
    progress: Math.max(1, Math.round(progressMs)),
  })
  const code = res.code ?? 0
  const data = isRecord(res.data) ? res.data : null
  const playback =
    parsePlaybackFromObject(data?.status) ??
    parsePlaybackFromObject(data?.playInfo) ??
    parsePlaybackFromObject(data)
  return {
    ok: code === 200 && data?.result !== false,
    code,
    message: toStringVal(res.message ?? res.msg),
    roomEnded: code === 488 || code === 404,
    playback,
  }
}

export async function reportListenTogetherPlayCommand(
  roomId: string,
  params: {
    commandType: LegacyPlayCommandType
    progressMs: number
    playStatus: 'PLAY' | 'PAUSE'
    formerSongId?: number
    targetSongId: number
    clientSeq: number
  },
): Promise<{ ok: boolean; code: number; message?: string; roomEnded: boolean }> {
  const res = await eapiListenTogether('/eapi/listen/together/play/command/report', {
    roomId,
    commandInfo: JSON.stringify({
      commandType: params.commandType,
      progress: Math.max(0, Math.round(params.progressMs)),
      playStatus: params.playStatus,
      formerSongId: String(params.formerSongId ?? -1),
      targetSongId: String(params.targetSongId),
      clientSeq: params.clientSeq,
    }),
  })
  const code = res.code ?? 0
  const data = isRecord(res.data) ? res.data : null
  return {
    ok: code === 200 && data?.result !== false,
    code,
    message: toStringVal(res.message ?? res.msg),
    roomEnded: code === 488,
  }
}

export async function reportListenTogetherPlaylist(
  roomId: string,
  userId: number,
  songIds: number[],
  anchorSongId: number,
  version = 1,
): Promise<{ ok: boolean; code: number; message?: string }> {
  const idStrings = songIds.map((id) => String(id))
  const res = await eapiListenTogether('/eapi/listen/together/sync/list/command/report', {
    roomId,
    playlistParam: JSON.stringify({
      commandType: 'REPLACE',
      playMode: 'ORDER_LOOP',
      version: [{ userId, version }],
      anchorSongId: anchorSongId > 0 ? String(anchorSongId) : '',
      anchorPosition: -1,
      randomList: idStrings,
      displayList: idStrings,
    }),
  })
  const code = res.code ?? 0
  const data = isRecord(res.data) ? res.data : null
  return {
    ok: code === 200 && data?.result !== false,
    code,
    message: toStringVal(res.message ?? res.msg),
  }
}

export async function getListenTogetherSyncPlaylist(
  roomId: string,
): Promise<ListenTogetherSyncPlaylistResult> {
  const res = await eapiListenTogether('/eapi/listen/together/sync/playlist/get', { roomId })
  const data = isRecord(res.data) ? res.data : {}
  const playlist = isRecord(data.playList)
    ? data.playList
    : isRecord(data.playlist)
      ? data.playlist
      : {}
  const displayList = isRecord(playlist.displayList) ? playlist.displayList : {}
  const randomList = isRecord(playlist.randomList) ? playlist.randomList : {}

  const displayIds = parseNumberList(displayList.result ?? playlist.displayList)
  const randomIds = parseNumberList(randomList.result ?? playlist.randomList)
  const songIds = displayIds.length > 0 ? displayIds : randomIds

  const anchorSongId = toNumber(playlist.anchorSongId ?? data.anchorSongId)
  const playMode = toStringVal(playlist.playMode ?? data.playMode)
  const rawVersionList = Array.isArray(playlist.version)
    ? playlist.version
    : Array.isArray(data.version)
      ? data.version
      : []
  const versionList: { userId: number; version: number }[] = []
  for (const item of rawVersionList) {
    if (!isRecord(item)) continue
    const uid = toNumber(item.userId ?? item.uid)
    const ver = toNumber(item.version)
    if (uid !== undefined && ver !== undefined) {
      versionList.push({ userId: uid, version: ver })
    }
  }
  let version = toNumber(playlist.version ?? data.version)
  if (version === undefined && versionList.length > 0) {
    version = versionList[0].version
  }

  const playCommand = parseLegacyPlayCommand(data.playCommand)

  return {
    songIds,
    anchorSongId,
    version,
    playMode,
    versionList,
    playCommand,
  }
}

export function parseListenTogetherInvite(
  input: string,
): ParsedListenTogetherInvite | null {
  const trimmed = input.trim()
  if (!trimmed) return null

  let candidate = trimmed
  if (/%3D|listenTogether/i.test(candidate)) {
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
