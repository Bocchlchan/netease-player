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
} from 'lucide-react'
import {
  formatVipExpiry,
  getUserDetail,
  getVipInfo,
  isSignedInToday,
  listSavedAccounts,
  normalizeImgUrl,
  removeSavedAccount,
  type SavedAccountSummary,
  type UserDetailInfo,
  type UserProfile,
  type UserVipInfo,
} from '../api/netease'
import { SmoothImage } from './SmoothImage'

export type ProfileSubTab = 'overview' | 'follows' | 'fans'

interface AccountPopoverProps {
  user: UserProfile
  userDetail: UserDetailInfo | null
  onClose: () => void
  onOpenProfile: (tab?: ProfileSubTab) => void
  onOpenInbox: () => void
  onOpenProfileSettings: () => void
  onDailySignin: () => Promise<boolean>
  onOpenLogin: () => void
  onSwitchAccount: (userId: number) => Promise<void>
  onLogout: () => void
}

function openExternalUrl(url: string) {
  if (window.electronAPI?.openExternal) {
    void window.electronAPI.openExternal(url)
  } else {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

export function AccountPopover({
  user,
  userDetail,
  onClose,
  onOpenProfile,
  onOpenInbox,
  onOpenProfileSettings,
  onDailySignin,
  onOpenLogin,
  onSwitchAccount,
  onLogout,
}: AccountPopoverProps) {
  const [freshDetail, setFreshDetail] = useState<UserDetailInfo | null>(null)
  const [vipInfo, setVipInfo] = useState<UserVipInfo | null>(null)
  const [signedToday, setSignedToday] = useState(() => isSignedInToday(user.userId))
  const [signingIn, setSigningIn] = useState(false)
  const [showAccounts, setShowAccounts] = useState(false)
  const [savedAccounts, setSavedAccounts] = useState<SavedAccountSummary[]>([])
  const [switchingUid, setSwitchingUid] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    void Promise.all([
      getUserDetail(user.userId).catch(() => null),
      getVipInfo().catch(() => null),
      listSavedAccounts().catch(() => [] as SavedAccountSummary[]),
    ]).then(([detail, vip, accounts]) => {
      if (!active) return
      if (detail) setFreshDetail(detail)
      if (vip) setVipInfo(vip)
      setSavedAccounts(accounts)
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

  const vipSubText = vipInfo?.expireTime
    ? formatVipExpiry(vipInfo.expireTime)
    : vipInfo?.isVip
      ? vipInfo.label
      : (user.vipType ?? 0) > 0
        ? '黑胶VIP'
        : '查看权益'

  const handleSigninClick = async () => {
    if (signingIn || signedToday) return
    setSigningIn(true)
    try {
      const done = await onDailySignin()
      if (done) setSignedToday(true)
    } finally {
      setSigningIn(false)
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

  const statItems: Array<{ label: string; value: string; tab: ProfileSubTab }> = [
    {
      label: '笔记',
      value: typeof eventCount === 'number' ? String(eventCount) : '—',
      tab: 'overview',
    },
    {
      label: '关注',
      value: typeof followsCount === 'number' ? String(followsCount) : '—',
      tab: 'follows',
    },
    {
      label: '粉丝',
      value: typeof fansCount === 'number' ? String(fansCount) : '—',
      tab: 'fans',
    },
    {
      label: '等级',
      value: typeof level === 'number' ? `Lv.${level}` : '—',
      tab: 'overview',
    },
  ]

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="am-popover-enter origin-top-right absolute right-0 top-7 w-[288px] rounded-xl bg-[var(--am-bg-popover)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] p-2.5 z-50 text-[var(--am-text-primary)]"
    >
      <div className="grid grid-cols-4 divide-x divide-[var(--am-border-subtle)] py-1.5">
        {statItems.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => {
              onClose()
              onOpenProfile(item.tab)
            }}
            className="flex flex-col items-center gap-0.5 px-1 py-1 rounded-md hover:bg-[var(--am-bg-surface-hover)] transition cursor-pointer"
          >
            <span className="text-[14px] font-bold leading-tight tabular-nums text-[var(--am-text-primary)]">
              {item.value}
            </span>
            <span className="text-[11px] text-[var(--am-text-muted)]">{item.label}</span>
          </button>
        ))}
      </div>

      <div className="mt-1.5 rounded-lg bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] px-2.5 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <CalendarCheck className="w-4 h-4 shrink-0 text-[var(--am-accent)]" />
          <div className="min-w-0">
            <div className="text-[12px] font-semibold leading-tight text-[var(--am-text-primary)]">
              每日签到
            </div>
            <div className="text-[11px] text-[var(--am-text-muted)] leading-tight mt-0.5 truncate">
              {signedToday ? '今日已完成签到' : '同步网页与移动端签到'}
            </div>
          </div>
        </div>
        <button
          type="button"
          disabled={signingIn || signedToday}
          onClick={() => void handleSigninClick()}
          className={`h-6 px-2.5 rounded-md text-[11px] font-semibold shrink-0 inline-flex items-center gap-1 transition cursor-pointer am-press disabled:cursor-default ${
            signedToday
              ? 'bg-[var(--am-bg-main)] border border-[var(--am-border)] text-[var(--am-text-muted)]'
              : 'bg-[var(--am-accent)] text-[var(--am-accent-fg)] hover:brightness-110'
          }`}
        >
          {signingIn && <Loader2 className="w-3 h-3 animate-spin" />}
          <span>{signedToday ? '已签到' : signingIn ? '签到中' : '签到'}</span>
        </button>
      </div>

      <div className="mt-2 space-y-0.5">
        <button
          type="button"
          onClick={() => {
            onClose()
            openExternalUrl('https://music.163.com/member')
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

        {showAccounts && (
          <div className="mx-1 my-1 rounded-lg bg-[var(--am-bg-main)] border border-[var(--am-border-subtle)] p-1 space-y-0.5">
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
        )}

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
