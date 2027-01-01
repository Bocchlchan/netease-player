import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import {
  clearSongListenMemoryCache,
  isLocalVideo,
  deleteCloudSong,
  getCloudLibrary,
  type CloudLibraryResult,
  getDailyRecommendSongs,
  getHistoryRecommendDates,
  getHistoryRecommendSongs,
  getPersonalFm,
  getPlaylistDetail,
  getSearchBestMatch,
  getSongArtists,
  searchMulti,
  trashFmSong,
  type PersonalFmModeId,
  type Song,
  type UserProfile,
} from './api/netease'
import { X } from './icons'
import type { CommentTarget } from './components/CommentDrawer'
import type { ShareTarget } from './components/ShareModal'
import { DeferredOverlay } from './components/DeferredOverlay'
import { uploadCloudAudioFiles } from './core/cloudUpload'
import { formatDisplaySongName } from './core/lyricUncensor'
import {
  AdvancedTuning,
  AddToPlaylistModal,
  AlbumDetailView,
  ArtistDetailView,
  CloudMatchModal,
  CloudMusicView,
  CommentDrawer,
  DailyRecommendView,
  DiscoverPodcastsView,
  FeaturedView,
  FollowingView,
  DownloadsView,
  InboxView,
  LevelModal,
  ListenTogetherDrawer,
  LocalMusicView,
  LoginModal,
  LyricDrawer,
  LyricPosterModal,
  MusicLibraryView,
  MvDetailView,
  PersonalFmView,
  PlaylistDetailView,
  PlaylistEditorModal,
  PodcastDetailView,
  PodcastsView,
  ProfileSettingsModal,
  ProfileView,
  QueueDrawer,
  RecognizeModal,
  RecordView,
  SearchView,
  SettingsView,
  ShareModal,
  SimilarModal,
  SongMemoryModal,
  SongTable,
  SublistView,
  VinylCheckinModal,
  VipModal,
} from './lazyComponents'
import { ContextMenu } from './components/ContextMenu'
import { ChristmasAtmosphere } from './components/ChristmasAtmosphere'
import { MusicPulseLoader } from './components/LoadingSkeleton'
import { PlayerBar } from './components/PlayerBar'
import { ToastBanner } from './components/ToastBanner'
import { TopNavBar } from './components/TopNavBar'
import { UpdateBanner } from './components/UpdateBanner'
import { useAutoCheckin } from './hooks/useAutoCheckin'
import { useAutoUpdater } from './hooks/useAutoUpdater'
import { useBackgroundFm } from './hooks/useBackgroundFm'
import { useDesktopIntegration } from './hooks/useDesktopIntegration'
import { useDownloads } from './hooks/useDownloads'
import { useListenTogether } from './hooks/useListenTogether'
import { useNavigation } from './hooks/useNavigation'
import { useAccount } from './hooks/useAccount'
import { useCatalog } from './hooks/useCatalog'
import { useDiscover } from './hooks/useDiscover'
import { usePlaylists } from './hooks/usePlaylists'
import { playShuffled, usePlayerStore } from './store/playerStore'
import { isNavTab, loadLastNavTab, saveLastNavTab } from './store/player/persistence'
import { showToastMessage } from './store/toastStore'
import type { ViewMode } from './types/view'
import { DiscoveryHome } from './views/DiscoveryHome'
import { MvMiniPlayer } from './components/MvMiniPlayer'
import { LocalVideoModal, type LocalVideoTarget } from './components/LocalVideoModal'
import { useMvStore } from './store/mvStore'
import type {
  RenderSongListOptions,
  SearchResultsState,
  SearchTab,
} from './views/types'

function LoadingView() {
  return <MusicPulseLoader />
}

export default function App() {
  const [initialNavTab] = useState(() => loadLastNavTab())
  const {
    view, mainRef, loading, loadFailed, retry, runLoader, canGoBack, canGoForward, setView, resetNavigation, goBack, goForward,
  } = useNavigation(initialNavTab)
  const currentViewRef = useRef<ViewMode>(initialNavTab)
  const [initializing, setInitializing] = useState(true)
  const [activeMvId, setActiveMvId] = useState<number | null>(null)
  const [localVideoFile, setLocalVideoFile] = useState<LocalVideoTarget | null>(null)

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
  const [historyDailyDates, setHistoryDailyDates] = useState<string[]>([])
  const [selectedDailyDate, setSelectedDailyDate] = useState<string | null>(null)
  const [loadingHistoryDaily, setLoadingHistoryDaily] = useState(false)
  const dailyRequest = useRef(0)
  const [fmSongs, setFmSongs] = useState<Song[]>([])
  const [fmMode, setFmMode] = useState<PersonalFmModeId>('DEFAULT')
  const [fmLoading, setFmLoading] = useState(false)
  const fmRequest = useRef(0)
  const [cloudLibrary, setCloudLibrary] = useState<CloudLibraryResult>({
    songs: [],
    count: 0,
    usedBytes: 0,
    maxBytes: 0,
    addTimeBySongId: {},
  })
  const [uploadingCloud, setUploadingCloud] = useState(false)
  const [isDraggingFiles, setIsDraggingFiles] = useState(false)
  const [drawer, setDrawer] = useState<'queue' | 'together' | CommentTarget | null>(null)
  const commentTarget = typeof drawer === 'object' ? drawer : null
  const showQueue = drawer === 'queue'
  const showListenTogether = drawer === 'together'
  const closeDrawer = useCallback(() => setDrawer(null), [])
  const [shareTarget, setShareTarget] = useState<ShareTarget | null>(null)
  const [similarSong, setSimilarSong] = useState<Song | null>(null)
  const [memorySong, setMemorySong] = useState<Song | null>(null)
  const [matchCloudSongTarget, setMatchCloudSongTarget] = useState<Song | null>(null)
  const [posterState, setPosterState] = useState<{ open: boolean; lineIndex: number }>({
    open: false,
    lineIndex: 0,
  })
  const [showLyrics, setShowLyrics] = useState(false)
  const [showRecognize, setShowRecognize] = useState(false)
  const [miniMode, setMiniMode] = useState(false)
  const closeLyrics = useCallback(() => setShowLyrics(false), [])

  useEffect(() => {
    return window.electronAPI?.onMiniModeChange?.(setMiniMode)
  }, [])

  const toggleMiniMode = useCallback(() => {
    const next = !miniMode
    setMiniMode(next)
    void window.electronAPI?.setMiniMode?.(next)
  }, [miniMode])

  const {
    user, userDetail, userPlaylists, playlistLoadFailed, refreshPlaylists, showLogin, openLogin, closeLogin,
    showProfileSettings, openProfileSettings, closeProfileSettings,
    showVipModal, openVipModal, closeVipModal,
    showLevelModal, openLevelModal, closeLevelModal,
    showVinylCard, openVinylCard, closeVinylCard, applyProfileUpdate,
    profileTabTarget, loadUserSession, logout, switchAccount,
    likedIds, handleToggleLike, follows, followingEvents, loadFollowing,
    openProfile, otherUserProfile, openUserProfile, handleToggleFollowUser, handleRemoveFollower,
    handleDailySignin, handleVinylCheckin, recordType, recordSongs, handleSelectRecordTab,
    displayedRecent, profileRecent, profileHasRealTimestamps, syncCloudRecent,
  } = useAccount(view, runLoader)
  const {
    playlists, refreshingDiscover, handleRefreshDiscover, loadDiscover,
    hotRadios, loadHotRadios, featured, openFeatured,
  } = useDiscover(runLoader)
  const {
    activeAlbum, albumSubBusy, subAlbums, handleOpenAlbum, handleToggleSubscribeAlbum, resetSubscriptions,
    activeArtist, artistTab, setArtistTab, followBusy, subArtists, handleOpenArtist, handleToggleFollowArtist,
    activePodcast, podcastSubBusy, subRadios, handleOpenPodcast, handleToggleSubscribePodcast,
    loadSubscriptions, loadFollowedArtists, loadPodcasts,
  } = useCatalog({ user, openLogin, closeLyrics, runLoader })
  const {
    activePlaylist, setActivePlaylist, handleOpenPlaylist, handleToggleSubscribePlaylist,
    startingHeartbeat, likedPlaylist, handleOpenLikedPlaylist, handleShuffleLikedPlaylist,
    handleDeletePlaylist, handleRemoveSongsFromPlaylist, addToPlaylistSongs, setAddToPlaylistSongs,
    playlistEditorMode, setPlaylistEditorMode,
  } = usePlaylists({ user, userPlaylists, refreshPlaylists, openLogin, setView, runLoader })
  const { desktopLyricOpen, handleToggleDesktopLyric } = useDesktopIntegration(() => {
    const song = usePlayerStore.getState().currentSong
    if (song) void handleToggleLike(song)
  })
  useAutoUpdater()
  useAutoCheckin(user?.userId ?? null)
  useBackgroundFm(user?.userId ?? null)
  const listenTogether = useListenTogether(user, openLogin)

  const currentSong = usePlayerStore((s) => s.currentSong)
  const lyrics = usePlayerStore((s) => s.lyrics)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const isHeartbeatMode = usePlayerStore((s) => s.isHeartbeatMode)
  const activeFmMode = usePlayerStore((s) => s.activeFmMode)
  const queueLength = usePlayerStore((s) => s.queue.length)
  const currentIndex = usePlayerStore((s) => s.currentIndex)
  const downloadQuality = usePlayerStore((s) => s.downloadQuality)
  const mvMiniWindowEnabled = usePlayerStore((s) => s.mvMiniWindowEnabled)
  const autoUncensorLyricEnabled = usePlayerStore((s) => s.autoUncensorLyricEnabled)
  const errorMsg = usePlayerStore((s) => s.errorMsg)
  const {
    clearError,
    playSong,
    playLocalFile,
    appendQueueSongs,
    restoreLastSession,
  } = usePlayerStore.getState()

  const {
    downloads,
    downloadDir,
    downloadedFiles,
    localFiles,
    cancelDownload,
    refreshDownloads,
    downloadSong,
    downloadMv,
    downloadBatch: handleDownloadBatch,
    chooseDownloadDir,
    deleteDownloaded,
  } = useDownloads(downloadQuality)

  const handleNavBack = useCallback(() => {
    setShowLyrics(false)
    goBack()
  }, [goBack])

  const handleNavForward = useCallback(() => {
    setShowLyrics(false)
    goForward()
  }, [goForward])

  useEffect(() => {
    document.title = currentSong
      ? `${formatDisplaySongName(currentSong.name, autoUncensorLyricEnabled)} - ${getSongArtists(currentSong)}`
      : 'cTunes'
  }, [currentSong, autoUncensorLyricEnabled])

  useEffect(() => {
    currentViewRef.current = view
    if (isNavTab(view)) saveLastNavTab(view)
  }, [view])

  const startupTabRef = useRef({
    openFeatured: () => {},
    loadHotRadios: async (): Promise<void | (() => void)> => {},
    loadFollowing: async (_uid?: number): Promise<void | (() => void)> => {},
    loadFollowedArtists: async (): Promise<void | (() => void)> => {},
    loadFm: async (_mode: PersonalFmModeId, _autoPlay?: boolean): Promise<void | (() => void)> => {},
    fmMode: 'DEFAULT' as PersonalFmModeId,
    runLoader,
    setView,
  })

  const handlePlayLocalVideo = useCallback((file: LocalVideoTarget) => {
    if (usePlayerStore.getState().isPlaying) {
      usePlayerStore.getState().setIsPlaying(false)
    }
    const mvState = useMvStore.getState()
    if (mvState.miniVisible) mvState.setMiniVisible(false)
    if (mvState.isPlaying) mvState.setMvPlaying(false)
    setLocalVideoFile(file)
  }, [])

  useEffect(() => {
    const onFilesDropped = window.electronAPI?.onFilesDropped
    if (!onFilesDropped) return
    return onFilesDropped((ev) => {
      if (ev.type === 'enter' || ev.type === 'over') {
        setIsDraggingFiles(true)
        return
      }
      if (ev.type === 'leave') {
        setIsDraggingFiles(false)
        return
      }
      if (ev.type === 'drop') {
        setIsDraggingFiles(false)
        const paths = ev.paths ?? []
        if (paths.length === 0 || !window.electronAPI?.inspectLocalFiles) return
        void window.electronAPI.inspectLocalFiles(paths).then((files) => {
          if (files.length === 0) {
            showToastMessage('未检测到支持的文件（MP3/FLAC/M4A/MP4/WAV/AAC/OGG/EC3/EAC3）')
            return
          }
          const first = files[0]
          if (isLocalVideo(first)) {
            handlePlayLocalVideo(first)
            return
          }
          playLocalFile(
            first.filePath,
            first.title || first.fileName,
            first.artist || '本地音乐',
            first.ext,
            first.size,
            first.album,
            first,
          )
          showToastMessage(
            files.length > 1
              ? `已识别 ${files.length} 个音频文件，正在播放《${first.title || first.fileName}》`
              : `正在播放本地音频《${first.title || first.fileName}》`,
          )
        })
      }
    })
  }, [playLocalFile, handlePlayLocalVideo])

  const resetAccountViews = () => {
    resetNavigation(view === 'library' ? 'library' : 'new')
    resetSubscriptions()
    setActivePlaylist(null)
    setPlaylistEditorMode(null)
    setAddToPlaylistSongs(null)
    setMatchCloudSongTarget(null)
    setDrawer(null)
    dailyRequest.current++
    fmRequest.current++
    setLoadingHistoryDaily(false)
    setFmLoading(false)
    setDailySongs([])
    setHistoryDailyDates([])
    setSelectedDailyDate(null)
    setCloudLibrary({
      songs: [],
      count: 0,
      usedBytes: 0,
      maxBytes: 0,
      addTimeBySongId: {},
    })
    setFmSongs([])
  }

  const handleLogout = async () => {
    await logout()
    resetAccountViews()
  }

  const handleSwitchAccount = async (userId: number) => {
    if (await switchAccount(userId)) resetAccountViews()
  }

  const loadFm = async (nextMode: PersonalFmModeId, autoPlay = true) => {
    const request = ++fmRequest.current
    const songs = await getPersonalFm(nextMode, 3)
    return () => {
      if (request !== fmRequest.current) return
      setFmMode(nextMode)
      setFmSongs(songs)
      if (autoPlay && songs.length > 0) void playSong(songs[0], songs, { fmMode: nextMode })
    }
  }

  useEffect(() => {
    startupTabRef.current = {
      openFeatured,
      loadHotRadios,
      loadFollowing,
      loadFollowedArtists,
      loadFm,
      fmMode,
      runLoader,
      setView,
    }
  })

  useEffect(() => {
    let active = true
    restoreLastSession()
    const restorePublicTab = async () => {
      const h = startupTabRef.current
      if (initialNavTab === 'featured') {
        h.openFeatured()
      } else if (initialNavTab === 'discoverPodcasts') {
        await h.runLoader('discoverPodcasts', h.loadHotRadios)
      } else if (initialNavTab === 'fm') {
        await h.runLoader('fm', () =>
          h.loadFm(h.fmMode, false).catch(() => () => {
            if (currentViewRef.current === 'fm') h.setView('new')
          }),
        )
      }
    }
    const restoreAuthTab = async (profile: UserProfile | null) => {
      if (!active || currentViewRef.current !== initialNavTab) return
      const h = startupTabRef.current
      if (initialNavTab === 'following') {
        if (!profile) {
          h.setView('new')
          return
        }
        await h.runLoader('following', async () => {
          const [applyFollowing, applyArtists] = await Promise.all([
            h.loadFollowing(profile.userId),
            h.loadFollowedArtists(),
          ])
          return () => {
            applyFollowing?.()
            applyArtists?.()
          }
        })
      }
    }
    void Promise.all([
      loadDiscover(),
      loadUserSession().then((profile) => restoreAuthTab(profile)),
      refreshDownloads(),
      restorePublicTab(),
    ])
      .catch(console.error)
      .finally(() => {
        if (active) setInitializing(false)
      })
    return () => {
      active = false
    }
  }, [initialNavTab, loadDiscover, loadUserSession, refreshDownloads, restoreLastSession])

  const handleLoadFmMode = async (nextMode: PersonalFmModeId) => {
    const load = loadFm(nextMode)
    const request = fmRequest.current
    setFmLoading(true)
    try {
      const apply = await load
      apply()
    } catch {
      if (request === fmRequest.current) showToastMessage('加载私人 FM 失败，请稍后重试')
    } finally {
      if (request === fmRequest.current) setFmLoading(false)
    }
  }

  const handleSelectDailyDate = async (date: string | null) => {
    const request = ++dailyRequest.current
    setSelectedDailyDate(date)
    setLoadingHistoryDaily(true)
    try {
      const songs = date ? await getHistoryRecommendSongs(date) : await getDailyRecommendSongs()
      if (request === dailyRequest.current) setDailySongs(songs)
    } catch (err) {
      if (request !== dailyRequest.current) return
      showToastMessage(err instanceof Error ? err.message : '加载历史日推失败')
    } finally {
      if (request === dailyRequest.current) setLoadingHistoryDaily(false)
    }
  }

  const handleNavigate = (target: ViewMode) => {
    if (!user && ['following', 'inbox', 'profile', 'daily', 'cloud', 'sublist', 'podcasts'].includes(target)) {
      openLogin()
      return
    }
    switch (target) {
      case 'library':
        setView('library')
        break
      case 'new':
        if (view === 'new') void handleRefreshDiscover()
        else setView('new')
        break
      case 'featured':
        openFeatured()
        break
      case 'discoverPodcasts':
        void runLoader(target, loadHotRadios)
        break
      case 'following':
        void runLoader(target, async () => {
          const [applyFollowing, applyArtists] = await Promise.all([loadFollowing(), loadFollowedArtists()])
          return () => {
            applyFollowing?.()
            applyArtists?.()
          }
        })
        break
      case 'profile':
        openProfile()
        break
      case 'daily':
        void runLoader(target, async () => {
          dailyRequest.current++
          setLoadingHistoryDaily(false)
          setSelectedDailyDate(null)
          const [songs, dates] = await Promise.all([
            getDailyRecommendSongs(),
            getHistoryRecommendDates().catch(() => [] as string[]),
          ])
          return () => {
            setDailySongs(songs)
            setHistoryDailyDates(dates)
          }
        })
        break
      case 'fm':
        setFmLoading(false)
        void runLoader(target, () => loadFm(fmMode))
        break
      case 'cloud':
        void runLoader(target, async () => {
          const library = await getCloudLibrary()
          return () => setCloudLibrary(library)
        })
        break
      case 'record':
        if (!user && recordType === 'recent') setView(target)
        else handleSelectRecordTab(recordType)
        break
      case 'sublist':
        void runLoader(target, loadSubscriptions)
        break
      case 'podcasts':
        void runLoader(target, loadPodcasts)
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

  const handleOpenMv = (mvId: number) => {
    if (!mvId) return
    setShowLyrics(false)
    void runLoader('mv', async () => () => setActiveMvId(mvId), mvId)
  }

  const handleOpenUserProfile = (uid: number) => {
    if (!uid) return
    closeLyrics()
    closeDrawer()
    openUserProfile(uid)
  }

  const handleSearch = async (keywordOverride?: string, tabOverride?: SearchTab) => {
    const q = (keywordOverride ?? searchInput).trim()
    if (!q) return
    const t = tabOverride ?? searchTab
    await runLoader('search', async () => {
      setSearchInput(q)
      setSearchTab(t)
      const [result, bestMatch] = await Promise.all([
        searchMulti(q, t),
        t === 1 ? getSearchBestMatch(q).catch(() => undefined) : Promise.resolve(undefined),
      ])
      return () => setSearchResults({ ...result, bestMatch })
    }, `${t}:${q}`)
  }

  const openSongComments = useCallback(
    (song: Song) => {
      const uncensor = usePlayerStore.getState().autoUncensorLyricEnabled
      setDrawer({
        type: 'song',
        id: song.id,
        title: formatDisplaySongName(song.name, uncensor),
        subtitle: getSongArtists(song),
      })
    },
    [],
  )

  const handlePlayNextSong = useCallback(
    (song: Song) => {
      const result = usePlayerStore.getState().playNext(song)
      if (result === 'added') {
        showToastMessage(`已添加到下一首播放：《${song.name}》`)
      } else if (result === 'alreadyCurrent') {
        showToastMessage('该歌曲正在播放中')
      }
    },
    [],
  )

  const handleTrashFmSong = useCallback(
    async (song: Song) => {
      if (!user) {
        openLogin()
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
    [user, currentSong, openLogin],
  )

  const handleDeleteCloudSong = useCallback(
    async (song: Song) => {
      if (!user) {
        openLogin()
        return
      }
      if (!window.confirm(`确定从音乐云盘删除《${song.name}》吗？`)) return
      try {
        await deleteCloudSong([song.id])
        setCloudLibrary((prev) => ({
          ...prev,
          songs: prev.songs.filter((s) => s.id !== song.id),
          count: Math.max(0, prev.count - 1),
        }))
        void getCloudLibrary()
          .then(setCloudLibrary)
          .catch(() => {})
        showToastMessage(`已从云盘删除《${song.name}》`)
      } catch (err) {
        showToastMessage(err instanceof Error ? err.message : '删除云盘歌曲失败')
      }
    },
    [user, openLogin],
  )

  const handleUploadCloudSong = useCallback(async () => {
    if (!user) {
      openLogin()
      return
    }
    if (!window.electronAPI?.pickCloudAudioFiles || uploadingCloud) return
    setUploadingCloud(true)
    try {
      const res = await uploadCloudAudioFiles()
      if (res.canceled) return
      if (res.error === 'NEED_LOGIN') {
        openLogin()
        return
      }
      const uploaded = res.uploaded ?? 0
      const failedCount = res.failed.length
      if (uploaded > 0) {
        setCloudLibrary(await getCloudLibrary())
      }
      if (failedCount > 0) {
        showToastMessage(`已上传 ${uploaded} 首，失败 ${failedCount} 首：${res.failed[0]}`)
      } else if (uploaded > 0) {
        showToastMessage(`已成功上传 ${uploaded} 首歌曲到音乐云盘`)
      } else if (res.error) {
        showToastMessage(res.error)
      }
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : '上传云盘失败')
    } finally {
      setUploadingCloud(false)
    }
  }, [user, openLogin, uploadingCloud])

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
      onPlay={playSong}
      onPlayNext={handlePlayNextSong}
      onOpenArtist={handleOpenArtist}
      onOpenAlbum={handleOpenAlbum}
      onToggleLike={handleToggleLike}
      onDownload={downloadSong}
      onShare={(s) =>
        setShareTarget({
          type: 'song',
          id: s.id,
          title: s.name,
          subtitle: getSongArtists(s),
          cover: s.al?.picUrl ?? s.album?.picUrl ?? fallbackCover,
          url: `https://music.163.com/#/song?id=${s.id}`,
        })
      }
      onOpenComments={openSongComments}
      onOpenSimilar={setSimilarSong}
      onOpenMemory={setMemorySong}
      onOpenMv={(s) => {
        const mvId = s.mv ?? s.mvid
        if (mvId) handleOpenMv(mvId)
      }}
      onAddToPlaylist={(s) => setAddToPlaylistSongs([s])}
      {...options}
    />
  )

  useEffect(() => {
    if (!user) clearSongListenMemoryCache()
  }, [user])

  useEffect(() => {
    if (!activeFmMode || currentIndex < 0 || queueLength - 1 - currentIndex > 1) return
    let cancelled = false
    void getPersonalFm(activeFmMode, 3)
      .then((more) => {
        if (cancelled || usePlayerStore.getState().activeFmMode !== activeFmMode || more.length === 0) {
          return
        }
        appendQueueSongs(more)
        setFmSongs((prev) => {
          const ids = new Set(prev.map((s) => s.id))
          const fresh = more.filter((s) => !ids.has(s.id))
          return fresh.length > 0 ? [...prev, ...fresh] : prev
        })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [activeFmMode, currentIndex, queueLength, appendQueueSongs])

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

  function renderView() {
    if (initializing || loading) return <LoadingView />
    if (loadFailed) return (
      <div className="text-center py-20 text-[var(--am-text-muted)]">
        页面加载失败
        <button type="button" className="ml-3 cursor-pointer text-[var(--am-accent)]" onClick={() => void retry()}>
          重试
        </button>
      </div>
    )
    switch (view) {
      case 'library':
        return (
          <MusicLibraryView
            key={user?.userId ?? 0}
            user={user}
            userPlaylists={userPlaylists}
            onRetryPlaylists={playlistLoadFailed ? refreshPlaylists : undefined}
            likedPlaylist={likedPlaylist}
            activePlaylist={activePlaylist}
            recentSongs={displayedRecent.songs}
            recentPlayTimeMap={displayedRecent.playTimeMap}
            onRefreshRecent={() => void syncCloudRecent(true)}
            likedIds={likedIds}
            subAlbums={subAlbums}
            subArtists={subArtists}
            localFilesCount={localFiles.length}
            isHeartbeatMode={isHeartbeatMode}
            startingHeartbeat={startingHeartbeat}
            onRequireLogin={openLogin}
            onNavigate={handleNavigate}
            onSelectPlaylist={(id) => getPlaylistDetail(id)}
            onApplyPlaylist={setActivePlaylist}
            onOpenAlbum={handleOpenAlbum}
            onOpenArtist={handleOpenArtist}
            onPlaySongs={playSong}
            onStartHeartbeat={() => void handleShuffleLikedPlaylist()}
            onToggleSubscribePlaylist={(pl) => void handleToggleSubscribePlaylist(pl)}
            onCreatePlaylist={() => setPlaylistEditorMode('create')}
            onEditPlaylist={() => setPlaylistEditorMode('edit')}
            onDeletePlaylist={(pl) => void handleDeletePlaylist(pl)}
            onRemoveSongsFromPlaylist={(pid, songs) =>
              void handleRemoveSongsFromPlaylist(pid, songs)
            }
            onAddSongsToPlaylist={setAddToPlaylistSongs}
            onDownloadAll={handleDownloadBatch}
            onShare={setShareTarget}
            onOpenComments={setDrawer}
            renderSongList={renderSongList}
          />
        )
      case 'new':
        return (
          <DiscoveryHome
            playlists={playlists}
            isLoggedIn={Boolean(user)}
            refreshingDiscover={refreshingDiscover}
            onNavigateDaily={() => handleNavigate('daily')}
            onRefreshDiscover={() => void handleRefreshDiscover()}
            onOpenPlaylist={handleOpenPlaylist}
          />
        )
      case 'featured':
        return (
          <FeaturedView
            {...featured}
            onOpenPlaylist={handleOpenPlaylist}
            onOpenArtist={handleOpenArtist}
            onOpenAlbum={handleOpenAlbum}
            onOpenMv={handleOpenMv}
            renderSongList={renderSongList}
          />
        )
      case 'discoverPodcasts':
        return (
          <DiscoverPodcastsView hotRadios={hotRadios} onOpenPodcast={handleOpenPodcast} />
        )
      case 'following':
        return (
          <FollowingView
            events={followingEvents}
            subArtists={subArtists}
            follows={follows}
            onPlaySong={(s) => void playSong(s, [s])}
            onOpenAlbum={handleOpenAlbum}
            onOpenPlaylist={handleOpenPlaylist}
            onOpenArtist={handleOpenArtist}
            onOpenUserProfile={handleOpenUserProfile}
            onOpenComments={setDrawer}
          />
        )
      case 'inbox':
        if (!user) break
        return (
          <InboxView
            key={user.userId}
            user={user}
            onOpenUserProfile={handleOpenUserProfile}
            onPlaySong={(s) => void playSong(s, [s])}
            onOpenAlbum={handleOpenAlbum}
            onOpenPlaylist={handleOpenPlaylist}
            onOpenMv={handleOpenMv}
          />
        )
      case 'local':
        return (
          <LocalMusicView
            downloadDir={downloadDir}
            downloadedFiles={localFiles}
            onChooseDownloadDir={chooseDownloadDir}
            onRefreshLocal={refreshDownloads}
            onPlayLocal={playLocalFile}
            onPlayVideo={handlePlayLocalVideo}
          />
        )
      case 'profile':
        if (!user) break
        return (
          <ProfileView
            key={`profile-${user.userId}-${profileTabTarget.nonce}`}
            user={user}
            userDetail={userDetail}
            initialTab={profileTabTarget.tab}
            userPlaylists={userPlaylists}
            profileRecentSongs={profileRecent.songs}
            profilePlayTimeMap={profileHasRealTimestamps ? profileRecent.playTimeMap : undefined}
            currentUserId={user.userId}
            onViewAllRecords={() => handleNavigate('record')}
            onNavigate={handleNavigate}
            onOpenVip={openVipModal}
            onOpenLevel={openLevelModal}
            onPlaySong={(s) => void playSong(s, [s])}
            onOpenAlbum={handleOpenAlbum}
            onOpenPodcast={handleOpenPodcast}
            onOpenPlaylist={handleOpenPlaylist}
            onOpenUserProfile={handleOpenUserProfile}
            onOpenComments={setDrawer}
            onToggleFollowUser={handleToggleFollowUser}
            onRemoveFollower={handleRemoveFollower}
            onCreatePlaylist={() => setPlaylistEditorMode('create')}
            onDailySignin={() => void handleDailySignin()}
            onOpenListeningReport={() => {
              handleSelectRecordTab('report')
              setView('record')
            }}
            renderSongList={renderSongList}
          />
        )
      case 'userProfile':
        if (!otherUserProfile) break
        return (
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
            onPlaySong={(s) => void playSong(s, [s])}
            onOpenAlbum={handleOpenAlbum}
            onOpenPlaylist={handleOpenPlaylist}
            onOpenUserProfile={handleOpenUserProfile}
            onOpenComments={setDrawer}
            onToggleFollowUser={handleToggleFollowUser}
            renderSongList={renderSongList}
          />
        )
      case 'downloads':
        return (
          <DownloadsView
            downloadQuality={downloadQuality}
            downloads={downloads}
            onCancelDownload={cancelDownload}
            downloadedFiles={downloadedFiles}
            onGoToSettings={() => setView('settings')}
            onPlayLocal={playLocalFile}
            onPlayVideo={handlePlayLocalVideo}
            onDeleteFile={deleteDownloaded}
            onRefresh={refreshDownloads}
          />
        )
      case 'tuning':
        return <AdvancedTuning onClose={handleNavBack} />
      case 'settings':
        return (
          <SettingsView
            downloadDir={downloadDir}
            desktopLyricOpen={desktopLyricOpen}
            isLoggedIn={Boolean(user)}
            onChooseDownloadDir={chooseDownloadDir}
            onToggleDesktopLyric={handleToggleDesktopLyric}
            onOpenLogin={openLogin}
          />
        )
      case 'daily':
        return (
          <DailyRecommendView
            songs={dailySongs}
            historyDates={historyDailyDates}
            selectedDate={selectedDailyDate}
            loadingHistory={loadingHistoryDaily}
            onSelectDate={(d) => void handleSelectDailyDate(d)}
            onPlayAll={() => {
              if (dailySongs.length > 0) void playSong(dailySongs[0], dailySongs)
            }}
            onShufflePlay={() => playShuffled(dailySongs)}
            renderSongList={renderSongList}
          />
        )
      case 'fm':
        return (
          <PersonalFmView
            songs={fmSongs}
            fmMode={fmMode}
            fmLoading={fmLoading}
            onSelectMode={(mode) => void handleLoadFmMode(mode)}
            onRefreshFm={() => void handleLoadFmMode(fmMode)}
            onPlayAll={() => {
              if (fmSongs.length > 0) void playSong(fmSongs[0], fmSongs, { fmMode })
            }}
            onTrashFm={(s) => void handleTrashFmSong(s)}
            renderSongList={renderSongList}
          />
        )
      case 'cloud':
        return (
          <CloudMusicView
            songs={cloudLibrary.songs}
            totalCount={cloudLibrary.count}
            usedBytes={cloudLibrary.usedBytes}
            maxBytes={cloudLibrary.maxBytes}
            addTimeBySongId={cloudLibrary.addTimeBySongId}
            uploading={uploadingCloud}
            onUploadCloud={
              window.electronAPI?.pickCloudAudioFiles ? () => void handleUploadCloudSong() : undefined
            }
            onDeleteCloud={(s) => void handleDeleteCloudSong(s)}
            onMatchCloud={(s) => {
              if (!user) {
                openLogin()
                return
              }
              setMatchCloudSongTarget(s)
            }}
            renderSongList={renderSongList}
          />
        )
      case 'record':
        return (
          <RecordView
            recordType={recordType}
            user={user}
            recentSongs={displayedRecent.songs}
            recentPlayTimeMap={displayedRecent.playTimeMap}
            recordSongs={recordSongs}
            onSelectTab={handleSelectRecordTab}
            onRequireLogin={openLogin}
            onPlaySongs={playSong}
            onOpenArtist={handleOpenArtist}
            renderSongList={renderSongList}
          />
        )
      case 'podcasts':
        return (
          <PodcastsView
            subRadios={subRadios}
            hotRadios={hotRadios}
            onOpenPodcast={handleOpenPodcast}
          />
        )
      case 'podcast':
        if (!activePodcast) break
        return (
          <PodcastDetailView
            activePodcast={activePodcast}
            isSub={subRadios.some((r) => r.id === activePodcast.radio.id)}
            subBusy={podcastSubBusy}
            onPlaySongs={playSong}
            onToggleSubscribePodcast={(r, sub) => void handleToggleSubscribePodcast(r, sub)}
            onShare={setShareTarget}
            renderSongList={renderSongList}
          />
        )
      case 'sublist':
        return (
          <SublistView
            subAlbums={subAlbums}
            subArtists={subArtists}
            onOpenAlbum={handleOpenAlbum}
            onOpenArtist={handleOpenArtist}
          />
        )
      case 'album':
        if (!activeAlbum?.album) break
        return (
          <AlbumDetailView
            activeAlbum={{ ...activeAlbum, album: activeAlbum.album }}
            albumSubBusy={albumSubBusy}
            onPlaySongs={playSong}
            onOpenArtist={handleOpenArtist}
            onToggleSubscribeAlbum={(a, sub) => void handleToggleSubscribeAlbum(a, sub)}
            onDownloadAll={handleDownloadBatch}
            onShare={setShareTarget}
            onOpenComments={setDrawer}
            renderSongList={renderSongList}
          />
        )
      case 'artist':
        if (!activeArtist?.artist) break
        return (
          <ArtistDetailView
            activeArtist={{ ...activeArtist, artist: activeArtist.artist }}
            artistTab={artistTab}
            followBusy={followBusy}
            onSelectTab={setArtistTab}
            onPlaySongs={playSong}
            onToggleFollowArtist={(a, followed) => void handleToggleFollowArtist(a, followed)}
            onShare={setShareTarget}
            onOpenAlbum={handleOpenAlbum}
            onOpenArtist={handleOpenArtist}
            onOpenMv={handleOpenMv}
            renderSongList={renderSongList}
          />
        )
      case 'mv':
        if (!activeMvId) break
        return (
          <MvDetailView
            mvId={activeMvId}
            downloads={downloads}
            onDownloadMv={downloadMv}
            onOpenArtist={handleOpenArtist}
            onOpenMv={handleOpenMv}
            onOpenComments={setDrawer}
            onShare={setShareTarget}
          />
        )
      case 'playlist':
        if (!activePlaylist) break
        return (
          <PlaylistDetailView
            activePlaylist={activePlaylist}
            isLikedPlaylist={activePlaylist.id === likedPlaylist?.id}
            isOwnedPlaylist={Boolean(user && activePlaylist.creator?.userId === user.userId)}
            isHeartbeatMode={isHeartbeatMode}
            startingHeartbeat={startingHeartbeat}
            onPlaySongs={playSong}
            onStartHeartbeat={() => void handleShuffleLikedPlaylist()}
            onToggleSubscribePlaylist={(pl) => void handleToggleSubscribePlaylist(pl)}
            onEditPlaylist={() => setPlaylistEditorMode('edit')}
            onDeletePlaylist={(pl) => void handleDeletePlaylist(pl)}
            onRemoveSongsFromPlaylist={(pid, songs) =>
              void handleRemoveSongsFromPlaylist(pid, songs)
            }
            onAddSongsToPlaylist={setAddToPlaylistSongs}
            onDownloadAll={handleDownloadBatch}
            onShare={setShareTarget}
            onOpenComments={setDrawer}
            renderSongList={renderSongList}
          />
        )
      case 'search':
        return (
          <SearchView
            searchTab={searchTab}
            searchResults={searchResults}
            onSelectTab={(t) => void handleSearch(undefined, t)}
            onRetry={() => void handleSearch(searchInput, searchTab)}
            onOpenAlbum={handleOpenAlbum}
            onOpenArtist={handleOpenArtist}
            onOpenPlaylist={handleOpenPlaylist}
            onOpenMv={handleOpenMv}
            onOpenPodcast={handleOpenPodcast}
            onOpenUserProfile={handleOpenUserProfile}
            onPlaySong={playSong}
            renderSongList={renderSongList}
          />
        )
    }
    return <div className="text-center py-20 text-[var(--am-text-muted)]">暂无可显示的内容</div>
  }

  return (
    <div className="am-app-shell h-full flex flex-col bg-[var(--am-bg-main)] text-[var(--am-text-primary)] select-none transition-colors duration-300">
      <PlayerBar
        showQueue={showQueue}
        showTuning={view === 'tuning'}
        onToggleTuning={() => {
          setShowLyrics(false)
          closeDrawer()
          if (view === 'tuning') goBack()
          else setView('tuning')
        }}
        showListenTogether={showListenTogether}
        inListenTogetherRoom={listenTogether.inRoom}
        desktopLyricOpen={desktopLyricOpen}
        searchInput={searchInput}
        onSearchInputChange={setSearchInput}
        onSearchKeyword={(kw) => void handleSearch(kw)}
        onToggleQueue={() => setDrawer(showQueue ? null : 'queue')}
        onToggleListenTogether={() => setDrawer(showListenTogether ? null : 'together')}
        onToggleDesktopLyric={handleToggleDesktopLyric}
        onToggleLyrics={() => setShowLyrics((v) => !v)}
        onOpenArtist={handleOpenArtist}
        onOpenAlbum={handleOpenAlbum}
        onOpenPlaylist={handleOpenPlaylist}
        onPlaySong={(s) => void playSong(s, [s])}
        onOpenMemory={
          currentSong && currentSong.id > 0 ? () => setMemorySong(currentSong) : undefined
        }
        onOpenRecognize={() => setShowRecognize(true)}
        miniMode={miniMode}
        onToggleMiniMode={toggleMiniMode}
        isLiked={currentSong ? likedIds.has(currentSong.id) : false}
        onToggleLike={currentSong ? () => void handleToggleLike(currentSong) : undefined}
      />

      {!miniMode && (
      <>
      {view !== 'tuning' && <TopNavBar
        view={view}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        user={user}
        userDetail={userDetail}
        userPlaylistsCount={userPlaylists.length}
        onBack={handleNavBack}
        onForward={handleNavForward}
        onNavigate={handleNavigate}
        onOpenProfile={openProfile}
        onOpenVip={openVipModal}
        onOpenLevel={openLevelModal}
        onOpenVinylCard={openVinylCard}
        onOpenProfileSettings={openProfileSettings}
        onDailySignin={handleDailySignin}
        onVinylCheckin={handleVinylCheckin}
        onOpenLikedPlaylist={handleOpenLikedPlaylist}
        onToggleSettings={() => {
          setShowLyrics(false)
          setView((v) => (v === 'settings' ? 'new' : 'settings'))
        }}
        onOpenLogin={openLogin}
        onSwitchAccount={handleSwitchAccount}
        onLogout={handleLogout}
      />}

      <div
        className="flex-1 flex relative overflow-hidden bg-[var(--am-bg-main)] transition-colors duration-700"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 80% 40% at 50% -10%, rgba(var(--am-ambient-rgb), var(--am-ambient-opacity)) 0%, transparent 70%)',
        }}
      >
        <ChristmasAtmosphere />
        <main
          ref={mainRef}
          className={
            view === 'library' || view === 'tuning'
              ? 'flex-1 h-full overflow-hidden relative z-10'
              : view === 'inbox'
                ? 'flex-1 h-full overflow-hidden px-4 sm:px-7 lg:px-10 pt-5 sm:pt-7 pb-4 flex flex-col relative z-10'
                : 'flex-1 h-full overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable] px-4 sm:px-7 lg:px-10 py-5 sm:py-7 am-fade-y relative z-10'
          }
        >
          <div
            key={
              view === 'library'
                ? 'library'
                : `${view}-${activePlaylist?.id ?? ''}-${activeAlbum?.album?.id ?? ''}-${activeArtist?.artist?.id ?? ''}-${activePodcast?.radio.id ?? ''}-${activeMvId ?? ''}`
            }
            className={
              view === 'library' || view === 'tuning'
                ? 'h-full am-view-enter'
                : view === 'inbox'
                  ? 'h-full flex flex-col min-h-0 am-view-enter'
                  : 'am-view-enter'
            }
          >
            {errorMsg && (
              <div
                className={`${view === 'library' ? 'mx-7 mt-4 mb-2' : 'mb-5'} px-4 py-2.5 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border)] text-[var(--am-text-secondary)] text-xs flex items-center justify-between am-popover-enter`}
              >
                <span>{errorMsg}</span>
                <button
                  onClick={clearError}
                  className="text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <Suspense fallback={<LoadingView />}>{renderView()}</Suspense>
          </div>
        </main>
      </div>

      <DeferredOverlay active={showLyrics}>
        <LyricDrawer
          open={showLyrics}
          userId={user?.userId}
          onClose={closeLyrics}
          onOpenArtist={handleOpenArtist}
          onOpenAlbum={handleOpenAlbum}
          onOpenComments={currentSong ? () => openSongComments(currentSong) : undefined}
          onOpenSimilar={currentSong ? () => setSimilarSong(currentSong) : undefined}
          onOpenMemory={
            currentSong && currentSong.id > 0 ? () => setMemorySong(currentSong) : undefined
          }
          onOpenPoster={
            currentSong ? (lineIndex) => setPosterState({ open: true, lineIndex }) : undefined
          }
        />
      </DeferredOverlay>
      <DeferredOverlay active={showQueue}>
        <QueueDrawer
          open={showQueue}
          user={user}
          onClose={closeDrawer}
          onRequireLogin={openLogin}
          onPlaylistCreated={refreshPlaylists}
        />
      </DeferredOverlay>
      <DeferredOverlay active={showListenTogether}>
        <ListenTogetherDrawer
          open={showListenTogether}
          user={user}
          follows={follows}
          listenTogether={listenTogether}
          onClose={closeDrawer}
          onRequireLogin={openLogin}
        />
      </DeferredOverlay>
      <DeferredOverlay active={Boolean(shareTarget)}>
        <ShareModal
          target={shareTarget}
          user={user}
          onClose={() => setShareTarget(null)}
          onRequireLogin={openLogin}
        />
      </DeferredOverlay>
      <DeferredOverlay active={Boolean(addToPlaylistSongs)}>
        <AddToPlaylistModal
          songs={addToPlaylistSongs}
          user={user}
          userPlaylists={userPlaylists}
          onClose={() => setAddToPlaylistSongs(null)}
          onRequireLogin={openLogin}
          onPlaylistsChanged={refreshPlaylists}
        />
      </DeferredOverlay>
      <DeferredOverlay active={Boolean(playlistEditorMode)}>
        <PlaylistEditorModal
          mode={playlistEditorMode}
          playlist={playlistEditorMode === 'edit' ? activePlaylist : null}
          onClose={() => setPlaylistEditorMode(null)}
          onRequireLogin={openLogin}
          onSaved={(updated) => {
            if (updated && activePlaylist) {
              setActivePlaylist({
                ...activePlaylist,
                name: updated.name,
                description: updated.description,
                tags: updated.tags,
              })
            }
            void refreshPlaylists()
          }}
        />
      </DeferredOverlay>
      <DeferredOverlay active={Boolean(commentTarget)}>
        <CommentDrawer
          target={commentTarget}
          user={user}
          onClose={closeDrawer}
          onRequireLogin={openLogin}
          onOpenUserProfile={handleOpenUserProfile}
        />
      </DeferredOverlay>
      <DeferredOverlay active={Boolean(similarSong)}>
        <SimilarModal
          song={similarSong}
          onClose={() => setSimilarSong(null)}
          onPlaySong={playSong}
          onOpenPlaylist={(id) => {
            setShowLyrics(false)
            handleOpenPlaylist(id)
          }}
        />
      </DeferredOverlay>
      <DeferredOverlay active={Boolean(memorySong)}>
        <SongMemoryModal
          song={memorySong}
          user={user}
          recentPlayTime={
            memorySong ? displayedRecent.playTimeMap[memorySong.id] : undefined
          }
          isLiked={memorySong ? likedIds.has(memorySong.id) : false}
          onClose={() => setMemorySong(null)}
          onRequireLogin={openLogin}
        />
      </DeferredOverlay>
      <DeferredOverlay active={Boolean(matchCloudSongTarget)}>
        <CloudMatchModal
          song={matchCloudSongTarget}
          userId={user?.userId}
          onClose={() => setMatchCloudSongTarget(null)}
          onRequireLogin={openLogin}
          onMatched={() => {
            void getCloudLibrary()
              .then(setCloudLibrary)
              .catch(() => {})
          }}
        />
      </DeferredOverlay>
      <DeferredOverlay active={posterState.open && Boolean(currentSong)}>
        <LyricPosterModal
          open={posterState.open}
          song={currentSong}
          lyrics={lyrics}
          initialLineIndex={posterState.lineIndex}
          onClose={() => setPosterState((prev) => ({ ...prev, open: false }))}
        />
      </DeferredOverlay>
      <DeferredOverlay active={showLogin}>
        <LoginModal
          open={showLogin}
          onClose={closeLogin}
          onSuccess={async () => {
            const profile = await loadUserSession()
            if (profile && user && profile.userId !== user.userId) resetAccountViews()
          }}
        />
      </DeferredOverlay>
      <DeferredOverlay active={showProfileSettings}>
        <ProfileSettingsModal
          open={showProfileSettings}
          user={user}
          userDetail={userDetail}
          onClose={closeProfileSettings}
          onSaved={applyProfileUpdate}
        />
      </DeferredOverlay>
      <DeferredOverlay active={showVipModal}>
        <VipModal
          open={showVipModal}
          user={user}
          onClose={closeVipModal}
        />
      </DeferredOverlay>
      <DeferredOverlay active={showRecognize}>
        <RecognizeModal
          open={showRecognize}
          onClose={() => setShowRecognize(false)}
          onPlaySong={(s, q) => void playSong(s, q)}
        />
      </DeferredOverlay>
      <DeferredOverlay active={showLevelModal}>
        <LevelModal
          open={showLevelModal}
          user={user}
          fallbackLevel={userDetail?.level}
          onClose={closeLevelModal}
        />
      </DeferredOverlay>
      <DeferredOverlay active={showVinylCard}>
        <VinylCheckinModal
          open={showVinylCard}
          user={user}
          likedIds={likedIds}
          onClose={closeVinylCard}
          onPlaySong={(s) => void playSong(s, [s])}
          onToggleLike={(s) => void handleToggleLike(s)}
        />
      </DeferredOverlay>

      <div className="fixed bottom-5 right-6 z-50 flex flex-col items-end gap-2.5 pointer-events-none max-w-[calc(100vw-2rem)]">
        <ToastBanner />
        <UpdateBanner />
      </div>
      <MvMiniPlayer onReturnToMv={handleOpenMv} />
      {localVideoFile && (
        <LocalVideoModal file={localVideoFile} onClose={() => setLocalVideoFile(null)} />
      )}
      <ContextMenu />
      <div
        className={`fixed inset-0 z-[90] flex items-center justify-center bg-black/50 backdrop-blur-sm pointer-events-none transition-opacity duration-150 ${
          isDraggingFiles ? 'opacity-100' : 'opacity-0'
        }`}
        aria-hidden={!isDraggingFiles}
      >
        <div className="px-8 py-6 rounded-2xl border-2 border-dashed border-[var(--am-accent)] bg-[var(--am-bg-card)] text-center shadow-2xl">
          <div className="text-[16px] font-bold text-[var(--am-text-primary)]">
            松开以播放本地音频
          </div>
          <div className="text-xs text-[var(--am-text-muted)] mt-1">
            支持 MP3、FLAC、M4A、MP4、WAV、AAC、OGG、EC3、EAC3、NCM
          </div>
        </div>
      </div>
      </>
      )}
    </div>
  )
}
