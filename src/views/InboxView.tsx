import { useEffect, useState } from 'react'
import { AtSign, Mail, MessageSquare, Send } from 'lucide-react'
import {
  getAtMeNotices,
  getPrivateMsgConversations,
  getPrivateMsgHistory,
  getReceivedComments,
  normalizeImgUrl,
  sendPrivateMsg,
  type DynamicEventItem,
  type PrivateMsgConversation,
  type PrivateMsgItem,
  type ReceivedCommentNotice,
  type UserProfile,
} from '../api/netease'
import { SegmentedTabs } from '../components/SegmentedTabs'
import { SmoothImage } from '../components/SmoothImage'
import { showToastMessage } from '../store/toastStore'

type InboxTab = 'private' | 'comments' | 'at'

function parseMsgText(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as { msg?: string; title?: string }
    return parsed.msg || parsed.title || raw
  } catch {
    return raw
  }
}

function formatTime(ms: number): string {
  if (!ms) return ''
  const d = new Date(ms)
  return `${d.getMonth() + 1}-${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes(),
  ).padStart(2, '0')}`
}

export function InboxView({
  user,
  onOpenUserProfile,
}: {
  user: UserProfile
  onOpenUserProfile: (uid: number) => void
}) {
  const [tab, setTab] = useState<InboxTab>('private')
  const [conversations, setConversations] = useState<PrivateMsgConversation[]>([])
  const [activePeer, setActivePeer] = useState<UserProfile | null>(null)
  const [messages, setMessages] = useState<PrivateMsgItem[]>([])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [comments, setComments] = useState<ReceivedCommentNotice[]>([])
  const [atList, setAtList] = useState<DynamicEventItem[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    const startId = window.requestAnimationFrame(() => setLoading(true))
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
      window.cancelAnimationFrame(startId)
    }
  }, [user.userId])

  useEffect(() => {
    if (!activePeer) return
    let cancelled = false
    void getPrivateMsgHistory(activePeer.userId, 30)
      .then((list) => {
        if (!cancelled) setMessages(list)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [activePeer])

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activePeer || !draft.trim() || sending) return
    setSending(true)
    try {
      await sendPrivateMsg(activePeer.userId, draft.trim())
      setDraft('')
      setMessages(await getPrivateMsgHistory(activePeer.userId, 30))
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : '发送私信失败')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
          消息中心
        </h1>
        <SegmentedTabs<InboxTab>
          items={[
            { value: 'private', label: `私信 (${conversations.length})` },
            { value: 'comments', label: `收到评论 (${comments.length})` },
            { value: 'at', label: `@我 (${atList.length})` },
          ]}
          value={tab}
          onChange={setTab}
          ariaLabel="消息中心分类"
        />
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
          <div className="grid grid-cols-1 md:grid-cols-[260px_minmax(0,1fr)] gap-4 h-[520px]">
            <div className="rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border)] overflow-y-auto no-scrollbar p-2 space-y-1">
              {conversations.map((conv) => {
                const peer =
                  conv.fromUser.userId === user.userId ? conv.toUser : conv.fromUser
                const selected = activePeer?.userId === peer.userId
                return (
                  <button
                    key={`${peer.userId}-${conv.lastMsgTime}`}
                    type="button"
                    onClick={() => setActivePeer(peer)}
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
                        {conv.newMsgCount > 0 && (
                          <span className="px-1.5 py-0.2 rounded-full bg-[var(--am-accent)] text-[10px] text-white font-semibold">
                            {conv.newMsgCount}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5">
                        {parseMsgText(conv.lastMsg)}
                      </p>
                    </div>
                  </button>
                )
              })}
            </div>

            <div className="rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border)] flex flex-col overflow-hidden">
              {activePeer && (
                <div className="px-4 py-3 border-b border-[var(--am-border-subtle)] flex items-center justify-between shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenUserProfile(activePeer.userId)}
                    className="text-sm font-semibold text-[var(--am-text-primary)] hover:text-[var(--am-accent)] cursor-pointer"
                  >
                    {activePeer.nickname}
                  </button>
                </div>
              )}
              <div className="flex-1 overflow-y-auto no-scrollbar px-4 pt-3.5 pb-6 space-y-3 am-fade-y-tight">
                {messages.map((m) => {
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
                        {parseMsgText(m.msg)}
                      </div>
                      <span className="text-[10px] text-[var(--am-text-faint)] mt-1">
                        {formatTime(m.time)}
                      </span>
                    </div>
                  )
                })}
              </div>
              {activePeer && (
                <form
                  onSubmit={(e) => void handleSend(e)}
                  className="p-3 border-t border-[var(--am-border-subtle)] flex items-center gap-2 shrink-0"
                >
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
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
          <div className="space-y-2.5">
            {comments.map((c) => (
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
                    <button
                      type="button"
                      onClick={() => onOpenUserProfile(c.user.userId)}
                      className="text-xs font-semibold text-[var(--am-text-primary)] hover:text-[var(--am-accent)] cursor-pointer"
                    >
                      {c.user.nickname}
                    </button>
                    <span className="text-[11px] text-[var(--am-text-faint)]">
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
            ))}
          </div>
        )
      ) : atList.length === 0 ? (
        <div className="py-16 text-center text-xs text-[var(--am-text-faint)] rounded-2xl border border-dashed border-[var(--am-border)] flex flex-col items-center gap-2">
          <AtSign className="w-7 h-7 opacity-50" />
          <span>暂无 @我的消息</span>
        </div>
      ) : (
        <div className="space-y-2.5">
          {atList.map((ev) => {
            let msg = ''
            try {
              const parsed = JSON.parse(ev.json) as { msg?: string }
              msg = parsed.msg ?? ''
            } catch {
            }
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
                    <button
                      type="button"
                      onClick={() => onOpenUserProfile(ev.user.userId)}
                      className="text-xs font-semibold text-[var(--am-text-primary)] hover:text-[var(--am-accent)] cursor-pointer"
                    >
                      {ev.user.nickname}
                    </button>
                    <span className="text-[11px] text-[var(--am-text-faint)]">
                      {formatTime(ev.eventTime)}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--am-text-secondary)] leading-relaxed whitespace-pre-wrap">
                    {msg || '在动态中提到了你'}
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
