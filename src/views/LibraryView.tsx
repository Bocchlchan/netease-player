import { useCallback, useEffect, useState } from 'react'
import {
  Check,
  FolderOpen,
  FolderPlus,
  Loader2,
  Lock,
  Play,
  Plus,
  Radio,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import {
  getUserFollowedsPage,
  getUserFollowsPage,
  normalizeImgUrl,
  type Album,
  type Artist,
  type DjRadio,
  type DownloadedFileInfo,
  type PlaylistSummary,
  type Song,
  type UserDetailInfo,
  type UserProfile,
} from '../api/netease'
import { AlbumGrid, ArtistGrid, MvGrid, PlaylistGrid, RadioGrid } from '../components/MediaGrids'
import { SegmentedTabs } from '../components/SegmentedTabs'
import { SmoothImage } from '../components/SmoothImage'
import type { RecordTab, RenderSongListFn, SearchResultsState, SearchTab } from './types'

export function LocalMusicView({
  downloadDir,
  downloadedFiles,
  onChooseDownloadDir,
  onRefreshLocal,
  onPlayLocal,
  onDeleteFile,
}: {
  downloadDir: string
  downloadedFiles: DownloadedFileInfo[]
  onChooseDownloadDir: () => void
  onRefreshLocal?: () => void
  onPlayLocal: (
    filePath: string,
    title: string,
    artist: string,
    ext: string,
    size: number,
    album?: string,
  ) => void
  onDeleteFile: (file: DownloadedFileInfo) => void
}) {
  const [scanDirs, setScanDirs] = useState<string[]>([])

  useEffect(() => {
    if (!window.electronAPI?.getLocalMusicDirs) return
    void window.electronAPI.getLocalMusicDirs().then(setScanDirs)
  }, [downloadDir])

  const handleAddDir = async () => {
    if (!window.electronAPI?.addLocalMusicDir) return
    const res = await window.electronAPI.addLocalMusicDir()
    if (res.ok) {
      setScanDirs(res.dirs)
      onRefreshLocal?.()
    }
  }

  const handleRemoveDir = async (dir: string) => {
    if (!window.electronAPI?.removeLocalMusicDir) return
    const dirs = await window.electronAPI.removeLocalMusicDir(dir)
    setScanDirs(dirs)
    onRefreshLocal?.()
  }

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
            本地音乐
          </h1>
          <p className="text-xs text-[var(--am-text-muted)] mt-1 font-mono truncate">
            {downloadDir || '未设置目录'}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {window.electronAPI?.addLocalMusicDir && (
            <button
              onClick={() => void handleAddDir()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-semibold text-[var(--am-text-primary)] am-press cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" /> 添加扫描目录
            </button>
          )}
          <button
            onClick={onChooseDownloadDir}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] am-press cursor-pointer"
          >
            更改默认目录
          </button>
          {window.electronAPI?.openDownloadDir && (
            <button
              onClick={() => void window.electronAPI?.openDownloadDir()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" /> 打开文件夹
            </button>
          )}
        </div>
      </div>

      {scanDirs.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          {scanDirs.map((dir) => {
            const isDefault = dir === downloadDir
            return (
              <span
                key={dir}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] text-[11px] text-[var(--am-text-secondary)] font-mono max-w-xs"
              >
                <span className="truncate">{dir}</span>
                {!isDefault && (
                  <button
                    type="button"
                    onClick={() => void handleRemoveDir(dir)}
                    title="移除扫描目录"
                    className="text-[var(--am-text-muted)] hover:text-rose-500 cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            )
          })}
        </div>
      )}

      {downloadedFiles.length === 0 ? (
        <p className="text-sm text-[var(--am-text-faint)] py-14 text-center rounded-xl border border-dashed border-[var(--am-border)]">
          当前目录暂无本地音频文件
        </p>
      ) : (
        <div className="divide-y divide-[var(--am-border-subtle)]">
          {downloadedFiles.map((file, idx) => {
            const baseName = file.fileName.replace(/\.[^.]+$/, '')
            const sepIdx = baseName.lastIndexOf(' - ')
            const fallbackTitle = sepIdx > 0 ? baseName.slice(0, sepIdx) : baseName
            const fallbackArtist = sepIdx > 0 ? baseName.slice(sepIdx + 3) : '本地音乐'
            const title = file.title || fallbackTitle
            const artist = file.artist || fallbackArtist
            const sizeMb = (file.size / 1024 / 1024).toFixed(1)
            return (
              <div
                key={file.filePath}
                onClick={() =>
                  onPlayLocal(file.filePath, title, artist, file.ext, file.size, file.album)
                }
                className="group flex items-center gap-3.5 px-3 py-2.5 rounded-lg cursor-pointer hover:bg-[var(--am-bg-surface-hover)] transition"
              >
                <span className="w-6 text-xs text-[var(--am-text-faint)] text-right tabular-nums shrink-0">
                  {idx + 1}
                </span>
                <div className="w-9 h-9 rounded-md bg-[var(--am-bg-surface)] ring-1 ring-[var(--am-border)] flex items-center justify-center text-[10px] font-bold text-[var(--am-accent)] shrink-0">
                  {file.ext}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-medium text-[var(--am-text-primary)] truncate">
                    {title}
                  </div>
                  <div className="text-xs text-[var(--am-text-muted)] truncate mt-0.5">
                    {artist}
                    {file.album ? ` · ${file.album}` : ''}
                  </div>
                </div>
                <span className="text-xs text-[var(--am-text-muted)] tabular-nums shrink-0">
                  {sizeMb} MB
                </span>
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity duration-150"
                >
                  <button
                    onClick={() => void window.electronAPI?.showItemInFolder(file.filePath)}
                    title="在文件夹中显示"
                    className="p-1.5 rounded-md text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => onDeleteFile(file)}
                    title="删除文件"
                    className="p-1.5 rounded-md text-[var(--am-text-muted)] hover:text-rose-500 hover:bg-[var(--am-bg-surface-hover)] am-press cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

type FollowListState = {
  uid: number
  list: UserProfile[]
  more: boolean
  loaded: boolean
  loading: boolean
  privacyBlocked?: boolean
  privacyMessage?: string
  error?: string
}

export function ProfileView({
  user,
  userDetail,
  userPlaylists,
  profileRecentSongs,
  profilePlayTimeMap,
  isSelf = true,
  currentUserId,
  canSeeFansOrFollows = true,
  fansOrFollowsPrivacyMessage,
  onViewAllRecords,
  onOpenPlaylist,
  onOpenUserProfile,
  onToggleFollowUser,
  onRemoveFollower,
  onCreatePlaylist,
  onDailySignin,
  renderSongList,
}: {
  user: UserProfile
  userDetail: UserDetailInfo | null
  userPlaylists: PlaylistSummary[]
  profileRecentSongs: Song[]
  profilePlayTimeMap?: Record<number, number>
  isSelf?: boolean
  currentUserId?: number
  canSeeFansOrFollows?: boolean
  fansOrFollowsPrivacyMessage?: string
  onViewAllRecords?: () => void
  onOpenPlaylist: (id: number) => void
  onOpenUserProfile?: (uid: number) => void
  onToggleFollowUser?: (targetUser: UserProfile, nextFollow: boolean) => Promise<boolean>
  onRemoveFollower?: (follower: UserProfile) => Promise<boolean>
  onCreatePlaylist?: () => void
  onDailySignin?: () => void
  renderSongList: RenderSongListFn
}) {
  const [profileTab, setProfileTab] = useState<'overview' | 'follows' | 'fans'>('overview')
  const [followsState, setFollowsState] = useState<FollowListState>({
    uid: user.userId,
    list: [],
    more: false,
    loaded: false,
    loading: false,
  })
  const [fansState, setFansState] = useState<FollowListState>({
    uid: user.userId,
    list: [],
    more: false,
    loaded: false,
    loading: false,
  })
  const [heroFollowBusy, setHeroFollowBusy] = useState(false)
  const [busyFollowUids, setBusyFollowUids] = useState<Record<number, boolean>>({})
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<number | null>(null)
  const [busyRemoveUids, setBusyRemoveUids] = useState<Record<number, boolean>>({})

  const loadRelationTab = useCallback(
    async (kind: 'follows' | 'fans', offset = 0) => {
      const targetUid = user.userId
      const setTargetState = kind === 'follows' ? setFollowsState : setFansState
      if (!isSelf && !canSeeFansOrFollows) {
        setTargetState({
          uid: targetUid,
          list: [],
          more: false,
          loaded: true,
          loading: false,
          privacyBlocked: true,
          privacyMessage: fansOrFollowsPrivacyMessage || '主人关闭了权限',
        })
        return
      }
      setTargetState((prev) => ({
        uid: targetUid,
        list: offset === 0 ? [] : prev.uid === targetUid ? prev.list : [],
        more: offset === 0 ? false : prev.more,
        loaded: offset === 0 ? false : prev.loaded,
        loading: true,
        privacyBlocked: false,
        privacyMessage: undefined,
        error: undefined,
      }))
      try {
        const fetchPage = kind === 'follows' ? getUserFollowsPage : getUserFollowedsPage
        const res = await fetchPage(targetUid, 36, offset, {
          checkPrivacy: !isSelf && offset === 0,
        })
        setTargetState((prev) => {
          if (prev.uid !== targetUid) return prev
          if (res.privacyBlocked) {
            return {
              uid: targetUid,
              list: [],
              more: false,
              loaded: true,
              loading: false,
              privacyBlocked: true,
              privacyMessage: res.privacyMessage || '主人关闭了权限',
            }
          }
          const merged =
            offset === 0
              ? res.users
              : [
                  ...prev.list,
                  ...res.users.filter((u) => !prev.list.some((old) => old.userId === u.userId)),
                ]
          return {
            uid: targetUid,
            list: merged,
            more: res.more,
            loaded: true,
            loading: false,
          }
        })
      } catch (err) {
        const msg =
          err instanceof Error && err.message === 'NEED_LOGIN'
            ? '请登录后查看列表'
            : err instanceof Error
              ? err.message
              : '加载列表失败'
        setTargetState((prev) =>
          prev.uid === targetUid ? { ...prev, loaded: true, loading: false, error: msg } : prev,
        )
      }
    },
    [user.userId, isSelf, canSeeFansOrFollows, fansOrFollowsPrivacyMessage],
  )

  const handleSelectProfileTab = useCallback(
    (nextTab: 'overview' | 'follows' | 'fans') => {
      setProfileTab(nextTab)
      setConfirmRemoveUid(null)
      if (
        nextTab === 'follows' &&
        (followsState.uid !== user.userId || (!followsState.loaded && !followsState.loading))
      ) {
        void loadRelationTab('follows', 0)
      } else if (
        nextTab === 'fans' &&
        (fansState.uid !== user.userId || (!fansState.loaded && !fansState.loading))
      ) {
        void loadRelationTab('fans', 0)
      }
    },
    [
      user.userId,
      followsState.uid,
      followsState.loaded,
      followsState.loading,
      fansState.uid,
      fansState.loaded,
      fansState.loading,
      loadRelationTab,
    ],
  )

  const handleHeroToggleFollow = async () => {
    if (!onToggleFollowUser || heroFollowBusy || isSelf) return
    const currentlyFollowed = Boolean(userDetail?.profile?.followed ?? user.followed)
    setHeroFollowBusy(true)
    try {
      await onToggleFollowUser(userDetail?.profile ?? user, !currentlyFollowed)
    } finally {
      setHeroFollowBusy(false)
    }
  }

  const handleCardToggleFollow = async (person: UserProfile, currentlyFollowed: boolean) => {
    if (!onToggleFollowUser || busyFollowUids[person.userId]) return
    const nextFollow = !currentlyFollowed
    setBusyFollowUids((prev) => ({ ...prev, [person.userId]: true }))
    try {
      const ok = await onToggleFollowUser(person, nextFollow)
      if (!ok) return
      setFollowsState((prev) => {
        if (prev.uid !== user.userId || !prev.loaded) return prev
        const exists = prev.list.some((item) => item.userId === person.userId)
        if (exists) {
          return {
            ...prev,
            list: prev.list.map((item) =>
              item.userId === person.userId ? { ...item, followed: nextFollow } : item,
            ),
          }
        }
        if (isSelf && nextFollow) {
          return {
            ...prev,
            list: [{ ...person, followed: true }, ...prev.list],
          }
        }
        return prev
      })
      setFansState((prev) => {
        if (prev.uid !== user.userId || !prev.loaded) return prev
        return {
          ...prev,
          list: prev.list.map((item) =>
            item.userId === person.userId
              ? { ...item, followed: nextFollow, mutual: nextFollow }
              : item,
          ),
        }
      })
    } finally {
      setBusyFollowUids((prev) => {
        const next = { ...prev }
        delete next[person.userId]
        return next
      })
    }
  }

  const handleCardRemoveFollower = async (follower: UserProfile) => {
    if (!onRemoveFollower || busyRemoveUids[follower.userId]) return
    setBusyRemoveUids((prev) => ({ ...prev, [follower.userId]: true }))
    try {
      const ok = await onRemoveFollower(follower)
      if (!ok) return
      setConfirmRemoveUid((prev) => (prev === follower.userId ? null : prev))
      setFansState((prev) =>
        prev.uid === user.userId
          ? { ...prev, list: prev.list.filter((item) => item.userId !== follower.userId) }
          : prev,
      )
      if (isSelf && follower.followed) {
        setFollowsState((prev) =>
          prev.uid === user.userId
            ? { ...prev, list: prev.list.filter((item) => item.userId !== follower.userId) }
            : prev,
        )
      }
    } finally {
      setBusyRemoveUids((prev) => {
        const next = { ...prev }
        delete next[follower.userId]
        return next
      })
    }
  }

  const createdPlaylists = userPlaylists.filter(
    (p) => p.creator?.userId === undefined || p.creator.userId === user.userId,
  )
  const collectedPlaylists = userPlaylists.filter(
    (p) => p.creator?.userId !== undefined && p.creator.userId !== user.userId,
  )
  const followsCount = userDetail?.profile?.follows ?? user.follows ?? 0
  const fansCount = userDetail?.profile?.followeds ?? user.followeds ?? 0
  const isProfileFollowed = Boolean(userDetail?.profile?.followed ?? user.followed)
  const isProfileMutual = Boolean(userDetail?.profile?.mutual ?? user.mutual)

  return (
    <div className="w-full space-y-8">
      <div className="relative rounded-2xl overflow-hidden bg-[var(--am-hero-bg)] border border-[var(--am-border)] p-7 flex flex-col sm:flex-row items-center gap-7">
        {(userDetail?.profile?.backgroundUrl || user.avatarUrl) && (
          <div
            className="absolute inset-0 bg-cover bg-center scale-125 blur-3xl pointer-events-none"
            style={{
              backgroundImage: `url(${normalizeImgUrl(
                userDetail?.profile?.backgroundUrl ?? user.avatarUrl,
                '120y120',
              )})`,
              opacity: 'var(--am-hero-img-opacity)',
            }}
          />
        )}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ backgroundImage: 'var(--am-hero-scrim)' }}
        />
        <SmoothImage
          src={normalizeImgUrl(user.avatarUrl, '300y300')}
          alt={user.nickname}
          wrapperClassName="relative z-10 w-36 h-36 rounded-full ring-2 ring-[var(--am-border)] shrink-0"
          className="w-full h-full object-cover"
        />
        <div className="relative z-10 min-w-0 flex-1 text-center sm:text-left">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mb-1.5">
            <span className="text-[11px] font-semibold text-[var(--am-text-muted)]">个人主页</span>
            {userDetail?.level !== undefined && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] text-[10px] font-semibold text-[var(--am-text-primary)]">
                Lv.{userDetail.level}
              </span>
            )}
            {(user.vipType ?? 0) > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[rgba(var(--am-accent-rgb),0.16)] text-[10px] font-bold text-[var(--am-accent)]">
                黑胶会员
              </span>
            )}
          </div>
          <h1 className="text-3xl font-bold text-[var(--am-text-primary)] tracking-tight">
            {user.nickname}
          </h1>
          {userDetail?.profile?.signature && (
            <p className="text-xs text-[var(--am-text-secondary)] mt-2 max-w-2xl line-clamp-2">
              {userDetail.profile.signature}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center justify-center sm:justify-start gap-5 text-xs text-[var(--am-text-muted)]">
            <button
              type="button"
              onClick={() => handleSelectProfileTab('follows')}
              className="hover:text-[var(--am-text-primary)] transition cursor-pointer"
            >
              关注 <strong className="text-[var(--am-text-primary)]">{followsCount}</strong>
            </button>
            <button
              type="button"
              onClick={() => handleSelectProfileTab('fans')}
              className="hover:text-[var(--am-text-primary)] transition cursor-pointer"
            >
              粉丝 <strong className="text-[var(--am-text-primary)]">{fansCount}</strong>
            </button>
            <span>
              累计听歌{' '}
              <strong className="text-[var(--am-text-primary)]">
                {userDetail?.listenSongs ?? 0}
              </strong>{' '}
              首
            </span>
          </div>
          {!isSelf && onToggleFollowUser && (
            <div className="mt-4 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
              <button
                type="button"
                onClick={() => void handleHeroToggleFollow()}
                disabled={heroFollowBusy}
                className={`h-8 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 am-press cursor-pointer disabled:opacity-60 transition ${
                  isProfileFollowed
                    ? 'bg-[rgba(var(--am-accent-rgb),0.14)] hover:bg-[rgba(var(--am-accent-rgb),0.22)] text-[var(--am-accent)] border border-[rgba(var(--am-accent-rgb),0.3)]'
                    : 'bg-[var(--am-accent)] hover:brightness-110 text-[var(--am-accent-fg)]'
                }`}
              >
                {heroFollowBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isProfileFollowed ? (
                  <UserCheck className="w-3.5 h-3.5" />
                ) : (
                  <UserPlus className="w-3.5 h-3.5" />
                )}
                {isProfileFollowed ? (isProfileMutual ? '互相关注' : '已关注') : '关注'}
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 flex-wrap">
        <SegmentedTabs<'overview' | 'follows' | 'fans'>
          items={[
            { value: 'overview', label: '主页概览' },
            { value: 'follows', label: `关注 (${followsCount})` },
            { value: 'fans', label: `粉丝 (${fansCount})` },
          ]}
          value={profileTab}
          onChange={handleSelectProfileTab}
          ariaLabel="个人主页标签"
        />
      </div>

      {profileTab === 'overview' && (
        <>
          {profileRecentSongs.length > 0 && (
            <section>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-[19px] font-bold tracking-tight text-[var(--am-text-primary)]">
                  最近常听
                </h2>
                {onViewAllRecords && (
                  <button
                    onClick={onViewAllRecords}
                    className="text-xs text-[var(--am-accent)] hover:opacity-80 cursor-pointer"
                  >
                    查看完整记录
                  </button>
                )}
              </div>
              {renderSongList(profileRecentSongs.slice(0, 10), undefined, profilePlayTimeMap)}
            </section>
          )}

          <section className="space-y-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[19px] font-bold tracking-tight text-[var(--am-text-primary)]">
                {isSelf
                  ? `我创建的歌单 (${createdPlaylists.length})`
                  : `TA 创建的歌单 (${createdPlaylists.length})`}
              </h2>
              <div className="flex items-center gap-2">
                {isSelf && onDailySignin && (
                  <button
                    type="button"
                    onClick={onDailySignin}
                    className="h-8 px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-semibold text-[var(--am-text-primary)] am-press cursor-pointer"
                  >
                    每日签到
                  </button>
                )}
                {isSelf && onCreatePlaylist && (
                  <button
                    type="button"
                    onClick={onCreatePlaylist}
                    className="h-8 px-3 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] inline-flex items-center gap-1.5 am-press cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> 新建歌单
                  </button>
                )}
              </div>
            </div>
            {createdPlaylists.length > 0 ? (
              <PlaylistGrid items={createdPlaylists} onSelect={onOpenPlaylist} />
            ) : (
              <p className="text-xs text-[var(--am-text-faint)] py-6">暂无创建的歌单</p>
            )}

            {collectedPlaylists.length > 0 && (
              <div className="pt-2">
                <h2 className="text-[19px] font-bold tracking-tight text-[var(--am-text-primary)] mb-4">
                  {isSelf
                    ? `我收藏的歌单 (${collectedPlaylists.length})`
                    : `TA 收藏的歌单 (${collectedPlaylists.length})`}
                </h2>
                <PlaylistGrid items={collectedPlaylists} onSelect={onOpenPlaylist} />
              </div>
            )}
          </section>
        </>
      )}

      {(profileTab === 'follows' || profileTab === 'fans') && (() => {
        const currentState = profileTab === 'follows' ? followsState : fansState
        const isFollowTab = profileTab === 'follows'
        const list = currentState.uid === user.userId ? currentState.list : []
        const isInitialLoading = currentState.loading && list.length === 0
        return (
          <section className="space-y-4">
            {isInitialLoading ? (
              <div className="py-16 flex items-center justify-center gap-2 text-xs text-[var(--am-text-muted)]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>正在加载{isFollowTab ? '关注列表' : '粉丝列表'}...</span>
              </div>
            ) : currentState.privacyBlocked ? (
              <div className="py-16 px-6 rounded-2xl border border-dashed border-[var(--am-border)] bg-[var(--am-bg-card)]/40 text-center space-y-2.5">
                <div className="w-11 h-11 rounded-full bg-[var(--am-bg-surface)] border border-[var(--am-border)] flex items-center justify-center mx-auto">
                  <Lock className="w-5 h-5 text-[var(--am-text-muted)]" />
                </div>
                <div className="text-sm font-semibold text-[var(--am-text-primary)]">
                  {isFollowTab ? '关注列表不可见' : '粉丝列表不可见'}
                </div>
                <p className="text-xs text-[var(--am-text-muted)]">
                  {currentState.privacyMessage || '由于对方隐私设置，暂不支持查看'}
                </p>
              </div>
            ) : currentState.error && list.length === 0 ? (
              <div className="py-16 px-6 rounded-2xl border border-dashed border-[var(--am-border)] text-center space-y-3">
                <Users className="w-7 h-7 text-[var(--am-text-faint)] mx-auto" />
                <p className="text-xs text-[var(--am-text-muted)]">{currentState.error}</p>
                <button
                  type="button"
                  onClick={() => void loadRelationTab(isFollowTab ? 'follows' : 'fans', 0)}
                  className="h-8 px-4 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-xs font-medium text-[var(--am-text-primary)] am-press cursor-pointer"
                >
                  重新加载
                </button>
              </div>
            ) : list.length === 0 ? (
              <div className="py-16 rounded-2xl border border-dashed border-[var(--am-border)] text-center space-y-2">
                <Users className="w-7 h-7 text-[var(--am-text-faint)] mx-auto" />
                <p className="text-xs text-[var(--am-text-faint)]">
                  {isFollowTab ? '暂无关注的人' : '暂无粉丝'}
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {list.map((person) => {
                    const isSelfCard = currentUserId !== undefined && person.userId === currentUserId
                    const isPersonFollowed =
                      isSelf && isFollowTab
                        ? (person.followed ?? true)
                        : Boolean(person.followed)
                    const isPersonMutual = Boolean(
                      person.mutual || (isSelf && !isFollowTab && isPersonFollowed),
                    )
                    const isFollowBusy = Boolean(busyFollowUids[person.userId])
                    const isRemoveBusy = Boolean(busyRemoveUids[person.userId])
                    const isConfirmingRemove = confirmRemoveUid === person.userId
                    return (
                      <div
                        key={person.userId}
                        role={onOpenUserProfile ? 'button' : undefined}
                        tabIndex={onOpenUserProfile ? 0 : undefined}
                        onClick={() => onOpenUserProfile?.(person.userId)}
                        onKeyDown={(e) => {
                          if (onOpenUserProfile && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault()
                            onOpenUserProfile(person.userId)
                          }
                        }}
                        className={`flex items-center gap-3 p-3 rounded-xl bg-[var(--am-bg-card)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-left transition min-w-0 ${
                          onOpenUserProfile ? 'cursor-pointer' : ''
                        }`}
                      >
                        <SmoothImage
                          src={normalizeImgUrl(person.avatarUrl, '120y120')}
                          alt={person.nickname}
                          thumbSize={96}
                          wrapperClassName="w-11 h-11 rounded-full ring-1 ring-[var(--am-border)] shrink-0 overflow-hidden"
                          className="w-full h-full object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[13px] font-semibold text-[var(--am-text-primary)] truncate">
                              {person.nickname}
                            </span>
                            {isPersonMutual && (
                              <span className="px-1.5 py-0.5 rounded text-[9.5px] font-medium bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)] shrink-0">
                                互关
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5">
                            {person.signature || '这个人很懒，什么都没写'}
                          </p>
                        </div>
                        {!isSelfCard && (onToggleFollowUser || (isSelf && !isFollowTab && onRemoveFollower)) && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-1.5 shrink-0"
                          >
                            {!isConfirmingRemove && onToggleFollowUser && (
                              <button
                                type="button"
                                disabled={isFollowBusy}
                                onClick={() => void handleCardToggleFollow(person, isPersonFollowed)}
                                className={`h-7 px-2.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 am-press cursor-pointer disabled:opacity-50 transition ${
                                  isPersonFollowed
                                    ? 'bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[var(--am-text-secondary)]'
                                    : 'bg-[rgba(var(--am-accent-rgb),0.14)] hover:bg-[rgba(var(--am-accent-rgb),0.22)] border border-[rgba(var(--am-accent-rgb),0.25)] text-[var(--am-accent)]'
                                }`}
                              >
                                {isFollowBusy ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : isPersonFollowed ? (
                                  <Check className="w-3 h-3" />
                                ) : (
                                  <UserPlus className="w-3 h-3" />
                                )}
                                {isPersonFollowed ? '已关注' : !isFollowTab && isSelf ? '回关' : '关注'}
                              </button>
                            )}
                            {isSelf && !isFollowTab && onRemoveFollower && (
                              isConfirmingRemove ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={isRemoveBusy}
                                    onClick={() => void handleCardRemoveFollower(person)}
                                    title={
                                      person.followed
                                        ? '移除后对方将不再关注你，互关关系也会一并解除'
                                        : '确定移除该粉丝'
                                    }
                                    className="h-7 px-2.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-white text-[11px] font-medium inline-flex items-center gap-1 am-press cursor-pointer disabled:opacity-50"
                                  >
                                    {isRemoveBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                                    确认移除
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isRemoveBusy}
                                    onClick={() => setConfirmRemoveUid(null)}
                                    className="h-7 px-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[11px] text-[var(--am-text-secondary)] am-press cursor-pointer disabled:opacity-50"
                                  >
                                    取消
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isRemoveBusy}
                                  onClick={() => setConfirmRemoveUid(person.userId)}
                                  title="移除粉丝"
                                  className="h-7 w-7 rounded-lg bg-[var(--am-bg-surface)] hover:bg-rose-500/12 hover:text-rose-500 border border-[var(--am-border)] text-[var(--am-text-muted)] inline-flex items-center justify-center transition am-press cursor-pointer disabled:opacity-50"
                                >
                                  <UserMinus className="w-3.5 h-3.5" />
                                </button>
                              )
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
                {currentState.more && (
                  <div className="pt-2 flex justify-center">
                    <button
                      type="button"
                      disabled={currentState.loading}
                      onClick={() =>
                        void loadRelationTab(isFollowTab ? 'follows' : 'fans', list.length)
                      }
                      className="h-8 px-4 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-xs font-medium text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] disabled:opacity-50 am-press cursor-pointer inline-flex items-center gap-1.5"
                    >
                      {currentState.loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      加载更多
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        )
      })()}
    </div>
  )
}

export function DailyRecommendView({
  songs,
  onPlayAll,
  renderSongList,
}: {
  songs: Song[]
  onPlayAll: () => void
  renderSongList: RenderSongListFn
}) {
  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
            每日推荐
          </h1>
          <p className="text-xs text-[var(--am-text-muted)] mt-1">根据你的音乐口味每日更新</p>
        </div>
        {songs.length > 0 && (
          <button
            onClick={onPlayAll}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-[13px] font-semibold text-[var(--am-accent-fg)] cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" /> 播放全部
          </button>
        )}
      </div>
      {renderSongList(songs)}
    </div>
  )
}

export function PersonalFmView({
  songs,
  onRefreshFm,
  onTrashFm,
  renderSongList,
}: {
  songs: Song[]
  onRefreshFm: () => void
  onTrashFm?: (song: Song) => void
  renderSongList: RenderSongListFn
}) {
  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
            私人 FM
          </h1>
          <p className="text-xs text-[var(--am-text-muted)] mt-1">
            专属你的个性化电台 · 悬停歌曲可点击不喜欢移入垃圾桶
          </p>
        </div>
        <button
          onClick={onRefreshFm}
          className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-[13px] font-semibold text-[var(--am-accent-fg)] cursor-pointer"
        >
          <Radio className="w-3.5 h-3.5" /> 换一批 FM
        </button>
      </div>
      {renderSongList(songs, undefined, undefined, { onTrashFm })}
    </div>
  )
}

export function CloudMusicView({
  songs,
  onDeleteCloud,
  renderSongList,
}: {
  songs: Song[]
  onDeleteCloud?: (song: Song) => void
  renderSongList: RenderSongListFn
}) {
  return (
    <div className="w-full">
      <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)] mb-6">
        音乐云盘 ({songs.length})
      </h1>
      {songs.length === 0 ? (
        <p className="text-sm text-[var(--am-text-faint)] py-16 text-center">云盘暂无歌曲</p>
      ) : (
        renderSongList(songs, undefined, undefined, { onDeleteCloud })
      )}
    </div>
  )
}

export function RecordView({
  recordType,
  recentSongs,
  recentPlayTimeMap,
  recordSongs,
  onSelectTab,
  renderSongList,
}: {
  recordType: RecordTab
  recentSongs: Song[]
  recentPlayTimeMap: Record<number, number>
  recordSongs: Song[]
  onSelectTab: (tab: RecordTab) => void
  renderSongList: RenderSongListFn
}) {
  const activeSongs = recordType === 'recent' ? recentSongs : recordSongs
  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
          {recordType === 'recent' ? '最近播放' : '听歌排行'}
        </h1>
        <SegmentedTabs<RecordTab>
          items={[
            { value: 'recent', label: '最近播放' },
            { value: 1, label: '最近一周' },
            { value: 0, label: '所有时间' },
          ]}
          value={recordType}
          onChange={onSelectTab}
          ariaLabel="播放记录范围"
        />
      </div>
      {activeSongs.length === 0 ? (
        <p className="text-sm text-[var(--am-text-faint)] py-16 text-center">
          暂无播放记录，去播放几首歌吧
        </p>
      ) : recordType === 'recent' ? (
        renderSongList(recentSongs, undefined, recentPlayTimeMap)
      ) : (
        renderSongList(recordSongs)
      )}
    </div>
  )
}

export function PodcastsView({
  subRadios,
  hotRadios,
  onOpenPodcast,
}: {
  subRadios: DjRadio[]
  hotRadios: DjRadio[]
  onOpenPodcast: (radio: DjRadio) => void
}) {
  return (
    <div className="space-y-9 w-full">
      <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
        我的播客
      </h1>
      <section>
        <h2 className="text-[18px] font-bold text-[var(--am-text-primary)] mb-4">
          订阅的播客 ({subRadios.length})
        </h2>
        {subRadios.length === 0 ? (
          <p className="text-sm text-[var(--am-text-faint)] py-10 text-center rounded-xl border border-dashed border-[var(--am-border)]">
            暂无订阅的播客
          </p>
        ) : (
          <RadioGrid items={subRadios} onSelect={onOpenPodcast} />
        )}
      </section>

      {hotRadios.length > 0 && (
        <section>
          <h2 className="text-[18px] font-bold text-[var(--am-text-primary)] mb-4">热门播客</h2>
          <RadioGrid items={hotRadios} onSelect={onOpenPodcast} />
        </section>
      )}
    </div>
  )
}

export function SublistView({
  subAlbums,
  subArtists,
  onOpenAlbum,
  onOpenArtist,
}: {
  subAlbums: Album[]
  subArtists: Artist[]
  onOpenAlbum: (id: number) => void
  onOpenArtist: (id: number) => void
}) {
  return (
    <div className="space-y-9 w-full">
      <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
        我的收藏
      </h1>
      <section>
        <h2 className="text-[18px] font-bold text-[var(--am-text-primary)] mb-4">
          收藏的专辑 ({subAlbums.length})
        </h2>
        <AlbumGrid items={subAlbums} onSelect={onOpenAlbum} />
      </section>
      <section>
        <h2 className="text-[18px] font-bold text-[var(--am-text-primary)] mb-4">
          收藏的歌手 ({subArtists.length})
        </h2>
        <ArtistGrid items={subArtists} onSelect={onOpenArtist} />
      </section>
    </div>
  )
}

export function SearchView({
  searchTab,
  searchResults,
  onSelectTab,
  onOpenAlbum,
  onOpenArtist,
  onOpenPlaylist,
  onOpenMv,
  onOpenPodcast,
  onOpenUserProfile,
  onPlaySong,
  renderSongList,
}: {
  searchTab: SearchTab
  searchResults: SearchResultsState
  onSelectTab: (tab: SearchTab) => void
  onOpenAlbum: (id: number) => void
  onOpenArtist: (id: number) => void
  onOpenPlaylist: (id: number) => void
  onOpenMv: (mvId: number) => void
  onOpenPodcast: (radio: DjRadio) => void
  onOpenUserProfile: (uid: number) => void
  onPlaySong: (song: Song, queue: Song[]) => void
  renderSongList: RenderSongListFn
}) {
  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">
          搜索结果
        </h1>
        <SegmentedTabs<SearchTab>
          items={[
            { value: 1, label: '单曲' },
            { value: 10, label: '专辑' },
            { value: 100, label: '歌手' },
            { value: 1000, label: '歌单' },
            { value: 1004, label: 'MV' },
            { value: 1006, label: '歌词' },
            { value: 1009, label: '播客' },
            { value: 1002, label: '用户' },
          ]}
          value={searchTab}
          onChange={onSelectTab}
          ariaLabel="搜索结果分类"
        />
      </div>

      {searchTab === 1 && renderSongList(searchResults.songs)}
      {searchTab === 10 && <AlbumGrid items={searchResults.albums} onSelect={onOpenAlbum} />}
      {searchTab === 100 && <ArtistGrid items={searchResults.artists} onSelect={onOpenArtist} />}
      {searchTab === 1000 && (
        <PlaylistGrid items={searchResults.playlists} onSelect={onOpenPlaylist} />
      )}
      {searchTab === 1004 && <MvGrid items={searchResults.mvs} onSelect={onOpenMv} />}
      {searchTab === 1006 && (
        <div className="space-y-3">
          {searchResults.lyricSongs.length === 0 ? (
            <p className="text-sm text-[var(--am-text-faint)] py-14 text-center">未找到匹配歌词</p>
          ) : (
            searchResults.lyricSongs.map((s) => (
              <div
                key={s.id}
                onClick={() => onPlaySong(s, searchResults.lyricSongs)}
                className="p-4 rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border)] hover:border-[var(--am-accent)]/40 cursor-pointer transition space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-[var(--am-text-primary)] truncate">
                    {s.name}
                  </div>
                  <span className="text-xs text-[var(--am-text-muted)] shrink-0">
                    {(s.ar ?? s.artists ?? []).map((a) => a.name).join(' / ')}
                  </span>
                </div>
                {s.lyrics?.txt && (
                  <p className="text-xs text-[var(--am-text-muted)] whitespace-pre-line line-clamp-4 leading-relaxed">
                    {s.lyrics.txt}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      )}
      {searchTab === 1009 && <RadioGrid items={searchResults.djRadios} onSelect={onOpenPodcast} />}
      {searchTab === 1002 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-5">
          {searchResults.users.map((u) => (
            <button
              key={u.userId}
              type="button"
              onClick={() => onOpenUserProfile(u.userId)}
              className="group text-center cursor-pointer"
            >
              <div className="aspect-square rounded-full overflow-hidden bg-[var(--am-bg-surface)] mb-2 ring-1 ring-[var(--am-border)] group-hover:ring-[var(--am-accent)] transition mx-auto">
                <SmoothImage
                  src={normalizeImgUrl(u.avatarUrl, '160y160')}
                  alt={u.nickname}
                  thumbSize={160}
                  wrapperClassName="w-full h-full rounded-full"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="text-xs font-medium text-[var(--am-text-primary)] truncate">
                {u.nickname}
              </div>
              {u.signature && (
                <div className="text-[11px] text-[var(--am-text-faint)] truncate mt-0.5">
                  {u.signature}
                </div>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
