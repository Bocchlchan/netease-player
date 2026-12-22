import { useCallback, useEffect, useState } from 'react'
import { Award, CalendarDays, Headphones, Loader2, X } from 'lucide-react'
import { getUserLevel, type UserLevelInfo, type UserProfile } from '../api/netease'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { AnimatedNumber } from './AnimatedNumber'
import { SmoothHeight } from './SmoothHeight'

interface LevelModalProps {
  open: boolean
  user: UserProfile | null
  fallbackLevel?: number
  onClose: () => void
}

function LevelModalBody({
  fallbackLevel,
}: {
  fallbackLevel?: number
}) {
  const [info, setInfo] = useState<UserLevelInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    setLoading(true)
    setError('')
    void getUserLevel()
      .then((res) => {
        setInfo(res)
      })
      .catch((err) => {
        setError(
          err instanceof Error && err.message === 'NEED_LOGIN'
            ? '登录已过期，请重新登录'
            : err instanceof Error
              ? err.message
              : '获取等级信息失败',
        )
      })
      .finally(() => {
        setLoading(false)
      })
  }, [])

  useEffect(() => {
    let active = true
    void getUserLevel()
      .then((res) => {
        if (!active) return
        setInfo(res)
      })
      .catch((err) => {
        if (!active) return
        setError(
          err instanceof Error && err.message === 'NEED_LOGIN'
            ? '登录已过期，请重新登录'
            : err instanceof Error
              ? err.message
              : '获取等级信息失败',
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  if (loading) {
    return (
      <div className="py-10 flex items-center justify-center gap-2 text-xs text-[var(--am-text-muted)]">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>正在加载等级详情…</span>
      </div>
    )
  }

  if (error || !info) {
    return (
      <div className="py-8 text-center space-y-3">
        <p className="text-xs text-[var(--am-text-muted)]">{error || '暂无等级信息'}</p>
        <button
          type="button"
          onClick={load}
          className="h-8 px-4 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-xs font-medium text-[var(--am-text-primary)] cursor-pointer"
        >
          重新加载
        </button>
      </div>
    )
  }

  const level = info.level ?? fallbackLevel ?? 0
  const percent = info.full ? 100 : Math.round(info.progress * 100)
  const playRemain = Math.max(0, info.nextPlayCount - info.nowPlayCount)
  const loginRemain = Math.max(0, info.nextLoginCount - info.nowLoginCount)
  const playPct = info.nextPlayCount > 0 ? Math.min(100, (info.nowPlayCount / info.nextPlayCount) * 100) : 100
  const loginPct = info.nextLoginCount > 0 ? Math.min(100, (info.nowLoginCount / info.nextLoginCount) * 100) : 100
  const privileges = (info.info ?? '')
    .split('$')
    .map((s) => s.trim())
    .filter(Boolean)

  return (
    <div className="mt-4 space-y-4 text-left">
      <div className="rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] p-4 space-y-3">
        <div className="flex items-end justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-[rgba(var(--am-accent-rgb),0.16)] text-[var(--am-accent)] text-base font-bold tabular-nums leading-none">
              <AnimatedNumber value={level} prefix="Lv." duration={420} />
            </span>
            <span className="text-xs text-[var(--am-text-muted)]">
              {info.full ? '已达到最高等级' : `距离 Lv.${level + 1}`}
            </span>
          </div>
          <span className="text-xs font-semibold text-[var(--am-text-primary)] tabular-nums">
            <AnimatedNumber value={percent} suffix="%" duration={560} />
          </span>
        </div>
        <div className="h-2 rounded-full bg-[var(--am-bg-main)] overflow-hidden">
          <div
            className="h-full rounded-full bg-[var(--am-accent)] transition-all duration-500"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      {!info.full && (
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--am-text-secondary)]">
              <Headphones className="w-3.5 h-3.5 text-[var(--am-accent)] shrink-0" />
              <span>听歌数量</span>
            </div>
            <div className="text-sm font-bold text-[var(--am-text-primary)] tabular-nums">
              <AnimatedNumber value={info.nowPlayCount} duration={620} />
              <span className="text-xs font-normal text-[var(--am-text-faint)]">
                {' '}
                / {info.nextPlayCount}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-[var(--am-bg-main)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--am-accent)] transition-all duration-500"
                style={{ width: `${playPct}%` }}
              />
            </div>
            <div className="text-[11px] text-[var(--am-text-muted)] tabular-nums">
              {playRemain > 0 ? (
                <>
                  还需听歌 <AnimatedNumber value={playRemain} duration={560} /> 首
                </>
              ) : (
                '已达标'
              )}
            </div>
          </div>

          <div className="rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--am-text-secondary)]">
              <CalendarDays className="w-3.5 h-3.5 text-[var(--am-accent)] shrink-0" />
              <span>登录天数</span>
            </div>
            <div className="text-sm font-bold text-[var(--am-text-primary)] tabular-nums">
              <AnimatedNumber value={info.nowLoginCount} duration={620} />
              <span className="text-xs font-normal text-[var(--am-text-faint)]">
                {' '}
                / {info.nextLoginCount}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-[var(--am-bg-main)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--am-accent)] transition-all duration-500"
                style={{ width: `${loginPct}%` }}
              />
            </div>
            <div className="text-[11px] text-[var(--am-text-muted)] tabular-nums">
              {loginRemain > 0 ? (
                <>
                  还需登录 <AnimatedNumber value={loginRemain} duration={560} /> 天
                </>
              ) : (
                '已达标'
              )}
            </div>
          </div>
        </div>
      )}

      {privileges.length > 0 && (
        <div className="rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--am-text-primary)]">
            <Award className="w-3.5 h-3.5 text-[var(--am-accent)] shrink-0" />
            <span>当前等级特权</span>
          </div>
          <ul className="space-y-1 text-xs text-[var(--am-text-secondary)] leading-relaxed">
            {privileges.map((line) => (
              <li key={line} className="flex items-start gap-2">
                <span className="mt-1.5 w-1 h-1 rounded-full bg-[var(--am-accent)] shrink-0" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

export function LevelModal({ open, user, fallbackLevel, onClose }: LevelModalProps) {
  const [cachedUser, setCachedUser] = useState(user)
  if (user && user !== cachedUser) setCachedUser(user)
  const { rendered, closing } = useAnimatedPresence(Boolean(open && user), 170)
  const activeUser = user ?? cachedUser
  if (!rendered || !activeUser) return null
  return (
    <div
      onClick={onClose}
      className={`fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 ${
        closing ? 'am-modal-backdrop-exit' : 'am-modal-backdrop'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-2xl bg-[var(--am-bg-modal)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] p-6 relative ${
          closing ? 'am-modal-card-exit' : 'am-modal-card'
        }`}
      >
        <button
          type="button"
          aria-label="关闭等级详情"
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-full hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] am-press cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
        <h2 className="text-lg font-bold text-[var(--am-text-primary)]">我的等级</h2>
        <p className="text-xs text-[var(--am-text-muted)] mt-1">
          {activeUser.nickname} 的累计听歌与登录升级进度
        </p>
        <SmoothHeight duration={260} className="-mx-1" innerClassName="px-1">
          <LevelModalBody key={activeUser.userId} fallbackLevel={fallbackLevel} />
        </SmoothHeight>
      </div>
    </div>
  )
}
