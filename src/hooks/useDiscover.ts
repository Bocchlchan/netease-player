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
    if (hotRadios.length === 0) setHotRadios(await getHotDjRadios(30))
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
    void runLoader('featured', async () => {
      setSquarePlaylists(await getTopPlaylistsByCat(cat))
    })
  }

  const handleSelectArtistFilter = (area: number, type: number) => {
    setArtistArea(area)
    setArtistType(type)
    void runLoader('featured', async () => {
      setTopArtists(await (area === -1 && type === -1
        ? getTopArtists()
        : getArtistsByFilter(area, type)))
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
