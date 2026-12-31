import { useCallback, useEffect, useState } from 'react'
import { ChevronRight, Crown, ExternalLink, Loader2, X } from '../icons'
import {
  claimVipGrowthPoints,
  formatVipBadgeLabel,
  formatVipExpiry,
  getAccountQualityRights,
  getVipDetail,
  QUALITY_OPTIONS,
  type AccountQualityRights,
  type UserProfile,
  type UserVipInfo,
} from '../api/netease'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { showToastMessage } from '../store/toastStore'
import { openExternalUrl } from '../tauriBridge'
import { AnimatedNumber } from './AnimatedNumber'
import { SegmentedTabs } from './SegmentedTabs'
import { SmoothHeight } from './SmoothHeight'

type VipTab = 'svip' | 'vip'

interface VipModalProps {
  open: boolean
  user: UserProfile | null
  onClose: () => void
}

function VipModalBody({ user }: { user: UserProfile }) {
  const [info, setInfo] = useState<UserVipInfo | null>(null)
  const [qualityRights, setQualityRights] = useState<AccountQualityRights | null>(null)
  const [fetchedAt, setFetchedAt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [activeTab, setActiveTab] = useState<VipTab>('svip')
  const [claimingId, setClaimingId] = useState<string | null>(null)

  const load = useCallback((silent = false) => {
    if (!silent) {
      setLoading(true)
      setError('')
    }
    return getVipDetail()
      .then((res) => {
        setInfo(res)
        setFetchedAt(Date.now())
        setError('')
        if (!silent && !res.isSvip && res.tier === 'vip') {
          setActiveTab('vip')
        }
      })
      .catch((err) => {
        if (silent) return
        setError(err instanceof Error ? err.message : '获取会员信息失败')
      })
      .finally(() => {
        if (!silent) setLoading(false)
      })
  }, [])

  useEffect(() => {
    let active = true
    void Promise.all([
      getVipDetail(),
      getAccountQualityRights().catch(() => null),
    ])
      .then(([res, rights]) => {
        if (!active) return
        setInfo(res)
        setQualityRights(rights)
        setFetchedAt(Date.now())
        if (!res.isSvip && res.tier === 'vip') setActiveTab('vip')
      })
      .catch((err) => {
        if (!active) return
        setError(err instanceof Error ? err.message : '获取会员信息失败')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const handleClaim = async (ids: string[], key: string) => {
    if (claimingId || ids.length === 0) return
    setClaimingId(key)
    try {
      const ok = await claimVipGrowthPoints(ids)
      showToastMessage(ok ? '已领取成长值' : '暂无可领取成长值')
      if (ok) await load(true)
    } catch (err) {
      showToastMessage(
        err instanceof Error && err.message === 'NEED_LOGIN'
          ? '登录已过期，请重新登录'
          : '领取成长值失败',
      )
    } finally {
      setClaimingId(null)
    }
  }

  if (loading) {
    return (
      <div className="py-14 flex items-center justify-center gap-2 text-xs text-[var(--am-text-muted)]">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>正在加载会员信息…</span>
      </div>
    )
  }

  if (error || !info) {
    return (
      <div className="py-10 text-center space-y-3">
        <p className="text-xs text-[var(--am-text-muted)]">{error || '暂无会员信息'}</p>
        <button
          type="button"
          onClick={() => void load(false)}
          className="h-8 px-4 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-xs font-medium text-[var(--am-text-primary)] cursor-pointer"
        >
          重新加载
        </button>
      </div>
    )
  }

  const showingSvip = activeTab === 'svip'
  const tabExpireTime = showingSvip ? info.svipExpireTime : info.vipExpireTime ?? info.packageExpireTime
  const tabActive = Boolean(tabExpireTime && tabExpireTime > fetchedAt)
  const tabBadge = tabActive
    ? formatVipBadgeLabel(showingSvip ? 'svip' : 'vip', info.redVipLevel)
    : showingSvip
      ? '未开通 SVIP'
      : '未开通 VIP'
  const expiryText = tabExpireTime && tabExpireTime > fetchedAt
    ? `有效期至 ${formatVipExpiry(tabExpireTime).replace(/到期$/, '')}`
    : tabExpireTime
      ? `已于 ${formatVipExpiry(tabExpireTime).replace(/到期$/, '')} 过期`
      : '暂未开通'

  const growthPct =
    typeof info.growthPoint === 'number' &&
    typeof info.nextGrowthPoint === 'number' &&
    info.nextGrowthPoint > 0
      ? Math.min(100, Math.round((info.growthPoint / info.nextGrowthPoint) * 100))
      : null

  const metrics: Array<{ label: string; value: number | undefined; prefix?: string }> = [
    { label: '会员等级', value: info.redVipLevel, prefix: 'V' },
    { label: '成长值', value: info.growthPoint },
    { label: '会员资产', value: info.assetCount },
    { label: '连续天数', value: info.continuousDays },
  ]

  const tasks = info.unclaimedTasks ?? []
  const perks = info.perks ?? []

  return (
    <div className="mt-4 space-y-4 text-left">
      <div className="flex items-center justify-between gap-3">
        <SegmentedTabs<VipTab>
          items={[
            { value: 'svip', label: '黑胶 SVIP' },
            { value: 'vip', label: '黑胶 VIP' },
          ]}
          value={activeTab}
          onChange={setActiveTab}
          size="sm"
          ariaLabel="会员类型"
        />
        <button
          type="button"
          onClick={() => openExternalUrl('https://music.163.com/member')}
          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--am-accent)] hover:underline cursor-pointer"
        >
          <span>官方会员中心</span>
          <ExternalLink className="w-3 h-3" />
        </button>
      </div>

      <div className="rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] overflow-hidden">
        <div className="px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[15px] font-semibold text-[var(--am-text-primary)] truncate">
                {user.nickname}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 border ${
                  tabActive
                    ? 'bg-[rgba(var(--am-accent-rgb),0.12)] border-[rgba(var(--am-accent-rgb),0.28)] text-[var(--am-accent)]'
                    : 'bg-[var(--am-bg-main)] border-[var(--am-border-subtle)] text-[var(--am-text-faint)]'
                }`}
              >
                {tabBadge}
              </span>
            </div>
            <p className="text-[12px] text-[var(--am-text-muted)] mt-1 tabular-nums">{expiryText}</p>
          </div>
          <button
            type="button"
            onClick={() => openExternalUrl('https://music.163.com/member')}
            className="h-7 px-3 rounded-full bg-[var(--am-accent)] hover:brightness-110 text-[11.5px] font-medium text-[var(--am-accent-fg)] am-press cursor-pointer shrink-0 transition"
          >
            {tabActive ? '续费' : '开通'}
          </button>
        </div>

        <div className="grid grid-cols-4 divide-x divide-[var(--am-border-subtle)] border-t border-[var(--am-border-subtle)]">
          {metrics.map((m) => (
            <div key={m.label} className="px-3 py-3 text-center">
              <div className="text-[15px] font-semibold tabular-nums text-[var(--am-text-primary)] leading-tight">
                {typeof m.value === 'number' ? (
                  <AnimatedNumber value={m.value} prefix={m.prefix} duration={480} />
                ) : (
                  <span className="text-[var(--am-text-faint)]">—</span>
                )}
              </div>
              <div className="text-[11px] text-[var(--am-text-muted)] mt-1">{m.label}</div>
            </div>
          ))}
        </div>

        {growthPct !== null && (
          <div className="px-4 py-2.5 border-t border-[var(--am-border-subtle)] space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[var(--am-text-muted)] tabular-nums">
              <span>成长进度</span>
              <span>
                {info.growthPoint?.toLocaleString('zh-CN')} / {info.nextGrowthPoint?.toLocaleString('zh-CN')}
              </span>
            </div>
            <progress
              className="am-roam-progress w-full h-[3px] block"
              max={100}
              value={growthPct}
              aria-label="会员成长值进度"
            />
          </div>
        )}
        {qualityRights && qualityRights.allowedLevels.length > 0 && (
          <div className="px-4 py-2 border-t border-[var(--am-border-subtle)] flex items-center justify-between gap-2 text-[11px] text-[var(--am-text-muted)]">
            <span>已解锁高阶音质</span>
            <span className="text-[var(--am-text-primary)] truncate">
              {qualityRights.allowedLevels
                .map((lvl) => QUALITY_OPTIONS.find((q) => q.value === lvl)?.shortLabel ?? lvl)
                .join(' · ')}
            </span>
          </div>
        )}
      </div>

      {tasks.length > 0 && (
        <div className="rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--am-border-subtle)] flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-[var(--am-text-primary)]">
              待领取成长值 ({tasks.length})
            </span>
            {tasks.length > 1 && (
              <button
                type="button"
                disabled={claimingId !== null}
                onClick={() => void handleClaim(tasks.map((t) => t.id), 'all')}
                className="text-[11.5px] font-medium text-[var(--am-accent)] hover:underline cursor-pointer disabled:opacity-45"
              >
                {claimingId === 'all' ? '领取中…' : '全部领取'}
              </button>
            )}
          </div>
          <div className="divide-y divide-[var(--am-border-subtle)]">
            {tasks.slice(0, 6).map((task) => (
              <div key={task.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium text-[var(--am-text-primary)] truncate">
                    {task.title}
                  </div>
                  {(task.subtitle || task.points) && (
                    <div className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5 tabular-nums">
                      {[task.subtitle, task.points ? `+${task.points} 成长值` : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  disabled={claimingId !== null}
                  onClick={() => void handleClaim([task.id], task.id)}
                  className="h-6 px-2.5 rounded-full bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[11px] font-medium text-[var(--am-text-primary)] cursor-pointer shrink-0 disabled:opacity-45"
                >
                  {claimingId === task.id ? '领取中' : '领取'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--am-border-subtle)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--am-text-primary)]">
            <Crown className="w-3.5 h-3.5 text-[var(--am-accent)]" />
            <span>会员权益</span>
          </div>
          {info.unclaimedPerkCount ? (
            <span className="text-[11px] text-[var(--am-accent)] tabular-nums">
              {info.unclaimedPerkCount} 项待领取
            </span>
          ) : null}
        </div>
        {perks.length > 0 ? (
          <div className="divide-y divide-[var(--am-border-subtle)] max-h-[220px] overflow-y-auto">
            {perks.slice(0, 12).map((perk, idx) => (
              <button
                key={`${perk.title}-${idx}`}
                type="button"
                onClick={() => openExternalUrl(perk.url || 'https://music.163.com/member')}
                className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--am-bg-surface)] transition cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium text-[var(--am-text-primary)] truncate">
                    {perk.title}
                  </div>
                  {perk.subtitle && (
                    <div className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5">
                      {perk.subtitle}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0 text-[11px] text-[var(--am-text-muted)]">
                  {perk.status && <span>{perk.status}</span>}
                  <ChevronRight className="w-3.5 h-3.5 text-[var(--am-text-faint)]" />
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="px-4 py-5 flex items-center justify-between gap-3 text-[12px] text-[var(--am-text-muted)]">
            <span>前往网易云音乐查看完整权益、专属福利与等级礼包</span>
            <button
              type="button"
              onClick={() => openExternalUrl('https://music.163.com/member')}
              className="text-[var(--am-accent)] font-medium hover:underline cursor-pointer shrink-0"
            >
              前往查看
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export function VipModal({ open, user, onClose }: VipModalProps) {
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
        className={`w-full max-w-lg rounded-2xl bg-[var(--am-bg-modal)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] p-6 relative ${
          closing ? 'am-modal-card-exit' : 'am-modal-card'
        }`}
      >
        <button
          type="button"
          aria-label="关闭会员中心"
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-full hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] am-press cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
        <h2 className="text-lg font-bold text-[var(--am-text-primary)]">会员中心</h2>
        <p className="text-xs text-[var(--am-text-muted)] mt-1">
          黑胶 SVIP / VIP 等级、成长值与权益概览
        </p>
        <SmoothHeight duration={260} className="-mx-1" innerClassName="px-1">
          <VipModalBody key={activeUser.userId} user={activeUser} />
        </SmoothHeight>
      </div>
    </div>
  )
}
