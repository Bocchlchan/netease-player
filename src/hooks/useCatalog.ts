import { useCallback, useState } from 'react'
import {
  getAlbumDetail,
  getAlbumDynamic,
  getArtistAlbums,
  getArtistDetail,
  getArtistFullProfile,
  getArtistMvs,
  getDjPrograms,
  getSimilarArtists,
  getSubAlbums,
  getSubArtists,
  getSubDjRadios,
  toggleFollowArtist,
  toggleSubscribeAlbum,
  toggleSubscribeDjRadio,
  type Album,
  type Artist,
  type DjRadio,
  type MvItem,
  type UserProfile,
} from '../api/netease'
import { showToastMessage } from '../store/toastStore'
import type { ViewLoader } from './useNavigation'
import type {
  ActiveAlbumState,
  ActiveArtistState,
  ActivePodcastState,
} from '../views/types'

interface CatalogContext {
  user: UserProfile | null
  openLogin: () => void
  closeLyrics: () => void
  runLoader: ViewLoader
}

function updateSubscription<T extends { id: number }>(list: T[], item: T, subscribed: boolean) {
  if (!subscribed) return list.filter((entry) => entry.id !== item.id)
  return list.some((entry) => entry.id === item.id) ? list : [item, ...list]
}

export function useCatalog({ user, openLogin, closeLyrics, runLoader }: CatalogContext) {
  const [activeAlbum, setActiveAlbum] = useState<ActiveAlbumState | null>(null)
  const [albumSubBusy, setAlbumSubBusy] = useState(false)
  const [activeArtist, setActiveArtist] = useState<ActiveArtistState | null>(null)
  const [artistTab, setArtistTab] = useState<'music' | 'mv' | 'about'>('music')
  const [followBusy, setFollowBusy] = useState(false)
  const [subAlbums, setSubAlbums] = useState<Album[]>([])
  const [subArtists, setSubArtists] = useState<Artist[]>([])
  const [subRadios, setSubRadios] = useState<DjRadio[]>([])
  const [activePodcast, setActivePodcast] = useState<ActivePodcastState | null>(null)
  const [podcastSubBusy, setPodcastSubBusy] = useState(false)

  async function loadSubscriptions() {
    const [albums, artists] = await Promise.all([getSubAlbums(), getSubArtists()])
    return () => {
      setSubAlbums(albums)
      setSubArtists(artists)
    }
  }

  async function loadFollowedArtists() {
    const artists = await getSubArtists().catch(() => [] as Artist[])
    return () => setSubArtists(artists)
  }

  async function loadPodcasts() {
    const radios = await getSubDjRadios().catch(() => [] as DjRadio[])
    return () => setSubRadios(radios)
  }

  const handleOpenAlbum = (id: number) => {
    if (!id) return
    closeLyrics()
    void runLoader('album', async () => {
      const [detail, dynamic] = await Promise.all([
        getAlbumDetail(id),
        getAlbumDynamic(id).catch(() => ({ isSub: false, subCount: undefined })),
      ])
      return () => setActiveAlbum({
        ...detail,
        isSub: dynamic.isSub,
        subCount: dynamic.subCount,
      })
    }, id)
  }

  const handleOpenPodcast = (radio: DjRadio) => {
    void runLoader('podcast', async () => {
      const episodes = await getDjPrograms(radio.id)
      return () => setActivePodcast({ radio, episodes })
    }, radio.id)
  }

  const handleOpenArtist = (id: number) => {
    if (!id) return
    closeLyrics()
    void runLoader('artist', async () => {
      const [detail, albums, mvs, similar, profile] = await Promise.all([
        getArtistDetail(id),
        getArtistAlbums(id, 30).catch(() => [] as Album[]),
        getArtistMvs(id, 24).catch(() => [] as MvItem[]),
        getSimilarArtists(id).catch(() => [] as Artist[]),
        getArtistFullProfile(id).catch(() => null),
      ])
      return () => {
        setArtistTab('music')
        setActiveArtist({ ...detail, albums, mvs, similar, profile })
      }
    }, id)
  }

  const handleToggleFollowArtist = async (artist: Artist, currentlyFollowed: boolean) => {
    if (followBusy) return
    if (!user) {
      openLogin()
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
      setSubArtists((prev) => updateSubscription(prev, artist, nextFollow))
      showToastMessage(nextFollow ? `已关注 ${artist.name}` : `已取消关注 ${artist.name}`)
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToastMessage('登录已过期，请重新登录')
        openLogin()
      } else {
        showToastMessage(err instanceof Error ? err.message : '操作失败，请稍后重试')
      }
    } finally {
      setFollowBusy(false)
    }
  }

  const handleToggleSubscribeAlbum = async (album: Album, currentlySub: boolean) => {
    if (albumSubBusy) return
    if (!user) {
      openLogin()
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
      setSubAlbums((prev) => updateSubscription(prev, album, nextSub))
      showToastMessage(nextSub ? `已收藏专辑《${album.name}》` : '已取消收藏专辑')
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToastMessage('登录已过期，请重新登录')
        openLogin()
      } else {
        showToastMessage(err instanceof Error ? err.message : '收藏操作失败，请稍后重试')
      }
    } finally {
      setAlbumSubBusy(false)
    }
  }

  const handleToggleSubscribePodcast = useCallback(
    async (radio: DjRadio, currentlySub: boolean) => {
      if (!user) {
        openLogin()
        return
      }
      if (podcastSubBusy) return
      setPodcastSubBusy(true)
      try {
        const nextSub = !currentlySub
        await toggleSubscribeDjRadio(radio.id, nextSub)
        setSubRadios((prev) => updateSubscription(prev, radio, nextSub))
        showToastMessage(nextSub ? `已订阅电台《${radio.name}》` : '已取消订阅电台')
      } catch (err) {
        showToastMessage(err instanceof Error ? err.message : '订阅电台操作失败')
      } finally {
        setPodcastSubBusy(false)
      }
    },
    [user, podcastSubBusy, openLogin],
  )

  return {
    activeAlbum: activeAlbum && !activeAlbum.isSub && subAlbums.some((a) => a.id === activeAlbum.album?.id)
      ? { ...activeAlbum, isSub: true }
      : activeAlbum,
    albumSubBusy, subAlbums, handleOpenAlbum, handleToggleSubscribeAlbum,
    activeArtist, artistTab, setArtistTab, followBusy, subArtists, handleOpenArtist, handleToggleFollowArtist,
    activePodcast, podcastSubBusy, subRadios, handleOpenPodcast, handleToggleSubscribePodcast,
    resetSubscriptions() {
      setSubAlbums([])
      setSubArtists([])
      setSubRadios([])
    },
    loadSubscriptions, loadFollowedArtists, loadPodcasts,
  }
}
