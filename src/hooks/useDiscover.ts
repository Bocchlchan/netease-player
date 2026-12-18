import { useCallback, useState } from 'react'
import {
  getArtistsByFilter,
  getHotDjRadios,
  getNewAlbums,
  getNewSongs,
  getPersonalizedPlaylists,
  getTopArtists,
  getToplists,
  getTopMvs,
  getTopPlaylists,
  getTopPlaylistsByCat,
  type Album,
  type Artist,
  type DjRadio,
  type MvItem,
  type PlaylistSummary,
  type Song,
} from '../api/netease'
import type { ViewLoader } from './useNavigation'
import type {
  FeaturedTab,
} from '../views/types'

export function useDiscover(runLoader: ViewLoader) {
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
  const [featuredTab, setFeaturedTab] = useState<FeaturedTab>('toplists')
  const [hotRadios, setHotRadios] = useState<DjRadio[]>([])
  const [refreshingDiscover, setRefreshingDiscover] = useState(false)

  const loadDiscover = useCallback(async () => {
    setPlaylists(await getPersonalizedPlaylists(17))
  }, [])

  async function loadHotRadios() {
    if (hotRadios.length) return
    const radios = await getHotDjRadios(30)
    return () => setHotRadios(radios)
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

  const loadFeaturedTab = async (tab: FeaturedTab) => {
    setFeaturedTab(tab)
    if (tab === 'toplists' && !toplists.length) {
      const items = await getToplists()
      return () => setToplists(items)
    }
    if (tab === 'square' && !squarePlaylists.length) {
      const items = await getTopPlaylistsByCat(squareCat)
      return () => setSquarePlaylists(items)
    }
    if (tab === 'artists' && !topArtists.length) {
      const artists = artistArea === -1 && artistType === -1
        ? await getTopArtists()
        : await getArtistsByFilter(artistArea, artistType)
      return () => setTopArtists(artists)
    }
    if (tab === 'newAlbums' && !newAlbums.length) {
      const items = await getNewAlbums()
      return () => setNewAlbums(items)
    }
    if (tab === 'newSongs' && !newSongs.length) {
      const items = await getNewSongs()
      return () => setNewSongs(items)
    }
    if (tab === 'mvs' && !topMvs.length) {
      const items = await getTopMvs()
      return () => setTopMvs(items)
    }
  }

  const handleSelectSquareCat = (cat: string) => {
    void runLoader('featured', async () => {
      const items = await getTopPlaylistsByCat(cat)
      return () => {
        setSquareCat(cat)
        setSquarePlaylists(items)
      }
    })
  }

  const handleSelectArtistFilter = (area: number, type: number) => {
    void runLoader('featured', async () => {
      const artists = await (area === -1 && type === -1
        ? getTopArtists()
        : getArtistsByFilter(area, type))
      return () => {
        setArtistArea(area)
        setArtistType(type)
        setTopArtists(artists)
      }
    })
  }

  function selectTab(tab: FeaturedTab) {
    void runLoader('featured', () => loadFeaturedTab(tab))
  }

  return {
    playlists, refreshingDiscover, handleRefreshDiscover, loadDiscover, hotRadios, loadHotRadios,
    openFeatured: () => selectTab(featuredTab),
    featured: {
      featuredTab, toplists, squarePlaylists, squareCat, topArtists, artistArea, artistType,
      newAlbums, newSongs, topMvs, onSelectTab: selectTab,
      onSelectSquareCat: handleSelectSquareCat, onSelectArtistFilter: handleSelectArtistFilter,
    },
  }
}
