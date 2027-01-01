import { useEffect, useState } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LogIn,
  Music2,
} from '../icons'
import { normalizeImgUrl, type UserDetailInfo, type UserProfile } from '../api/netease'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import type { ViewMode } from '../types/view'
import { AccountPopover, type ProfileSubTab } from './AccountPopover'
import { SmoothImage } from './SmoothImage'

interface TopNavBarProps {
  view: ViewMode
  canGoBack: boolean
  canGoForward: boolean
  user: UserProfile | null
  userDetail: UserDetailInfo | null
  userPlaylistsCount: number
  onBack: () => void
  onForward: () => void
  onNavigate: (target: ViewMode) => void
  onOpenProfile: (tab?: ProfileSubTab) => void
  onOpenVip: () => void
  onOpenLevel: () => void
  onOpenVinylCard: () => void
  onOpenProfileSettings: () => void
  onDailySignin: () => Promise<boolean>
  onVinylCheckin: () => Promise<boolean>
  onOpenLikedPlaylist: () => void
  onToggleSettings: () => void
  onOpenLogin: () => void
  onSwitchAccount: (userId: number) => Promise<void>
  onLogout: () => void
}

export function TopNavBar({
  view,
  canGoBack,
  canGoForward,
  user,
  userDetail,
  userPlaylistsCount,
  onBack,
  onForward,
  onNavigate,
  onOpenProfile,
  onOpenVip,
  onOpenLevel,
  onOpenVinylCard,
  onOpenProfileSettings,
  onDailySignin,
  onVinylCheckin,
  onOpenLikedPlaylist,
  onToggleSettings,
  onOpenLogin,
  onSwitchAccount,
  onLogout,
}: TopNavBarProps) {
  const [openMenu, setOpenMenu] = useState<'account' | 'media' | null>(null)
  const mediaMenu = useAnimatedPresence(openMenu === 'media', 160)
  const accountMenu = useAnimatedPresence(openMenu === 'account' && Boolean(user), 160)

  useEffect(() => {
    if (!openMenu) return
    const close = () => setOpenMenu(null)
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [openMenu])

  const mediaLabel =
    view === 'discoverPodcasts' || view === 'podcasts' || view === 'podcast'
      ? '播客'
      : view === 'downloads'
        ? '下载'
        : view === 'local'
          ? '本地'
          : view === 'cloud'
            ? '云盘'
            : '音乐'

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="h-9 border-b border-[var(--am-border-subtle)] bg-[var(--am-bg-subbar)] am-top-nav px-3 grid gap-2 items-center shrink-0 transition-colors duration-300 z-20 relative select-none"
    >
      <div className="am-nav-history flex items-center gap-2">
        <div className="inline-flex items-center rounded-none bg-[var(--am-bg-surface)] divide-x divide-[var(--am-border-subtle)] overflow-hidden">
          <button
            onClick={onBack}
            disabled={!canGoBack}
            title="后退"
            className="w-6 h-6 inline-flex items-center justify-center text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface-hover)] disabled:opacity-35 disabled:pointer-events-none cursor-pointer transition"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onForward}
            disabled={!canGoForward}
            title="前进"
            className="w-6 h-6 inline-flex items-center justify-center text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface-hover)] disabled:opacity-35 disabled:pointer-events-none cursor-pointer transition"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="relative">
          <button
            onClick={() => setOpenMenu((m) => (m === 'media' ? null : 'media'))}
            className="am-media-toggle h-6 whitespace-nowrap px-2.5 rounded-none bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-[12px] text-[var(--am-text-primary)] font-medium inline-flex items-center gap-1.5 cursor-pointer transition"
          >
            <Music2 className="w-3.5 h-3.5 text-[var(--am-text-muted)]" />
            <span>{mediaLabel}</span>
            <ChevronDown className="w-3 h-3 text-[var(--am-text-muted)] ml-0.5" />
          </button>
          {mediaMenu.rendered && (
            <div
              className={`${
                mediaMenu.closing ? 'am-popover-exit' : 'am-popover-enter'
              } am-shell-sm origin-top-left overflow-y-auto overflow-x-hidden max-h-[calc(100cqh-var(--am-player-height)-3rem)] absolute left-0 top-7 w-40 bg-[var(--am-bg-popover)] py-1.5 z-50`}
            >
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onNavigate('library')
                }}
                className="w-full px-3.5 py-1.5 rounded-none text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer transition-colors"
              >
                音乐资料库
              </button>
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onNavigate('new')
                }}
                className="w-full px-3.5 py-1.5 rounded-none text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer transition-colors"
              >
                音乐推荐
              </button>
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onOpenLikedPlaylist()
                }}
                className="w-full px-3.5 py-1.5 rounded-none text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer transition-colors"
              >
                我喜欢的音乐
              </button>
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onNavigate('record')
                }}
                className="w-full px-3.5 py-1.5 rounded-none text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer transition-colors"
              >
                最近播放
              </button>
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onNavigate('sublist')
                }}
                className="w-full px-3.5 py-1.5 rounded-none text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer transition-colors"
              >
                我的收藏
              </button>
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onNavigate('podcasts')
                }}
                className="w-full px-3.5 py-1.5 rounded-none text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer transition-colors"
              >
                我的播客
              </button>
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onNavigate('downloads')
                }}
                className="w-full px-3.5 py-1.5 rounded-none text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer transition-colors"
              >
                下载管理
              </button>
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onNavigate('local')
                }}
                className="w-full px-3.5 py-1.5 rounded-none text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer transition-colors"
              >
                本地音乐
              </button>
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onNavigate('cloud')
                }}
                className="w-full px-3.5 py-1.5 rounded-none text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer transition-colors"
              >
                我的音乐网盘
              </button>
              <div className="my-1 border-t border-[var(--am-border-subtle)]" />
              {user && (
                <button
                  onClick={() => {
                    setOpenMenu(null)
                    onNavigate('profile')
                  }}
                  className="w-full px-3.5 py-1.5 rounded-none text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer transition-colors"
                >
                  我的歌单 ({userPlaylistsCount})
                </button>
              )}
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onToggleSettings()
                }}
                className="w-full px-3.5 py-1.5 rounded-none text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer transition-colors"
              >
                偏好设置
              </button>
            </div>
          )}
        </div>
      </div>

      <nav className="flex h-full overflow-x-auto no-scrollbar items-stretch gap-1">
        {[
          { id: 'library' as const, label: '资料库', active: view === 'library' },
          { id: 'new' as const, label: '为你推荐', active: view === 'new' || view === 'daily' },
          { id: 'featured' as const, label: '浏览', active: view === 'featured' },
          { id: 'discoverPodcasts' as const, label: '广播', active: view === 'discoverPodcasts' },
          { id: 'fm' as const, label: '漫游', active: view === 'fm' },
          { id: 'following' as const, label: '关注', active: view === 'following' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => onNavigate(tab.id)}
            className={`px-2.5 lg:px-3.5 rounded-none text-[12px] whitespace-nowrap shrink-0 transition cursor-pointer inline-flex items-center border-b-2 ${
              tab.active
                ? 'border-[var(--am-accent)] text-[var(--am-text-primary)] font-semibold'
                : 'border-transparent text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <div className="flex items-center justify-end gap-1.5 relative">
        {user ? (
          <div className="relative">
            <button
              onClick={() => setOpenMenu((m) => (m === 'account' ? null : 'account'))}
              title={user.nickname}
              className="h-6 px-2 rounded-none bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-[12px] text-[var(--am-text-secondary)] inline-flex items-center gap-1.5 cursor-pointer transition"
            >
              <SmoothImage
                src={normalizeImgUrl(user.avatarUrl, '60y60')}
                alt={user.nickname}
                priority="high"
                wrapperClassName="w-4 h-4 rounded-full shrink-0"
                className="w-full h-full object-cover"
              />
              <span className="am-account-name max-w-[84px] truncate">{user.nickname}</span>
              <ChevronDown className="w-3 h-3 text-[var(--am-text-muted)]" />
            </button>
            {accountMenu.rendered && (
              <AccountPopover
                user={user}
                userDetail={userDetail}
                closing={accountMenu.closing}
                onClose={() => setOpenMenu(null)}
                onOpenProfile={onOpenProfile}
                onOpenVip={onOpenVip}
                onOpenLevel={onOpenLevel}
                onOpenVinylCard={onOpenVinylCard}
                onOpenInbox={() => onNavigate('inbox')}
                onOpenProfileSettings={onOpenProfileSettings}
                onDailySignin={onDailySignin}
                onVinylCheckin={onVinylCheckin}
                onOpenLogin={onOpenLogin}
                onSwitchAccount={onSwitchAccount}
                onLogout={onLogout}
              />
            )}
          </div>
        ) : (
          <button
            onClick={onOpenLogin}
            className="am-login-button h-6 whitespace-nowrap px-2.5 rounded-none text-[12px] font-medium bg-[rgba(var(--am-accent-rgb),0.14)] hover:bg-[rgba(var(--am-accent-rgb),0.22)] text-[var(--am-accent)] inline-flex items-center gap-1 cursor-pointer transition am-press"
          >
            <LogIn className="w-3 h-3" />
            <span>登录</span>
          </button>
        )}
      </div>
    </div>
  )
}
