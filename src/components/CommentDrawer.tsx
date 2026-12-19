import { useEffect, useState } from 'react'
import { ChevronDown, Loader2, MessageSquare, Reply, Send, ThumbsUp, Trash2, X } from 'lucide-react'
import {
  deleteComment,
  getFloorComments,
  getResourceComments,
  normalizeImgUrl,
  postComment,
  toggleLikeComment,
  type CommentResourceType,
  type MusicComment,
  type UserProfile,
} from '../api/netease'
import { showToastMessage } from '../store/toastStore'
import { SegmentedTabs } from './SegmentedTabs'
import { SmoothImage } from './SmoothImage'

export interface CommentTarget {
  type: CommentResourceType
  id: number | string
  title: string
  subtitle?: string
}

interface CommentDrawerProps {
  target: CommentTarget | null
  user: UserProfile | null
  onClose: () => void
  onRequireLogin: () => void
  onOpenUserProfile?: (uid: number) => void
}

function formatCommentTime(ts: number, timeStr?: string): string {
  if (timeStr) return timeStr
  if (!ts) return ''
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function CommentDrawer({
  target,
  user,
  onClose,
  onRequireLogin,
  onOpenUserProfile,
}: CommentDrawerProps) {
  const open = Boolean(target)
  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(false)
  const [tab, setTab] = useState<'hot' | 'latest'>('hot')
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [total, setTotal] = useState(0)
  const [more, setMore] = useState(false)
  const [hotComments, setHotComments] = useState<MusicComment[]>([])
  const [latestComments, setLatestComments] = useState<MusicComment[]>([])
  const [draft, setDraft] = useState('')
  const [replyTarget, setReplyTarget] = useState<MusicComment | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [floorMap, setFloorMap] = useState<
    Record<number, { open: boolean; loading: boolean; items: MusicComment[]; total: number }>
  >({})

  const handleToggleFloor = async (comment: MusicComment) => {
    if (!target) return
    const existing = floorMap[comment.commentId]
    if (existing?.open) {
      setFloorMap((prev) => ({
        ...prev,
        [comment.commentId]: { ...existing, open: false },
      }))
      return
    }
    if (existing && existing.items.length > 0) {
      setFloorMap((prev) => ({
        ...prev,
        [comment.commentId]: { ...existing, open: true },
      }))
      return
    }
    setFloorMap((prev) => ({
      ...prev,
      [comment.commentId]: { open: true, loading: true, items: [], total: 0 },
    }))
    try {
      const res = await getFloorComments(target.type, target.id, comment.commentId, 20)
      setFloorMap((prev) => ({
        ...prev,
        [comment.commentId]: {
          open: true,
          loading: false,
          items: res.comments,
          total: res.totalCount,
        },
      }))
    } catch {
      setFloorMap((prev) => ({
        ...prev,
        [comment.commentId]: { open: true, loading: false, items: [], total: 0 },
      }))
    }
  }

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
    if (!target) return
    let cancelled = false
    void Promise.resolve().then(async () => {
      if (cancelled) return
      setLoading(true)
      setReplyTarget(null)
      setDraft('')
      try {
        const data = await getResourceComments(target.type, target.id, 25, 0, 0)
        if (cancelled) return
        setTotal(data.total)
        setMore(data.more)
        setHotComments(data.hotComments)
        setLatestComments(data.comments)
        setTab(data.hotComments.length > 0 ? 'hot' : 'latest')
      } catch (err) {
        if (!cancelled) {
          showToastMessage(err instanceof Error ? err.message : '加载评论失败')
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    })
    return () => {
      cancelled = true
    }
  }, [target])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!mounted || !target) return null

  const activeList = tab === 'hot' ? hotComments : latestComments

  const handleLoadMore = async () => {
    if (loadingMore || !more) return
    setLoadingMore(true)
    try {
      const lastTime = latestComments[latestComments.length - 1]?.time ?? 0
      const data = await getResourceComments(
        target.type,
        target.id,
        25,
        latestComments.length,
        lastTime,
      )
      setMore(data.more)
      setLatestComments((prev) => {
        const seen = new Set(prev.map((c) => c.commentId))
        const added = data.comments.filter((c) => !seen.has(c.commentId))
        return [...prev, ...added]
      })
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : '加载更多评论失败')
    } finally {
      setLoadingMore(false)
    }
  }

  const updateCommentInLists = (
    commentId: number,
    updater: (c: MusicComment) => MusicComment,
  ) => {
    setHotComments((prev) => prev.map((c) => (c.commentId === commentId ? updater(c) : c)))
    setLatestComments((prev) => prev.map((c) => (c.commentId === commentId ? updater(c) : c)))
  }

  const handleToggleLike = async (comment: MusicComment) => {
    if (!user) {
      onRequireLogin()
      return
    }
    const nextLiked = !comment.liked
    updateCommentInLists(comment.commentId, (c) => ({
      ...c,
      liked: nextLiked,
      likedCount: Math.max(0, c.likedCount + (nextLiked ? 1 : -1)),
    }))
    try {
      const ok = await toggleLikeComment(target.type, target.id, comment.commentId, nextLiked)
      if (!ok) {
        updateCommentInLists(comment.commentId, () => comment)
      }
    } catch (err) {
      updateCommentInLists(comment.commentId, () => comment)
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        onRequireLogin()
      } else {
        showToastMessage('点赞操作失败')
      }
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const content = draft.trim()
    if (!content || submitting) return
    if (!user) {
      onRequireLogin()
      return
    }
    setSubmitting(true)
    try {
      const created = await postComment(target.type, target.id, content, replyTarget?.commentId)
      const fallbackItem: MusicComment = created ?? {
        commentId: Date.now(),
        content,
        time: Date.now(),
        timeStr: '刚刚',
        likedCount: 0,
        liked: false,
        user: {
          userId: user.userId,
          nickname: user.nickname,
          avatarUrl: user.avatarUrl,
        },
        beReplied: replyTarget
          ? [
              {
                beRepliedCommentId: replyTarget.commentId,
                content: replyTarget.content,
                user: replyTarget.user,
              },
            ]
          : undefined,
      }
      setLatestComments((prev) => [fallbackItem, ...prev])
      setTotal((t) => t + 1)
      setDraft('')
      setReplyTarget(null)
      setTab('latest')
      showToastMessage('评论发送成功')
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        onRequireLogin()
      } else {
        showToastMessage(err instanceof Error ? err.message : '发送评论失败')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (comment: MusicComment) => {
    if (!user) {
      onRequireLogin()
      return
    }
    try {
      const ok = await deleteComment(target.type, target.id, comment.commentId)
      if (!ok) {
        showToastMessage('删除评论失败')
        return
      }
      setHotComments((prev) => prev.filter((c) => c.commentId !== comment.commentId))
      setLatestComments((prev) => prev.filter((c) => c.commentId !== comment.commentId))
      setTotal((t) => Math.max(0, t - 1))
      showToastMessage('已删除评论')
    } catch {
      showToastMessage('删除评论失败')
    }
  }

  const typeLabel =
    target.type === 'playlist'
      ? '歌单评论'
      : target.type === 'album'
        ? '专辑评论'
        : target.type === 'mv'
          ? 'MV 评论'
          : target.type === 'event'
            ? '动态评论'
            : '歌曲评论'

  return (
    <div
      className={`fixed inset-0 top-[var(--am-player-height)] z-40 flex justify-end transition-opacity duration-250 ease-out ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
    >
      <div onClick={onClose} className="absolute inset-0 bg-black/35" />

      <aside
        className={`relative z-10 w-[400px] max-w-[92vw] h-full bg-[var(--am-bg-drawer)] border-l border-[var(--am-border)] shadow-[var(--am-shadow-popover)] flex flex-col transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          visible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="px-4 py-3.5 border-b border-[var(--am-border-subtle)] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-[14px] font-semibold text-[var(--am-text-primary)] truncate">
                {typeLabel}
              </h2>
              <span className="text-[11px] text-[var(--am-text-muted)] tabular-nums shrink-0">
                {total}
              </span>
            </div>
            <p className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5">
              {target.title}
              {target.subtitle ? ` · ${target.subtitle}` : ''}
            </p>
          </div>
          <button
            onClick={onClose}
            title="关闭 (Esc)"
            className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="px-4 py-3 border-b border-[var(--am-border-subtle)] space-y-2 shrink-0"
        >
          {replyTarget && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-md bg-[var(--am-bg-surface)] text-[11px] text-[var(--am-text-secondary)]">
              <span className="truncate">回复 @{replyTarget.user.nickname}</span>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                className="text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] cursor-pointer shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                user
                  ? replyTarget
                    ? `回复 @${replyTarget.user.nickname}...`
                    : '写下你的乐评...'
                  : '登录后发表评论'
              }
              onFocus={() => {
                if (!user) onRequireLogin()
              }}
              className="flex-1 min-w-0 h-8 px-3 rounded-lg bg-[var(--am-bg-main)] border border-[var(--am-border)] text-xs text-[var(--am-text-primary)] placeholder:text-[var(--am-text-faint)] focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
            />
            <button
              type="submit"
              disabled={!draft.trim() || submitting}
              className="h-8 px-3 rounded-lg bg-[var(--am-accent)] hover:brightness-110 disabled:opacity-45 text-xs font-medium text-[var(--am-accent-fg)] inline-flex items-center gap-1 am-press cursor-pointer shrink-0"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>发送</span>
            </button>
          </div>
        </form>

        <div className="px-4 py-2 border-b border-[var(--am-border-subtle)] flex items-center shrink-0">
          <SegmentedTabs<'hot' | 'latest'>
            items={[
              { value: 'hot', label: `热门评论 (${hotComments.length})` },
              { value: 'latest', label: '最新评论' },
            ]}
            value={tab}
            onChange={setTab}
            size="sm"
            ariaLabel="评论排序"
          />
        </div>

        <div className="flex-1 overflow-y-auto no-scrollbar px-4 pt-3.5 pb-6 space-y-3 am-fade-y-tight">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[var(--am-text-muted)]">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--am-accent)]" />
              <span>加载评论中...</span>
            </div>
          ) : activeList.length === 0 ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[var(--am-text-faint)]">
              <MessageSquare className="w-8 h-8 opacity-50" />
              <span>{tab === 'hot' ? '暂无热门评论，切换最新评论看看吧' : '暂无评论，来抢个沙发吧'}</span>
            </div>
          ) : (
            <>
              {activeList.map((c) => {
                const quote = c.beReplied?.find((r) => r.content)
                const isMine = Boolean(user && c.user?.userId === user.userId)
                return (
                  <div
                    key={c.commentId}
                    className="pb-3 border-b border-[var(--am-border-subtle)] last:border-b-0 flex gap-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (c.user?.userId) onOpenUserProfile?.(c.user.userId)
                      }}
                      className="shrink-0 self-start cursor-pointer"
                    >
                      <SmoothImage
                        src={normalizeImgUrl(c.user?.avatarUrl, '80y80')}
                        alt={c.user?.nickname ?? ''}
                        thumbSize={80}
                        wrapperClassName="w-8 h-8 rounded-full ring-1 ring-[var(--am-border)]"
                        className="w-full h-full object-cover"
                      />
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (c.user?.userId) onOpenUserProfile?.(c.user.userId)
                          }}
                          className="text-[12px] font-medium text-[var(--am-text-primary)] hover:text-[var(--am-accent)] truncate cursor-pointer text-left"
                        >
                          {c.user?.nickname ?? '云音乐用户'}
                        </button>
                        <span className="text-[10.5px] text-[var(--am-text-faint)] shrink-0">
                          {formatCommentTime(c.time, c.timeStr)}
                          {c.ipLocation?.location ? ` · ${c.ipLocation.location}` : ''}
                        </span>
                      </div>

                      <p className="text-[12.5px] text-[var(--am-text-secondary)] leading-relaxed mt-1 whitespace-pre-wrap break-words select-text">
                        {c.content}
                      </p>

                      {quote && (
                        <div className="mt-1.5 px-2.5 py-1.5 rounded-md bg-[var(--am-bg-surface)] border-l-2 border-[var(--am-accent)] text-[11.5px] text-[var(--am-text-muted)] break-words">
                          <span className="font-medium text-[var(--am-text-secondary)]">
                            @{quote.user?.nickname ?? '用户'}：
                          </span>
                          {quote.content}
                        </div>
                      )}

                      <div className="mt-1.5 flex items-center gap-3 text-[11px] text-[var(--am-text-faint)]">
                        <button
                          onClick={() => void handleToggleLike(c)}
                          className={`inline-flex items-center gap-1 cursor-pointer transition ${
                            c.liked
                              ? 'text-[var(--am-accent)] font-medium'
                              : 'hover:text-[var(--am-text-primary)]'
                          }`}
                        >
                          <ThumbsUp className={`w-3 h-3 ${c.liked ? 'fill-current' : ''}`} />
                          <span className="tabular-nums">{c.likedCount > 0 ? c.likedCount : '赞'}</span>
                        </button>
                        <button
                          onClick={() => setReplyTarget(c)}
                          className="inline-flex items-center gap-1 hover:text-[var(--am-text-primary)] cursor-pointer transition"
                        >
                          <Reply className="w-3 h-3" />
                          <span>回复</span>
                        </button>
                        <button
                          onClick={() => void handleToggleFloor(c)}
                          className="inline-flex items-center gap-0.5 hover:text-[var(--am-text-primary)] cursor-pointer transition"
                        >
                          <ChevronDown
                            className={`w-3 h-3 transition-transform ${
                              floorMap[c.commentId]?.open ? 'rotate-180' : ''
                            }`}
                          />
                          <span>{floorMap[c.commentId]?.open ? '收起楼层' : '查看楼层'}</span>
                        </button>
                        {isMine && (
                          <button
                            onClick={() => void handleDelete(c)}
                            className="inline-flex items-center gap-1 hover:text-rose-500 cursor-pointer transition ml-auto"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>删除</span>
                          </button>
                        )}
                      </div>

                      {floorMap[c.commentId]?.open && (
                        <div className="mt-2 pl-2.5 border-l-2 border-[var(--am-border)] space-y-2">
                          {floorMap[c.commentId].loading ? (
                            <div className="text-[11px] text-[var(--am-text-faint)] py-1">
                              加载回复中...
                            </div>
                          ) : floorMap[c.commentId].items.length === 0 ? (
                            <div className="text-[11px] text-[var(--am-text-faint)] py-1">
                              暂无更多楼层回复
                            </div>
                          ) : (
                            floorMap[c.commentId].items.map((fc) => (
                              <div key={fc.commentId} className="text-[11.5px] space-y-0.5">
                                <div className="flex items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (fc.user?.userId) onOpenUserProfile?.(fc.user.userId)
                                    }}
                                    className="font-medium text-[var(--am-text-primary)] hover:text-[var(--am-accent)] cursor-pointer truncate"
                                  >
                                    {fc.user?.nickname ?? '用户'}
                                  </button>
                                  <span className="text-[10px] text-[var(--am-text-faint)] shrink-0">
                                    {formatCommentTime(fc.time, fc.timeStr)}
                                  </span>
                                </div>
                                <p className="text-[var(--am-text-secondary)] leading-relaxed break-words">
                                  {fc.content}
                                </p>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}

              {tab === 'latest' && more && (
                <div className="pt-1 pb-3 flex justify-center">
                  <button
                    onClick={() => void handleLoadMore()}
                    disabled={loadingMore}
                    className="h-7 px-4 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs text-[var(--am-text-secondary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {loadingMore && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>{loadingMore ? '加载中...' : '加载更多评论'}</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  )
}
