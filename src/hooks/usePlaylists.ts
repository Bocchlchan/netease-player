import { useCallback, useState } from 'react'
import {
  deletePlaylist,
  getIntelligenceList,
  getPlaylistDetail,
  manipulatePlaylistTracks,
  toggleSubscribePlaylist,
  type PlaylistDetail,
  type PlaylistSummary,
  type Song,
  type UserProfile,
} from '../api/netease'
import { usePlayerStore } from '../store/playerStore'
import { showToastMessage } from '../store/toastStore'
import type { ViewMode } from '../types/view'
import type { ViewLoader } from './useNavigation'

interface PlaylistContext {
  user: UserProfile | null
  userPlaylists: PlaylistSummary[]
  refreshPlaylists: () => Promise<void>
  openLogin: () => void
  setView: (view: ViewMode) => void
  runLoader: ViewLoader
}

export function usePlaylists({
  user, userPlaylists, refreshPlaylists, openLogin, setView, runLoader,
}: PlaylistContext) {
  const [activePlaylist, setActivePlaylist] = useState<PlaylistDetail | null>(null)
  const [addToPlaylistSongs, setAddToPlaylistSongs] = useState<Song[] | null>(null)
  const [playlistEditorMode, setPlaylistEditorMode] = useState<'create' | 'edit' | null>(null)
  const [startingHeartbeat, setStartingHeartbeat] = useState(false)

  const handleOpenPlaylist = (id: number) =>
    void runLoader('playlist', async () => {
      const playlist = await getPlaylistDetail(id)
      return () => setActivePlaylist(playlist)
    }, id)

  const handleToggleSubscribePlaylist = async (playlist: PlaylistDetail) => {
    if (!user) {
      openLogin()
      return
    }
    const nextSub = !playlist.subscribed
    try {
      if (await toggleSubscribePlaylist(playlist.id, nextSub)) {
        setActivePlaylist((prev) =>
          prev?.id === playlist.id ? { ...prev, subscribed: nextSub } : prev,
        )
        await refreshPlaylists()
        showToastMessage(nextSub ? `已收藏歌单《${playlist.name}》` : '已取消收藏歌单')
      }
    } catch {
      showToastMessage('收藏操作失败')
    }
  }

  const handleDeletePlaylist = useCallback(
    async (pl: PlaylistDetail) => {
      if (!user) {
        openLogin()
        return
      }
      if (!window.confirm(`确定删除歌单《${pl.name}》吗？删除后无法恢复。`)) return
      try {
        await deletePlaylist(pl.id)
        await refreshPlaylists()
        setActivePlaylist(null)
        setView('profile')
        showToastMessage(`已删除歌单《${pl.name}》`)
      } catch (err) {
        showToastMessage(err instanceof Error ? err.message : '删除歌单失败')
      }
    },
    [user, openLogin, refreshPlaylists, setView],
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
        await refreshPlaylists()
        showToastMessage(`已从歌单移除 ${songsToRemove.length} 首歌曲`)
      } catch (err) {
        showToastMessage(err instanceof Error ? err.message : '移出歌单失败')
      }
    },
    [user, refreshPlaylists],
  )

  const likedPlaylist = userPlaylists.find((p) => p.specialType === 5) ?? userPlaylists[0]

  const handleOpenLikedPlaylist = () => {
    if (!user) {
      openLogin()
      return
    }
    if (likedPlaylist) {
      handleOpenPlaylist(likedPlaylist.id)
    }
  }

  const handleShuffleLikedPlaylist = async () => {
    if (startingHeartbeat) return
    if (!user) {
      openLogin()
      return
    }
    if (!likedPlaylist) {
      showToastMessage('暂未加载到「我喜欢的音乐」歌单')
      return
    }
    setStartingHeartbeat(true)
    const { currentSong, playSong } = usePlayerStore.getState()
    try {
      const tracks =
        activePlaylist?.id === likedPlaylist.id && activePlaylist.tracks.length > 0
          ? activePlaylist.tracks
          : ((await getPlaylistDetail(likedPlaylist.id))?.tracks ?? [])
      if (tracks.length === 0) {
        showToastMessage('「我喜欢的音乐」里还没有歌曲')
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
        showToastMessage(`已开启心动模式（${queue.length} 首智能混排）`)
      } else {
        const shuffled = [...tracks].sort(() => Math.random() - 0.5)
        void playSong(shuffled[0], shuffled, { heartbeat: false })
        showToastMessage('当前暂无心动推荐，已开启随机播放')
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToastMessage('登录已过期，请重新登录后使用心动模式')
        openLogin()
      } else {
        showToastMessage(err instanceof Error ? err.message : '启动心动模式失败')
      }
    } finally {
      setStartingHeartbeat(false)
    }
  }

  return {
    activePlaylist, setActivePlaylist, handleOpenPlaylist, handleToggleSubscribePlaylist,
    startingHeartbeat, likedPlaylist, handleOpenLikedPlaylist, handleShuffleLikedPlaylist,
    handleDeletePlaylist, handleRemoveSongsFromPlaylist, addToPlaylistSongs, setAddToPlaylistSongs,
    playlistEditorMode, setPlaylistEditorMode,
  }
}
