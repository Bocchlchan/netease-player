import { useEffect, useState } from 'react'
import { Check, Copy, Link2, Send, Share2, X } from 'lucide-react'
import { normalizeImgUrl, shareResourceToDynamic, type UserProfile } from '../api/netease'
import { copyTextWithToast } from '../store/contextMenuStore'
import { showToastMessage } from '../store/toastStore'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { SmoothImage } from './SmoothImage'

export interface ShareTarget {
  type: 'song' | 'album' | 'playlist' | 'artist' | 'djradio' | 'mv'
  id: number
  title: string
  subtitle?: string
  cover?: string
  url: string
}

const TYPE_LABEL: Record<ShareTarget['type'], string> = {
  song: '单曲',
  album: '专辑',
  playlist: '歌单',
  artist: '歌手',
  djradio: '播客电台',
  mv: 'MV',
}

export function ShareModal({
  target,
  user,
  onClose,
  onRequireLogin,
}: {
  target: ShareTarget | null
  user: UserProfile | null
  onClose: () => void
  onRequireLogin: () => void
}) {
  const [msg, setMsg] = useState('')
  const [copied, setCopied] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [cachedTarget, setCachedTarget] = useState(target)
  if (target && target !== cachedTarget) setCachedTarget(target)
  const { rendered, closing } = useAnimatedPresence(Boolean(target), 170)
  const activeTarget = target ?? cachedTarget

  useEffect(() => {
    if (!target) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [target, onClose])

  if (!rendered || !activeTarget) return null

  const canForwardDynamic = activeTarget.type !== 'artist'

  const handleClose = () => {
    setMsg('')
    setCopied(false)
    onClose()
  }

  const handleCopy = async () => {
    await copyTextWithToast(activeTarget.url, `${TYPE_LABEL[activeTarget.type]}链接`)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  const handleShareDynamic = async (e: React.FormEvent) => {
    e.preventDefault()
    if (activeTarget.type === 'artist' || submitting) return
    if (!user) {
      onRequireLogin()
      return
    }
    setSubmitting(true)
    try {
      await shareResourceToDynamic(activeTarget.id, activeTarget.type, msg.trim())
      showToastMessage(`已分享${TYPE_LABEL[activeTarget.type]}《${activeTarget.title}》到网易云动态`)
      handleClose()
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToastMessage('登录已过期，请重新登录')
        onRequireLogin()
      } else {
        showToastMessage(err instanceof Error ? err.message : '转发动态失败')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      onClick={handleClose}
      className={`fixed inset-0 z-[80] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 ${
        closing ? 'am-modal-backdrop-exit' : 'am-modal-backdrop'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[440px] rounded-2xl bg-[var(--am-bg-modal)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] overflow-hidden ${
          closing ? 'am-modal-card-exit' : 'am-modal-card'
        }`}
      >
        <div className="px-5 py-3.5 border-b border-[var(--am-border-subtle)] flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--am-text-primary)]">
            <Share2 className="w-4 h-4 text-[var(--am-accent)]" />
            <span>分享{TYPE_LABEL[activeTarget.type]}</span>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center gap-3 p-3 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)]">
            {activeTarget.cover ? (
              <SmoothImage
                src={normalizeImgUrl(activeTarget.cover, '120y120')}
                alt={activeTarget.title}
                wrapperClassName="w-12 h-12 rounded-lg shrink-0 ring-1 ring-[var(--am-border)]"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-12 h-12 rounded-lg bg-[var(--am-bg-main)] flex items-center justify-center text-[var(--am-text-muted)] shrink-0">
                <Share2 className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-[var(--am-text-primary)] truncate">
                {activeTarget.title}
              </div>
              <div className="text-xs text-[var(--am-text-muted)] truncate mt-0.5">
                {activeTarget.subtitle || TYPE_LABEL[activeTarget.type]}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-[var(--am-text-muted)] flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5" />
              <span>官方网页链接</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={activeTarget.url}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 h-9 bg-[var(--am-bg-main)] border border-[var(--am-border)] rounded-lg px-3 text-xs font-mono text-[var(--am-text-secondary)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="h-9 px-3.5 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-semibold text-[var(--am-text-primary)] inline-flex items-center gap-1.5 am-press cursor-pointer shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? '已复制' : '复制链接'}</span>
              </button>
            </div>
          </div>

          {canForwardDynamic && (
            <form onSubmit={(e) => void handleShareDynamic(e)} className="space-y-2.5 pt-1 border-t border-[var(--am-border-subtle)]">
              <div className="text-xs font-medium text-[var(--am-text-muted)]">转发到网易云动态</div>
              <textarea
                value={msg}
                onChange={(e) => setMsg(e.target.value)}
                rows={3}
                maxLength={140}
                placeholder="说点什么吧（可选，最多 140 字）..."
                className="w-full rounded-xl bg-[var(--am-bg-main)] border border-[var(--am-border)] px-3 py-2 text-xs text-[var(--am-text-primary)] placeholder:text-[var(--am-text-faint)] resize-none focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
              />
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[var(--am-text-faint)] tabular-nums">
                  {msg.length}/140
                </span>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-8 px-4 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] inline-flex items-center gap-1.5 am-press cursor-pointer disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{submitting ? '发布中...' : '发布动态'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
