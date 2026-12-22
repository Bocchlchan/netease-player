import type { Album, PlaylistSummary, PrivateMsgConversation, Song } from '../api/types'

const UNSUPPORTED_PLACEHOLDER_RE = /当前版本无法显示该信息|请升级到最新版本|请在应用市场下载最新版/

export interface ParsedPrivateMessage {
  kind: 'text' | 'song' | 'album' | 'playlist' | 'mv' | 'image' | 'link' | 'card' | 'unsupported'
  text: string
  previewText: string
  title?: string
  subtitle?: string
  coverUrl?: string
  webUrl?: string
  imageUrl?: string
  song?: Song
  album?: Album
  playlist?: PlaylistSummary
  mvId?: number
}

export interface InboxReadState {
  convLastRead: Record<string, number>
  commentsLastRead: number
  atLastRead: number
}

function isPlaceholderMsg(text?: string): boolean {
  if (!text) return true
  const trimmed = text.trim()
  if (!trimmed) return true
  return UNSUPPORTED_PLACEHOLDER_RE.test(trimmed)
}

function cleanText(text?: string): string {
  if (!text) return ''
  return isPlaceholderMsg(text) ? '' : text.trim()
}

function pickString(...values: Array<unknown>): string {
  for (const val of values) {
    if (typeof val === 'string' && val.trim()) return val.trim()
  }
  return ''
}

function pickSafeHttpUrl(raw?: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return undefined
}

export function parsePrivateMessage(raw: string): ParsedPrivateMessage {
  if (!raw) {
    return { kind: 'text', text: '', previewText: '' }
  }
  let parsed: Record<string, unknown> | null = null
  try {
    const value: unknown = JSON.parse(raw)
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      parsed = value as Record<string, unknown>
    }
  } catch {
    parsed = null
  }

  if (!parsed) {
    if (isPlaceholderMsg(raw)) {
      return {
        kind: 'unsupported',
        text: '暂不支持的消息类型，请在官方客户端查看',
        previewText: '[暂不支持的消息]',
      }
    }
    return { kind: 'text', text: raw, previewText: raw }
  }

  const msgText = cleanText(typeof parsed.msg === 'string' ? parsed.msg : undefined)
  const rawTitle = cleanText(typeof parsed.title === 'string' ? parsed.title : undefined)

  const song = parsed.song as Song | undefined
  if (song && typeof song === 'object' && typeof song.id === 'number' && song.name) {
    return {
      kind: 'song',
      text: msgText,
      previewText: msgText || `[单曲] ${song.name}`,
      title: song.name,
      coverUrl: song.al?.picUrl ?? song.album?.picUrl,
      song,
    }
  }

  const album = parsed.album as Album | undefined
  if (album && typeof album === 'object' && typeof album.id === 'number' && album.name) {
    return {
      kind: 'album',
      text: msgText,
      previewText: msgText || `[专辑] ${album.name}`,
      title: album.name,
      subtitle: album.artist?.name ?? album.artists?.map((a) => a.name).join(' / '),
      coverUrl: album.picUrl,
      album,
    }
  }

  const playlist = parsed.playlist as PlaylistSummary | undefined
  if (playlist && typeof playlist === 'object' && typeof playlist.id === 'number' && playlist.name) {
    return {
      kind: 'playlist',
      text: msgText,
      previewText: msgText || `[歌单] ${playlist.name}`,
      title: playlist.name,
      subtitle: playlist.creator?.nickname,
      coverUrl: playlist.coverImgUrl ?? playlist.picUrl,
      playlist,
    }
  }

  const mv = parsed.mv as { id?: number; name?: string; imgurl?: string; cover?: string; artistName?: string } | undefined
  if (mv && typeof mv === 'object' && typeof mv.id === 'number' && mv.name) {
    return {
      kind: 'mv',
      text: msgText,
      previewText: msgText || `[MV] ${mv.name}`,
      title: mv.name,
      subtitle: mv.artistName,
      coverUrl: mv.cover ?? mv.imgurl,
      mvId: mv.id,
    }
  }

  const picInfo = parsed.picInfo as { origUrl?: string; squareUrl?: string; url?: string } | undefined
  const picUrl = pickSafeHttpUrl(picInfo?.origUrl ?? picInfo?.squareUrl ?? picInfo?.url)
  if (picUrl) {
    return {
      kind: 'image',
      text: msgText,
      previewText: msgText || '[图片]',
      imageUrl: picUrl,
      coverUrl: pickSafeHttpUrl(picInfo?.squareUrl) ?? picUrl,
    }
  }

  const generalMsg = parsed.generalMsg as {
    title?: string
    resName?: string
    subTitle?: string
    content?: string
    inboxBriefContent?: string
    noticeMsg?: string
    cover?: string
    webUrl?: string
    url?: string
  } | undefined
  if (generalMsg && typeof generalMsg === 'object') {
    const title = cleanText(pickString(generalMsg.title, generalMsg.resName, rawTitle))
    const subtitle = cleanText(
      pickString(generalMsg.subTitle, generalMsg.content, generalMsg.inboxBriefContent, generalMsg.noticeMsg),
    )
    const webUrl = pickSafeHttpUrl(generalMsg.webUrl ?? generalMsg.url)
    const coverUrl = pickSafeHttpUrl(generalMsg.cover)
    if (title || subtitle || webUrl || coverUrl) {
      return {
        kind: 'card',
        text: msgText,
        previewText: msgText || (title ? `[卡片] ${title}` : subtitle || '[卡片消息]'),
        title: title || '卡片消息',
        subtitle: subtitle || undefined,
        coverUrl,
        webUrl,
      }
    }
  }

  const promotionUrl = parsed.promotionUrl as {
    title?: string
    text?: string
    url?: string
    coverUrl?: string
  } | undefined
  if (promotionUrl && typeof promotionUrl === 'object') {
    const title = cleanText(pickString(promotionUrl.title, promotionUrl.text, rawTitle))
    const subtitle =
      promotionUrl.title && promotionUrl.text && promotionUrl.title.trim() !== promotionUrl.text.trim()
        ? cleanText(promotionUrl.text)
        : undefined
    const webUrl = pickSafeHttpUrl(promotionUrl.url)
    const coverUrl = pickSafeHttpUrl(promotionUrl.coverUrl)
    if (title || webUrl) {
      return {
        kind: 'link',
        text: msgText,
        previewText: msgText || (title ? `[链接] ${title}` : '[链接]'),
        title: title || '查看详情',
        subtitle: subtitle || undefined,
        coverUrl,
        webUrl,
      }
    }
  }

  const program = (parsed.program ?? parsed.djRadio) as {
    name?: string
    coverUrl?: string
    picUrl?: string
    radio?: { name?: string }
  } | undefined
  if (program && typeof program === 'object' && typeof program.name === 'string' && program.name) {
    return {
      kind: 'card',
      text: msgText,
      previewText: msgText || `[播客] ${program.name}`,
      title: program.name,
      subtitle: program.radio?.name,
      coverUrl: pickSafeHttpUrl(program.coverUrl ?? program.picUrl),
    }
  }

  const eventObj = parsed.event as { json?: string; user?: { nickname?: string } } | undefined
  if (eventObj && typeof eventObj === 'object') {
    let eventText = ''
    if (typeof eventObj.json === 'string') {
      try {
        const inner = JSON.parse(eventObj.json) as { msg?: string }
        eventText = cleanText(inner.msg)
      } catch {
        // ignore nested parse errors
      }
    }
    const nickname = eventObj.user?.nickname
    const title = nickname ? `${nickname} 的动态` : '分享动态'
    return {
      kind: 'card',
      text: msgText,
      previewText: msgText || `[动态] ${eventText || title}`,
      title,
      subtitle: eventText || undefined,
    }
  }

  if (parsed.emoji || parsed.emoticon || parsed.type === 17) {
    return {
      kind: 'text',
      text: msgText || '[表情]',
      previewText: msgText || '[表情]',
    }
  }

  if (msgText) {
    return { kind: 'text', text: msgText, previewText: msgText }
  }
  if (rawTitle) {
    return { kind: 'card', text: '', previewText: rawTitle, title: rawTitle }
  }

  const rawType = typeof parsed.type === 'number' ? parsed.type : undefined
  const typeHint = rawType === 19 || rawType === 20 || rawType === 21 || rawType === 22 || rawType === 23
    ? '暂不支持的互动消息，请在官方客户端查看'
    : '暂不支持的消息类型，请在官方客户端查看'
  return {
    kind: 'unsupported',
    text: typeHint,
    previewText: '[暂不支持的消息]',
  }
}

export function getConversationPeerId(conv: PrivateMsgConversation, selfUserId: number): number {
  return conv.fromUser.userId === selfUserId ? conv.toUser.userId : conv.fromUser.userId
}

function getReadStorageKey(userId: number): string {
  return `netease_player_msg_read_${userId}`
}

export function loadInboxReadState(userId: number): InboxReadState {
  try {
    const raw = localStorage.getItem(getReadStorageKey(userId))
    if (!raw) return { convLastRead: {}, commentsLastRead: 0, atLastRead: 0 }
    const parsed = JSON.parse(raw) as Partial<InboxReadState>
    const convLastRead: Record<string, number> = {}
    if (parsed.convLastRead && typeof parsed.convLastRead === 'object') {
      for (const [k, v] of Object.entries(parsed.convLastRead)) {
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
          convLastRead[k] = v
        }
      }
    }
    return {
      convLastRead,
      commentsLastRead:
        typeof parsed.commentsLastRead === 'number' && Number.isFinite(parsed.commentsLastRead)
          ? parsed.commentsLastRead
          : 0,
      atLastRead:
        typeof parsed.atLastRead === 'number' && Number.isFinite(parsed.atLastRead)
          ? parsed.atLastRead
          : 0,
    }
  } catch {
    return { convLastRead: {}, commentsLastRead: 0, atLastRead: 0 }
  }
}

function saveInboxReadState(userId: number, state: InboxReadState): void {
  try {
    localStorage.setItem(getReadStorageKey(userId), JSON.stringify(state))
  } catch {
    // ignore storage errors
  }
}

export function markConversationReadInState(
  userId: number,
  current: InboxReadState,
  peerId: number,
  lastMsgTime: number,
): InboxReadState {
  const key = String(peerId)
  const nextTs = Math.max(current.convLastRead[key] ?? 0, lastMsgTime || Date.now())
  if (nextTs === current.convLastRead[key]) return current
  const next: InboxReadState = {
    ...current,
    convLastRead: {
      ...current.convLastRead,
      [key]: nextTs,
    },
  }
  saveInboxReadState(userId, next)
  return next
}

export function markAllInboxReadInState(
  userId: number,
  current: InboxReadState,
  conversations: PrivateMsgConversation[],
  latestCommentTime: number,
  latestAtTime: number,
): InboxReadState {
  const convLastRead: Record<string, number> = { ...current.convLastRead }
  for (const conv of conversations) {
    const peerId = getConversationPeerId(conv, userId)
    const key = String(peerId)
    const nextTs = Math.max(convLastRead[key] ?? 0, conv.lastMsgTime || 0, 1)
    convLastRead[key] = nextTs
  }
  const next: InboxReadState = {
    convLastRead,
    commentsLastRead: Math.max(current.commentsLastRead, latestCommentTime || 0),
    atLastRead: Math.max(current.atLastRead, latestAtTime || 0),
  }
  saveInboxReadState(userId, next)
  return next
}

export function getEffectiveConvUnread(
  conv: PrivateMsgConversation,
  selfUserId: number,
  readState: InboxReadState,
): number {
  const peerId = getConversationPeerId(conv, selfUserId)
  const watermark = readState.convLastRead[String(peerId)] ?? 0
  if (watermark > 0 && watermark >= (conv.lastMsgTime || 0)) {
    return 0
  }
  return Math.max(0, conv.newMsgCount || 0)
}
