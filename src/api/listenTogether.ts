import {
  type ListenTogetherMode,
  type ListenTogetherUser,
  type MultiWaitSongItem,
  type MultiChatMessage,
  type ListenTogetherRoomInfo,
  type LegacyPlayCommandType,
  type ListenTogetherSyncPlaylistResult,
  type ListenTogetherStatus,
  type MultiHeartbeatResult,
  isRecord,
  toNumber,
  toStringVal,
  parseLegacyPlayCommand,
  parseUsers,
  parseMultiPlaybackSnapshot,
  parseWaitSongItem,
  parseNumberList,
  buildLegacyShareUrl,
  buildMultiShareUrl,
  parseMultiSnapshotRoomInfo,
} from './roomData'

export {
  type ListenTogetherMode,
  type MultiPlaybackSnapshot,
  type MultiWaitSongItem,
  type MultiChatMessage,
  type ListenTogetherRoomInfo,
  type ListenTogetherSyncPlaylistResult,
  buildMultiShareUrl,
  buildLegacyShareUrl,
  parseListenTogetherInvite,
} from './roomData'

interface EapiBaseResponse {
  code?: number
  message?: string
  msg?: string
  data?: unknown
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
    return { inRoom: false, roomInfo: null, multiPlayback: null }
  }
  const roomInfo = parseMultiSnapshotRoomInfo(snapshot, toStringVal(data.roomId))
  if (!roomInfo) {
    return { inRoom: false, roomInfo: null, multiPlayback: null }
  }
  const multiPlayback = parseMultiPlaybackSnapshot(snapshot.roomPlaySongInfo, sampledAt)
  return { inRoom: true, roomInfo, multiPlayback }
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

  return { inRoom: Boolean(roomInfo), roomInfo, multiPlayback: null }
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
  const parsed = snapshot ? parseMultiSnapshotRoomInfo(snapshot, roomId) : null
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
    toStringVal(data.shareUrl ?? rawRoom?.shareUrl) ?? buildLegacyShareUrl(roomId)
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

interface ListenTogetherHeartbeatResult {
  ok: boolean
  code: number
  message?: string
  roomEnded: boolean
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
  return {
    ok: code === 200 && data?.result !== false,
    code,
    message: toStringVal(res.message ?? res.msg),
    roomEnded: code === 488 || code === 404,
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
    versionList,
    playCommand,
  }
}
