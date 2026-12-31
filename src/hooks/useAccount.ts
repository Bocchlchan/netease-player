import { useCallback, useMemo, useRef, useState } from 'react'
import {
  dailySignin,
  getAccountInfo,
  getFollowingEvents,
  getLikedSongIds,
  getPlayRecord,
  getRecentPlayedSongs,
  getUserDetail,
  getUserFollows,
  getUserPersonalRelationPrivacy,
  getUserPlaylists,
  logoutAccount,
  markSignedInToday,
  markVinylSignedInToday,
  refreshLoginToken,
  removeFollowerUser,
  saveCurrentAccount,
  switchSavedAccount,
  toggleFollowUser,
  vinylCheckin,
  type DynamicEventItem,
  type PlaylistSummary,
  type RecentPlayItem,
  type Song,
  type UserDetailInfo,
  type UserProfile,
} from '../api/netease'
import type { ProfileSubTab } from '../components/AccountPopover'
import { usePlayerStore } from '../store/playerStore'
import { showToastMessage } from '../store/toastStore'
import type { ViewMode } from '../types/view'
import type { ViewLoader } from './useNavigation'
import { mergeRecentEntries, useRecentSync } from './useRecentSync'
import { useSongLikes } from './useSongLikes'
import type {
  OtherUserProfileState,
  RecordTab,
} from '../views/types'

export function useAccount(view: ViewMode, runLoader: ViewLoader) {
  const [user, setUser] = useState<UserProfile | null>(null)
  const [userDetail, setUserDetail] = useState<UserDetailInfo | null>(null)
  const [userPlaylists, setUserPlaylists] = useState<PlaylistSummary[]>([])
  const [playlistLoadFailed, setPlaylistLoadFailed] = useState(false)
  const [otherUserProfile, setOtherUserProfile] = useState<OtherUserProfileState | null>(null)
  const [follows, setFollows] = useState<UserProfile[]>([])
  const [followingEvents, setFollowingEvents] = useState<DynamicEventItem[]>([])
  const [recordType, setRecordType] = useState<RecordTab>('recent')
  const [recordSongs, setRecordSongs] = useState<Song[]>([])
  const [showLogin, setShowLogin] = useState(false)
  const [showProfileSettings, setShowProfileSettings] = useState(false)
  const [showVipModal, setShowVipModal] = useState(false)
  const [showLevelModal, setShowLevelModal] = useState(false)
  const [showVinylCard, setShowVinylCard] = useState(false)
  const [profileTabTarget, setProfileTabTarget] = useState<{ tab: ProfileSubTab; nonce: number }>({
    tab: 'overview',
    nonce: 0,
  })
  const openLogin = useCallback(() => setShowLogin(true), [])
  const openProfileSettings = useCallback(() => setShowProfileSettings(true), [])
  const closeProfileSettings = useCallback(() => setShowProfileSettings(false), [])
  const openVipModal = useCallback(() => setShowVipModal(true), [])
  const closeVipModal = useCallback(() => setShowVipModal(false), [])
  const openLevelModal = useCallback(() => setShowLevelModal(true), [])
  const closeLevelModal = useCallback(() => setShowLevelModal(false), [])
  const openVinylCard = useCallback(() => setShowVinylCard(true), [])
  const closeVinylCard = useCallback(() => setShowVinylCard(false), [])
  const { likedIds, replaceLikes, handleToggleLike } = useSongLikes(user?.userId, openLogin)
  const { cloudRecentSongs, syncCloudRecent, applyCloudRecent, clearCloudRecent } = useRecentSync(
    user?.userId,
    view,
    recordType,
  )
  const recentHistory = usePlayerStore((s) => s.recentHistory)
  const session = useRef(0)

  const resetDetails = useCallback(() => {
    setUserDetail(null)
    setOtherUserProfile(null)
    setShowProfileSettings(false)
    setShowVipModal(false)
    setShowLevelModal(false)
    setShowVinylCard(false)
    setFollows([])
    setFollowingEvents([])
    setRecordSongs([])
    setRecordType('recent')
  }, [])

  const clearAccount = useCallback(() => {
    session.current += 1
    resetDetails()
    setUser(null)
    setUserPlaylists([])
    setPlaylistLoadFailed(false)
    usePlayerStore.getState().setHistoryUser(null)
    replaceLikes([])
    clearCloudRecent()
  }, [resetDetails, replaceLikes, clearCloudRecent])

  const loadUserSession = useCallback(async (expectedId?: number): Promise<UserProfile | null> => {
    const request = ++session.current
    try {
      const profile = await getAccountInfo()
      if (session.current !== request) return null
      if (!profile?.userId || (expectedId && expectedId !== profile.userId)) {
        clearAccount()
        if (expectedId) {
          showToastMessage('该账号会话已过期，请重新登录')
          setShowLogin(true)
        }
        return null
      }
      const [list, likes, recent] = await Promise.all([
        getUserPlaylists(profile.userId).catch(() => null),
        getLikedSongIds(profile.userId).catch(() => [] as number[]),
        getRecentPlayedSongs(100).catch(() => [] as RecentPlayItem[]),
      ])
      if (session.current !== request) return null
      resetDetails()
      usePlayerStore.getState().setHistoryUser(profile.userId)
      setUser(profile)
      setUserPlaylists(list ?? [])
      setPlaylistLoadFailed(!list)
      if (!list) showToastMessage('歌单加载失败，可在资料库重试')
      replaceLikes(likes)
      applyCloudRecent(recent)
      void saveCurrentAccount(profile)
      try {
        const refreshKey = `ctunes_token_refresh_${profile.userId}`
        const last = Number(localStorage.getItem(refreshKey) || '0')
        if (!Number.isFinite(last) || Date.now() - last > 86_400_000) {
          localStorage.setItem(refreshKey, String(Date.now()))
          void refreshLoginToken()
        }
      } catch {
      }
      return profile
    } catch {
      if (session.current === request) {
        clearAccount()
        showToastMessage('暂时无法获取账号信息，请检查网络后重试')
      }
      return null
    }
  }, [applyCloudRecent, clearAccount, replaceLikes, resetDetails])

  const refreshPlaylists = useCallback(async () => {
    if (!user) return
    const request = session.current
    const playlists = await getUserPlaylists(user.userId).catch(() => null)
    if (request !== session.current) return
    setPlaylistLoadFailed(!playlists)
    if (playlists) setUserPlaylists(playlists)
    else showToastMessage('歌单刷新失败，请稍后重试')
  }, [user])

  async function logout() {
    await logoutAccount(user?.userId)
    clearAccount()
  }

  const switchAccount = useCallback(
    async (userId: number): Promise<boolean> => {
      try {
        if (!await switchSavedAccount(userId)) throw new Error('切换账号失败')
        clearAccount()
        const nextProfile = await loadUserSession(userId)
        if (!nextProfile) return false
        showToastMessage(`已切换至 ${nextProfile.nickname}`)
        return true
      } catch (err) {
        showToastMessage(err instanceof Error ? err.message : '切换账号失败')
        return false
      }
    },
    [loadUserSession, clearAccount],
  )

  const applyProfileUpdate = useCallback(
    (patch: { nickname: string; signature: string; gender: number; birthday: number }) => {
      setUser((prev) => {
        if (!prev || prev.userId !== user?.userId) return prev
        const next = { ...prev, ...patch }
        void saveCurrentAccount(next)
        return next
      })
      setUserDetail((prev) =>
        prev?.profile && prev.profile.userId === user?.userId
          ? { ...prev, profile: { ...prev.profile, ...patch } }
          : prev,
      )
    },
    [user?.userId],
  )

  async function loadFollowing(userId?: number) {
    const uid = userId ?? user?.userId
    if (!uid) return
    const request = session.current
    const [users, feed] = await Promise.all([
      getUserFollows(uid).catch(() => [] as UserProfile[]),
      getFollowingEvents(25).catch(() => ({ events: [] as DynamicEventItem[] })),
    ])
    return () => {
      if (request !== session.current) return
      setFollows(users)
      setFollowingEvents(feed.events)
    }
  }

  function openProfile(tab: ProfileSubTab = 'overview') {
    if (!user) return openLogin()
    setProfileTabTarget((prev) => ({ tab, nonce: prev.nonce + 1 }))
    const request = session.current
    void runLoader('profile', async () => {
      const [detail, records, recent] = await Promise.all([
        getUserDetail(user.userId),
        getPlayRecord(user.userId, 1).catch(() => [] as Song[]),
        getRecentPlayedSongs(100).catch(() => [] as RecentPlayItem[]),
      ])
      return () => {
        if (request !== session.current) return
        setUserDetail(detail?.profile?.userId === user.userId ? detail : null)
        setRecordSongs(records)
        applyCloudRecent(recent)
      }
    })
  }

  const openUserProfile = (uid: number) => {
    if (uid === user?.userId) return openProfile()
    void runLoader('userProfile', async () => {
      const [detail, uPlaylists, records, relationPrivacy] = await Promise.all([
        getUserDetail(uid).catch(() => null),
        getUserPlaylists(uid).catch(() => [] as PlaylistSummary[]),
        getPlayRecord(uid, 1).catch(() => [] as Song[]),
        getUserPersonalRelationPrivacy(uid).catch(() => null),
      ])
      if (!detail?.profile) throw new Error('无法加载该用户主页')
      const profile = detail.profile
      return () => setOtherUserProfile({
        user: profile,
        detail,
        playlists: uPlaylists,
        recentSongs: records,
        canSeeFansOrFollows: relationPrivacy?.canSeeFansOrFollows ?? true,
        fansOrFollowsPrivacyMessage: relationPrivacy?.privacyMessage,
      })
    }, uid)
  }

  function handleAccountError(err: unknown, fallback: string) {
    if (err instanceof Error && err.message === 'NEED_LOGIN') {
      showToastMessage('登录已过期，请重新登录')
      openLogin()
    } else {
      showToastMessage(err instanceof Error ? err.message : fallback)
    }
  }

  const handleToggleFollowUser = async (
    targetUser: UserProfile,
    nextFollow: boolean,
  ): Promise<boolean> => {
    if (!user) {
      setShowLogin(true)
      return false
    }
    if (!targetUser.userId || targetUser.userId === user.userId) return false
    const request = session.current
    try {
      await toggleFollowUser(targetUser.userId, nextFollow)
      if (request !== session.current) return false
      setFollows((prev) => {
        if (nextFollow) {
          const nextEntry = { ...targetUser, followed: true }
          return prev.some((item) => item.userId === targetUser.userId)
            ? prev.map((item) => (item.userId === targetUser.userId ? nextEntry : item))
            : [nextEntry, ...prev]
        }
        return prev.filter((item) => item.userId !== targetUser.userId)
      })
      const delta = nextFollow ? 1 : -1
      setOtherUserProfile((prev) => {
        if (!prev || prev.user.userId !== targetUser.userId) return prev
        const nextFansCount =
          typeof (prev.detail?.profile?.followeds ?? prev.user.followeds) === 'number'
            ? Math.max(0, (prev.detail?.profile?.followeds ?? prev.user.followeds ?? 0) + delta)
            : prev.user.followeds
        return {
          ...prev,
          user: {
            ...prev.user,
            followed: nextFollow,
            followeds: nextFansCount,
          },
          detail: prev.detail?.profile
            ? {
                ...prev.detail,
                profile: {
                  ...prev.detail.profile,
                  followed: nextFollow,
                  followeds: nextFansCount,
                },
              }
            : prev.detail,
        }
      })
      setUserDetail((prev) => {
        if (!prev?.profile) return prev
        const prevFollows = prev.profile.follows ?? 0
        return {
          ...prev,
          profile: {
            ...prev.profile,
            follows: Math.max(0, prevFollows + delta),
          },
        }
      })
      setUser((prev) =>
        prev && typeof prev.follows === 'number'
          ? { ...prev, follows: Math.max(0, prev.follows + delta) }
          : prev,
      )
      showToastMessage(nextFollow ? `已关注 ${targetUser.nickname}` : `已取消关注 ${targetUser.nickname}`)
      return true
    } catch (err) {
      handleAccountError(err, '操作失败，请稍后重试')
      return false
    }
  }

  const handleRemoveFollower = async (follower: UserProfile): Promise<boolean> => {
    if (!user) {
      setShowLogin(true)
      return false
    }
    if (!follower.userId || follower.userId === user.userId) return false
    const request = session.current
    try {
      const res = await removeFollowerUser(follower.userId)
      if (request !== session.current || !res.removed) return false
      if (follower.followed) {
        setFollows((prev) => prev.filter((item) => item.userId !== follower.userId))
      }
      setUserDetail((prev) => {
        if (!prev?.profile) return prev
        const nextFans = Math.max(0, (prev.profile.followeds ?? 0) - 1)
        const nextFollows = follower.followed
          ? Math.max(0, (prev.profile.follows ?? 0) - 1)
          : prev.profile.follows
        return {
          ...prev,
          profile: {
            ...prev.profile,
            followeds: nextFans,
            follows: nextFollows,
          },
        }
      })
      setUser((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          followeds:
            typeof prev.followeds === 'number'
              ? Math.max(0, prev.followeds - 1)
              : prev.followeds,
          follows:
            follower.followed && typeof prev.follows === 'number'
              ? Math.max(0, prev.follows - 1)
              : prev.follows,
        }
      })
      showToastMessage(
        res.unblacklisted
          ? `已移除粉丝 ${follower.nickname}`
          : `已移除粉丝 ${follower.nickname}（请检查黑名单设置）`,
      )
      return true
    } catch (err) {
      handleAccountError(err, '移除粉丝失败，请稍后重试')
      return false
    }
  }

  const handleDailySignin = useCallback(async (): Promise<boolean> => {
    if (!user) {
      setShowLogin(true)
      return false
    }
    try {
      const res = await dailySignin()
      showToastMessage(res.message)
      if (res.ok) {
        markSignedInToday(user.userId)
        return true
      }
      return false
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToastMessage('登录已过期，请重新登录')
        setShowLogin(true)
      } else {
        showToastMessage(err instanceof Error ? err.message : '签到失败')
      }
      return false
    }
  }, [user])

  const handleVinylCheckin = useCallback(async (): Promise<boolean> => {
    if (!user) {
      setShowLogin(true)
      return false
    }
    try {
      const res = await vinylCheckin()
      showToastMessage(res.message)
      if (res.ok || res.alreadySigned) {
        markVinylSignedInToday(user.userId)
        return true
      }
      return false
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToastMessage('登录已过期，请重新登录')
        setShowLogin(true)
      } else {
        showToastMessage(err instanceof Error ? err.message : '黑胶乐签打卡失败')
      }
      return false
    }
  }, [user])

  const displayedRecent = useMemo(
    () => mergeRecentEntries(recentHistory, cloudRecentSongs),
    [recentHistory, cloudRecentSongs],
  )
  const profileRecent = useMemo(() => {
    if (cloudRecentSongs.length > 0) return displayedRecent
    const fallback = recordSongs.map((song, idx) => ({ song, playTime: recordSongs.length - idx }))
    return mergeRecentEntries(recentHistory, fallback)
  }, [cloudRecentSongs, displayedRecent, recentHistory, recordSongs])
  const profileHasRealTimestamps = recentHistory.length > 0 || cloudRecentSongs.length > 0

  const handleSelectRecordTab = (tab: RecordTab) => {
    if (tab === 'recent') {
      setRecordType('recent')
      if (!user) {
        clearCloudRecent()
        return
      }
      void runLoader('record', async () => {
        await syncCloudRecent(true)
      })
      return
    }
    if (tab === 'report') {
      setRecordType('report')
      if (!user) {
        setShowLogin(true)
        return
      }
      if (view !== 'record') {
        void runLoader('record', async () => {})
      }
      return
    }
    if (!user) {
      setShowLogin(true)
      return
    }
    setRecordType(tab)
    void runLoader('record', async () => {
      const request = session.current
      const songs = await getPlayRecord(user.userId, tab)
      return () => {
        if (request === session.current) setRecordSongs(songs)
      }
    })
  }

  return {
    user, userDetail, userPlaylists, playlistLoadFailed, refreshPlaylists, showLogin, openLogin,
    closeLogin: () => setShowLogin(false), showProfileSettings, openProfileSettings,
    closeProfileSettings, showVipModal, openVipModal, closeVipModal, showLevelModal, openLevelModal, closeLevelModal,
    showVinylCard, openVinylCard, closeVinylCard,
    applyProfileUpdate, profileTabTarget,
    loadUserSession, logout, switchAccount,
    likedIds, handleToggleLike, follows, followingEvents, loadFollowing,
    openProfile, otherUserProfile, openUserProfile, handleToggleFollowUser, handleRemoveFollower,
    handleDailySignin, handleVinylCheckin, recordType, recordSongs, handleSelectRecordTab,
    displayedRecent, profileRecent, profileHasRealTimestamps, syncCloudRecent,
  }
}
