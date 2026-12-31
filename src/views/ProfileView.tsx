import { useCallback, useEffect, useState } from 'react'
import {
  Award,
  Check,
  Clock,
  Disc3,
  FileText,
  FolderOpen,
  History,
  Loader2,
  Lock,
  Plus,
  Radio,
  Upload,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
} from '../icons'
import {
  getRelationPage,
  getSubAlbums,
  getSubDjRadios,
  getTotalListenMinutes,
  getUserBadgeSummary,
  getUserEvents,
  getVipInfo,
  normalizeImgUrl,
  toggleLikeDynamic,
  type Album,
  type DjRadio,
  type DynamicEventItem,
  type PlaylistSummary,
  type Song,
  type UserBadgeSummary,
  type UserDetailInfo,
  type UserProfile,
  type UserVipInfo,
} from '../api/netease'
import type { ProfileSubTab } from '../components/AccountPopover'
import type { CommentTarget } from '../components/CommentDrawer'
import { DynamicEventCard } from '../components/DynamicEventCard'
import { AlbumGrid, PlaylistGrid, RadioGrid } from '../components/MediaGrids'
import { SegmentedTabs } from '../components/SegmentedTabs'
import { SmoothImage } from '../components/SmoothImage'
import { showToastMessage } from '../store/toastStore'
import type { ViewMode } from '../types/view'
import type { RenderSongListFn } from './types'

type MusicSubFilter = 'recent' | 'created' | 'collected' | 'albums'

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

type NotesListState = {
  uid: number
  list: DynamicEventItem[]
  lasttime: number
  more: boolean
  loaded: boolean
  loading: boolean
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
  initialTab = 'overview',
  onViewAllRecords,
  onNavigate,
  onOpenVip,
  onOpenLevel,
  onPlaySong,
  onOpenAlbum,
  onOpenPodcast,
  onOpenPlaylist,
  onOpenUserProfile,
  onOpenComments,
  onToggleFollowUser,
  onRemoveFollower,
  onCreatePlaylist,
  onDailySignin,
  onOpenListeningReport,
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
  initialTab?: ProfileSubTab
  onViewAllRecords?: () => void
  onNavigate?: (view: ViewMode) => void
  onOpenVip?: () => void
  onOpenLevel?: () => void
  onPlaySong?: (song: Song) => void
  onOpenAlbum?: (id: number) => void
  onOpenPodcast?: (radio: DjRadio) => void
  onOpenPlaylist: (id: number) => void
  onOpenUserProfile?: (uid: number) => void
  onOpenComments?: (target: CommentTarget) => void
  onToggleFollowUser?: (targetUser: UserProfile, nextFollow: boolean) => Promise<boolean>
  onRemoveFollower?: (follower: UserProfile) => Promise<boolean>
  onCreatePlaylist?: () => void
  onDailySignin?: () => void
  onOpenListeningReport?: () => void
  renderSongList: RenderSongListFn
}) {
  const [profileTab, setProfileTab] = useState<ProfileSubTab>(initialTab)
  const [musicFilter, setMusicFilter] = useState<MusicSubFilter>('recent')
  const [vipInfo, setVipInfo] = useState<UserVipInfo | null>(null)
  const [badgeSummary, setBadgeSummary] = useState<UserBadgeSummary | null>(null)
  const [totalListenMinutes, setTotalListenMinutes] = useState<number | null>(null)
  const [subAlbums, setSubAlbums] = useState<{ loaded: boolean; loading: boolean; items: Album[] }>({
    loaded: false,
    loading: false,
    items: [],
  })
  const [subRadios, setSubRadios] = useState<{ loaded: boolean; loading: boolean; items: DjRadio[] }>({
    loaded: false,
    loading: false,
    items: [],
  })

  const [notesState, setNotesState] = useState<NotesListState>(() => ({
    uid: user.userId,
    list: [],
    lasttime: -1,
    more: false,
    loaded: false,
    loading: initialTab === 'notes',
  }))
  const [likedOverrides, setLikedOverrides] = useState<Record<string, { liked: boolean; count: number }>>({})
  const [followsState, setFollowsState] = useState<FollowListState>(() => ({
    uid: user.userId,
    list: [],
    more: false,
    loaded: initialTab === 'follows' && !isSelf && !canSeeFansOrFollows,
    loading: initialTab === 'follows' && (isSelf || canSeeFansOrFollows),
    privacyBlocked: initialTab === 'follows' && !isSelf && !canSeeFansOrFollows,
    privacyMessage:
      initialTab === 'follows' && !isSelf && !canSeeFansOrFollows
        ? fansOrFollowsPrivacyMessage || '主人关闭了权限'
        : undefined,
  }))
  const [fansState, setFansState] = useState<FollowListState>(() => ({
    uid: user.userId,
    list: [],
    more: false,
    loaded: initialTab === 'fans' && !isSelf && !canSeeFansOrFollows,
    loading: initialTab === 'fans' && (isSelf || canSeeFansOrFollows),
    privacyBlocked: initialTab === 'fans' && !isSelf && !canSeeFansOrFollows,
    privacyMessage:
      initialTab === 'fans' && !isSelf && !canSeeFansOrFollows
        ? fansOrFollowsPrivacyMessage || '主人关闭了权限'
        : undefined,
  }))
  const [heroFollowBusy, setHeroFollowBusy] = useState(false)
  const [busyFollowUids, setBusyFollowUids] = useState<Record<number, boolean>>({})
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<number | null>(null)
  const [busyRemoveUids, setBusyRemoveUids] = useState<Record<number, boolean>>({})

  const activeProfile = userDetail?.profile ?? user

  useEffect(() => {
    let active = true
    void getUserBadgeSummary(user.userId, activeProfile)
      .then((res) => {
        if (active) setBadgeSummary(res)
      })
      .catch(() => {})
    if (isSelf) {
      void Promise.all([
        getVipInfo().catch(() => null),
        getTotalListenMinutes().catch(() => null),
      ]).then(([vip, mins]) => {
        if (!active) return
        if (vip) setVipInfo(vip)
        if (mins !== null) setTotalListenMinutes(mins)
      })
    }
    return () => {
      active = false
    }
  }, [user.userId, isSelf, activeProfile])

  const loadSubAlbums = useCallback(() => {
    if (!isSelf || subAlbums.loaded || subAlbums.loading) return
    setSubAlbums((prev) => ({ ...prev, loading: true }))
    void getSubAlbums()
      .then((items) => setSubAlbums({ loaded: true, loading: false, items }))
      .catch(() => setSubAlbums({ loaded: true, loading: false, items: [] }))
  }, [isSelf, subAlbums.loaded, subAlbums.loading])

  const loadSubRadios = useCallback(() => {
    if (!isSelf || subRadios.loaded || subRadios.loading) return
    setSubRadios((prev) => ({ ...prev, loading: true }))
    void getSubDjRadios(100, 0)
      .then((items) => setSubRadios({ loaded: true, loading: false, items }))
      .catch(() => setSubRadios({ loaded: true, loading: false, items: [] }))
  }, [isSelf, subRadios.loaded, subRadios.loading])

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
        const res = await getRelationPage(targetUid, kind, 36, offset, !isSelf)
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

  const loadNotesTab = useCallback(
    async (lasttime = -1) => {
      const targetUid = user.userId
      setNotesState((prev) => ({
        uid: targetUid,
        list: lasttime === -1 ? [] : prev.uid === targetUid ? prev.list : [],
        lasttime: lasttime === -1 ? -1 : prev.lasttime,
        more: lasttime === -1 ? false : prev.more,
        loaded: lasttime === -1 ? false : prev.loaded,
        loading: true,
        error: undefined,
      }))
      try {
        const res = await getUserEvents(targetUid, 25, lasttime)
        setNotesState((prev) => {
          if (prev.uid !== targetUid) return prev
          const merged =
            lasttime === -1
              ? res.events
              : [
                  ...prev.list,
                  ...res.events.filter((ev) => !prev.list.some((old) => old.id === ev.id)),
                ]
          return {
            uid: targetUid,
            list: merged,
            lasttime: res.lasttime,
            more: res.more,
            loaded: true,
            loading: false,
          }
        })
      } catch (err) {
        const msg =
          err instanceof Error && err.message === 'NEED_LOGIN'
            ? '请登录后查看笔记与动态'
            : err instanceof Error
              ? err.message
              : '加载笔记失败'
        setNotesState((prev) =>
          prev.uid === targetUid ? { ...prev, loaded: true, loading: false, error: msg } : prev,
        )
      }
    },
    [user.userId],
  )

  const handleLikeEvent = async (ev: DynamicEventItem) => {
    const threadId = ev.info?.threadId
    if (!threadId) return
    const curLiked = likedOverrides[threadId]?.liked ?? Boolean(ev.info?.liked)
    const curCount = likedOverrides[threadId]?.count ?? (ev.info?.likedCount ?? 0)
    const nextLiked = !curLiked
    try {
      const ok = await toggleLikeDynamic(threadId, nextLiked)
      if (ok) {
        setLikedOverrides((prev) => ({
          ...prev,
          [threadId]: {
            liked: nextLiked,
            count: Math.max(0, curCount + (nextLiked ? 1 : -1)),
          },
        }))
      }
    } catch {
      showToastMessage('点赞动态失败')
    }
  }

  useEffect(() => {
    if (initialTab !== 'notes') return
    let active = true
    const targetUid = user.userId
    void getUserEvents(targetUid, 25, -1)
      .then((res) => {
        if (!active) return
        setNotesState({
          uid: targetUid,
          list: res.events,
          lasttime: res.lasttime,
          more: res.more,
          loaded: true,
          loading: false,
        })
      })
      .catch((err) => {
        if (!active) return
        const msg =
          err instanceof Error && err.message === 'NEED_LOGIN'
            ? '请登录后查看笔记与动态'
            : err instanceof Error
              ? err.message
              : '加载笔记失败'
        setNotesState((prev) =>
          prev.uid === targetUid ? { ...prev, loaded: true, loading: false, error: msg } : prev,
        )
      })
    return () => {
      active = false
    }
  }, [initialTab, user.userId])

  useEffect(() => {
    if ((initialTab !== 'follows' && initialTab !== 'fans') || (!isSelf && !canSeeFansOrFollows)) {
      return
    }
    let active = true
    const targetUid = user.userId
    const setTargetState = initialTab === 'follows' ? setFollowsState : setFansState
    void getRelationPage(targetUid, initialTab, 36, 0, !isSelf)
      .then((res) => {
        if (!active) return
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
          return {
            uid: targetUid,
            list: res.users,
            more: res.more,
            loaded: true,
            loading: false,
          }
        })
      })
      .catch((err) => {
        if (!active) return
        const msg =
          err instanceof Error && err.message === 'NEED_LOGIN'
            ? '请登录后查看列表'
            : err instanceof Error
              ? err.message
              : '加载列表失败'
        setTargetState((prev) =>
          prev.uid === targetUid ? { ...prev, loaded: true, loading: false, error: msg } : prev,
        )
      })
    return () => {
      active = false
    }
  }, [initialTab, user.userId, isSelf, canSeeFansOrFollows])

  const handleSelectProfileTab = useCallback(
    (nextTab: ProfileSubTab) => {
      setProfileTab(nextTab)
      setConfirmRemoveUid(null)
      if (nextTab === 'podcasts') {
        loadSubRadios()
      } else if (
        nextTab === 'notes' &&
        (notesState.uid !== user.userId || (!notesState.loaded && !notesState.loading))
      ) {
        void loadNotesTab(-1)
      } else if (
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
      notesState.uid,
      notesState.loaded,
      notesState.loading,
      followsState.uid,
      followsState.loaded,
      followsState.loading,
      fansState.uid,
      fansState.loaded,
      fansState.loading,
      loadNotesTab,
      loadRelationTab,
      loadSubRadios,
    ],
  )

  const handleSelectMusicFilter = (next: MusicSubFilter) => {
    setMusicFilter(next)
    if (next === 'albums') loadSubAlbums()
  }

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
  const eventCount = userDetail?.profile?.eventCount ?? user.eventCount ?? 0
  const followsCount = userDetail?.profile?.follows ?? user.follows ?? 0
  const fansCount = userDetail?.profile?.followeds ?? user.followeds ?? 0
  const isProfileFollowed = Boolean(userDetail?.profile?.followed ?? user.followed)
  const isProfileMutual = Boolean(userDetail?.profile?.mutual ?? user.mutual)
  const vipBadgeLabel =
    vipInfo?.badgeLabel || ((user.vipType ?? 0) > 0 ? '黑胶会员' : '')
  const badgeLineParts = [
    badgeSummary && badgeSummary.medalCount > 0 ? `${badgeSummary.medalCount} 枚徽章` : '',
    badgeSummary?.identityTag || '',
    ...(badgeSummary?.tags ?? []),
  ].filter(Boolean)
  const totalHoursLabel =
    totalListenMinutes !== null && totalListenMinutes >= 60
      ? `${Math.floor(totalListenMinutes / 60).toLocaleString('zh-CN')} 小时`
      : null

  const tabItems: Array<{ value: ProfileSubTab; label: string }> = [
    { value: 'overview', label: '音乐' },
    ...(isSelf ? [{ value: 'podcasts' as const, label: '播客' }] : []),
    { value: 'notes', label: `笔记 (${eventCount})` },
    { value: 'follows', label: `关注 (${followsCount})` },
    { value: 'fans', label: `粉丝 (${fansCount})` },
  ]

  const shortcuts: Array<{ label: string; icon: React.ReactNode; onClick: () => void }> = isSelf
    ? [
        ...(onViewAllRecords
          ? [{ label: '最近', icon: <History className="w-3.5 h-3.5" />, onClick: onViewAllRecords }]
          : []),
        ...(onNavigate
          ? [
              {
                label: '本地',
                icon: <FolderOpen className="w-3.5 h-3.5" />,
                onClick: () => onNavigate('local'),
              },
              {
                label: '网盘',
                icon: <Upload className="w-3.5 h-3.5" />,
                onClick: () => onNavigate('cloud'),
              },
              {
                label: '收藏',
                icon: <Disc3 className="w-3.5 h-3.5" />,
                onClick: () => onNavigate('sublist'),
              },
            ]
          : []),
        ...(onOpenListeningReport
          ? [
              {
                label: '听歌足迹',
                icon: <Clock className="w-3.5 h-3.5" />,
                onClick: onOpenListeningReport,
              },
            ]
          : []),
      ]
    : []

  return (
    <div className="w-full space-y-7">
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
          wrapperClassName="relative z-10 w-32 h-32 rounded-full ring-2 ring-[var(--am-border)] shrink-0"
          className="w-full h-full object-cover"
        />
        <div className="relative z-10 min-w-0 flex-1 text-center sm:text-left">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <h1 className="text-[28px] font-bold text-[var(--am-text-primary)] tracking-[-0.02em] leading-tight">
              {user.nickname}
            </h1>
            {vipBadgeLabel && (
              <button
                type="button"
                disabled={!isSelf || !onOpenVip}
                onClick={() => onOpenVip?.()}
                className="px-2 py-0.5 rounded-full bg-[rgba(var(--am-accent-rgb),0.14)] border border-[rgba(var(--am-accent-rgb),0.26)] text-[10.5px] font-semibold text-[var(--am-accent)] cursor-pointer disabled:cursor-default transition hover:brightness-110"
              >
                {vipBadgeLabel}
              </button>
            )}
            {userDetail?.level !== undefined && (
              <button
                type="button"
                disabled={!isSelf || !onOpenLevel}
                onClick={() => onOpenLevel?.()}
                className="px-2 py-0.5 rounded-full bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] text-[10.5px] font-medium text-[var(--am-text-secondary)] cursor-pointer disabled:cursor-default transition hover:bg-[var(--am-bg-surface-hover)] tabular-nums"
              >
                Lv.{userDetail.level}
              </button>
            )}
          </div>

          {badgeLineParts.length > 0 && (
            <div className="mt-1.5 inline-flex flex-wrap items-center justify-center sm:justify-start gap-1.5 text-[12px] text-[var(--am-text-muted)]">
              <Award className="w-3.5 h-3.5 text-[var(--am-text-faint)] shrink-0" />
              <span>{badgeLineParts.join(' · ')}</span>
            </div>
          )}

          {userDetail?.profile?.signature && (
            <p className="text-[12px] text-[var(--am-text-secondary)] mt-1.5 max-w-2xl line-clamp-2">
              {userDetail.profile.signature}
            </p>
          )}

          <div className="mt-3.5 flex flex-wrap items-center justify-center sm:justify-start gap-x-5 gap-y-1.5 text-[12.5px] text-[var(--am-text-muted)] tabular-nums">
            <button
              type="button"
              onClick={() => handleSelectProfileTab('follows')}
              className="hover:text-[var(--am-text-primary)] transition cursor-pointer"
            >
              <strong className="text-[var(--am-text-primary)] font-semibold">{followsCount}</strong> 关注
            </button>
            <button
              type="button"
              onClick={() => handleSelectProfileTab('fans')}
              className="hover:text-[var(--am-text-primary)] transition cursor-pointer"
            >
              <strong className="text-[var(--am-text-primary)] font-semibold">{fansCount}</strong> 粉丝
            </button>
            <button
              type="button"
              onClick={() => handleSelectProfileTab('notes')}
              className="hover:text-[var(--am-text-primary)] transition cursor-pointer"
            >
              <strong className="text-[var(--am-text-primary)] font-semibold">{eventCount}</strong> 笔记
            </button>
            {totalHoursLabel ? (
              <button
                type="button"
                disabled={!onOpenListeningReport}
                onClick={() => onOpenListeningReport?.()}
                className="hover:text-[var(--am-text-primary)] transition cursor-pointer disabled:cursor-default"
              >
                <strong className="text-[var(--am-text-primary)] font-semibold">{totalHoursLabel}</strong>
              </button>
            ) : (
              <span>
                累计听歌{' '}
                <strong className="text-[var(--am-text-primary)] font-semibold">
                  {(userDetail?.listenSongs ?? 0).toLocaleString('zh-CN')}
                </strong>{' '}
                首
              </span>
            )}
          </div>

          {!isSelf && onToggleFollowUser && (
            <div className="mt-4 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
              <button
                type="button"
                onClick={() => void handleHeroToggleFollow()}
                disabled={heroFollowBusy}
                className={`h-8 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 am-press cursor-pointer disabled:opacity-60 transition ${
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

      {shortcuts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {shortcuts.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="h-8 px-3.5 rounded-full bg-[var(--am-bg-card)] hover:bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] text-[12px] font-medium text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] inline-flex items-center gap-1.5 am-press cursor-pointer transition"
            >
              <span className="text-[var(--am-text-muted)]">{item.icon}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-3 flex-wrap">
        <SegmentedTabs<ProfileSubTab>
          items={tabItems}
          value={profileTab}
          onChange={handleSelectProfileTab}
          ariaLabel="个人主页标签"
        />

        {isSelf && profileTab === 'overview' && (
          <div className="flex items-center gap-2">
            {onDailySignin && (
              <button
                type="button"
                onClick={onDailySignin}
                className="h-8 px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border-subtle)] text-xs font-medium text-[var(--am-text-primary)] am-press cursor-pointer"
              >
                每日签到
              </button>
            )}
            {onCreatePlaylist && (
              <button
                type="button"
                onClick={onCreatePlaylist}
                className="h-8 px-3 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-xs font-medium text-[var(--am-accent-fg)] inline-flex items-center gap-1.5 am-press cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> 新建歌单
              </button>
            )}
          </div>
        )}
      </div>

      {profileTab === 'overview' && (
        <section className="space-y-5">
          <div className="flex items-center justify-between gap-3 border-b border-[var(--am-border-subtle)] pb-2.5">
            <div className="flex items-center gap-5" role="tablist" aria-label="音乐分类">
              {(
                [
                  { id: 'recent' as const, label: '近期' },
                  { id: 'created' as const, label: '创建', count: createdPlaylists.length },
                  { id: 'collected' as const, label: '收藏', count: collectedPlaylists.length },
                  ...(isSelf
                    ? [{ id: 'albums' as const, label: '专辑', count: subAlbums.loaded ? subAlbums.items.length : undefined }]
                    : []),
                ]
              ).map((sub) => {
                const active = musicFilter === sub.id
                return (
                  <button
                    key={sub.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSelectMusicFilter(sub.id)}
                    className={`text-[13px] cursor-pointer transition-colors ${
                      active
                        ? 'font-semibold text-[var(--am-text-primary)]'
                        : 'font-medium text-[var(--am-text-muted)] hover:text-[var(--am-text-secondary)]'
                    }`}
                  >
                    {sub.label}
                    {sub.count !== undefined && (
                      <span className="ml-1 text-[11px] font-normal text-[var(--am-text-faint)] tabular-nums">
                        {sub.count}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>

            {musicFilter === 'recent' && onViewAllRecords && profileRecentSongs.length > 0 && (
              <button
                type="button"
                onClick={onViewAllRecords}
                className="text-[12px] font-medium text-[var(--am-accent)] hover:underline cursor-pointer"
              >
                查看完整记录
              </button>
            )}
          </div>

          {musicFilter === 'recent' && (
            <div className="space-y-8">
              {profileRecentSongs.length > 0 ? (
                renderSongList(profileRecentSongs.slice(0, 10), undefined, profilePlayTimeMap)
              ) : (
                <p className="text-[12px] text-[var(--am-text-faint)] py-8 text-center">
                  暂无近期收听记录
                </p>
              )}

              {createdPlaylists.length > 0 && (
                <div>
                  <h2 className="text-[17px] font-semibold tracking-tight text-[var(--am-text-primary)] mb-4">
                    {isSelf ? '创建的歌单' : 'TA 创建的歌单'}
                  </h2>
                  <PlaylistGrid items={createdPlaylists} onSelect={onOpenPlaylist} />
                </div>
              )}
            </div>
          )}

          {musicFilter === 'created' && (
            createdPlaylists.length > 0 ? (
              <PlaylistGrid items={createdPlaylists} onSelect={onOpenPlaylist} />
            ) : (
              <p className="text-[12px] text-[var(--am-text-faint)] py-12 text-center">暂无创建的歌单</p>
            )
          )}

          {musicFilter === 'collected' && (
            collectedPlaylists.length > 0 ? (
              <PlaylistGrid items={collectedPlaylists} onSelect={onOpenPlaylist} />
            ) : (
              <p className="text-[12px] text-[var(--am-text-faint)] py-12 text-center">暂无收藏的歌单</p>
            )
          )}

          {musicFilter === 'albums' && (
            subAlbums.loading ? (
              <div className="py-12 flex items-center justify-center gap-2 text-xs text-[var(--am-text-muted)]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>正在加载收藏专辑…</span>
              </div>
            ) : subAlbums.items.length > 0 ? (
              <AlbumGrid items={subAlbums.items} onSelect={(id) => onOpenAlbum?.(id)} />
            ) : (
              <p className="text-[12px] text-[var(--am-text-faint)] py-12 text-center">暂无收藏的专辑</p>
            )
          )}
        </section>
      )}

      {profileTab === 'podcasts' && (
        <section className="space-y-4">
          {subRadios.loading ? (
            <div className="py-16 flex items-center justify-center gap-2 text-xs text-[var(--am-text-muted)]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>正在加载订阅播客…</span>
            </div>
          ) : subRadios.items.length > 0 ? (
            <RadioGrid items={subRadios.items} onSelect={(radio) => onOpenPodcast?.(radio)} />
          ) : (
            <div className="py-16 rounded-2xl border border-dashed border-[var(--am-border)] text-center space-y-2">
              <Radio className="w-7 h-7 text-[var(--am-text-faint)] mx-auto" />
              <p className="text-xs text-[var(--am-text-faint)]">暂无订阅的播客</p>
            </div>
          )}
        </section>
      )}

      {profileTab === 'notes' && (() => {
        const list = notesState.uid === user.userId ? notesState.list : []
        const isInitialLoading = notesState.loading && list.length === 0
        return (
          <section className="space-y-4">
            {isInitialLoading ? (
              <div className="py-16 flex items-center justify-center gap-2 text-xs text-[var(--am-text-muted)]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>正在加载笔记与动态...</span>
              </div>
            ) : notesState.error && list.length === 0 ? (
              <div className="py-16 px-6 rounded-2xl border border-dashed border-[var(--am-border)] text-center space-y-3">
                <FileText className="w-7 h-7 text-[var(--am-text-faint)] mx-auto" />
                <p className="text-xs text-[var(--am-text-muted)]">{notesState.error}</p>
                <button
                  type="button"
                  onClick={() => void loadNotesTab(-1)}
                  className="h-8 px-4 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-xs font-medium text-[var(--am-text-primary)] am-press cursor-pointer"
                >
                  重新加载
                </button>
              </div>
            ) : list.length === 0 ? (
              <div className="py-16 rounded-2xl border border-dashed border-[var(--am-border)] text-center space-y-2">
                <FileText className="w-7 h-7 text-[var(--am-text-faint)] mx-auto" />
                <p className="text-xs text-[var(--am-text-faint)]">暂无笔记或动态</p>
              </div>
            ) : (
              <>
                <div className="columns-1 lg:columns-2 2xl:columns-3 gap-4">
                  {list.map((ev, evIdx) => {
                    const threadId = ev.info?.threadId
                    const isLiked = threadId
                      ? (likedOverrides[threadId]?.liked ?? Boolean(ev.info?.liked))
                      : false
                    const likeCount = threadId
                      ? (likedOverrides[threadId]?.count ?? (ev.info?.likedCount ?? 0))
                      : 0
                    return (
                      <div key={ev.id} className="break-inside-avoid mb-4">
                        <DynamicEventCard
                          ev={ev}
                          idx={evIdx}
                          isLiked={isLiked}
                          likeCount={likeCount}
                          onLike={(item) => void handleLikeEvent(item)}
                          onPlaySong={onPlaySong}
                          onOpenAlbum={onOpenAlbum}
                          onOpenPlaylist={onOpenPlaylist}
                          onOpenUserProfile={onOpenUserProfile}
                          onOpenComments={onOpenComments}
                        />
                      </div>
                    )
                  })}
                </div>
                {notesState.more && (
                  <div className="pt-2 flex justify-center">
                    <button
                      type="button"
                      disabled={notesState.loading}
                      onClick={() => void loadNotesTab(notesState.lasttime)}
                      className="h-8 px-4 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-xs font-medium text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] disabled:opacity-50 am-press cursor-pointer inline-flex items-center gap-1.5"
                    >
                      {notesState.loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      加载更多
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        )
      })()}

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
