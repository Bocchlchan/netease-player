import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AtSign,
  CheckCheck,
  ExternalLink,
  Mail,
  MessageSquare,
  Play,
  RefreshCw,
  Send,
} from 'lucide-react'
import {
  getAtMeNotices,
  getPrivateMsgConversations,
  getPrivateMsgHistory,
  getReceivedComments,
  getSongArtists,
  markPrivateMsgRead,
  normalizeImgUrl,
  sendPrivateMsg,
  type DynamicEventItem,
  type PrivateMsgConversation,
  type PrivateMsgItem,
  type ReceivedCommentNotice,
  type Song,
  type UserProfile,
} from '../api/netease'
import { SegmentedTabs } from '../components/SegmentedTabs'
import { SmoothImage } from '../components/SmoothImage'
import {
  getConversationPeerId,
  getEffectiveConvUnread,
  loadInboxReadState,
  markAllInboxReadInState,
  markConversationReadInState,
  parsePrivateMessage,
  type InboxReadState,
} from '../core/privateMsg'
import { showToastMessage } from '../store/toastStore'

type InboxTab = 'private' | 'comments' | 'at'

function formatTime(ms: number): string {
  if (!ms) return ''
  const d = new Date(ms)
  return `${d.getMonth() + 1}-${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes(),
  ).padStart(2, '0')}`
}

function openExternalUrl(url: string) {
  if (window.electronAPI?.openExternal) {
    void window.electronAPI.openExternal(url)
  } else {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

export function InboxView({
  user,
  onOpenUserProfile,
  onPlaySong,
  onOpenAlbum,
  onOpenPlaylist,
  onOpenMv,
}: {
  user: UserProfile
  onOpenUserProfile: (uid: number) => void
  onPlaySong?: (song: Song) => void
  onOpenAlbum?: (id: number) => void
  onOpenPlaylist?: (id: number) => void
  onOpenMv?: (mvId: number) => void
}) {
  const [tab, setTab] = useState<InboxTab>('private')
  const [conversations, setConversations] = useState<PrivateMsgConversation[]>([])
  const [activePeer, setActivePeer] = useState<UserProfile | null>(null)
  const [history, setHistory] = useState<{ peerId: number; items: PrivateMsgItem[] } | null>(null)
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const [revisions, setRevisions] = useState<Record<number, number>>({})
  const [sending, setSending] = useState(false)
  const [comments, setComments] = useState<ReceivedCommentNotice[]>([])
  const [atList, setAtList] = useState<DynamicEventItem[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [readState, setReadState] = useState<InboxReadState>(() => loadInboxReadState(user.userId))
  const messagesScrollRef = useRef<HTMLDivElement | null>(null)

  const markConvRead = useCallback(
    (peerId: number, lastMsgTime: number) => {
      setReadState((prev) => markConversationReadInState(user.userId, prev, peerId, lastMsgTime))
      setConversations((prev) =>
        prev.map((c) =>
          getConversationPeerId(c, user.userId) === peerId ? { ...c, newMsgCount: 0 } : c,
        ),
      )
      void markPrivateMsgRead(peerId)
    },
    [user.userId],
  )
  const convsRef = useRef(conversations)
  const readStateRef = useRef(readState)
  useEffect(() => {
    convsRef.current = conversations
    readStateRef.current = readState
  }, [conversations, readState])

  const refreshInbox = useCallback(async () => {
    setRefreshing(true)
    try {
      const [convs, comms, ats] = await Promise.all([
        getPrivateMsgConversations(30).catch(() => [] as PrivateMsgConversation[]),
        getReceivedComments(user.userId, 30).catch(() => [] as ReceivedCommentNotice[]),
        getAtMeNotices(30).catch(() => [] as DynamicEventItem[]),
      ])
      setConversations(convs)
      setComments(comms)
      setAtList(ats)
      setActivePeer((prev) => {
        if (prev) {
          const match = convs.find((c) => getConversationPeerId(c, user.userId) === prev.userId)
          if (match) return prev
        }
        if (convs.length > 0) {
          return convs[0].fromUser.userId === user.userId ? convs[0].toUser : convs[0].fromUser
        }
        return null
      })
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [user.userId])

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      getPrivateMsgConversations(30).catch(() => [] as PrivateMsgConversation[]),
      getReceivedComments(user.userId, 30).catch(() => [] as ReceivedCommentNotice[]),
      getAtMeNotices(30).catch(() => [] as DynamicEventItem[]),
    ]).then(([convs, comms, ats]) => {
      if (cancelled) return
      setConversations(convs)
      setComments(comms)
      setAtList(ats)
      if (convs.length > 0) {
        const firstPeer =
          convs[0].fromUser.userId === user.userId ? convs[0].toUser : convs[0].fromUser
        setActivePeer(firstPeer)
      }
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [user.userId])

  const activePeerId = activePeer?.userId ?? null
  const messages = history?.peerId === activePeerId ? history.items : []
  const draft = activePeerId ? drafts[activePeerId] ?? '' : ''
  const revision = activePeerId ? revisions[activePeerId] : undefined
  useEffect(() => {
    if (!activePeerId) return
    let cancelled = false
    void getPrivateMsgHistory(activePeerId, 30)
      .then((list) => {
        if (cancelled) return
        setHistory({ peerId: activePeerId, items: list })
        const latestMsgTime = list.length > 0 ? list[list.length - 1].time : 0
        const conv = convsRef.current.find(
          (c) => getConversationPeerId(c, user.userId) === activePeerId,
        )
        const watermarkTime = Math.max(latestMsgTime, conv?.lastMsgTime ?? 0)
        if (conv && getEffectiveConvUnread(conv, user.userId, readStateRef.current) > 0) {
          markConvRead(activePeerId, watermarkTime)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [activePeerId, user.userId, markConvRead, revision])

  useEffect(() => {
    const el = messagesScrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [history, activePeerId])

  const unreadPrivateTotal = useMemo(
    () =>
      conversations.reduce(
        (sum, conv) => sum + getEffectiveConvUnread(conv, user.userId, readState),
        0,
      ),
    [conversations, user.userId, readState],
  )
  const unreadCommentCount = useMemo(
    () => comments.filter((c) => c.time > readState.commentsLastRead).length,
    [comments, readState.commentsLastRead],
  )
  const unreadAtCount = useMemo(
    () => atList.filter((ev) => ev.eventTime > readState.atLastRead).length,
    [atList, readState.atLastRead],
  )
  const totalUnread = unreadPrivateTotal + unreadCommentCount + unreadAtCount

  const activeConv = useMemo(
    () =>
      activePeer
        ? conversations.find((c) => getConversationPeerId(c, user.userId) === activePeer.userId) ??
          null
        : null,
    [activePeer, conversations, user.userId],
  )
  const activeConvUnread = activeConv
    ? getEffectiveConvUnread(activeConv, user.userId, readState)
    : 0

  const handleSelectConversation = (conv: PrivateMsgConversation) => {
    const peer = conv.fromUser.userId === user.userId ? conv.toUser : conv.fromUser
    setActivePeer(peer)
    if (getEffectiveConvUnread(conv, user.userId, readState) > 0) {
      markConvRead(peer.userId, conv.lastMsgTime)
    }
  }

  const handleMarkAllRead = () => {
    const unreadPeerIds = conversations
      .filter((c) => getEffectiveConvUnread(c, user.userId, readState) > 0)
      .map((c) => getConversationPeerId(c, user.userId))
    const latestCommentTime = comments.reduce((max, c) => Math.max(max, c.time || 0), 0)
    const latestAtTime = atList.reduce((max, ev) => Math.max(max, ev.eventTime || 0), 0)
    setReadState((prev) =>
      markAllInboxReadInState(user.userId, prev, conversations, latestCommentTime, latestAtTime),
    )
    setConversations((prev) => prev.map((c) => ({ ...c, newMsgCount: 0 })))
    if (unreadPeerIds.length > 0) {
      void Promise.allSettled(unreadPeerIds.slice(0, 20).map((pid) => markPrivateMsgRead(pid)))
    }
    showToastMessage('已将全部消息标为已读')
  }

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activePeer || !draft.trim() || sending) return
    setSending(true)
    try {
      const id = activePeer.userId
      await sendPrivateMsg(id, draft.trim())
      setDrafts((prev) => prev[id] === draft ? { ...prev, [id]: '' } : prev)
      // Only the selected peer's effect may publish its response.
      setRevisions((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }))
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : '发送私信失败')
    } finally {
      setSending(false)
    }
  }

  const renderMessageBubbleContent = (raw: string, isSelf: boolean) => {
    const parsed = parsePrivateMessage(raw)
    const textCls = isSelf ? 'text-[var(--am-accent-fg)]' : 'text-[var(--am-text-primary)]'
    const cardCls = isSelf
      ? 'bg-black/15 hover:bg-black/25 border-white/15'
      : 'bg-[var(--am-bg-main)] hover:bg-[var(--am-bg-surface-hover)] border-[var(--am-border-subtle)]'
    const subCls = isSelf ? 'opacity-80' : 'text-[var(--am-text-muted)]'

    if (parsed.kind === 'unsupported') {
      return <span className="italic opacity-75">{parsed.text}</span>
    }

    return (
      <div className="space-y-2">
        {parsed.text && <p className={`whitespace-pre-wrap break-words ${textCls}`}>{parsed.text}</p>}

        {parsed.kind === 'song' && parsed.song && (
          <button
            type="button"
            onClick={() => onPlaySong?.(parsed.song!)}
            className={`w-full min-w-[200px] p-2 rounded-xl border flex items-center gap-2.5 text-left transition cursor-pointer ${cardCls}`}
          >
            <SmoothImage
              src={normalizeImgUrl(parsed.coverUrl, '80y80')}
              alt={parsed.title ?? ''}
              wrapperClassName="w-10 h-10 rounded-lg shrink-0"
              className="w-full h-full object-cover"
            />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold truncate">{parsed.title}</div>
              <div className={`text-[11px] truncate ${subCls}`}>
                {getSongArtists(parsed.song)}
              </div>
            </div>
            <Play className="w-3.5 h-3.5 fill-current shrink-0 opacity-85" />
          </button>
        )}

        {parsed.kind === 'album' && parsed.album && (
          <button
            type="button"
            onClick={() => onOpenAlbum?.(parsed.album!.id)}
            className={`w-full min-w-[200px] p-2 rounded-xl border flex items-center gap-2.5 text-left transition cursor-pointer ${cardCls}`}
          >
            <SmoothImage
              src={normalizeImgUrl(parsed.coverUrl, '80y80')}
              alt={parsed.title ?? ''}
              wrapperClassName="w-10 h-10 rounded-lg shrink-0"
              className="w-full h-full object-cover"
            />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold truncate">专辑 · {parsed.title}</div>
              {parsed.subtitle && <div className={`text-[11px] truncate ${subCls}`}>{parsed.subtitle}</div>}
            </div>
          </button>
        )}

        {parsed.kind === 'playlist' && parsed.playlist && (
          <button
            type="button"
            onClick={() => onOpenPlaylist?.(parsed.playlist!.id)}
            className={`w-full min-w-[200px] p-2 rounded-xl border flex items-center gap-2.5 text-left transition cursor-pointer ${cardCls}`}
          >
            <SmoothImage
              src={normalizeImgUrl(parsed.coverUrl, '80y80')}
              alt={parsed.title ?? ''}
              wrapperClassName="w-10 h-10 rounded-lg shrink-0"
              className="w-full h-full object-cover"
            />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold truncate">歌单 · {parsed.title}</div>
              {parsed.subtitle && <div className={`text-[11px] truncate ${subCls}`}>{parsed.subtitle}</div>}
            </div>
          </button>
        )}

        {parsed.kind === 'mv' && parsed.mvId && (
          <button
            type="button"
            onClick={() => onOpenMv?.(parsed.mvId!)}
            className={`w-full min-w-[200px] p-2 rounded-xl border flex items-center gap-2.5 text-left transition cursor-pointer ${cardCls}`}
          >
            {parsed.coverUrl && (
              <SmoothImage
                src={normalizeImgUrl(parsed.coverUrl, '120y80')}
                alt={parsed.title ?? ''}
                wrapperClassName="w-14 h-9 rounded-lg shrink-0"
                className="w-full h-full object-cover"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold truncate">MV · {parsed.title}</div>
              {parsed.subtitle && <div className={`text-[11px] truncate ${subCls}`}>{parsed.subtitle}</div>}
            </div>
          </button>
        )}

        {parsed.kind === 'image' && parsed.imageUrl && (
          <button
            type="button"
            onClick={() => openExternalUrl(parsed.imageUrl!)}
            className="block rounded-lg overflow-hidden cursor-pointer"
            title="点击查看大图"
          >
            <SmoothImage
              src={normalizeImgUrl(parsed.coverUrl ?? parsed.imageUrl, '360y360')}
              alt="图片消息"
              wrapperClassName="max-w-[220px] max-h-[220px] rounded-lg overflow-hidden"
              className="w-full h-full object-cover"
            />
          </button>
        )}

        {(parsed.kind === 'card' || parsed.kind === 'link') && (
          <button
            type="button"
            disabled={!parsed.webUrl}
            onClick={() => {
              if (parsed.webUrl) openExternalUrl(parsed.webUrl)
            }}
            className={`w-full min-w-[200px] p-2 rounded-xl border flex items-center gap-2.5 text-left transition ${cardCls} ${
              parsed.webUrl ? 'cursor-pointer' : 'cursor-default'
            }`}
          >
            {parsed.coverUrl && (
              <SmoothImage
                src={normalizeImgUrl(parsed.coverUrl, '80y80')}
                alt={parsed.title ?? ''}
                wrapperClassName="w-10 h-10 rounded-lg shrink-0"
                className="w-full h-full object-cover"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold truncate">{parsed.title}</div>
              {parsed.subtitle && (
                <div className={`text-[11px] line-clamp-2 mt-0.5 ${subCls}`}>{parsed.subtitle}</div>
              )}
            </div>
            {parsed.webUrl && <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-75" />}
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="w-full h-full min-h-0 flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
            消息中心
          </h1>
          {totalUnread > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-[rgba(var(--am-accent-rgb),0.14)] text-[11px] font-semibold text-[var(--am-accent)] tabular-nums">
              未读 {totalUnread}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={totalUnread === 0}
            onClick={handleMarkAllRead}
            className="h-8 px-3 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-xs font-medium text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-default transition"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span>全部已读</span>
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void refreshInbox()}
            className="h-8 px-2.5 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-xs font-medium text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] disabled:opacity-50 inline-flex items-center gap-1 cursor-pointer transition"
            title="刷新消息"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <SegmentedTabs<InboxTab>
            items={[
              {
                value: 'private',
                label: unreadPrivateTotal > 0 ? `私信 (${unreadPrivateTotal} 未读)` : `私信 (${conversations.length})`,
              },
              {
                value: 'comments',
                label: unreadCommentCount > 0 ? `收到评论 (${unreadCommentCount} 未读)` : `收到评论 (${comments.length})`,
              },
              {
                value: 'at',
                label: unreadAtCount > 0 ? `@我 (${unreadAtCount} 未读)` : `@我 (${atList.length})`,
              },
            ]}
            value={tab}
            onChange={setTab}
            ariaLabel="消息中心分类"
          />
        </div>
      </div>

      {loading ? (
        <div className="py-16 text-center text-xs text-[var(--am-text-muted)]">加载消息中...</div>
      ) : tab === 'private' ? (
        conversations.length === 0 ? (
          <div className="py-16 text-center text-xs text-[var(--am-text-faint)] rounded-2xl border border-dashed border-[var(--am-border)] flex flex-col items-center gap-2">
            <Mail className="w-7 h-7 opacity-50" />
            <span>暂无私信会话</span>
          </div>
        ) : (
          <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[268px_minmax(0,1fr)] gap-4">
            <div className="min-h-0 rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border)] overflow-y-auto no-scrollbar p-2 space-y-1">
              {conversations.map((conv) => {
                const peer =
                  conv.fromUser.userId === user.userId ? conv.toUser : conv.fromUser
                const selected = activePeer?.userId === peer.userId
                const unread = getEffectiveConvUnread(conv, user.userId, readState)
                const preview = parsePrivateMessage(conv.lastMsg).previewText
                return (
                  <button
                    key={`${peer.userId}-${conv.lastMsgTime}`}
                    type="button"
                    onClick={() => handleSelectConversation(conv)}
                    className={`w-full p-2.5 rounded-xl flex items-center gap-2.5 text-left transition cursor-pointer ${
                      selected
                        ? 'bg-[rgba(var(--am-accent-rgb),0.14)]'
                        : 'hover:bg-[var(--am-bg-surface-hover)]'
                    }`}
                  >
                    <SmoothImage
                      src={normalizeImgUrl(peer.avatarUrl, '80y80')}
                      alt={peer.nickname}
                      wrapperClassName="w-9 h-9 rounded-full ring-1 ring-[var(--am-border)] shrink-0"
                      className="w-full h-full object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-[var(--am-text-primary)] truncate">
                          {peer.nickname}
                        </span>
                        {unread > 0 && (
                          <span className="px-1.5 min-w-[18px] h-[18px] rounded-full bg-[var(--am-accent)] text-[10px] text-[var(--am-accent-fg)] font-semibold inline-flex items-center justify-center tabular-nums shrink-0">
                            {unread > 99 ? '99+' : unread}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5">
                        {preview}
                      </p>
                    </div>
                  </button>
                )
              })}
            </div>

            <div className="min-h-0 rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border)] flex flex-col overflow-hidden">
              {activePeer && (
                <div className="px-4 py-3 border-b border-[var(--am-border-subtle)] flex items-center justify-between shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenUserProfile(activePeer.userId)}
                    className="text-sm font-semibold text-[var(--am-text-primary)] hover:text-[var(--am-accent)] cursor-pointer truncate"
                  >
                    {activePeer.nickname}
                  </button>
                  {activeConvUnread > 0 && activeConv && (
                    <button
                      type="button"
                      onClick={() => markConvRead(activePeer.userId, activeConv.lastMsgTime)}
                      className="h-7 px-2.5 rounded-md border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-[11px] text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <CheckCheck className="w-3 h-3" />
                      <span>标为已读</span>
                    </button>
                  )}
                </div>
              )}
              <div
                ref={messagesScrollRef}
                className="flex-1 overflow-y-auto no-scrollbar px-4 pt-3.5 pb-6 space-y-3 am-fade-y-tight"
              >
                {messages.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-[var(--am-text-faint)]">
                    暂无历史消息
                  </div>
                ) : (
                  messages.map((m) => {
                    const isSelf = m.fromUser.userId === user.userId
                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[78%] px-3 py-2 rounded-2xl text-xs leading-relaxed break-words ${
                            isSelf
                              ? 'bg-[var(--am-accent)] text-[var(--am-accent-fg)]'
                              : 'bg-[var(--am-bg-surface)] text-[var(--am-text-primary)] border border-[var(--am-border-subtle)]'
                          }`}
                        >
                          {renderMessageBubbleContent(m.msg, isSelf)}
                        </div>
                        <span className="text-[10px] text-[var(--am-text-faint)] mt-1 tabular-nums">
                          {formatTime(m.time)}
                        </span>
                      </div>
                    )
                  })
                )}
              </div>
              {activePeer && (
                <form
                  onSubmit={(e) => void handleSend(e)}
                  className="p-3 border-t border-[var(--am-border-subtle)] flex items-center gap-2 shrink-0"
                >
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => {
                      const value = e.target.value
                      setDrafts((prev) => ({ ...prev, [activePeer.userId]: value }))
                    }}
                    placeholder={`发送私信给 ${activePeer.nickname}...`}
                    className="flex-1 h-8 bg-[var(--am-bg-main)] border border-[var(--am-border)] rounded-lg px-3 text-xs text-[var(--am-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
                  />
                  <button
                    type="submit"
                    disabled={sending || !draft.trim()}
                    className="h-8 px-3.5 rounded-lg bg-[var(--am-accent)] text-[var(--am-accent-fg)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" /> 发送
                  </button>
                </form>
              )}
            </div>
          </div>
        )
      ) : tab === 'comments' ? (
        comments.length === 0 ? (
          <div className="py-16 text-center text-xs text-[var(--am-text-faint)] rounded-2xl border border-dashed border-[var(--am-border)] flex flex-col items-center gap-2">
            <MessageSquare className="w-7 h-7 opacity-50" />
            <span>暂无收到的评论</span>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar pb-2 space-y-2.5">
            {comments.map((c) => {
              const isUnread = c.time > readState.commentsLastRead
              return (
                <div
                  key={c.commentId}
                  className="p-4 rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border)] flex gap-3"
                >
                  <button
                    type="button"
                    onClick={() => onOpenUserProfile(c.user.userId)}
                    className="shrink-0 self-start cursor-pointer"
                  >
                    <SmoothImage
                      src={normalizeImgUrl(c.user.avatarUrl, '80y80')}
                      alt={c.user.nickname}
                      wrapperClassName="w-9 h-9 rounded-full ring-1 ring-[var(--am-border)]"
                      className="w-full h-full object-cover"
                    />
                  </button>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => onOpenUserProfile(c.user.userId)}
                          className="text-xs font-semibold text-[var(--am-text-primary)] hover:text-[var(--am-accent)] cursor-pointer truncate"
                        >
                          {c.user.nickname}
                        </button>
                        {isUnread && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--am-accent)] shrink-0" />
                        )}
                      </div>
                      <span className="text-[11px] text-[var(--am-text-faint)] tabular-nums shrink-0">
                        {formatTime(c.time)}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--am-text-secondary)] leading-relaxed">
                      {c.content}
                    </p>
                    {c.beRepliedContent && (
                      <div className="px-2.5 py-1.5 rounded-lg bg-[var(--am-bg-surface)] text-[11px] text-[var(--am-text-muted)]">
                        回复我的评论：{c.beRepliedContent}
                      </div>
                    )}
                    {c.resourceName && (
                      <div className="text-[11px] text-[var(--am-text-faint)]">
                        来自：{c.resourceName}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )
      ) : atList.length === 0 ? (
        <div className="py-16 text-center text-xs text-[var(--am-text-faint)] rounded-2xl border border-dashed border-[var(--am-border)] flex flex-col items-center gap-2">
          <AtSign className="w-7 h-7 opacity-50" />
          <span>暂无 @我的消息</span>
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar pb-2 space-y-2.5">
          {atList.map((ev) => {
            const parsed = parsePrivateMessage(ev.json)
            const isUnread = ev.eventTime > readState.atLastRead
            return (
              <div
                key={ev.id}
                className="p-4 rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border)] flex gap-3"
              >
                <button
                  type="button"
                  onClick={() => onOpenUserProfile(ev.user.userId)}
                  className="shrink-0 self-start cursor-pointer"
                >
                  <SmoothImage
                    src={normalizeImgUrl(ev.user.avatarUrl, '80y80')}
                    alt={ev.user.nickname}
                    wrapperClassName="w-9 h-9 rounded-full ring-1 ring-[var(--am-border)]"
                    className="w-full h-full object-cover"
                  />
                </button>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenUserProfile(ev.user.userId)}
                        className="text-xs font-semibold text-[var(--am-text-primary)] hover:text-[var(--am-accent)] cursor-pointer truncate"
                      >
                        {ev.user.nickname}
                      </button>
                      {isUnread && (
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--am-accent)] shrink-0" />
                      )}
                    </div>
                    <span className="text-[11px] text-[var(--am-text-faint)] tabular-nums shrink-0">
                      {formatTime(ev.eventTime)}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--am-text-secondary)] leading-relaxed whitespace-pre-wrap">
                    {parsed.text || '在动态中提到了你'}
                  </p>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
