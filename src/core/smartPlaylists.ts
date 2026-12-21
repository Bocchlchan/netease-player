import { getSongArtists, getSongDurationMs, type Song } from '../api/types'
import { matchesLibraryQuery, sortLibrarySongs } from './libraryData'

export const RULE_TYPES = {
  liked: { label: '已加红心', input: 'none' },
  unliked: { label: '未加红心', input: 'none' },
  recent: { label: '有播放记录', input: 'days' },
  notRecent: { label: '无播放记录', input: 'days' },
  artist: { label: '艺人包含', input: 'text' },
  name: { label: '歌名包含', input: 'text' },
  album: { label: '专辑包含', input: 'text' },
  longer: { label: '时长大于', input: 'minutes' },
  shorter: { label: '时长小于', input: 'minutes' },
  cloud: { label: '在音乐云盘中', input: 'none' },
  mv: { label: '有 MV', input: 'none' },
} as const

export const SMART_SORTS = {
  default: '资料库顺序', recent: '最近播放优先', name: '按歌名', artist: '按艺人', album: '按专辑',
}

export interface SmartRule {
  kind: keyof typeof RULE_TYPES
  value: string
}

export interface SmartPlaylist {
  id: string
  name: string
  match: 'all' | 'any'
  rules: SmartRule[]
  sort: keyof typeof SMART_SORTS
  limit: string
}

const defaults: SmartPlaylist[] = [
  {
    id: 'week', name: '最近 7 天听过', match: 'all', sort: 'recent', limit: '',
    rules: [{ kind: 'recent', value: '7' }],
  },
  {
    id: 'rediscover', name: '红心重温', match: 'all', sort: 'default', limit: '',
    rules: [{ kind: 'liked', value: '' }, { kind: 'notRecent', value: '30' }],
  },
]

function positiveInteger(value: string) {
  return /^\d+$/.test(value) && Number(value) > 0 && Number.isSafeInteger(Number(value))
}

export function validFilters(list: SmartPlaylist): boolean {
  return typeof list?.sort === 'string' && Object.hasOwn(SMART_SORTS, list.sort)
    && (list.match === 'all' || list.match === 'any')
    && typeof list.limit === 'string' && (!list.limit || positiveInteger(list.limit))
    && Array.isArray(list.rules) && list.rules.length > 0 && list.rules.every(rule => {
      if (typeof rule?.value !== 'string' || typeof rule.kind !== 'string' || !Object.hasOwn(RULE_TYPES, rule.kind)) return false
      switch (RULE_TYPES[rule.kind].input) {
        case 'none': return true
        case 'text': return !!rule.value.trim()
        case 'minutes': return Number.isFinite(Number(rule.value)) && Number(rule.value) > 0
        case 'days': return positiveInteger(rule.value)
      }
    })
}

interface SongContext {
  likedIds: ReadonlySet<number>
  cloudIds: ReadonlySet<number>
  playTimes: Record<number, number>
  now: number
}

export function filterSmartPlaylist(songs: Song[], list: SmartPlaylist, context: SongContext): Song[] {
  if (!validFilters(list)) return []
  const { likedIds, cloudIds, playTimes, now } = context
  const result = songs.filter(song => {
    const matches = ({ kind, value }: SmartRule) => {
      switch (kind) {
        case 'liked': return likedIds.has(song.id)
        case 'unliked': return !likedIds.has(song.id)
        case 'cloud': return cloudIds.has(song.id)
        case 'mv': return (song.mv ?? song.mvid ?? 0) > 0
        case 'artist': return matchesLibraryQuery(getSongArtists(song), value)
        case 'album': return matchesLibraryQuery(song.al?.name ?? song.album?.name, value)
        case 'name': return matchesLibraryQuery(song.name, value)
        case 'recent':
        case 'notRecent': {
          const time = playTimes[song.id]
          const recent = time > 0 && time >= now - Number(value) * 86_400_000
          return kind === 'recent' ? recent : !recent
        }
        case 'longer':
        case 'shorter': {
          const duration = getSongDurationMs(song)
          const threshold = Number(value) * 60_000
          return duration > 0 && (kind === 'longer' ? duration > threshold : duration < threshold)
        }
      }
    }
    return list.match === 'all' ? list.rules.every(matches) : list.rules.some(matches)
  })
  const sorted = list.sort === 'recent'
    ? result.sort((a, b) => (playTimes[b.id] ?? 0) - (playTimes[a.id] ?? 0))
    : sortLibrarySongs(result, list.sort)
  return list.limit ? sorted.slice(0, Number(list.limit)) : sorted
}

const storageKey = (userId: number) => `netease_player_smart_playlists_${userId}`

export function loadSmartPlaylists(userId: number): SmartPlaylist[] {
  try {
    const raw = localStorage.getItem(storageKey(userId))
    const lists = raw && JSON.parse(raw)
    if (Array.isArray(lists)) {
      return lists.filter(list => typeof list?.id === 'string' && list.id
        && typeof list.name === 'string' && list.name.trim() && validFilters(list))
    }
  } catch {
    // Invalid or unavailable local storage should not block access to the library.
  }
  return defaults
}

export function saveSmartPlaylists(userId: number, lists: SmartPlaylist[]): boolean {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(lists))
    return true
  } catch {
    return false
  }
}
