import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import {
  ArrowUp,
  Check,
  Copy,
  Heart,
  ListPlus,
  Loader2,
  LogOut,
  Music2,
  Plus,
  RefreshCw,
  Send,
  SkipForward,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import {
  getSongArtistList,
  getSongCover,
  getUserFollows,
  normalizeImgUrl,
  parseListenTogetherInvite,
  sendPrivateMsg,
  type UserProfile,
} from '../api/netease'
import type { UseListenTogetherReturn } from '../hooks/useListenTogether'
import { usePlayerStore } from '../store/playerStore'
import { showToastMessage } from '../store/toastStore'
import { SegmentedTabs } from './SegmentedTabs'
import { SmoothImage } from './SmoothImage'

interface ListenTogetherDrawerProps {
  open: boolean
  user: UserProfile | null
  follows: UserProfile[]
  listenTogether: UseListenTogetherReturn
  onClose: () => void
  onRequireLogin: () => void
}

type MultiPanelTab = 'wait' | 'played' | 'chat' | 'invite'

function formatSyncTime(ts: number | null): string {
  if (!ts) return '尚未同步'
  const d = new Date(ts)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

function formatChatTime(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return ''
  const ms = ts < 1e11 ? ts * 1000 : ts
  const d = new Date(ms)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

function getRoomBizTypeLabel(roomBizType?: number): string {
  if (roomBizType === 1) return '私密好友房'
  if (roomBizType === 2) return '公开好友房'
  if (roomBizType === 3) return '公开匹配房'
  return '多人一起听'
}

export function ListenTogetherDrawer({
  open,
  user,
  follows,
  listenTogether,
  onClose,
  onRequireLogin,
}: ListenTogetherDrawerProps) {
  const {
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
  } = listenTogether

  const currentSong = usePlayerStore((s) => s.currentSong)
  const queue = usePlayerStore((s) => s.queue)

  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(false)
  const [createMode, setCreateMode] = useState<'dual' | 'multi'>('dual')
  const [allowStrangerMatch, setAllowStrangerMatch] = useState(false)
  const [activeTab, setActiveTab] = useState<MultiPanelTab>('wait')
  const [inviteInput, setInviteInput] = useState('')
  const [manualInviterId, setManualInviterId] = useState('')
  const [chatInput, setChatInput] = useState('')
  const [qrImg, setQrImg] = useState('')
  const [copied, setCopied] = useState(false)
  const [localFollows, setLocalFollows] = useState<UserProfile[]>([])
  const [loadingFollows, setLoadingFollows] = useState(false)
  const [sendingUid, setSendingUid] = useState<number | null>(null)
  const [sentUids, setSentUids] = useState<Set<number>>(new Set())
  const chatEndRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (open) {
      const mountId = window.requestAnimationFrame(() => {
        setMounted(true)
        window.requestAnimationFrame(() => setVisible(true))
      })
      return () => window.cancelAnimationFrame(mountId)
    }

    const hideId = window.requestAnimationFrame(() => setVisible(false))
    const timer = window.setTimeout(() => setMounted(false), 280)
    return () => {
      window.cancelAnimationFrame(hideId)
      window.clearTimeout(timer)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  useEffect(() => {
    let cancelled = false
    void Promise.resolve().then(async () => {
      if (cancelled) return
      if (!inRoom || !shareUrl) {
        setQrImg('')
        return
      }
      try {
        const dataUrl = await QRCode.toDataURL(shareUrl, {
          width: 176,
          margin: 2,
          color: { dark: '#161618', light: '#ffffff' },
        })
        if (!cancelled) setQrImg(dataUrl)
      } catch {
        if (!cancelled) setQrImg('')
      }
    })
    return () => {
      cancelled = true
    }
  }, [inRoom, shareUrl])

  useEffect(() => {
    if (!open || !inRoom || !user || follows.length > 0 || localFollows.length > 0) return
    let cancelled = false
    void Promise.resolve().then(async () => {
      if (cancelled) return
      setLoadingFollows(true)
      try {
        const list = await getUserFollows(user.userId, 50, 0)
        if (!cancelled) setLocalFollows(list)
      } catch {
      } finally {
        if (!cancelled) setLoadingFollows(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [open, inRoom, user, follows.length, localFollows.length])

  useEffect(() => {
    if (activeTab === 'chat' && chatMessages.length > 0) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
    }
  }, [activeTab, chatMessages.length])

  if (!mounted) return null

  const parsedInvite = parseListenTogetherInvite(inviteInput)
  const displayFollows = follows.length > 0 ? follows : localFollows
  const roomUsers = roomInfo?.roomUsers ?? []
  const displayOnlineCount = Math.max(onlineCount, roomUsers.length, 1)
  const initialSongCandidate =
    currentSong && currentSong.id > 0 ? currentSong : queue.find((s) => s.id > 0) ?? null

  const roomSongDisplay = currentRoomSong ?? (currentSong && currentSong.id === multiPlayback?.song?.songId ? currentSong : null)
  const roomSongCover = roomSongDisplay ? getSongCover(roomSongDisplay, '120y120') : ''
  const roomSongArtists = roomSongDisplay
    ? getSongArtistList(roomSongDisplay)
        .map((a) => a.name)
        .filter(Boolean)
        .join(' / ')
    : ''

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    const ok = await joinByInput(inviteInput, manualInviterId)
    if (ok) {
      setInviteInput('')
      setManualInviterId('')
    }
  }

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (syncing || !chatInput.trim()) return
    const ok = await sendChat(chatInput)
    if (ok) {
      setChatInput('')
    }
  }

  const handleCopyShareUrl = async () => {
    if (!shareUrl) return
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      showToastMessage('邀请链接已复制')
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      showToastMessage('复制失败，请手动复制')
    }
  }

  const handleSendInviteToFriend = async (friend: UserProfile) => {
    if (!user) {
      onRequireLogin()
      return
    }
    if (!shareUrl || sendingUid !== null) return
    setSendingUid(friend.userId)
    try {
      const inviteMsg = `一起来听歌吧！点击链接加入我的网易云一起听房间：${shareUrl}`
      await sendPrivateMsg(friend.userId, inviteMsg)
      setSentUids((prev) => new Set(prev).add(friend.userId))
      showToastMessage(`已向 ${friend.nickname} 发送一起听邀请`)
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToastMessage('登录已过期，请重新登录')
        onRequireLogin()
      } else {
        showToastMessage(err instanceof Error ? err.message : '发送邀请失败')
      }
    } finally {
      setSendingUid(null)
    }
  }

  const renderInviteSection = () => (
    <div className="space-y-3">
      <div className="rounded-xl border border-[var(--am-border)] bg-[var(--am-bg-surface)] p-4 flex flex-col items-center gap-3">
        <div className="text-[12px] font-medium text-[var(--am-text-primary)]">
          手机网易云音乐扫码加入
        </div>
        {qrImg ? (
          <div className="bg-white p-2 rounded-xl border border-[var(--am-border-subtle)]">
            <img src={qrImg} alt="一起听邀请二维码" className="w-36 h-36 block" />
          </div>
        ) : (
          <div className="w-40 h-40 rounded-xl bg-[var(--am-bg-main)] flex items-center justify-center text-[var(--am-text-faint)]">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        )}
        <button
          onClick={() => void handleCopyShareUrl()}
          className="w-full h-8 px-3 rounded-lg text-[12px] font-medium border border-[var(--am-border)] bg-[var(--am-bg-main)] hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-primary)] am-press cursor-pointer transition inline-flex items-center justify-center gap-1.5"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-500" />
              已复制邀请链接
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              复制官方邀请链接
            </>
          )}
        </button>
      </div>

      <div className="rounded-xl border border-[var(--am-border)] bg-[var(--am-bg-surface)] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11.5px] font-medium text-[var(--am-text-muted)]">
            邀请关注的好友
          </span>
          <span className="text-[10.5px] text-[var(--am-text-faint)] tabular-nums">
            {displayFollows.length} 人
          </span>
        </div>
        {loadingFollows ? (
          <div className="py-5 flex items-center justify-center text-[var(--am-text-muted)]">
            <Loader2 className="w-4 h-4 animate-spin" />
          </div>
        ) : displayFollows.length === 0 ? (
          <p className="text-[11.5px] text-[var(--am-text-faint)] py-3 text-center">
            暂无关注的好友
          </p>
        ) : (
          <div className="max-h-48 overflow-y-auto space-y-1 pr-0.5">
            {displayFollows.map((friend) => {
              const isSending = sendingUid === friend.userId
              const isSent = sentUids.has(friend.userId)
              return (
                <div
                  key={friend.userId}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--am-bg-surface-hover)] transition"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {friend.avatarUrl ? (
                      <SmoothImage
                        src={normalizeImgUrl(friend.avatarUrl, '80y80')}
                        alt={friend.nickname}
                        thumbSize={64}
                        wrapperClassName="w-7 h-7 rounded-full overflow-hidden shrink-0"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-7 h-7 rounded-full bg-[var(--am-bg-main)] flex items-center justify-center text-[11px] text-[var(--am-text-muted)] shrink-0">
                        {friend.nickname.slice(0, 1)}
                      </div>
                    )}
                    <span className="text-[12px] text-[var(--am-text-primary)] truncate">
                      {friend.nickname}
                    </span>
                  </div>
                  <button
                    onClick={() => void handleSendInviteToFriend(friend)}
                    disabled={isSending || sendingUid !== null}
                    className={`h-6 px-2.5 rounded-md text-[11px] font-medium shrink-0 inline-flex items-center gap-1 am-press cursor-pointer transition disabled:opacity-50 ${
                      isSent
                        ? 'bg-[var(--am-bg-main)] text-[var(--am-text-muted)] border border-[var(--am-border)]'
                        : 'bg-[var(--am-accent)] text-[var(--am-accent-fg)] hover:opacity-90'
                    }`}
                  >
                    {isSending ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : isSent ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Send className="w-3 h-3" />
                    )}
                    <span>{isSent ? '已邀请' : '邀请'}</span>
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )

  return (
    <div
      className={`fixed inset-0 top-[50px] z-40 flex justify-end transition-opacity duration-250 ease-out ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
    >
      <div onClick={onClose} className="absolute inset-0 bg-black/35" />
      <aside
        className={`relative z-10 w-[380px] max-w-[92vw] h-full bg-[var(--am-bg-drawer)] border-l border-[var(--am-border)] shadow-[var(--am-shadow-popover)] flex flex-col transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          visible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="px-4 py-3 border-b border-[var(--am-border-subtle)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-4 h-4 text-[var(--am-accent)] shrink-0" />
            <h2 className="text-[14px] font-semibold text-[var(--am-text-primary)] tracking-tight">
              一起听
            </h2>
            {inRoom && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)] border border-[rgba(var(--am-accent-rgb),0.25)] shrink-0">
                {roomMode === 'multi' ? getRoomBizTypeLabel(roomInfo?.roomBizType) : '双人同步房'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {inRoom && (
              <button
                onClick={() => void refreshStatus(false)}
                disabled={syncing}
                title="刷新房间状态"
                className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer transition disabled:opacity-40"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button
              onClick={onClose}
              title="关闭"
              className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer transition focus:outline-none"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5">
          {!user ? (
            <div className="rounded-xl border border-[var(--am-border)] bg-[var(--am-bg-surface)] p-5 text-center space-y-3">
              <Users className="w-8 h-8 text-[var(--am-text-faint)] mx-auto" />
              <div className="space-y-1">
                <p className="text-[13px] font-medium text-[var(--am-text-primary)]">
                  登录后开启一起听
                </p>
                <p className="text-[11px] text-[var(--am-text-muted)] leading-relaxed">
                  与网易云手机端、电脑端好友实时同步切歌与播放进度
                </p>
              </div>
              <button
                onClick={onRequireLogin}
                className="h-8 px-4 rounded-lg text-[12px] font-medium bg-[var(--am-accent)] text-[var(--am-accent-fg)] hover:opacity-90 am-press cursor-pointer transition"
              >
                立即登录
              </button>
            </div>
          ) : !inRoom ? (
            <>
              <div className="rounded-xl border border-[var(--am-border)] bg-[var(--am-bg-surface)] p-4 space-y-3">
                <div className="space-y-1">
                  <p className="text-[13px] font-semibold text-[var(--am-text-primary)]">
                    创建一起听房间
                  </p>
                  <p className="text-[11.5px] text-[var(--am-text-muted)] leading-relaxed">
                    {createMode === 'dual'
                      ? '与好友实时双向同步切歌、暂停、播放与进度，适配网易云手机端与电脑客户端。'
                      : '多人点歌房，支持推歌、顶歌、切歌、聊天。'}
                  </p>
                </div>

                <SegmentedTabs<'dual' | 'multi'>
                  size="sm"
                  ariaLabel="一起听模式"
                  className="w-full grid grid-cols-2"
                  value={createMode}
                  onChange={setCreateMode}
                  items={[
                    { value: 'dual', label: '双人一起听' },
                    { value: 'multi', label: '多人一起听' },
                  ]}
                />

                {createMode === 'multi' && (
                  <>
                    <SegmentedTabs<'private' | 'public'>
                      size="sm"
                      ariaLabel="房间类型"
                      className="w-full grid grid-cols-2"
                      value={allowStrangerMatch ? 'public' : 'private'}
                      onChange={(v) => setAllowStrangerMatch(v === 'public')}
                      items={[
                        { value: 'private', label: '私密好友房' },
                        { value: 'public', label: '允许陌生人匹配' },
                      ]}
                    />

                    <div className="px-3 py-2 rounded-lg bg-[var(--am-bg-main)] border border-[var(--am-border-subtle)] flex items-center gap-2 text-[11.5px]">
                      <Music2 className="w-3.5 h-3.5 text-[var(--am-text-muted)] shrink-0" />
                      {initialSongCandidate ? (
                        <span className="text-[var(--am-text-secondary)] truncate">
                          初始曲目：
                          <span className="text-[var(--am-text-primary)] font-medium">
                            {initialSongCandidate.name}
                          </span>
                        </span>
                      ) : (
                        <span className="text-[var(--am-text-muted)]">
                          请先播放一首在线歌曲作为房间初始曲目
                        </span>
                      )}
                    </div>
                  </>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() =>
                      void createRoom({ mode: createMode, allowStrangerMatch })
                    }
                    disabled={busy}
                    className="h-9 px-3 rounded-lg text-[12px] font-medium bg-[var(--am-accent)] text-[var(--am-accent-fg)] hover:opacity-90 disabled:opacity-50 am-press cursor-pointer transition inline-flex items-center justify-center gap-1.5"
                  >
                    {busy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    创建一起听房间
                  </button>
                  <button
                    onClick={() => void refreshStatus(false)}
                    disabled={syncing || busy}
                    className="h-9 px-3 rounded-lg text-[12px] font-medium border border-[var(--am-border)] bg-[var(--am-bg-main)] hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-secondary)] disabled:opacity-50 am-press cursor-pointer transition inline-flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                    检测已有房间
                  </button>
                </div>
              </div>

              <form
                onSubmit={(e) => void handleJoinSubmit(e)}
                className="rounded-xl border border-[var(--am-border)] bg-[var(--am-bg-surface)] p-4 space-y-3"
              >
                <div className="space-y-0.5">
                  <h3 className="text-[12.5px] font-semibold text-[var(--am-text-primary)]">
                    加入好友的房间
                  </h3>
                  <p className="text-[11px] text-[var(--am-text-muted)]">
                    粘贴网易云官方多人邀请链接或输入房间号
                  </p>
                </div>

                <textarea
                  rows={3}
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value)}
                  placeholder="https://st.music.163.com/listen-together/multishare/index.html?roomId=...&inviterUid=..."
                  className="w-full rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-main)] px-3 py-2 text-[12px] text-[var(--am-text-primary)] placeholder:text-[var(--am-text-faint)] focus:outline-none focus:border-[var(--am-accent)] resize-none select-text"
                />

                {parsedInvite?.isFollowListen ? (
                  <div className="px-2.5 py-2 rounded-md bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-600 dark:text-amber-400">
                    暂不支持「跟听」链接，请使用普通多人一起听邀请链接
                  </div>
                ) : parsedInvite ? (
                  <div className="px-2.5 py-1.5 rounded-md bg-[var(--am-bg-main)] border border-[var(--am-border-subtle)] text-[11px] text-[var(--am-text-secondary)] flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>
                      房间号：
                      <strong className="text-[var(--am-text-primary)] font-mono">
                        {parsedInvite.roomId}
                      </strong>
                    </span>
                    {parsedInvite.inviterId && (
                      <span>
                        邀请人：
                        <strong className="text-[var(--am-text-primary)] font-mono">
                          {parsedInvite.inviterId}
                        </strong>
                      </span>
                    )}
                    <span className="text-[var(--am-text-faint)]">
                      {parsedInvite.mode === 'multi' ? '多人协议' : '双人协议'}
                    </span>
                  </div>
                ) : null}

                <input
                  type="text"
                  value={manualInviterId}
                  onChange={(e) => setManualInviterId(e.target.value)}
                  placeholder="邀请人 ID（链接已包含时可留空）"
                  className="w-full h-8 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-main)] px-3 text-[12px] text-[var(--am-text-primary)] placeholder:text-[var(--am-text-faint)] focus:outline-none focus:border-[var(--am-accent)] select-text"
                />

                <button
                  type="submit"
                  disabled={busy || !inviteInput.trim() || Boolean(parsedInvite?.isFollowListen)}
                  className="w-full h-8 rounded-lg text-[12px] font-medium border border-[var(--am-border)] bg-[var(--am-bg-main)] hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-primary)] disabled:opacity-45 am-press cursor-pointer transition inline-flex items-center justify-center gap-1.5"
                >
                  {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  加入房间
                </button>
              </form>
            </>
          ) : roomMode === 'multi' ? (
            <>
              <div className="rounded-xl border border-[var(--am-border)] bg-[var(--am-bg-surface)] p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--am-bg-main)] border border-[var(--am-border)] text-[var(--am-text-secondary)]">
                        {getRoomBizTypeLabel(roomInfo?.roomBizType)}
                      </span>
                      <span className="text-[11px] text-[var(--am-text-muted)] tabular-nums">
                        {displayOnlineCount} 人在线
                      </span>
                    </div>
                    <div className="text-[11.5px] font-mono text-[var(--am-text-muted)] truncate select-text">
                      ID: {roomId}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => void leaveRoom()}
                      disabled={busy}
                      className="h-7 px-2.5 rounded-md text-[11px] font-medium border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-500 dark:text-red-400 disabled:opacity-45 am-press cursor-pointer transition inline-flex items-center gap-1"
                    >
                      <LogOut className="w-3 h-3" />
                      退出
                    </button>
                  </div>
                </div>

                {roomUsers.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
                    {roomUsers.map((member) => (
                      <div
                        key={member.userId}
                        title={member.nickname}
                        className="inline-flex items-center gap-1.5 pr-2 pl-0.5 py-0.5 rounded-full border border-[var(--am-border)] bg-[var(--am-bg-main)] shrink-0"
                      >
                        {member.avatarUrl ? (
                          <SmoothImage
                            src={normalizeImgUrl(member.avatarUrl, '80y80')}
                            alt={member.nickname}
                            thumbSize={48}
                            wrapperClassName="w-5 h-5 rounded-full overflow-hidden shrink-0"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-5 h-5 rounded-full bg-[var(--am-bg-surface-hover)] flex items-center justify-center text-[9.5px] text-[var(--am-text-muted)] shrink-0">
                            {member.nickname.slice(0, 1)}
                          </div>
                        )}
                        <span className="text-[11px] text-[var(--am-text-primary)] max-w-[84px] truncate">
                          {member.nickname}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] flex items-center justify-between gap-2 ${
                    !heartbeatStatus
                      ? 'bg-[var(--am-bg-main)] text-[var(--am-text-muted)]'
                      : heartbeatStatus.ok
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'bg-rose-500/10 text-rose-500'
                  }`}
                >
                  <span className="truncate">
                    {!heartbeatStatus
                      ? '正在建立心跳连接...'
                      : heartbeatStatus.ok
                        ? `心跳正常${heartbeatStatus.latencyMs !== undefined ? ` · ${heartbeatStatus.latencyMs}ms` : ''}`
                        : `心跳异常 (${heartbeatStatus.code}${heartbeatStatus.message ? `: ${heartbeatStatus.message}` : ''})`}
                  </span>
                  <span className="tabular-nums opacity-80 shrink-0">
                    {formatSyncTime(heartbeatStatus?.at ?? lastSyncAt)}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-[var(--am-border)] bg-[var(--am-bg-surface)] p-3 space-y-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  {roomSongCover ? (
                    <SmoothImage
                      src={roomSongCover}
                      alt={roomSongDisplay?.name ?? '当前曲目'}
                      thumbSize={80}
                      wrapperClassName="w-11 h-11 rounded-lg overflow-hidden ring-1 ring-[var(--am-border)] shrink-0"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-lg bg-[var(--am-bg-main)] border border-[var(--am-border)] flex items-center justify-center text-[var(--am-text-faint)] shrink-0">
                      <Music2 className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-medium text-[var(--am-text-primary)] truncate">
                      {roomSongDisplay?.name ??
                        (multiPlayback?.song?.songId
                          ? `歌曲 #${multiPlayback.song.songId}`
                          : '等待房间播放歌曲')}
                    </div>
                    <div className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5">
                      {roomSongArtists || '实时同步中'}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    onClick={() => void likeCurrentRoomSong()}
                    disabled={syncing || !multiPlayback?.song}
                    className="h-7 px-2 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-main)] hover:bg-[var(--am-bg-surface-hover)] text-[11px] font-medium text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] disabled:opacity-45 am-press cursor-pointer transition inline-flex items-center justify-center gap-1"
                  >
                    <Heart className="w-3 h-3" />
                    <span>
                      点赞
                      {(multiPlayback?.likeCount ?? 0) > 0 ? ` (${multiPlayback?.likeCount})` : ''}
                    </span>
                  </button>
                  <button
                    onClick={() => void skipCurrentRoomSong()}
                    disabled={syncing || !multiPlayback?.song}
                    className="h-7 px-2 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-main)] hover:bg-[var(--am-bg-surface-hover)] text-[11px] font-medium text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] disabled:opacity-45 am-press cursor-pointer transition inline-flex items-center justify-center gap-1"
                  >
                    <SkipForward className="w-3 h-3" />
                    <span>切下一首</span>
                  </button>
                  <button
                    onClick={() => {
                      if (currentSong && currentSong.id > 0) {
                        void pushSongToRoom(currentSong)
                      } else {
                        showToastMessage('当前没有正在播放的在线歌曲')
                      }
                    }}
                    disabled={syncing || !currentSong || currentSong.id <= 0}
                    className="h-7 px-2 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-main)] hover:bg-[var(--am-bg-surface-hover)] text-[11px] font-medium text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] disabled:opacity-45 am-press cursor-pointer transition inline-flex items-center justify-center gap-1"
                  >
                    <ListPlus className="w-3 h-3" />
                    <span>推当前歌</span>
                  </button>
                </div>
              </div>

              <SegmentedTabs<MultiPanelTab>
                size="sm"
                ariaLabel="一起听房间面板"
                className="w-full grid grid-cols-4"
                value={activeTab}
                onChange={setActiveTab}
                items={[
                  { value: 'wait', label: `待播${waitSongs.length > 0 ? ` (${waitSongs.length})` : ''}` },
                  { value: 'played', label: '已播' },
                  { value: 'chat', label: '聊天' },
                  { value: 'invite', label: '邀请' },
                ]}
              />

              {activeTab === 'wait' && (
                <div className="rounded-xl border border-[var(--am-border)] bg-[var(--am-bg-surface)] p-2.5 space-y-1">
                  {waitSongs.length === 0 ? (
                    <div className="py-8 px-3 text-center space-y-1.5">
                      <p className="text-[12px] font-medium text-[var(--am-text-secondary)]">
                        待播列表为空
                      </p>
                      <p className="text-[11px] text-[var(--am-text-faint)] leading-relaxed">
                        右键点击任意歌曲选择「推荐到一起听房间」，或点击上方「推当前歌」加入待播
                      </p>
                    </div>
                  ) : (
                    waitSongs.map((item) => (
                      <div
                        key={`${item.bizId}-${item.id}`}
                        className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-[var(--am-bg-surface-hover)] transition"
                      >
                        {item.cover ? (
                          <SmoothImage
                            src={normalizeImgUrl(item.cover, '80y80')}
                            alt={item.name}
                            thumbSize={64}
                            wrapperClassName="w-9 h-9 rounded-md overflow-hidden ring-1 ring-[var(--am-border)] shrink-0"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-md bg-[var(--am-bg-main)] flex items-center justify-center text-[var(--am-text-faint)] shrink-0">
                            <Music2 className="w-3.5 h-3.5" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-[12px] font-medium text-[var(--am-text-primary)] truncate">
                            {item.name}
                          </div>
                          <div className="text-[10.5px] text-[var(--am-text-muted)] truncate">
                            {item.artists}
                            {item.rcmdNickname ? ` · ${item.rcmdNickname} 推荐` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => void topRoomSong(item.id, item.bizId)}
                            disabled={syncing}
                            title="顶歌"
                            className={`h-6 px-1.5 rounded-md text-[10.5px] font-medium inline-flex items-center gap-0.5 am-press cursor-pointer transition disabled:opacity-45 ${
                              item.uped
                                ? 'bg-[rgba(var(--am-accent-rgb),0.16)] text-[var(--am-accent)]'
                                : 'border border-[var(--am-border)] bg-[var(--am-bg-main)] text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)]'
                            }`}
                          >
                            <ArrowUp className="w-3 h-3" />
                            <span className="tabular-nums">{item.upCnt}</span>
                          </button>
                          {item.selfRcmd && (
                            <button
                              onClick={() => void removeRoomSong(item.id, item.bizId)}
                              disabled={syncing}
                              title="删除推荐"
                              className="w-6 h-6 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-rose-500 hover:bg-[var(--am-bg-main)] am-press cursor-pointer transition disabled:opacity-45"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'played' && (
                <div className="rounded-xl border border-[var(--am-border)] bg-[var(--am-bg-surface)] p-2.5 space-y-1">
                  {playedSongs.length === 0 ? (
                    <div className="py-8 px-3 text-center text-[11.5px] text-[var(--am-text-faint)]">
                      暂无已播歌曲记录
                    </div>
                  ) : (
                    playedSongs.map((item, idx) => (
                      <div
                        key={`${item.bizId}-${item.id}-${idx}`}
                        className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-[var(--am-bg-surface-hover)] transition"
                      >
                        {item.cover ? (
                          <SmoothImage
                            src={normalizeImgUrl(item.cover, '80y80')}
                            alt={item.name}
                            thumbSize={64}
                            wrapperClassName="w-9 h-9 rounded-md overflow-hidden ring-1 ring-[var(--am-border)] shrink-0"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-md bg-[var(--am-bg-main)] flex items-center justify-center text-[var(--am-text-faint)] shrink-0">
                            <Music2 className="w-3.5 h-3.5" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-[12px] font-medium text-[var(--am-text-primary)] truncate">
                            {item.name}
                          </div>
                          <div className="text-[10.5px] text-[var(--am-text-muted)] truncate">
                            {item.artists}
                            {item.rcmdNickname ? ` · ${item.rcmdNickname} 推荐` : ''}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'chat' && (
                <div className="rounded-xl border border-[var(--am-border)] bg-[var(--am-bg-surface)] p-3 flex flex-col gap-2.5">
                  <div className="max-h-72 min-h-[160px] overflow-y-auto space-y-2.5 pr-0.5">
                    {chatMessages.length === 0 ? (
                      <div className="py-10 text-center text-[11.5px] text-[var(--am-text-faint)]">
                        暂无聊天消息，打个招呼吧
                      </div>
                    ) : (
                      chatMessages.map((msg) => {
                        const isSelf = msg.sendUid === user.userId
                        return (
                          <div key={msg.id} className="flex items-start gap-2">
                            {msg.avatarUrl ? (
                              <SmoothImage
                                src={normalizeImgUrl(msg.avatarUrl, '80y80')}
                                alt={msg.nickname}
                                thumbSize={48}
                                wrapperClassName="w-6 h-6 rounded-full overflow-hidden shrink-0 mt-0.5"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-6 h-6 rounded-full bg-[var(--am-bg-main)] flex items-center justify-center text-[10px] text-[var(--am-text-muted)] shrink-0 mt-0.5">
                                {msg.nickname.slice(0, 1)}
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 text-[10.5px]">
                                <span
                                  className={`font-medium truncate max-w-[160px] ${
                                    isSelf
                                      ? 'text-[var(--am-accent)]'
                                      : 'text-[var(--am-text-secondary)]'
                                  }`}
                                >
                                  {msg.nickname}
                                </span>
                                <span className="text-[var(--am-text-faint)] tabular-nums shrink-0">
                                  {formatChatTime(msg.sendTime)}
                                </span>
                              </div>
                              <p className="text-[12px] text-[var(--am-text-primary)] leading-relaxed break-words select-text mt-0.5">
                                {msg.text}
                              </p>
                            </div>
                          </div>
                        )
                      })
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  <form
                    onSubmit={(e) => void handleChatSubmit(e)}
                    className="flex items-center gap-1.5 pt-2 border-t border-[var(--am-border-subtle)]"
                  >
                    <input
                      type="text"
                      value={chatInput}
                      maxLength={100}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="说点什么（最多 100 字）..."
                      className="flex-1 h-8 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-main)] px-2.5 text-[12px] text-[var(--am-text-primary)] placeholder:text-[var(--am-text-faint)] focus:outline-none focus:border-[var(--am-accent)] select-text"
                    />
                    <button
                      type="submit"
                      disabled={syncing || !chatInput.trim()}
                      className="h-8 px-3 rounded-lg text-[11.5px] font-medium bg-[var(--am-accent)] text-[var(--am-accent-fg)] hover:opacity-90 disabled:opacity-45 am-press cursor-pointer transition inline-flex items-center gap-1 shrink-0"
                    >
                      <Send className="w-3 h-3" />
                      发送
                    </button>
                  </form>
                </div>
              )}

              {activeTab === 'invite' && renderInviteSection()}
            </>
          ) : (
            <>
              <div className="rounded-xl border border-[var(--am-border)] bg-[var(--am-bg-surface)] p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--am-bg-main)] border border-[var(--am-border)] text-[var(--am-text-secondary)]">
                        双人同步房
                      </span>
                      <span className="text-[11px] text-[var(--am-text-muted)]">当前房间号</span>
                    </div>
                    <div className="text-[12.5px] font-mono font-semibold text-[var(--am-text-primary)] truncate select-text">
                      {roomId}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[10.5px] text-[var(--am-text-muted)]">最近同步</div>
                    <div className="text-[11px] text-[var(--am-text-secondary)] tabular-nums">
                      {formatSyncTime(lastSyncAt)}
                    </div>
                  </div>
                </div>

                {heartbeatStatus && (
                  <div
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] flex items-center justify-between gap-2 ${
                      heartbeatStatus.ok
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'bg-rose-500/10 text-rose-500'
                    }`}
                  >
                    <span className="truncate">
                      {heartbeatStatus.ok
                        ? `心跳连接正常${heartbeatStatus.latencyMs !== undefined ? ` · ${heartbeatStatus.latencyMs}ms` : ''}`
                        : `心跳异常 (${heartbeatStatus.code}${heartbeatStatus.message ? `: ${heartbeatStatus.message}` : ''})`}
                    </span>
                    <span className="tabular-nums opacity-80 shrink-0">
                      {formatSyncTime(heartbeatStatus.at)}
                    </span>
                  </div>
                )}

                <div className="pt-2 border-t border-[var(--am-border-subtle)] space-y-2">
                  <div className="text-[11px] font-medium text-[var(--am-text-muted)]">
                    房间成员 ({roomUsers.length || 1})
                  </div>
                  {roomUsers.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {roomUsers.map((member) => (
                        <div
                          key={member.userId}
                          className="inline-flex items-center gap-2 pr-2.5 pl-1 py-1 rounded-full border border-[var(--am-border)] bg-[var(--am-bg-main)]"
                        >
                          {member.avatarUrl ? (
                            <SmoothImage
                              src={normalizeImgUrl(member.avatarUrl, '80y80')}
                              alt={member.nickname}
                              thumbSize={64}
                              wrapperClassName="w-6 h-6 rounded-full overflow-hidden shrink-0"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-6 h-6 rounded-full bg-[var(--am-bg-surface-hover)] flex items-center justify-center text-[10px] text-[var(--am-text-muted)] shrink-0">
                              {member.nickname.slice(0, 1)}
                            </div>
                          )}
                          <span className="text-[11.5px] text-[var(--am-text-primary)] max-w-[120px] truncate">
                            {member.nickname}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-2 pr-2.5 pl-1 py-1 rounded-full border border-[var(--am-border)] bg-[var(--am-bg-main)]">
                      {user.avatarUrl ? (
                        <SmoothImage
                          src={normalizeImgUrl(user.avatarUrl, '80y80')}
                          alt={user.nickname}
                          thumbSize={64}
                          wrapperClassName="w-6 h-6 rounded-full overflow-hidden shrink-0"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-6 h-6 rounded-full bg-[var(--am-bg-surface-hover)] flex items-center justify-center text-[10px] text-[var(--am-text-muted)] shrink-0">
                          {user.nickname.slice(0, 1)}
                        </div>
                      )}
                      <span className="text-[11.5px] text-[var(--am-text-primary)]">
                        {user.nickname}（等待好友加入）
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {renderInviteSection()}
            </>
          )}
        </div>

        {inRoom && roomMode === 'legacy' && (
          <div className="p-3.5 border-t border-[var(--am-border-subtle)] shrink-0">
            <button
              onClick={() => void leaveRoom()}
              disabled={busy}
              className="w-full h-9 rounded-lg text-[12px] font-medium border border-red-500/35 bg-red-500/10 hover:bg-red-500/20 text-red-400 disabled:opacity-50 am-press cursor-pointer transition inline-flex items-center justify-center gap-1.5"
            >
              {busy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <LogOut className="w-3.5 h-3.5" />
              )}
              结束 / 退出一起听
            </button>
          </div>
        )}
      </aside>
    </div>
  )
}
