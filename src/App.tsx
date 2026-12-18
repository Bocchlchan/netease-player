import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import {
  dailySignin,
  deleteCloudSong,
  deletePlaylist,
  getAccountInfo,
  getAlbumDetail,
  getAlbumDynamic,
  getArtistAlbums,
  getArtistDetail,
  getArtistFullProfile,
  getArtistMvs,
  getArtistsByFilter,
  getCloudSongs,
  getDailyRecommendSongs,
  getDjPrograms,
  getFollowingEvents,
  getHotDjRadios,
  getIntelligenceList,
  getLikedSongIds,
  getNewAlbums,
  getNewSongs,
  getPersonalFm,
  getPersonalizedPlaylists,
  getPlaylistDetail,
  getPlayRecord,
  getRecentPlayedSongs,
  getSimilarArtists,
  getSongArtists,
  getSubAlbums,
  getSubArtists,
  getSubDjRadios,
  getTopArtists,
  getToplists,
  getTopMvs,
  getTopPlaylists,
  getTopPlaylistsByCat,
  getUserDetail,
  getUserFollows,
  getUserPersonalRelationPrivacy,
  getUserPlaylists,
  logoutAccount,
  manipulatePlaylistTracks,
  removeFollowerUser,
  searchMulti,
  toggleFollowArtist,
  toggleFollowUser,
  toggleLikeSong,
  toggleSubscribeAlbum,
  toggleSubscribeDjRadio,
  toggleSubscribePlaylist,
  trashFmSong,
  type Album,
  type Artist,
  type DjRadio,
  type DynamicEventItem,
  type MvItem,
  type PlaylistDetail,
  type PlaylistSummary,
  type RecentPlayItem,
  type Song,
  type UserDetailInfo,
  type UserProfile,
} from './api/netease'
import { CommentDrawer, type CommentTarget } from './components/CommentDrawer'
import { ContextMenu } from './components/ContextMenu'
import { ListenTogetherDrawer } from './components/ListenTogetherDrawer'
import { LoginModal } from './components/LoginModal'
import { LyricDrawer } from './components/LyricDrawer'
import { SongTable } from './components/MediaGrids'
import { PlayerBar } from './components/PlayerBar'
import { AddToPlaylistModal, PlaylistEditorModal } from './components/PlaylistModals'
import { QueueDrawer } from './components/QueueDrawer'
import { ShareModal, type ShareTarget } from './components/ShareModal'
import { SimilarModal } from './components/SimilarModal'
import { ToastBanner } from './components/ToastBanner'
import { TopNavBar } from './components/TopNavBar'
import { useDesktopIntegration } from './hooks/useDesktopIntegration'
import { useDownloads } from './hooks/useDownloads'
import { useListenTogether } from './hooks/useListenTogether'
import { useNavigation } from './hooks/useNavigation'
import { mergeRecentEntries, useRecentSync } from './hooks/useRecentSync'
import { usePlayerStore } from './store/playerStore'
import { showToastMessage } from './store/toastStore'
import type { ViewMode } from './types/view'
import {
  AlbumDetailView,
  ArtistDetailView,
  PlaylistDetailView,
  PodcastDetailView,
} from './views/DetailViews'
import {
  DiscoverNewView,
  DiscoverPodcastsView,
  FeaturedView,
  FollowingView,
} from './views/DiscoverView'
import { DownloadsView } from './views/DownloadsView'
import { InboxView } from './views/InboxView'
import {
  CloudMusicView,
  DailyRecommendView,
  LocalMusicView,
  PersonalFmView,
  PodcastsView,
  ProfileView,
  RecordView,
  SearchView,
  SublistView,
} from './views/LibraryView'
import { MvDetailView } from './views/MvDetailView'
import { MvMiniPlayer } from './components/MvMiniPlayer'
import { useMvStore } from './store/mvStore'
import { SettingsView } from './views/SettingsView'
import type {
  ActiveAlbumState,
  ActiveArtistState,
  ActivePodcastState,
  FeaturedTab,
  OtherUserProfileState,
  RecordTab,
  RenderSongListOptions,
  SearchResultsState,
  SearchTab,
} from './views/types'

export default function App() {
  const { view, canGoBack, canGoForward, setView, goBack, goForward } = useNavigation('new')

  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([])
  const [toplists, setToplists] = useState<PlaylistSummary[]>([])
  const [squarePlaylists, setSquarePlaylists] = useState<PlaylistSummary[]>([])
  const [squareCat, setSquareCat] = useState('全部')
  const [topArtists, setTopArtists] = useState<Artist[]>([])
  const [artistArea, setArtistArea] = useState(-1)
  const [artistType, setArtistType] = useState(-1)
  const [newAlbums, setNewAlbums] = useState<Album[]>([])
  const [newSongs, setNewSongs] = useState<Song[]>([])
  const [topMvs, setTopMvs] = useState<MvItem[]>([])

  const [activePlaylist, setActivePlaylist] = useState<PlaylistDetail | null>(null)
  const [activeAlbum, setActiveAlbum] = useState<ActiveAlbumState | null>(null)
  const [albumSubBusy, setAlbumSubBusy] = useState(false)
  const [activeArtist, setActiveArtist] = useState<ActiveArtistState | null>(null)
  const [artistTab, setArtistTab] = useState<'music' | 'mv' | 'about'>('music')
  const [followBusy, setFollowBusy] = useState(false)
  const [otherUserProfile, setOtherUserProfile] = useState<OtherUserProfileState | null>(null)
  const [activeMvId, setActiveMvId] = useState<number | null>(null)

  const [searchInput, setSearchInput] = useState('')
  const [searchTab, setSearchTab] = useState<SearchTab>(1)
  const [searchResults, setSearchResults] = useState<SearchResultsState>({
    songs: [],
    lyricSongs: [],
    albums: [],
    artists: [],
    playlists: [],
    mvs: [],
    djRadios: [],
    users: [],
  })

  const [dailySongs, setDailySongs] = useState<Song[]>([])
  const [fmSongs, setFmSongs] = useState<Song[]>([])
  const [cloudSongs, setCloudSongs] = useState<Song[]>([])
  const [recordType, setRecordType] = useState<RecordTab>('recent')
  const [recordSongs, setRecordSongs] = useState<Song[]>([])
  const [subAlbums, setSubAlbums] = useState<Album[]>([])
  const [subArtists, setSubArtists] = useState<Artist[]>([])
  const [follows, setFollows] = useState<UserProfile[]>([])
  const [followingEvents, setFollowingEvents] = useState<DynamicEventItem[]>([])
  const [featuredTab, setFeaturedTab] = useState<FeaturedTab>('toplists')
  const [subRadios, setSubRadios] = useState<DjRadio[]>([])
  const [hotRadios, setHotRadios] = useState<DjRadio[]>([])
  const [activePodcast, setActivePodcast] = useState<ActivePodcastState | null>(null)

  const [user, setUser] = useState<UserProfile | null>(null)
  const [userDetail, setUserDetail] = useState<UserDetailInfo | null>(null)
  const [userPlaylists, setUserPlaylists] = useState<PlaylistSummary[]>([])
  const [likedIds, setLikedIds] = useState<Set<number>>(new Set())
  const likedIdsRef = useRef<Set<number>>(likedIds)
  const likeConfirmedRef = useRef<Map<number, boolean>>(new Map())
  const likeDesiredRef = useRef<Map<number, boolean>>(new Map())
  const likeTimersRef = useRef<Map<number, number>>(new Map())
  const likeInFlightRef = useRef<Set<number>>(new Set())
  const [showLogin, setShowLogin] = useState(false)
  const [commentTarget, setCommentTarget] = useState<CommentTarget | null>(null)
  const [shareTarget, setShareTarget] = useState<ShareTarget | null>(null)
  const [addToPlaylistSongs, setAddToPlaylistSongs] = useState<Song[] | null>(null)
  const [playlistEditorMode, setPlaylistEditorMode] = useState<'create' | 'edit' | null>(null)
  const [similarSong, setSimilarSong] = useState<Song | null>(null)
  const [podcastSubBusy, setPodcastSubBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const mainRef = useRef<HTMLElement | null>(null)
  const [refreshingDiscover, setRefreshingDiscover] = useState(false)
  const [showLyrics, setShowLyrics] = useState(false)
  const [showQueue, setShowQueue] = useState(false)
  const [showListenTogether, setShowListenTogether] = useState(false)
  const [startingHeartbeat, setStartingHeartbeat] = useState(false)
  const { desktopLyricOpen, handleToggleDesktopLyric } = useDesktopIntegration()
  const listenTogether = useListenTogether(user, () => setShowLogin(true))

  const {
    currentSong,
    isPlaying,
    isHeartbeatMode,
    recentHistory,
    quality,
    downloadQuality,
    adaptiveThemeEnabled,
    themeMode,
    resolvedTheme,
    autoPlayLast,
    showTranslation,
    showSpectrum,
    automixEnabled,
    mvMiniWindowEnabled,
    autoScrapeLyricEnabled,
    lyricScrapeNotifyEnabled,
    autoTranslateLyricEnabled,
    errorMsg,
    clearError,
    playSong,
    playNext,
    playLocalFile,
    setQuality,
    setDownloadQuality,
    setAdaptiveThemeEnabled,
    setThemeMode,
    setAutoPlayLast,
    setShowTranslation,
    setShowSpectrum,
    setAutomixEnabled,
    setMvMiniWindowEnabled,
    setAutoScrapeLyricEnabled,
    setLyricScrapeNotifyEnabled,
    setAutoTranslateLyricEnabled,
    restoreLastSession,
  } = usePlayerStore()

  const {
    downloads,
    downloadDir,
    downloadedFiles,
    refreshDownloads,
    downloadSong,
    chooseDownloadDir,
    deleteDownloaded,
  } = useDownloads(downloadQuality)

  const { cloudRecentSongs, syncCloudRecent, applyCloudRecent, clearCloudRecent } = useRecentSync(
    user?.userId,
    view,
    recordType,
  )

  const handleNavBack = useCallback(() => {
    setShowLyrics(false)
    goBack()
  }, [goBack])

  const handleNavForward = useCallback(() => {
    setShowLyrics(false)
    goForward()
  }, [goForward])

  const showToast = useCallback((msg: string) => {
    showToastMessage(msg)
  }, [])

  useEffect(() => {
    document.title = currentSong ? `${currentSong.name} - ${getSongArtists(currentSong)}` : 'cTunes'
  }, [currentSong])

  const loadUserSession = useCallback(async () => {
    try {
      const profile = await getAccountInfo()
      setUser(profile)
      if (profile?.userId) {
        const [list, likes, recent] = await Promise.all([
          getUserPlaylists(profile.userId),
          getLikedSongIds(profile.userId).catch(() => [] as number[]),
          getRecentPlayedSongs(100).catch(() => [] as RecentPlayItem[]),
        ])
        setUserPlaylists(list)
        setLikedIds(new Set(likes))
        applyCloudRecent(recent)
      } else {
        setUserPlaylists([])
        setLikedIds(new Set())
        clearCloudRecent()
      }
    } catch {
      setUser(null)
      setUserPlaylists([])
      setLikedIds(new Set())
      clearCloudRecent()
    }
  }, [applyCloudRecent, clearCloudRecent])

  useEffect(() => {
    let active = true
    const init = async () => {
      restoreLastSession()
      await Promise.all([
        getPersonalizedPlaylists(17).then((list) => {
          if (active) setPlaylists(list)
        }),
        loadUserSession(),
        refreshDownloads(),
      ]).catch(console.error)
      if (active) setLoading(false)
    }
    void init()
  return () => {
      active = false
    }
  }, [loadUserSession, refreshDownloads, restoreLastSession])

  const runLoader = async (targetView: ViewMode, fn: () => Promise<void>) => {
    if (mainRef.current) mainRef.current.scrollTop = 0
    setLoading(true)
    setView(targetView)
    try {
      await fn()
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  const handleRefreshDiscover = async () => {
    if (refreshingDiscover) return
    setRefreshingDiscover(true)
    try {
      const randomOffset = Math.floor(Math.random() * 10) * 17
      const [topList, personalized] = await Promise.all([
        getTopPlaylists(17, randomOffset).catch(() => [] as PlaylistSummary[]),
        getPersonalizedPlaylists(30).catch(() => [] as PlaylistSummary[]),
      ])
      const pool =
        topList.length >= 17
          ? topList
          : [...personalized].sort(() => Math.random() - 0.5).slice(0, 17)
      if (pool.length > 0) setPlaylists(pool)
    } finally {
      setRefreshingDiscover(false)
    }
  }

  const handleLogout = async () => {
    await logoutAccount()
    setUser(null)
    setUserDetail(null)
    setUserPlaylists([])
    setLikedIds(new Set())
    setDailySongs([])
    setCloudSongs([])
    setRecordSongs([])
    clearCloudRecent()
    if (
      [
        'profile',
        'daily',
        'fm',
        'following',
        'cloud',
        'record',
        'sublist',
        'podcasts',
        'podcast',
      ].includes(view)
    ) {
      setView('new')
    }
  }

  const loadFeaturedTab = async (tab: FeaturedTab) => {
    setFeaturedTab(tab)
    if (tab === 'toplists' && toplists.length === 0) setToplists(await getToplists())
    else if (tab === 'square' && squarePlaylists.length === 0) {
      setSquarePlaylists(await getTopPlaylistsByCat(squareCat))
    } else if (tab === 'artists' && topArtists.length === 0) {
      setTopArtists(
        artistArea === -1 && artistType === -1
          ? await getTopArtists()
          : await getArtistsByFilter(artistArea, artistType),
      )
    } else if (tab === 'newAlbums' && newAlbums.length === 0) setNewAlbums(await getNewAlbums())
    else if (tab === 'newSongs' && newSongs.length === 0) setNewSongs(await getNewSongs())
    else if (tab === 'mvs' && topMvs.length === 0) setTopMvs(await getTopMvs())
  }

  const handleSelectSquareCat = (cat: string) => {
    setSquareCat(cat)
    setLoading(true)
    void getTopPlaylistsByCat(cat)
      .then(setSquarePlaylists)
      .finally(() => setLoading(false))
  }

  const handleSelectArtistFilter = (area: number, type: number) => {
    setArtistArea(area)
    setArtistType(type)
    setLoading(true)
    void (area === -1 && type === -1 ? getTopArtists() : getArtistsByFilter(area, type))
      .then(setTopArtists)
      .finally(() => setLoading(false))
  }

  const handleNavigate = (target: ViewMode) => {
    switch (target) {
      case 'new':
        if (view === 'new') void handleRefreshDiscover()
        else setView('new')
        break
      case 'featured':
        void runLoader('featured', async () => {
          await loadFeaturedTab(featuredTab)
        })
        break
      case 'discoverPodcasts':
        void runLoader('discoverPodcasts', async () => {
          if (hotRadios.length === 0) setHotRadios(await getHotDjRadios(30))
        })
        break
      case 'following':
        if (!user) {
          setShowLogin(true)
          return
        }
        void runLoader('following', async () => {
          const [fUsers, fArtists, evRes] = await Promise.all([
            getUserFollows(user.userId).catch(() => [] as UserProfile[]),
            getSubArtists().catch(() => [] as Artist[]),
            getFollowingEvents(25).catch(() => ({ events: [] as DynamicEventItem[], lasttime: -1, more: false })),
          ])
          setFollows(fUsers)
          setSubArtists(fArtists)
          setFollowingEvents(evRes.events)
        })
        break
      case 'inbox':
        if (!user) {
          setShowLogin(true)
          return
        }
        setView('inbox')
        break
      case 'profile':
        if (!user) {
          setShowLogin(true)
          return
        }
        void runLoader('profile', async () => {
          const [detail, records, recent] = await Promise.all([
            getUserDetail(user.userId),
            getPlayRecord(user.userId, 1).catch(() => [] as Song[]),
            getRecentPlayedSongs(100).catch(() => [] as RecentPlayItem[]),
          ])
          setUserDetail(detail)
          setRecordSongs(records)
          applyCloudRecent(recent)
        })
        break
      case 'daily':
        if (!user) {
          setShowLogin(true)
          return
        }
        void runLoader('daily', async () => {
          setDailySongs(await getDailyRecommendSongs())
        })
        break
      case 'fm':
        void runLoader('fm', async () => {
          const songs = await getPersonalFm()
          setFmSongs(songs)
          if (songs.length > 0) void playSong(songs[0], songs)
        })
        break
      case 'cloud':
        if (!user) {
          setShowLogin(true)
          return
        }
        void runLoader('cloud', async () => {
          setCloudSongs(await getCloudSongs())
        })
        break
      case 'record':
        if (recordType === 'recent') {
          if (!user) {
            clearCloudRecent()
            setView('record')
            return
          }
          void runLoader('record', async () => {
            await syncCloudRecent(true)
          })
          return
        }
        if (!user) {
          setShowLogin(true)
          return
        }
        void runLoader('record', async () => {
          setRecordSongs(await getPlayRecord(user.userId, recordType))
        })
        break
      case 'sublist':
        if (!user) {
          setShowLogin(true)
          return
        }
        void runLoader('sublist', async () => {
          const [al, ar] = await Promise.all([getSubAlbums(), getSubArtists()])
          setSubAlbums(al)
          setSubArtists(ar)
        })
        break
      case 'podcasts':
        if (!user) {
          setShowLogin(true)
          return
        }
        void runLoader('podcasts', async () => {
          setSubRadios(await getSubDjRadios().catch(() => [] as DjRadio[]))
        })
        break
      case 'downloads':
      case 'local':
        void refreshDownloads()
        setView(target)
        break
      default:
        setView(target)
    }
  }

  const handleOpenPlaylist = (id: number) =>
    void runLoader('playlist', async () => {
      setActivePlaylist(await getPlaylistDetail(id))
    })

  const handleOpenAlbum = (id: number) => {
    if (!id) return
    setShowLyrics(false)
    void runLoader('album', async () => {
      const [detail, dynamic] = await Promise.all([
        getAlbumDetail(id),
        getAlbumDynamic(id).catch(() => ({ isSub: false, subCount: undefined })),
      ])
      setActiveAlbum({
        ...detail,
        isSub: dynamic.isSub || subAlbums.some((a) => a.id === id),
        subCount: dynamic.subCount,
      })
    })
  }

  const handleOpenMv = (mvId: number) => {
    if (!mvId) return
    setShowLyrics(false)
    setActiveMvId(mvId)
    setView('mv')
  }

  const handleOpenPodcast = (radio: DjRadio) => {
    void runLoader('podcast', async () => {
      const episodes = await getDjPrograms(radio.id)
      setActivePodcast({ radio, episodes })
    })
  }

  const handleOpenArtist = (id: number) => {
    if (!id) return
    setShowLyrics(false)
    setArtistTab('music')
    void runLoader('artist', async () => {
      const [detail, albums, mvs, similar, profile] = await Promise.all([
        getArtistDetail(id),
        getArtistAlbums(id, 30).catch(() => [] as Album[]),
        getArtistMvs(id, 24).catch(() => [] as MvItem[]),
        getSimilarArtists(id).catch(() => [] as Artist[]),
        getArtistFullProfile(id).catch(() => null),
      ])
      setActiveArtist({ ...detail, albums, mvs, similar, profile })
    })
  }

  const handleOpenUserProfile = (uid: number) => {
    if (!uid) return
    if (user && uid === user.userId) {
      handleNavigate('profile')
      return
    }
    setShowLyrics(false)
    setCommentTarget(null)
    void runLoader('userProfile', async () => {
      const [detail, uPlaylists, records, relationPrivacy] = await Promise.all([
        getUserDetail(uid).catch(() => null),
        getUserPlaylists(uid).catch(() => [] as PlaylistSummary[]),
        getPlayRecord(uid, 1).catch(() => [] as Song[]),
        getUserPersonalRelationPrivacy(uid).catch(() => null),
      ])
      if (!detail?.profile) {
        showToast('无法加载该用户主页')
        return
      }
      setOtherUserProfile({
        user: detail.profile,
        detail,
        playlists: uPlaylists,
        recentSongs: records,
        canSeeFansOrFollows: relationPrivacy?.canSeeFansOrFollows ?? true,
        fansOrFollowsPrivacyMessage: relationPrivacy?.privacyMessage,
      })
    })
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
    try {
      await toggleFollowUser(targetUser.userId, nextFollow)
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
      showToast(nextFollow ? `已关注 ${targetUser.nickname}` : `已取消关注 ${targetUser.nickname}`)
      return true
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToast('登录已过期，请重新登录')
        setShowLogin(true)
      } else {
        showToast(err instanceof Error ? err.message : '操作失败，请稍后重试')
      }
      return false
    }
  }

  const handleRemoveFollower = async (follower: UserProfile): Promise<boolean> => {
    if (!user) {
      setShowLogin(true)
      return false
    }
    if (!follower.userId || follower.userId === user.userId) return false
    try {
      const res = await removeFollowerUser(follower.userId)
      if (!res.removed) return false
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
      showToast(
        res.unblacklisted
          ? `已移除粉丝 ${follower.nickname}`
          : `已移除粉丝 ${follower.nickname}（请检查黑名单设置）`,
      )
      return true
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToast('登录已过期，请重新登录')
        setShowLogin(true)
      } else {
        showToast(err instanceof Error ? err.message : '移除粉丝失败，请稍后重试')
      }
      return false
    }
  }

  const handleToggleFollowArtist = async (artist: Artist, currentlyFollowed: boolean) => {
    if (followBusy) return
    if (!user) {
      setShowLogin(true)
      return
    }
    const nextFollow = !currentlyFollowed
    setFollowBusy(true)
    try {
      await toggleFollowArtist(artist.id, nextFollow)
      setActiveArtist((prev) => {
        if (!prev || prev.artist?.id !== artist.id) return prev
        const prevProfile = prev.profile
        const nextFans =
          typeof prevProfile?.fansCount === 'number'
            ? Math.max(0, prevProfile.fansCount + (nextFollow ? 1 : -1))
            : prevProfile?.fansCount
        return {
          ...prev,
          artist: { ...prev.artist, followed: nextFollow },
          profile: prevProfile
            ? { ...prevProfile, isFollowed: nextFollow, fansCount: nextFans }
            : {
                alias: prev.artist.alias ?? [],
                transNames: prev.artist.transNames ?? [],
                identities: prev.artist.identities ?? [],
                isFollowed: nextFollow,
                introduction: [],
              },
        }
      })
      setSubArtists((prev) => {
        if (nextFollow) {
          return prev.some((a) => a.id === artist.id) ? prev : [artist, ...prev]
        }
        return prev.filter((a) => a.id !== artist.id)
      })
      showToast(nextFollow ? `已关注 ${artist.name}` : `已取消关注 ${artist.name}`)
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToast('登录已过期，请重新登录')
        setShowLogin(true)
      } else {
        showToast(err instanceof Error ? err.message : '操作失败，请稍后重试')
      }
    } finally {
      setFollowBusy(false)
    }
  }

  const handleSearch = async (keywordOverride?: string, tabOverride?: SearchTab) => {
    const q = (keywordOverride ?? searchInput).trim()
    if (!q) return
    const t = tabOverride ?? searchTab
    setSearchTab(t)
    await runLoader('search', async () => {
      setSearchResults(await searchMulti(q, t))
    })
  }

  useEffect(() => {
    likedIdsRef.current = likedIds
  }, [likedIds])

  useEffect(() => {
    const timers = likeTimersRef.current
    const confirmed = likeConfirmedRef.current
    const desired = likeDesiredRef.current
    const inFlight = likeInFlightRef.current
  return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer)
      }
      timers.clear()
      confirmed.clear()
      desired.clear()
      inFlight.clear()
    }
  }, [user?.userId])

  const flushToggleLike = useCallback(
    async (song: Song, uid: number) => {
      if (likeInFlightRef.current.has(song.id)) return
      likeInFlightRef.current.add(song.id)
      try {
        while (true) {
          const desired = likeDesiredRef.current.get(song.id)
          const confirmed = likeConfirmedRef.current.get(song.id)
          if (desired === undefined) break
          if (confirmed !== undefined && desired === confirmed) {
            likeDesiredRef.current.delete(song.id)
            likeConfirmedRef.current.delete(song.id)
            break
          }
          try {
            await toggleLikeSong(song.id, desired, uid)
            likeConfirmedRef.current.set(song.id, desired)
            const latestDesired = likeDesiredRef.current.get(song.id)
            if (latestDesired === undefined || latestDesired === desired) {
              likeDesiredRef.current.delete(song.id)
              likeConfirmedRef.current.delete(song.id)
              showToast(desired ? `已喜欢《${song.name}》` : `已取消喜欢《${song.name}》`)
              break
            }
          } catch (err) {
            const revertTo = likeConfirmedRef.current.get(song.id) ?? !desired
            likeDesiredRef.current.delete(song.id)
            likeConfirmedRef.current.delete(song.id)
            const nextSet = new Set(likedIdsRef.current)
            if (revertTo) nextSet.add(song.id)
            else nextSet.delete(song.id)
            likedIdsRef.current = nextSet
            setLikedIds(nextSet)
            if (err instanceof Error && err.message === 'NEED_LOGIN') {
              setShowLogin(true)
              showToast('登录已过期，请重新登录')
            } else {
              showToast(err instanceof Error ? err.message : '操作失败，请稍后重试')
            }
            break
          }
        }
      } finally {
        likeInFlightRef.current.delete(song.id)
      }
    },
    [showToast],
  )

  const handleToggleLike = (song: Song) => {
    if (!user) {
      setShowLogin(true)
      return
    }
    const currentlyLiked = likedIdsRef.current.has(song.id)
    if (!likeConfirmedRef.current.has(song.id)) {
      likeConfirmedRef.current.set(song.id, currentlyLiked)
    }
    const nextLike = !currentlyLiked
    likeDesiredRef.current.set(song.id, nextLike)

    const nextSet = new Set(likedIdsRef.current)
    if (nextLike) nextSet.add(song.id)
    else nextSet.delete(song.id)
    likedIdsRef.current = nextSet
    setLikedIds(nextSet)

    const existingTimer = likeTimersRef.current.get(song.id)
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer)
    }
    const uid = user.userId
    const timer = window.setTimeout(() => {
      likeTimersRef.current.delete(song.id)
      void flushToggleLike(song, uid)
    }, 350)
    likeTimersRef.current.set(song.id, timer)
  }

  const handleToggleSubscribePlaylist = async (playlist: PlaylistDetail) => {
    if (!user) {
      setShowLogin(true)
      return
    }
    const nextSub = !playlist.subscribed
    try {
      if (await toggleSubscribePlaylist(playlist.id, nextSub)) {
        setActivePlaylist({ ...playlist, subscribed: nextSub })
        setUserPlaylists(await getUserPlaylists(user.userId))
        showToast(nextSub ? `已收藏歌单《${playlist.name}》` : '已取消收藏歌单')
      }
    } catch {
      showToast('收藏操作失败')
    }
  }

  const handleToggleSubscribeAlbum = async (album: Album, currentlySub: boolean) => {
    if (albumSubBusy) return
    if (!user) {
      setShowLogin(true)
      return
    }
    const nextSub = !currentlySub
    setAlbumSubBusy(true)
    try {
      await toggleSubscribeAlbum(album.id, nextSub)
      setActiveAlbum((prev) =>
        prev && prev.album?.id === album.id
          ? {
              ...prev,
              isSub: nextSub,
              subCount:
                typeof prev.subCount === 'number'
                  ? Math.max(0, prev.subCount + (nextSub ? 1 : -1))
                  : prev.subCount,
            }
          : prev,
      )
      setSubAlbums((prev) => {
        if (nextSub) {
          return prev.some((a) => a.id === album.id) ? prev : [album, ...prev]
        }
        return prev.filter((a) => a.id !== album.id)
      })
      showToast(nextSub ? `已收藏专辑《${album.name}》` : '已取消收藏专辑')
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToast('登录已过期，请重新登录')
        setShowLogin(true)
      } else {
        showToast(err instanceof Error ? err.message : '收藏操作失败，请稍后重试')
      }
    } finally {
      setAlbumSubBusy(false)
    }
  }

  const openComments = useCallback((target: CommentTarget) => {
    setShowQueue(false)
    setShowListenTogether(false)
    setCommentTarget(target)
  }, [])

  const openSongComments = useCallback(
    (song: Song) => {
      openComments({
        type: 'song',
        id: song.id,
        title: song.name,
        subtitle: getSongArtists(song),
      })
    },
    [openComments],
  )

  const handleToggleQueue = useCallback(() => {
    const next = !showQueue
    setShowQueue(next)
    if (next) {
      setCommentTarget(null)
      setShowListenTogether(false)
    }
  }, [showQueue])

  const handleToggleListenTogether = useCallback(() => {
    const next = !showListenTogether
    setShowListenTogether(next)
    if (next) {
      setShowQueue(false)
      setCommentTarget(null)
    }
  }, [showListenTogether])

  const handleOpenShare = useCallback((target: ShareTarget) => {
    setShareTarget(target)
  }, [])

  const handlePlayNextSong = useCallback(
    (song: Song) => {
      const result = playNext(song)
      if (result === 'added') {
        showToastMessage(`已添加到下一首播放：《${song.name}》`)
      } else if (result === 'alreadyCurrent') {
        showToastMessage('该歌曲正在播放中')
      }
    },
    [playNext],
  )

  const handleDownloadBatch = useCallback(
    async (songs: Song[]) => {
      if (songs.length === 0) return
      showToastMessage(`开始依次下载 ${songs.length} 首歌曲`)
      for (const s of songs) {
        await downloadSong(s)
      }
    },
    [downloadSong],
  )

  const handleDeletePlaylist = useCallback(
    async (pl: PlaylistDetail) => {
      if (!user) {
        setShowLogin(true)
        return
      }
      if (!window.confirm(`确定删除歌单《${pl.name}》吗？删除后无法恢复。`)) return
      try {
        await deletePlaylist(pl.id)
        setUserPlaylists(await getUserPlaylists(user.userId))
        setActivePlaylist(null)
        setView('profile')
        showToastMessage(`已删除歌单《${pl.name}》`)
      } catch (err) {
        showToastMessage(err instanceof Error ? err.message : '删除歌单失败')
      }
    },
    [user, setView],
  )

  const handleRemoveSongsFromPlaylist = useCallback(
    async (playlistId: number, songsToRemove: Song[]) => {
      if (!user || songsToRemove.length === 0) return
      try {
        await manipulatePlaylistTracks(
          'del',
          playlistId,
          songsToRemove.map((s) => s.id),
        )
        const removeSet = new Set(songsToRemove.map((s) => s.id))
        setActivePlaylist((prev) =>
          prev && prev.id === playlistId
            ? { ...prev, tracks: prev.tracks.filter((t) => !removeSet.has(t.id)) }
            : prev,
        )
        setUserPlaylists(await getUserPlaylists(user.userId))
        showToastMessage(`已从歌单移除 ${songsToRemove.length} 首歌曲`)
      } catch (err) {
        showToastMessage(err instanceof Error ? err.message : '移出歌单失败')
      }
    },
    [user],
  )

  const handleTrashFmSong = useCallback(
    async (song: Song) => {
      if (!user) {
        setShowLogin(true)
        return
      }
      try {
        await trashFmSong(song.id)
        setFmSongs((prev) => prev.filter((s) => s.id !== song.id))
        if (currentSong?.id === song.id) {
          void usePlayerStore.getState().nextSong()
        }
        showToastMessage(`已将《${song.name}》移入私人 FM 垃圾桶`)
      } catch (err) {
        showToastMessage(err instanceof Error ? err.message : '操作失败')
      }
    },
    [user, currentSong],
  )

  const handleDeleteCloudSong = useCallback(
    async (song: Song) => {
      if (!user) {
        setShowLogin(true)
        return
      }
      if (!window.confirm(`确定从音乐云盘删除《${song.name}》吗？`)) return
      try {
        await deleteCloudSong([song.id])
        setCloudSongs((prev) => prev.filter((s) => s.id !== song.id))
        showToastMessage(`已从云盘删除《${song.name}》`)
      } catch (err) {
        showToastMessage(err instanceof Error ? err.message : '删除云盘歌曲失败')
      }
    },
    [user],
  )

  const handleToggleSubscribePodcast = useCallback(
    async (radio: DjRadio, currentlySub: boolean) => {
      if (!user) {
        setShowLogin(true)
        return
      }
      if (podcastSubBusy) return
      setPodcastSubBusy(true)
      try {
        const nextSub = !currentlySub
        await toggleSubscribeDjRadio(radio.id, nextSub)
        setSubRadios((prev) =>
          nextSub
            ? prev.some((r) => r.id === radio.id)
              ? prev
              : [radio, ...prev]
            : prev.filter((r) => r.id !== radio.id),
        )
        showToastMessage(nextSub ? `已订阅电台《${radio.name}》` : '已取消订阅电台')
      } catch (err) {
        showToastMessage(err instanceof Error ? err.message : '订阅电台操作失败')
      } finally {
        setPodcastSubBusy(false)
      }
    },
    [user, podcastSubBusy],
  )

  const handleDailySignin = useCallback(async () => {
    if (!user) {
      setShowLogin(true)
      return
    }
    try {
      const res = await dailySignin()
      showToastMessage(res.message)
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : '签到失败')
    }
  }, [user])

  const renderSongList = (
    songs: Song[],
    fallbackCover?: string,
    playTimeBySongId?: Record<number, number>,
    options?: RenderSongListOptions,
  ) => (
    <SongTable
      songs={songs}
      fallbackCover={fallbackCover}
      playTimeBySongId={playTimeBySongId}
      currentSongId={currentSong?.id}
      isPlaying={isPlaying}
      likedIds={likedIds}
      downloads={downloads}
      onPlay={(s, q) => void playSong(s, q)}
      onPlayNext={handlePlayNextSong}
      onOpenArtist={handleOpenArtist}
      onOpenAlbum={handleOpenAlbum}
      onToggleLike={(s) => void handleToggleLike(s)}
      onDownload={(s) => void downloadSong(s)}
      onShare={(s) =>
        handleOpenShare({
          type: 'song',
          id: s.id,
          title: s.name,
          subtitle: getSongArtists(s),
          cover: s.al?.picUrl ?? s.album?.picUrl ?? fallbackCover,
          url: `https://music.163.com/#/song?id=${s.id}`,
        })
      }
      onOpenComments={openSongComments}
      onOpenSimilar={(s) => setSimilarSong(s)}
      onOpenMv={(s) => {
        const mvId = s.mv ?? s.mvid
        if (mvId) handleOpenMv(mvId)
      }}
      onAddToPlaylist={(s) => setAddToPlaylistSongs([s])}
      onRemoveFromPlaylist={options?.onRemoveFromPlaylist}
      onTrashFm={options?.onTrashFm}
      onDeleteCloud={options?.onDeleteCloud}
      selectable={options?.selectable}
      selectedIds={options?.selectedIds}
      onToggleSelect={options?.onToggleSelect}
    />
  )

  const likedPlaylist = userPlaylists.find((p) => p.specialType === 5) ?? userPlaylists[0]

  const handleOpenLikedPlaylist = () => {
    if (!user) {
      setShowLogin(true)
      return
    }
    if (likedPlaylist) {
      handleOpenPlaylist(likedPlaylist.id)
    }
  }

  const handleShuffleLikedPlaylist = async () => {
    if (startingHeartbeat) return
    if (!user) {
      setShowLogin(true)
      return
    }
    if (!likedPlaylist) {
      showToast('暂未加载到「我喜欢的音乐」歌单')
      return
    }
    setStartingHeartbeat(true)
    try {
      const tracks =
        activePlaylist?.id === likedPlaylist.id && activePlaylist.tracks.length > 0
          ? activePlaylist.tracks
          : ((await getPlaylistDetail(likedPlaylist.id))?.tracks ?? [])
      if (tracks.length === 0) {
        showToast('「我喜欢的音乐」里还没有歌曲')
        return
      }
      let seedSong =
        currentSong && tracks.some((t) => t.id === currentSong.id)
          ? currentSong
          : tracks[Math.floor(Math.random() * tracks.length)]

      let smartSongs = await getIntelligenceList(seedSong.id, likedPlaylist.id)
      if (smartSongs.length === 0 && tracks.length > 1) {
        const others = tracks.filter((t) => t.id !== seedSong.id)
        const fallbackSeed = others[Math.floor(Math.random() * others.length)]
        if (fallbackSeed) {
          seedSong = fallbackSeed
          smartSongs = await getIntelligenceList(seedSong.id, likedPlaylist.id)
        }
      }

      if (smartSongs.length > 0) {
        const queue = [seedSong, ...smartSongs.filter((s) => s.id !== seedSong.id)]
        void playSong(queue[0], queue, { heartbeat: true })
        showToast(`已开启心动模式（${queue.length} 首智能混排）`)
      } else {
        const shuffled = [...tracks].sort(() => Math.random() - 0.5)
        void playSong(shuffled[0], shuffled, { heartbeat: false })
        showToast('当前暂无心动推荐，已开启随机播放')
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToast('登录已过期，请重新登录后使用心动模式')
        setShowLogin(true)
      } else {
        showToast(err instanceof Error ? err.message : '启动心动模式失败')
      }
    } finally {
      setStartingHeartbeat(false)
    }
  }

  const displayedRecent = mergeRecentEntries(recentHistory, cloudRecentSongs)
  const profileRecent = mergeRecentEntries(
    recentHistory,
    cloudRecentSongs.length > 0
      ? cloudRecentSongs
      : recordSongs.map((song, idx) => ({ song, playTime: recordSongs.length - idx })),
  )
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
    if (!user) {
      setShowLogin(true)
      return
    }
    setRecordType(tab)
    void runLoader('record', async () => {
      setRecordSongs(await getPlayRecord(user.userId, tab))
    })
  }

  useEffect(() => {
    const mvState = useMvStore.getState()
    if (view === 'mv') {
      if (mvState.miniVisible) mvState.setMiniVisible(false)
      return
    }
    if (!mvMiniWindowEnabled) {
      if (mvState.miniVisible) mvState.setMiniVisible(false)
      return
    }
    if (mvState.activeMvId && mvState.videoUrl && mvState.isPlaying) {
      mvState.setMiniVisible(true)
    }
  }, [view, mvMiniWindowEnabled])

  useEffect(() => {
    if (isPlaying && useMvStore.getState().miniVisible) {
      useMvStore.getState().setMiniVisible(false)
    }
  }, [isPlaying])

  return (
    <div className="am-app-shell h-screen flex flex-col bg-[var(--am-bg-main)] text-[var(--am-text-primary)] select-none transition-colors duration-300">
      <PlayerBar
        showQueue={showQueue}
        showListenTogether={showListenTogether}
        inListenTogetherRoom={listenTogether.inRoom}
        desktopLyricOpen={desktopLyricOpen}
        searchInput={searchInput}
        onSearchInputChange={setSearchInput}
        onSearchKeyword={(kw) => void handleSearch(kw)}
        onToggleQueue={handleToggleQueue}
        onToggleListenTogether={handleToggleListenTogether}
        onToggleDesktopLyric={() => void handleToggleDesktopLyric()}
        onToggleLyrics={() => setShowLyrics((v) => !v)}
        onOpenArtist={handleOpenArtist}
        onOpenAlbum={handleOpenAlbum}
        onOpenPlaylist={handleOpenPlaylist}
        onPlaySong={(s) => void playSong(s, [s])}
        isLiked={currentSong ? likedIds.has(currentSong.id) : false}
        onToggleLike={currentSong ? () => void handleToggleLike(currentSong) : undefined}
      />

      <TopNavBar
        view={view}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        user={user}
        userPlaylistsCount={userPlaylists.length}
        onBack={handleNavBack}
        onForward={handleNavForward}
        onNavigate={handleNavigate}
        onOpenLikedPlaylist={handleOpenLikedPlaylist}
        onToggleSettings={() => {
          setShowLyrics(false)
          setView((v) => (v === 'settings' ? 'new' : 'settings'))
        }}
        onOpenLogin={() => setShowLogin(true)}
        onLogout={() => void handleLogout()}
      />

      <div className="flex-1 flex overflow-hidden">
        <main
          ref={mainRef}
          className="flex-1 overflow-y-auto bg-[var(--am-bg-main)] px-7 lg:px-10 py-7 transition-all duration-700"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 80% 40% at 50% -10%, rgba(var(--am-ambient-rgb), var(--am-ambient-opacity)) 0%, transparent 70%)',
          }}
        >
          <div
            key={`${view}-${activePlaylist?.id ?? ''}-${activeAlbum?.album?.id ?? ''}-${activeArtist?.artist?.id ?? ''}-${activePodcast?.radio.id ?? ''}-${activeMvId ?? ''}`}
            className="am-view-enter"
          >
            {errorMsg && (
              <div className="mb-5 px-4 py-2.5 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border)] text-[var(--am-text-secondary)] text-xs flex items-center justify-between am-popover-enter">
                <span>{errorMsg}</span>
                <button
                  onClick={clearError}
                  className="text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {loading ? (
              <div className="text-sm text-[var(--am-text-muted)] py-20 text-center">加载中...</div>
            ) : view === 'new' ? (
              <DiscoverNewView
                playlists={playlists}
                isLoggedIn={Boolean(user)}
                refreshingDiscover={refreshingDiscover}
                onNavigateDaily={() => handleNavigate('daily')}
                onRefreshDiscover={() => void handleRefreshDiscover()}
                onOpenPlaylist={handleOpenPlaylist}
              />
            ) : view === 'featured' ? (
              <FeaturedView
                featuredTab={featuredTab}
                toplists={toplists}
                squarePlaylists={squarePlaylists}
                squareCat={squareCat}
                topArtists={topArtists}
                artistArea={artistArea}
                artistType={artistType}
                newAlbums={newAlbums}
                newSongs={newSongs}
                topMvs={topMvs}
                onSelectTab={(tab) => {
                  setLoading(true)
                  void loadFeaturedTab(tab).finally(() => setLoading(false))
                }}
                onSelectSquareCat={handleSelectSquareCat}
                onSelectArtistFilter={handleSelectArtistFilter}
                onOpenPlaylist={handleOpenPlaylist}
                onOpenArtist={handleOpenArtist}
                onOpenAlbum={handleOpenAlbum}
                onOpenMv={handleOpenMv}
                renderSongList={renderSongList}
              />
            ) : view === 'discoverPodcasts' ? (
              <DiscoverPodcastsView hotRadios={hotRadios} onOpenPodcast={handleOpenPodcast} />
            ) : view === 'following' ? (
              <FollowingView
                events={followingEvents}
                subArtists={subArtists}
                follows={follows}
                onPlaySong={(s) => void playSong(s, [s])}
                onOpenAlbum={handleOpenAlbum}
                onOpenPlaylist={handleOpenPlaylist}
                onOpenArtist={handleOpenArtist}
                onOpenUserProfile={handleOpenUserProfile}
                onOpenComments={openComments}
              />
            ) : view === 'inbox' && user ? (
              <InboxView user={user} onOpenUserProfile={handleOpenUserProfile} />
            ) : view === 'local' ? (
              <LocalMusicView
                downloadDir={downloadDir}
                downloadedFiles={downloadedFiles}
                onChooseDownloadDir={() => void chooseDownloadDir()}
                onRefreshLocal={() => void refreshDownloads()}
                onPlayLocal={playLocalFile}
                onDeleteFile={(f) => void deleteDownloaded(f)}
              />
            ) : view === 'profile' && user ? (
              <ProfileView
                key={`profile-${user.userId}`}
                user={user}
                userDetail={userDetail}
                userPlaylists={userPlaylists}
                profileRecentSongs={profileRecent.songs}
                profilePlayTimeMap={profileHasRealTimestamps ? profileRecent.playTimeMap : undefined}
                currentUserId={user.userId}
                onViewAllRecords={() => handleNavigate('record')}
                onOpenPlaylist={handleOpenPlaylist}
                onOpenUserProfile={handleOpenUserProfile}
                onToggleFollowUser={handleToggleFollowUser}
                onRemoveFollower={handleRemoveFollower}
                onCreatePlaylist={() => setPlaylistEditorMode('create')}
                onDailySignin={() => void handleDailySignin()}
                renderSongList={renderSongList}
              />
            ) : view === 'userProfile' && otherUserProfile ? (
              <ProfileView
                key={`user-profile-${otherUserProfile.user.userId}`}
                user={otherUserProfile.user}
                userDetail={otherUserProfile.detail}
                userPlaylists={otherUserProfile.playlists}
                profileRecentSongs={otherUserProfile.recentSongs}
                isSelf={false}
                currentUserId={user?.userId}
                canSeeFansOrFollows={otherUserProfile.canSeeFansOrFollows ?? true}
                fansOrFollowsPrivacyMessage={otherUserProfile.fansOrFollowsPrivacyMessage}
                onOpenPlaylist={handleOpenPlaylist}
                onOpenUserProfile={handleOpenUserProfile}
                onToggleFollowUser={handleToggleFollowUser}
                renderSongList={renderSongList}
              />
            ) : view === 'downloads' ? (
              <DownloadsView
                downloadQuality={downloadQuality}
                downloads={downloads}
                downloadedFiles={downloadedFiles}
                onGoToSettings={() => setView('settings')}
                onPlayLocal={playLocalFile}
                onDeleteFile={(f) => void deleteDownloaded(f)}
              />
            ) : view === 'settings' ? (
              <SettingsView
                quality={quality}
                downloadQuality={downloadQuality}
                downloadDir={downloadDir}
                themeMode={themeMode}
                resolvedTheme={resolvedTheme}
                adaptiveThemeEnabled={adaptiveThemeEnabled}
                autoPlayLast={autoPlayLast}
                showTranslation={showTranslation}
                showSpectrum={showSpectrum}
                automixEnabled={automixEnabled}
                mvMiniWindowEnabled={mvMiniWindowEnabled}
                desktopLyricOpen={desktopLyricOpen}
                autoScrapeLyricEnabled={autoScrapeLyricEnabled}
                lyricScrapeNotifyEnabled={lyricScrapeNotifyEnabled}
                autoTranslateLyricEnabled={autoTranslateLyricEnabled}
                onSelectQuality={(q) => void setQuality(q)}
                onSelectDownloadQuality={(q, label) => {
                  setDownloadQuality(q)
                  showToast(`默认下载音质已设为：${label}`)
                }}
                onChooseDownloadDir={() => void chooseDownloadDir()}
                onSelectThemeMode={(mode) => {
                  setThemeMode(mode)
                  const labels = { system: '跟随系统', light: '浅色模式', dark: '深色模式' } as const
                  showToast(`外观模式已切换为：${labels[mode]}`)
                }}
                onToggleAdaptiveTheme={() => setAdaptiveThemeEnabled(!adaptiveThemeEnabled)}
                onToggleAutoPlayLast={() => {
                  const next = !autoPlayLast
                  setAutoPlayLast(next)
                  showToast(next ? '已开启启动自动续播上次歌曲' : '已关闭启动自动续播')
                }}
                onToggleShowTranslation={() => setShowTranslation(!showTranslation)}
                onToggleShowSpectrum={() => setShowSpectrum(!showSpectrum)}
                onToggleAutomix={() => {
                  const next = !automixEnabled
                  setAutomixEnabled(next)
                  showToast(next ? '已开启 AutoMix 智能过渡' : '已关闭 AutoMix')
                }}
                onToggleMvMiniWindow={() => {
                  const next = !mvMiniWindowEnabled
                  setMvMiniWindowEnabled(next)
                  showToast(next ? '已开启切换界面时小窗播放 MV' : '已关闭切换界面时小窗播放 MV')
                }}
                onToggleDesktopLyric={() => void handleToggleDesktopLyric()}
                onToggleAutoScrapeLyric={() => {
                  const next = !autoScrapeLyricEnabled
                  setAutoScrapeLyricEnabled(next)
                  showToast(next ? '已开启自动刮削歌词' : '已关闭自动刮削歌词')
                }}
                onToggleLyricScrapeNotify={() => {
                  const next = !lyricScrapeNotifyEnabled
                  setLyricScrapeNotifyEnabled(next)
                  showToast(next ? '已开启找到歌词通知' : '已关闭找到歌词通知')
                }}
                onToggleAutoTranslateLyric={() => {
                  const next = !autoTranslateLyricEnabled
                  setAutoTranslateLyricEnabled(next)
                  showToast(next ? '已开启必应自动翻译歌词' : '已关闭自动翻译歌词')
                }}
              />
            ) : view === 'daily' ? (
              <DailyRecommendView
                songs={dailySongs}
                onPlayAll={() => {
                  if (dailySongs.length > 0) void playSong(dailySongs[0], dailySongs)
                }}
                renderSongList={renderSongList}
              />
            ) : view === 'fm' ? (
              <PersonalFmView
                songs={fmSongs}
                onRefreshFm={() => handleNavigate('fm')}
                onTrashFm={(s) => void handleTrashFmSong(s)}
                renderSongList={renderSongList}
              />
            ) : view === 'cloud' ? (
              <CloudMusicView
                songs={cloudSongs}
                onDeleteCloud={(s) => void handleDeleteCloudSong(s)}
                renderSongList={renderSongList}
              />
            ) : view === 'record' ? (
              <RecordView
                recordType={recordType}
                recentSongs={displayedRecent.songs}
                recentPlayTimeMap={displayedRecent.playTimeMap}
                recordSongs={recordSongs}
                onSelectTab={handleSelectRecordTab}
                renderSongList={renderSongList}
              />
            ) : view === 'podcasts' ? (
              <PodcastsView
                subRadios={subRadios}
                hotRadios={hotRadios}
                onOpenPodcast={handleOpenPodcast}
              />
            ) : view === 'podcast' && activePodcast ? (
              <PodcastDetailView
                activePodcast={activePodcast}
                isSub={subRadios.some((r) => r.id === activePodcast.radio.id)}
                subBusy={podcastSubBusy}
                onPlaySongs={(s, q) => void playSong(s, q)}
                onToggleSubscribePodcast={(r, sub) => void handleToggleSubscribePodcast(r, sub)}
                onShare={handleOpenShare}
                renderSongList={renderSongList}
              />
            ) : view === 'sublist' ? (
              <SublistView
                subAlbums={subAlbums}
                subArtists={subArtists}
                onOpenAlbum={handleOpenAlbum}
                onOpenArtist={handleOpenArtist}
              />
            ) : view === 'album' && activeAlbum?.album ? (
              <AlbumDetailView
                activeAlbum={{ ...activeAlbum, album: activeAlbum.album }}
                albumSubBusy={albumSubBusy}
                onPlaySongs={(s, q) => void playSong(s, q)}
                onOpenArtist={handleOpenArtist}
                onToggleSubscribeAlbum={(a, sub) => void handleToggleSubscribeAlbum(a, sub)}
                onDownloadAll={(songs) => void handleDownloadBatch(songs)}
                onShare={handleOpenShare}
                onOpenComments={openComments}
                renderSongList={renderSongList}
              />
            ) : view === 'artist' && activeArtist?.artist ? (
              <ArtistDetailView
                activeArtist={{ ...activeArtist, artist: activeArtist.artist }}
                artistTab={artistTab}
                followBusy={followBusy}
                onSelectTab={setArtistTab}
                onPlaySongs={(s, q) => void playSong(s, q)}
                onToggleFollowArtist={(a, followed) => void handleToggleFollowArtist(a, followed)}
                onShare={handleOpenShare}
                onOpenAlbum={handleOpenAlbum}
                onOpenArtist={handleOpenArtist}
                onOpenMv={handleOpenMv}
                renderSongList={renderSongList}
              />
            ) : view === 'mv' && activeMvId ? (
              <MvDetailView
                mvId={activeMvId}
                onOpenArtist={handleOpenArtist}
                onOpenMv={handleOpenMv}
                onOpenComments={openComments}
                onShare={handleOpenShare}
              />
            ) : view === 'playlist' && activePlaylist ? (
              <PlaylistDetailView
                activePlaylist={activePlaylist}
                isLikedPlaylist={activePlaylist.id === likedPlaylist?.id}
                isOwnedPlaylist={Boolean(user && activePlaylist.creator?.userId === user.userId)}
                isHeartbeatMode={isHeartbeatMode}
                startingHeartbeat={startingHeartbeat}
                onPlaySongs={(s, q) => void playSong(s, q)}
                onStartHeartbeat={() => void handleShuffleLikedPlaylist()}
                onToggleSubscribePlaylist={(pl) => void handleToggleSubscribePlaylist(pl)}
                onEditPlaylist={() => setPlaylistEditorMode('edit')}
                onDeletePlaylist={(pl) => void handleDeletePlaylist(pl)}
                onRemoveSongsFromPlaylist={(pid, songs) =>
                  void handleRemoveSongsFromPlaylist(pid, songs)
                }
                onAddSongsToPlaylist={(songs) => setAddToPlaylistSongs(songs)}
                onDownloadAll={(songs) => void handleDownloadBatch(songs)}
                onShare={handleOpenShare}
                onOpenComments={openComments}
                renderSongList={renderSongList}
              />
            ) : (
              <SearchView
                searchTab={searchTab}
                searchResults={searchResults}
                onSelectTab={(t) => void handleSearch(undefined, t)}
                onOpenAlbum={handleOpenAlbum}
                onOpenArtist={handleOpenArtist}
                onOpenPlaylist={handleOpenPlaylist}
                onOpenMv={handleOpenMv}
                onOpenPodcast={handleOpenPodcast}
                onOpenUserProfile={handleOpenUserProfile}
                onPlaySong={(s, q) => void playSong(s, q)}
                renderSongList={renderSongList}
              />
            )}
          </div>
        </main>
      </div>

      <LyricDrawer
        open={showLyrics}
        onClose={() => setShowLyrics(false)}
        onOpenArtist={handleOpenArtist}
        onOpenAlbum={handleOpenAlbum}
        onOpenComments={currentSong ? () => openSongComments(currentSong) : undefined}
        onOpenSimilar={currentSong ? () => setSimilarSong(currentSong) : undefined}
      />
      <QueueDrawer
        open={showQueue}
        user={user}
        onClose={() => setShowQueue(false)}
        onRequireLogin={() => setShowLogin(true)}
        onPlaylistCreated={() => {
          if (user) {
            void getUserPlaylists(user.userId).then(setUserPlaylists)
          }
        }}
      />
      <ListenTogetherDrawer
        open={showListenTogether}
        user={user}
        follows={follows}
        listenTogether={listenTogether}
        onClose={() => setShowListenTogether(false)}
        onRequireLogin={() => setShowLogin(true)}
      />
      <ShareModal
        target={shareTarget}
        user={user}
        onClose={() => setShareTarget(null)}
        onRequireLogin={() => setShowLogin(true)}
      />
      <AddToPlaylistModal
        songs={addToPlaylistSongs}
        user={user}
        userPlaylists={userPlaylists}
        onClose={() => setAddToPlaylistSongs(null)}
        onRequireLogin={() => setShowLogin(true)}
        onPlaylistsChanged={() => {
          if (user) {
            void getUserPlaylists(user.userId).then(setUserPlaylists)
          }
        }}
      />
      <PlaylistEditorModal
        mode={playlistEditorMode}
        playlist={playlistEditorMode === 'edit' ? activePlaylist : null}
        onClose={() => setPlaylistEditorMode(null)}
        onRequireLogin={() => setShowLogin(true)}
        onSaved={(updated) => {
          if (updated && activePlaylist) {
            setActivePlaylist({
              ...activePlaylist,
              name: updated.name,
              description: updated.description,
              tags: updated.tags,
            })
          }
          if (user) {
            void getUserPlaylists(user.userId).then(setUserPlaylists)
          }
        }}
      />
      <CommentDrawer
        target={commentTarget}
        user={user}
        onClose={() => setCommentTarget(null)}
        onRequireLogin={() => setShowLogin(true)}
        onOpenUserProfile={handleOpenUserProfile}
      />
      <SimilarModal
        song={similarSong}
        onClose={() => setSimilarSong(null)}
        onPlaySong={(s, q) => void playSong(s, q)}
        onOpenPlaylist={(id) => {
          setShowLyrics(false)
          handleOpenPlaylist(id)
        }}
      />
      <LoginModal
        open={showLogin}
        onClose={() => setShowLogin(false)}
        onSuccess={() => void loadUserSession()}
      />

      <ToastBanner />
      <MvMiniPlayer onReturnToMv={(mvId) => handleOpenMv(mvId)} />
      <ContextMenu />
    </div>
  )
}
