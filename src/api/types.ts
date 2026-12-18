export interface DownloadProgressPayload {
  id: number
  fileName: string
  received: number
  total: number
  percent: number
  status: 'downloading' | 'done' | 'error'
  filePath?: string
  error?: string
}

export interface DownloadedFileInfo {
  fileName: string
  filePath: string
  ext: string
  size: number
  mtimeMs: number
  title?: string
  artist?: string
  album?: string
}

export type VideoDecodeMode = 'hardware' | 'software'

export interface ExternalLyricCandidatePayload {
  source: 'kugou' | 'lrclib'
  sourceLabel: string
  title: string
  artist: string
  durationSec: number
  lrc: string
}

export interface BingTranslationItem {
  text: string
  detectedLang: string
}

export interface GpuDecodeStatus {
  activeMode: VideoDecodeMode
  videoDecode: string
  gpuCompositing: string
  rasterization: string
}

export interface DesktopConfig {
  closeToTray: boolean
  openAtLogin: boolean
  proxyRules: string
  videoDecodeMode: VideoDecodeMode
  desktopLyricStyle: {
    fontSize: number
    colorIndex: number
    showTranslation: boolean
    locked: boolean
  }
}

export interface DjRadio {
  id: number
  name: string
  picUrl?: string
  desc?: string
  programCount?: number
  subCount?: number
  dj?: {
    userId: number
    nickname: string
    avatarUrl?: string
  }
}

export interface DjProgramRaw {
  id: number
  name: string
  coverUrl?: string
  duration?: number
  mainTrackId?: number
  mainSong?: { id: number }
  dj?: { userId?: number; nickname?: string }
  radio?: { id: number; name: string; picUrl?: string }
}

export type AudioQualityLevel =
  | 'standard'
  | 'higher'
  | 'exhigh'
  | 'lossless'
  | 'hires'
  | 'jyeffect'
  | 'sky'
  | 'jymaster'
  | 'dolby'

export const QUALITY_OPTIONS: Array<{
  value: AudioQualityLevel
  label: string
  shortLabel: string
  badge?: string
}> = [
  { value: 'standard', label: '标准音质 (128k)', shortLabel: '标准' },
  { value: 'higher', label: '较高音质 (192k)', shortLabel: '较高' },
  { value: 'exhigh', label: '极高音质 (320k)', shortLabel: '极高' },
  { value: 'lossless', label: '无损音质 (FLAC)', shortLabel: '无损', badge: 'SQ' },
  { value: 'hires', label: 'Hi-Res 音质', shortLabel: 'Hi-Res', badge: 'HR' },
  { value: 'jyeffect', label: '高清环绕声', shortLabel: '高清环绕' },
  { value: 'sky', label: '沉浸环绕声', shortLabel: '沉浸环绕' },
  { value: 'jymaster', label: '超清母带', shortLabel: '母带', badge: 'Master' },
  { value: 'dolby', label: '杜比全景声', shortLabel: '杜比', badge: 'Dolby' },
]

export interface UserProfile {
  userId: number
  nickname: string
  avatarUrl: string
  backgroundUrl?: string
  signature?: string
  vipType?: number
  followeds?: number
  follows?: number
  followed?: boolean
  mutual?: boolean
  playlistCount?: number
}

export interface UserFollowPageResult {
  users: UserProfile[]
  more: boolean
  privacyBlocked?: boolean
  privacyMessage?: string
}

export interface UserPersonalRelationPrivacy {
  canSeeFansOrFollows: boolean
  privacyMessage?: string
}

export interface UserDetailInfo {
  level?: number
  listenSongs?: number
  profile?: UserProfile
}

export interface Artist {
  id: number
  name: string
  picUrl?: string
  img1v1Url?: string
  cover?: string
  avatar?: string
  musicSize?: number
  albumSize?: number
  mvSize?: number
  briefDesc?: string
  followed?: boolean
  alias?: string[]
  transNames?: string[]
  identities?: string[]
}

export interface ArtistExtraProfile {
  identifyDesc?: string
  alias: string[]
  transNames: string[]
  identities: string[]
  videoCount?: number
  musicSize?: number
  albumSize?: number
  mvSize?: number
  coverUrl?: string
  fansCount?: number
  isFollowed: boolean
  followDayText?: string
  briefDesc?: string
  introduction: Array<{ ti: string; txt: string }>
}

export interface Album {
  id: number
  name: string
  picUrl?: string
  artist?: Artist
  artists?: Artist[]
  publishTime?: number
  size?: number
}

export interface Song {
  id: number
  name: string
  ar?: Artist[]
  artists?: Artist[]
  al?: Album
  album?: Album
  dt?: number
  duration?: number
  mv?: number
  mvid?: number
}

export interface PlaylistSummary {
  id: number
  name: string
  coverImgUrl?: string
  picUrl?: string
  playCount?: number
  trackCount?: number
  specialType?: number
  updateFrequency?: string
  tags?: string[]
  creator?: {
    userId?: number
    nickname: string
    avatarUrl?: string
  }
}

export interface PlaylistDetail extends PlaylistSummary {
  description?: string
  subscribed?: boolean
  tracks: Song[]
  trackIds?: Array<{ id: number }>
}

export interface AudioStreamInfo {
  br: number
  type: string
  size: number
  sr: number
}

export interface RecentPlayItem {
  song: Song
  playTime: number
}

export interface MvItem {
  id: number
  name: string
  cover?: string
  imgurl?: string
  imgurl16v9?: string
  artistName?: string
  artistId?: number
  artists?: Artist[]
  playCount?: number
  duration?: number
  desc?: string
  publishTime?: string
  brs?: Array<{ br: number; size?: number }>
}

export interface HotSearchItem {
  searchWord: string
  score: number
  content?: string
  iconType?: number
}

export interface SearchSuggestResult {
  songs: Song[]
  artists: Artist[]
  albums: Album[]
  playlists: PlaylistSummary[]
}

export interface LyricSearchSong extends Song {
  lyrics?: { txt?: string }
}

export interface DynamicEventItem {
  id: number
  type: number
  eventTime: number
  json: string
  user: UserProfile
  info?: {
    threadId?: string
    liked?: boolean
    likedCount?: number
    commentCount?: number
    shareCount?: number
  }
  pics?: Array<{ originUrl?: string; squareUrl?: string }>
}

export interface PrivateMsgConversation {
  fromUser: UserProfile
  toUser: UserProfile
  lastMsg: string
  lastMsgTime: number
  newMsgCount: number
}

export interface PrivateMsgItem {
  id: number
  fromUser: UserProfile
  toUser: UserProfile
  msg: string
  time: number
}

export interface ReceivedCommentNotice {
  commentId: number
  content: string
  time: number
  user: UserProfile
  beRepliedContent?: string
  resourceName?: string
}

export function getSongArtistList(song: Song): Artist[] {
  return song.ar ?? song.artists ?? []
}

export function getSongArtists(song: Song): string {
  const list = getSongArtistList(song)
  return list.map((a) => a.name).join(' / ') || '未知歌手'
}

export function normalizeImgUrl(url?: string, param = '240y240'): string {
  if (!url) return ''
  const httpsUrl = url.replace(/^http:\/\//, 'https://')
  if (!param) return httpsUrl
  const baseUrl = httpsUrl.split('?')[0]
  if (/^https?:\/\/[^/]*126\.net\//i.test(baseUrl)) {
    return `${baseUrl}?imageView=1&thumbnail=${param}&quality=75&type=webp`
  }
  const sep = httpsUrl.includes('?') ? '&' : '?'
  if (httpsUrl.includes('param=')) {
    return httpsUrl.replace(/param=\d+y\d+/i, `param=${param}`)
  }
  if (httpsUrl.includes('thumbnail=')) {
    return httpsUrl.replace(/thumbnail=\d+y\d+/i, `thumbnail=${param}`)
  }
  return `${httpsUrl}${sep}param=${param}`
}

export function getSongCover(song: Song, param = '300y300'): string {
  const url = song.al?.picUrl ?? song.album?.picUrl ?? ''
  return normalizeImgUrl(url, param)
}

export function getSongDurationMs(song: Song): number {
  return song.dt ?? song.duration ?? 0
}
