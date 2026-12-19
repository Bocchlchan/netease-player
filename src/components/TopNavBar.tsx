import { useEffect, useState } from 'react'
import {
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LogIn,
  LogOut,
  Music2,
  User as UserIcon,
} from 'lucide-react'
import { normalizeImgUrl, type UserProfile } from '../api/netease'
import type { ViewMode } from '../types/view'
import { SmoothImage } from './SmoothImage'

interface TopNavBarProps {
  view: ViewMode
  canGoBack: boolean
  canGoForward: boolean
  user: UserProfile | null
  userPlaylistsCount: number
  onBack: () => void
  onForward: () => void
  onNavigate: (target: ViewMode) => void
  onOpenLikedPlaylist: () => void
  onToggleSettings: () => void
  onOpenLogin: () => void
  onLogout: () => void
}

export function TopNavBar({
  view,
  canGoBack,
  canGoForward,
  user,
  userPlaylistsCount,
  onBack,
  onForward,
  onNavigate,
  onOpenLikedPlaylist,
  onToggleSettings,
  onOpenLogin,
  onLogout,
}: TopNavBarProps) {
  const [openMenu, setOpenMenu] = useState<'account' | 'media' | null>(null)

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
        <div className="inline-flex items-center rounded-md border border-[var(--am-border)] bg-[var(--am-bg-main)] overflow-hidden">
          <button
            onClick={onBack}
            disabled={!canGoBack}
            title="后退"
            className="w-6 h-6 inline-flex items-center justify-center text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface-hover)] disabled:opacity-35 disabled:pointer-events-none cursor-pointer transition"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <div className="w-px h-3.5 bg-[var(--am-border)]" />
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
            className="am-media-toggle h-6 whitespace-nowrap px-2.5 rounded-md border border-[var(--am-border)] bg-[var(--am-bg-main)] hover:bg-[var(--am-bg-surface)] text-[12px] text-[var(--am-text-primary)] font-medium inline-flex items-center gap-1.5 cursor-pointer transition"
          >
            <Music2 className="w-3.5 h-3.5 text-[var(--am-text-muted)]" />
            <span>{mediaLabel}</span>
            <ChevronDown className="w-3 h-3 text-[var(--am-text-muted)] ml-1" />
          </button>
          {openMenu === 'media' && (
            <div className="am-popover-enter origin-top-left overflow-y-auto max-h-[calc(100cqh-var(--am-player-height)-3rem)] absolute left-0 top-7 w-40 rounded-lg bg-[var(--am-bg-popover)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] p-1 z-50">
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onNavigate('library')
                }}
                className="w-full px-2.5 py-1.5 rounded text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer"
              >
                音乐资料库
              </button>
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onNavigate('new')
                }}
                className="w-full px-2.5 py-1.5 rounded text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer"
              >
                音乐推荐
              </button>
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onOpenLikedPlaylist()
                }}
                className="w-full px-2.5 py-1.5 rounded text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer"
              >
                我喜欢的音乐
              </button>
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onNavigate('record')
                }}
                className="w-full px-2.5 py-1.5 rounded text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer"
              >
                最近播放
              </button>
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onNavigate('sublist')
                }}
                className="w-full px-2.5 py-1.5 rounded text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer"
              >
                我的收藏
              </button>
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onNavigate('podcasts')
                }}
                className="w-full px-2.5 py-1.5 rounded text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer"
              >
                我的播客
              </button>
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onNavigate('downloads')
                }}
                className="w-full px-2.5 py-1.5 rounded text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer"
              >
                下载管理
              </button>
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onNavigate('local')
                }}
                className="w-full px-2.5 py-1.5 rounded text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer"
              >
                本地音乐
              </button>
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onNavigate('cloud')
                }}
                className="w-full px-2.5 py-1.5 rounded text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer"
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
                  className="w-full px-2.5 py-1.5 rounded text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer"
                >
                  我的歌单 ({userPlaylistsCount})
                </button>
              )}
              <button
                onClick={() => {
                  setOpenMenu(null)
                  onToggleSettings()
                }}
                className="w-full px-2.5 py-1.5 rounded text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] cursor-pointer"
              >
                偏好设置
              </button>
            </div>
          )}
        </div>
      </div>

      <nav className="flex overflow-x-auto no-scrollbar items-center gap-1">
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
            className={`h-6 px-2 lg:px-3 rounded-md text-[12px] whitespace-nowrap shrink-0 transition cursor-pointer am-press ${
              tab.active
                ? 'bg-[var(--am-accent)] text-[var(--am-accent-fg)] font-semibold shadow-sm'
                : 'text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface)]'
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
              className="h-6 px-1.5 rounded-md border border-[var(--am-border)] bg-[var(--am-bg-main)] hover:bg-[var(--am-bg-surface)] text-[12px] text-[var(--am-text-secondary)] inline-flex items-center gap-1.5 cursor-pointer transition"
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
            {openMenu === 'account' && (
              <div className="am-popover-enter origin-top-right absolute right-0 top-7 w-36 rounded-lg bg-[var(--am-bg-popover)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] p-1 z-50">
                <button
                  onClick={() => {
                    setOpenMenu(null)
                    onNavigate('profile')
                  }}
                  className="w-full px-2.5 py-1.5 rounded text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <UserIcon className="w-3.5 h-3.5" />
                  个人主页
                </button>
                <button
                  onClick={() => {
                    setOpenMenu(null)
                    onNavigate('inbox')
                  }}
                  className="w-full px-2.5 py-1.5 rounded text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5" />
                  消息中心
                </button>
                <button
                  onClick={() => {
                    setOpenMenu(null)
                    onLogout()
                  }}
                  className="w-full px-2.5 py-1.5 rounded text-left text-xs hover:bg-[var(--am-accent)] hover:text-[var(--am-accent-fg)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  退出登录
                </button>
              </div>
            )}
          </div>
        ) : (
          <button
            onClick={onOpenLogin}
            className="am-login-button h-6 whitespace-nowrap px-2.5 rounded-md text-[12px] font-medium bg-[rgba(var(--am-accent-rgb),0.14)] hover:bg-[rgba(var(--am-accent-rgb),0.22)] text-[var(--am-accent)] inline-flex items-center gap-1 cursor-pointer transition am-press"
          >
            <LogIn className="w-3 h-3" />
            <span>登录</span>
          </button>
        )}
      </div>
    </div>
  )
}
