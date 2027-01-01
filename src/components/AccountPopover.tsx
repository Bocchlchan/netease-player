import { useEffect, useState } from 'react'
import {
  ArrowLeftRight,
  Bell,
  CalendarCheck,
  Check,
  ChevronRight,
  Crown,
  Loader2,
  LogOut,
  Plus,
  Trash2,
  User as UserIcon,
  UserCog,
} from '../icons'
import {
  formatVipExpiry,
  getCheckinOverview,
  getUserDetail,
  getVipInfo,
  isSignedInToday,
  isVinylSignedInToday,
  listSavedAccounts,
  normalizeImgUrl,
  removeSavedAccount,
  type CheckinOverview,
  type SavedAccountSummary,
  type UserDetailInfo,
  type UserProfile,
  type UserVipInfo,
} from '../api/netease'
import { AnimatedNumber } from './AnimatedNumber'
import { SmoothHeight } from './SmoothHeight'
import { SmoothImage } from './SmoothImage'

export type ProfileSubTab = 'overview' | 'podcasts' | 'notes' | 'follows' | 'fans'

interface AccountPopoverProps {
  user: UserProfile
  userDetail: UserDetailInfo | null
  closing?: boolean
  onClose: () => void
  onOpenProfile: (tab?: ProfileSubTab) => void
  onOpenVip: () => void
  onOpenLevel: () => void
  onOpenVinylCard: () => void
  onOpenInbox: () => void
  onOpenProfileSettings: () => void
  onDailySignin: () => Promise<boolean>
  onVinylCheckin: () => Promise<boolean>
  onOpenLogin: () => void
  onSwitchAccount: (userId: number) => Promise<void>
  onLogout: () => void
}

function getDefaultDaySlots(todaySigned: boolean) {
  const now = new Date()
  return [-3, -2, -1, 0].map((offset) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
    return {
      label: offset === 0 ? '今天' : `${d.getDate()}日`,
      signed: offset === 0 ? todaySigned : false,
      isToday: offset === 0,
    }
  })
}

export function AccountPopover({
  user,
  userDetail,
  closing = false,
  onClose,
  onOpenProfile,
  onOpenVip,
  onOpenLevel,
  onOpenVinylCard,
  onOpenInbox,
  onOpenProfileSettings,
  onDailySignin,
  onVinylCheckin,
  onOpenLogin,
  onSwitchAccount,
  onLogout,
}: AccountPopoverProps) {
  const [freshDetail, setFreshDetail] = useState<UserDetailInfo | null>(null)
  const [vipInfo, setVipInfo] = useState<UserVipInfo | null>(null)
  const [checkin, setCheckin] = useState<CheckinOverview>(() => {
    const daily = isSignedInToday(user.userId)
    const vinyl = isVinylSignedInToday(user.userId)
    return {
      dailyLoaded: false,
      dailySigned: daily,
      dailyMilestones: [
        { day: 3, claimed: false },
        { day: 7, claimed: false },
        { day: 28, claimed: false },
      ],
      vinylLoaded: false,
      vinylSigned: vinyl,
      vinylRecentDays: getDefaultDaySlots(vinyl),
    }
  })
  const [signingIn, setSigningIn] = useState(false)
  const [checkingVinyl, setCheckingVinyl] = useState(false)
  const [showAccounts, setShowAccounts] = useState(false)
  const [savedAccounts, setSavedAccounts] = useState<SavedAccountSummary[]>([])
  const [switchingUid, setSwitchingUid] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    void Promise.all([
      getUserDetail(user.userId).catch(() => null),
      getVipInfo().catch(() => null),
      listSavedAccounts().catch(() => [] as SavedAccountSummary[]),
      getCheckinOverview(user.userId).catch(() => null),
    ]).then(([detail, vip, accounts, overview]) => {
      if (!active) return
      if (detail) setFreshDetail(detail)
      if (vip) setVipInfo(vip)
      setSavedAccounts(accounts)
      if (overview) setCheckin(overview)
    })
    return () => {
      active = false
    }
  }, [user.userId])

  const detail = freshDetail ?? userDetail
  const profile = detail?.profile ?? user
  const eventCount = profile.eventCount
  const followsCount = profile.follows
  const fansCount = profile.followeds
  const level = detail?.level

  const vipSubText = vipInfo?.badgeLabel
    ? `${vipInfo.badgeLabel}${vipInfo.expireTime ? ` · ${formatVipExpiry(vipInfo.expireTime)}` : ''}`
    : vipInfo?.expireTime
      ? formatVipExpiry(vipInfo.expireTime)
      : vipInfo?.isVip
        ? vipInfo.label
        : (user.vipType ?? 0) > 0
          ? '黑胶VIP'
          : '查看权益'

  const handleSigninClick = async () => {
    if (signingIn || checkin.dailySigned) return
    setSigningIn(true)
    try {
      const done = await onDailySignin()
      const fresh = await getCheckinOverview(user.userId).catch(() => null)
      if (fresh) {
        setCheckin(fresh)
      } else if (done) {
        setCheckin((prev) => ({
          ...prev,
          dailySigned: true,
        }))
      }
    } finally {
      setSigningIn(false)
    }
  }

  const handleVinylClick = async () => {
    if (checkingVinyl || checkin.vinylSigned) return
    setCheckingVinyl(true)
    try {
      const done = await onVinylCheckin()
      const fresh = await getCheckinOverview(user.userId).catch(() => null)
      if (fresh) {
        setCheckin(fresh)
      } else if (done) {
        setCheckin((prev) => ({
          ...prev,
          vinylSigned: true,
          vinylRecentDays: prev.vinylRecentDays.map((item) =>
            item.isToday ? { ...item, signed: true } : item,
          ),
        }))
      }
    } finally {
      setCheckingVinyl(false)
    }
  }

  const handleRemoveAccount = async (uid: number) => {
    const next = await removeSavedAccount(uid).catch(() => null)
    if (next) setSavedAccounts(next)
  }

  const handleSwitch = async (uid: number) => {
    if (switchingUid !== null) return
    setSwitchingUid(uid)
    try {
      await onSwitchAccount(uid)
      onClose()
    } finally {
      setSwitchingUid(null)
    }
  }

  const statItems: Array<{
    label: string
    value: number | undefined
    prefix?: string
    onClick: () => void
  }> = [
    {
      label: '笔记',
      value: typeof eventCount === 'number' ? eventCount : undefined,
      onClick: () => {
        onClose()
        onOpenProfile('notes')
      },
    },
    {
      label: '关注',
      value: typeof followsCount === 'number' ? followsCount : undefined,
      onClick: () => {
        onClose()
        onOpenProfile('follows')
      },
    },
    {
      label: '粉丝',
      value: typeof fansCount === 'number' ? fansCount : undefined,
      onClick: () => {
        onClose()
        onOpenProfile('fans')
      },
    },
    {
      label: '等级',
      value: typeof level === 'number' ? level : undefined,
      prefix: 'Lv.',
      onClick: () => {
        onClose()
        onOpenLevel()
      },
    },
  ]

  const milestones = checkin.dailyMilestones.length > 0
    ? checkin.dailyMilestones
    : [
        { day: 3, claimed: false },
        { day: 7, claimed: false },
        { day: 28, claimed: false },
      ]

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className={`${
        closing ? 'am-popover-exit' : 'am-popover-enter'
      } origin-top-right absolute right-0 top-7 w-[368px] max-w-[calc(100vw-24px)] rounded-xl bg-[var(--am-bg-popover)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] p-2.5 z-50 text-[var(--am-text-primary)]`}
    >
      <div className="grid grid-cols-4 divide-x divide-[var(--am-border-subtle)] py-1.5">
        {statItems.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={item.onClick}
            className="flex flex-col items-center gap-0.5 px-1 py-1 rounded-md hover:bg-[var(--am-bg-surface-hover)] transition cursor-pointer"
          >
            <span className="text-[14px] font-bold leading-tight tabular-nums text-[var(--am-text-primary)]">
              <AnimatedNumber
                value={item.value}
                prefix={item.prefix}
                duration={item.prefix ? 420 : 540}
              />
            </span>
            <span className="text-[11px] text-[var(--am-text-muted)]">{item.label}</span>
          </button>
        ))}
      </div>

      <div className="mt-1.5 space-y-1.5">
        <div className="flex items-center gap-1.5 px-0.5 text-[11px] font-semibold text-[var(--am-text-secondary)]">
          <CalendarCheck className="w-3.5 h-3.5 text-[var(--am-accent)] shrink-0" />
          <span>每日签到</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="am-panel-enter rounded-lg bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] p-2 flex flex-col justify-between gap-2 transition-colors duration-300">
            <div
              key={checkin.dailyRewardHint ?? (checkin.dailySigned ? 'daily-done' : 'daily-idle')}
              className="am-text-swap text-[10.5px] leading-tight text-[var(--am-text-muted)] truncate"
            >
              {checkin.dailyRewardHint
                ? checkin.dailyRewardHint
                : checkin.dailySigned
                  ? '今日已完成签到'
                  : '每日签到 · 云贝与连签礼'}
            </div>
            <SmoothHeight duration={280} className="-m-1" innerClassName="p-1">
              <div className="flex flex-wrap items-center gap-1 px-0.5">
                <span
                  className={`w-4 h-4 rounded-full inline-flex items-center justify-center border text-[9px] shrink-0 transition-all duration-300 ${
                    checkin.dailySigned
                      ? 'bg-[var(--am-accent)] border-[var(--am-accent)] text-[var(--am-accent-fg)]'
                      : 'border-[var(--am-border)] text-[var(--am-text-faint)]'
                  }`}
                >
                  {checkin.dailySigned ? (
                    <Check key="daily-checked" className="w-2.5 h-2.5 am-check-pop" />
                  ) : (
                    '今'
                  )}
                </span>
                {milestones.map((m, idx) => {
                  const reached = Boolean(m.claimed || m.reached)
                  return (
                    <span
                      key={`${m.day}-${reached ? 'on' : 'off'}`}
                      style={{ animationDelay: `${60 + idx * 40}ms` }}
                      className={`am-pill-pop px-1 h-4 rounded-full text-[9px] leading-none inline-flex items-center justify-center tabular-nums whitespace-nowrap shrink-0 border transition-colors duration-300 ${
                        reached
                          ? 'bg-[rgba(var(--am-accent-rgb),0.16)] border-[rgba(var(--am-accent-rgb),0.45)] text-[var(--am-accent)] font-semibold'
                          : 'bg-[var(--am-bg-main)] border-[var(--am-border-subtle)] text-[var(--am-text-faint)]'
                      }`}
                    >
                      {m.day}天
                    </span>
                  )
                })}
              </div>
            </SmoothHeight>
            <button
              type="button"
              disabled={signingIn || checkin.dailySigned}
              onClick={() => void handleSigninClick()}
              className={`h-6 w-full rounded-md text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-all duration-250 cursor-pointer am-press disabled:cursor-default ${
                checkin.dailySigned
                  ? 'bg-[var(--am-bg-main)] border border-[var(--am-border)] text-[var(--am-text-muted)]'
                  : 'bg-[var(--am-accent)] text-[var(--am-accent-fg)] hover:brightness-110'
              }`}
            >
              {signingIn && <Loader2 className="w-3 h-3 animate-spin" />}
              <span
                key={checkin.dailySigned ? 'signed' : signingIn ? 'signing' : 'sign'}
                className="am-text-swap"
              >
                {checkin.dailySigned ? '已签到' : signingIn ? '签到中' : '签到'}
              </span>
            </button>
          </div>

          <div
            style={{ animationDelay: '55ms' }}
            className="am-panel-enter rounded-lg bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] p-2 flex flex-col justify-between gap-2 transition-colors duration-300"
          >
            <div
              key={checkin.vinylText ?? (checkin.vinylSigned ? 'vinyl-done' : 'vinyl-idle')}
              className="am-text-swap text-[10.5px] leading-tight text-[var(--am-text-muted)] truncate"
            >
              {checkin.vinylText
                ? checkin.vinylText
                : checkin.vinylSigned
                  ? '今日已完成黑胶乐签'
                  : '黑胶乐签 · 每日打卡'}
            </div>
            <div className="flex items-center justify-between gap-0.5 px-0.5">
              {checkin.vinylRecentDays.map((day, idx) => (
                <span
                  key={day.label}
                  className={`flex items-center gap-0.5 ${idx > 0 ? 'flex-1 min-w-0' : 'shrink-0'}`}
                >
                  {idx > 0 && <span className="h-px flex-1 border-t border-dotted border-[var(--am-border)]" />}
                  {day.isToday && checkin.vinylSigned ? (
                    <button
                      type="button"
                      title="查看今日乐签"
                      onClick={() => {
                        onClose()
                        onOpenVinylCard()
                      }}
                      style={{ animationDelay: `${80 + idx * 45}ms` }}
                      className="am-pill-pop w-[30px] h-[30px] rounded-full text-[9px] leading-none whitespace-nowrap inline-flex items-center justify-center shrink-0 border border-[var(--am-accent)] bg-[rgba(var(--am-accent-rgb),0.18)] text-[var(--am-accent)] font-semibold tabular-nums relative overflow-hidden cursor-pointer hover:scale-105 hover:brightness-110 active:scale-95 transition-all duration-200"
                    >
                      {day.coverUrl ? (
                        <>
                          <span className="absolute inset-0 rounded-full overflow-hidden">
                            <SmoothImage
                              src={normalizeImgUrl(day.coverUrl, '80y80')}
                              alt=""
                              wrapperClassName="w-full h-full"
                              className="w-full h-full object-cover"
                            />
                          </span>
                          <span className="absolute inset-0 z-10 bg-black/45 text-white text-[8.5px] font-semibold whitespace-nowrap inline-flex items-center justify-center">
                            {day.label}
                          </span>
                        </>
                      ) : (
                        <Check className="w-3.5 h-3.5 am-check-pop" />
                      )}
                    </button>
                  ) : (
                    <span
                      style={{ animationDelay: `${80 + idx * 45}ms` }}
                      className={`am-pill-pop w-[30px] h-[30px] rounded-full text-[9px] leading-none whitespace-nowrap inline-flex items-center justify-center shrink-0 border tabular-nums relative overflow-hidden transition-colors duration-300 ${
                        day.signed
                          ? 'bg-[rgba(var(--am-accent-rgb),0.18)] border-[var(--am-accent)] text-[var(--am-accent)] font-semibold'
                          : day.isToday
                            ? 'border-[var(--am-accent)] text-[var(--am-accent)] font-semibold bg-[var(--am-bg-main)]'
                            : 'border-dashed border-[var(--am-border)] text-[var(--am-text-faint)]'
                      }`}
                    >
                      {day.signed && day.isToday ? (
                        <Check className="w-3.5 h-3.5 am-check-pop" />
                      ) : (
                        day.label
                      )}
                    </span>
                  )}
                </span>
              ))}
            </div>
            <button
              type="button"
              disabled={checkingVinyl}
              onClick={() => {
                if (checkin.vinylSigned) {
                  onClose()
                  onOpenVinylCard()
                } else {
                  void handleVinylClick()
                }
              }}
              className={`h-6 w-full rounded-md text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-all duration-250 cursor-pointer am-press disabled:cursor-default ${
                checkin.vinylSigned
                  ? 'bg-[var(--am-bg-main)] border border-[var(--am-border)] text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)]'
                  : 'bg-[var(--am-accent)] text-[var(--am-accent-fg)] hover:brightness-110'
              }`}
            >
              {checkingVinyl && <Loader2 className="w-3 h-3 animate-spin" />}
              <span
                key={checkin.vinylSigned ? 'view' : checkingVinyl ? 'checking' : 'punch'}
                className="am-text-swap"
              >
                {checkin.vinylSigned ? '查看乐签' : checkingVinyl ? '打卡中' : '打卡'}
              </span>
            </button>
          </div>
        </div>
      </div>

      <div className="mt-2 space-y-0.5">
        <button
          type="button"
          onClick={() => {
            onClose()
            onOpenVip()
          }}
          className="w-full h-8 px-2.5 rounded-lg text-left text-[12px] hover:bg-[var(--am-bg-surface-hover)] flex items-center gap-2.5 transition cursor-pointer"
        >
          <Crown className="w-3.5 h-3.5 text-[var(--am-text-secondary)] shrink-0" />
          <span className="flex-1 truncate">我的会员</span>
          <span className="text-[11px] text-[var(--am-text-muted)] tabular-nums shrink-0">
            {vipSubText}
          </span>
          <ChevronRight className="w-3.5 h-3.5 text-[var(--am-text-faint)] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => {
            onClose()
            onOpenProfile('overview')
          }}
          className="w-full h-8 px-2.5 rounded-lg text-left text-[12px] hover:bg-[var(--am-bg-surface-hover)] flex items-center gap-2.5 transition cursor-pointer"
        >
          <UserIcon className="w-3.5 h-3.5 text-[var(--am-text-secondary)] shrink-0" />
          <span className="flex-1">个人主页</span>
          <ChevronRight className="w-3.5 h-3.5 text-[var(--am-text-faint)] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => {
            onClose()
            onOpenInbox()
          }}
          className="w-full h-8 px-2.5 rounded-lg text-left text-[12px] hover:bg-[var(--am-bg-surface-hover)] flex items-center gap-2.5 transition cursor-pointer"
        >
          <Bell className="w-3.5 h-3.5 text-[var(--am-text-secondary)] shrink-0" />
          <span className="flex-1">消息中心</span>
          <ChevronRight className="w-3.5 h-3.5 text-[var(--am-text-faint)] shrink-0" />
        </button>

        <div className="my-1.5 border-t border-[var(--am-border-subtle)]" />

        <button
          type="button"
          onClick={() => {
            onClose()
            onOpenProfileSettings()
          }}
          className="w-full h-8 px-2.5 rounded-lg text-left text-[12px] hover:bg-[var(--am-bg-surface-hover)] flex items-center gap-2.5 transition cursor-pointer"
        >
          <UserCog className="w-3.5 h-3.5 text-[var(--am-text-secondary)] shrink-0" />
          <span className="flex-1">个人信息设置</span>
          <ChevronRight className="w-3.5 h-3.5 text-[var(--am-text-faint)] shrink-0" />
        </button>

        <div className="my-1.5 border-t border-[var(--am-border-subtle)]" />

        <button
          type="button"
          onClick={() => setShowAccounts((prev) => !prev)}
          className="w-full h-8 px-2.5 rounded-lg text-left text-[12px] hover:bg-[var(--am-bg-surface-hover)] flex items-center gap-2.5 transition cursor-pointer"
        >
          <ArrowLeftRight className="w-3.5 h-3.5 text-[var(--am-text-secondary)] shrink-0" />
          <span className="flex-1">切换账号</span>
          {savedAccounts.length > 1 && (
            <span className="text-[11px] text-[var(--am-text-muted)] tabular-nums">
              {savedAccounts.length}
            </span>
          )}
          <ChevronRight
            className={`w-3.5 h-3.5 text-[var(--am-text-faint)] shrink-0 transition-transform ${
              showAccounts ? 'rotate-90' : ''
            }`}
          />
        </button>

        <div
          aria-hidden={!showAccounts}
          className={`grid transition-[grid-template-rows,opacity,visibility] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            showAccounts
              ? 'grid-rows-[1fr] opacity-100 visible'
              : 'grid-rows-[0fr] opacity-0 invisible pointer-events-none'
          }`}
        >
          <div className="overflow-hidden">
            <div
              className={`mx-1 my-1 rounded-lg bg-[var(--am-bg-main)] border border-[var(--am-border-subtle)] p-1 space-y-0.5 transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                showAccounts ? 'translate-y-0' : '-translate-y-1.5'
              }`}
            >
              {savedAccounts.map((acc) => {
                const isCurrent = acc.active || acc.userId === user.userId
                return (
                  <div
                    key={acc.userId}
                    className="group flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-[var(--am-bg-surface-hover)]"
                  >
                    <button
                      type="button"
                      disabled={isCurrent || switchingUid !== null}
                      onClick={() => void handleSwitch(acc.userId)}
                      className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer disabled:cursor-default"
                    >
                      <SmoothImage
                        src={normalizeImgUrl(acc.avatarUrl, '60y60')}
                        alt={acc.nickname}
                        wrapperClassName="w-5 h-5 rounded-full shrink-0"
                        className="w-full h-full object-cover"
                      />
                      <span className="text-[12px] truncate text-[var(--am-text-primary)]">
                        {acc.nickname}
                      </span>
                      {switchingUid === acc.userId ? (
                        <Loader2 className="w-3 h-3 ml-auto animate-spin text-[var(--am-text-muted)] shrink-0" />
                      ) : isCurrent ? (
                        <Check className="w-3.5 h-3.5 ml-auto text-[var(--am-accent)] shrink-0" />
                      ) : null}
                    </button>
                    {!isCurrent && (
                      <button
                        type="button"
                        title="移除此本地会话"
                        aria-label={`移除账号 ${acc.nickname}`}
                        onClick={() => void handleRemoveAccount(acc.userId)}
                        className="p-1 rounded text-[var(--am-text-faint)] hover:text-red-400 hover:bg-[var(--am-bg-surface)] opacity-0 group-hover:opacity-100 focus:opacity-100 transition cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )
              })}
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onOpenLogin()
                }}
                className="w-full h-7 px-2 rounded-md text-left text-[11px] font-medium text-[var(--am-accent)] hover:bg-[var(--am-bg-surface-hover)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>添加或登录新账号</span>
              </button>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            onClose()
            onLogout()
          }}
          className="w-full h-8 px-2.5 rounded-lg text-left text-[12px] hover:bg-[var(--am-bg-surface-hover)] flex items-center gap-2.5 text-[var(--am-text-secondary)] hover:text-red-400 transition cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span>退出登录</span>
        </button>
      </div>
    </div>
  )
}
