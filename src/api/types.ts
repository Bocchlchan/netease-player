export interface DownloadProgressPayload {
  id: number
  requestId: string
  fileName: string
  received: number
  total: number
  percent: number
  status: 'downloading' | 'done' | 'error'
  filePath?: string
  error?: string
}

interface TrackMetadata {
  albumId?: number
  artistId?: number
  coverUrl?: string
  date?: string
  track?: number
  br?: number
  sr?: number
  level?: string
  durationMs?: number
}

export interface DownloadMetadata extends TrackMetadata {
  songId: number
  title: string
  artist: string
  album?: string
  lyrics?: string
}

export interface LocalTrackDetails extends TrackMetadata {
  songId?: number
  hasCover?: boolean
  hasLyrics?: boolean
  bitDepth?: number
}

export interface DownloadedFileInfo extends LocalAudioMetaPayload {
  managedDownload?: boolean
  mtimeMs: number
}

export function isLocalVideo(file: LocalAudioMetaPayload) {
  if (file.ext !== 'MP4') return false
  return file.hasVideo ?? (!file.songId && file.level !== 'dolby')
}

export type VideoDecodeMode = 'hardware' | 'software'

export type OutputEngineMode = 'webview' | 'wasapi-shared' | 'wasapi-exclusive'

export interface HifiOutputDevice {
  id: string
  name: string
  isDefault: boolean
}

export interface HifiStatus {
  active: boolean
  mode: 'idle' | 'exclusive' | 'shared'
  trackId: string
  deviceName: string
  sourceSampleRate: number
  sourceBitDepth: number
  outputSampleRate: number
  outputBitDepth: number
  outputContainerBits: number
  outputFormat: string
  decodeMode?: 'hardware' | 'software' | 'unknown' | ''
  decoderName?: string
  bitPerfect: boolean
  isPlaying: boolean
  positionSec: number
  durationSec: number
  volume: number
  warning?: string
  error?: string
}

export interface HifiSpectrumPayload {
  bars: number[]
  bass: number
  energy: number
}

export type ExternalLyricSourceId = 'amll' | 'qq' | 'kugou' | 'kuwo' | 'lrclib' | 'youtube'

export interface ExternalLyricCandidatePayload {
  source: ExternalLyricSourceId
  sourceLabel: string
  title: string
  artist: string
  durationSec: number
  lrc: string
  format?: 'lrc' | 'krc' | 'qrc' | 'lrcx' | 'ttml' | 'plain'
  tlyric?: string
  romalrc?: string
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

export type DesktopLyricStrokeStyle = 'shadow' | 'outline' | 'none'

export interface HotkeyConfig {
  enabled: boolean
  togglePlay: string
  prevTrack: string
  nextTrack: string
  toggleLyric: string
  toggleLike: string
  volUp: string
  volDown: string
  cycleFx: string
}

export interface HotkeyStatus {
  supported: boolean
  config: HotkeyConfig
  conflicts: string[]
}

export interface DesktopConfig {
  closeToTray: boolean
  openAtLogin: boolean
  videoDecodeMode: VideoDecodeMode
  autoCheckUpdate?: boolean
  autoInstallUpdate?: boolean
  desktopLyricStyle: {
    fontSize: number
    colorIndex: number
    showTranslation: boolean
    locked: boolean
    fontWeight?: number
    strokeStyle?: DesktopLyricStrokeStyle
  }
  hotkeys?: HotkeyConfig
}

export interface UpdateCheckResult {
  ok: boolean
  currentVersion: string
  latestVersion?: string
  hasUpdate: boolean
  releaseUrl?: string
  downloadUrl?: string
  sha256?: string
  size?: number
  releaseNotes?: string
  isDev?: boolean
  error?: string
}

export interface UpdateDownloadProgress {
  downloaded: number
  total: number
  percent: number
  status: 'downloading' | 'verifying' | 'ready' | 'error'
}

export interface DownloadUpdateResult {
  ok: boolean
  path?: string
  error?: string
}

export interface InstallUpdateResult {
  ok: boolean
  error?: string
}

export interface LocalAudioMetaPayload extends LocalTrackDetails {
  hasVideo?: boolean
  fileName: string
  filePath: string
  ext: string
  size: number
  title?: string
  artist?: string
  album?: string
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
  eventCount?: number
  gender?: number
  birthday?: number
  province?: number
  city?: number
  followed?: boolean
  mutual?: boolean
  playlistCount?: number
  expertTags?: string[] | null
  allAuthTypes?: Array<{ type?: number; desc?: string; tags?: string[] | null }>
}

export interface SavedAccountSummary {
  userId: number
  nickname: string
  avatarUrl: string
  active: boolean
}

export interface VipTaskItem {
  id: string
  title: string
  subtitle?: string
  points?: number
}

export interface VipPerkItem {
  title: string
  subtitle?: string
  status?: string
  url?: string
}

export interface UserVipInfo {
  isVip: boolean
  isSvip?: boolean
  tier?: 'svip' | 'vip' | 'package' | 'none'
  label: string
  badgeLabel?: string
  expireTime?: number
  svipExpireTime?: number
  vipExpireTime?: number
  packageExpireTime?: number
  redVipLevel?: number
  growthPoint?: number
  nextGrowthPoint?: number
  continuousDays?: number
  assetCount?: number
  unclaimedPerkCount?: number
  unclaimedTasks?: VipTaskItem[]
  perks?: VipPerkItem[]
}

export interface UserBadgeSummary {
  medalCount: number
  tags: string[]
  identityTag?: string
}

export interface AccountBindingItem {
  id?: number
  type: number
  label: string
  expired: boolean
}

export interface UpdateProfileInput {
  nickname: string
  signature: string
  gender: number
  birthday: number
  province: number
  city: number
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
  createDays?: number
  createTime?: number
}

export interface UserLevelInfo {
  level: number
  progress: number
  nowPlayCount: number
  nextPlayCount: number
  nowLoginCount: number
  nextLoginCount: number
  info?: string
  full?: boolean
}

export interface CheckinMilestoneItem {
  day: number
  claimed: boolean
  reached?: boolean
}

export interface CheckinDayItem {
  label: string
  signed: boolean
  isToday?: boolean
  coverUrl?: string
}

export interface CheckinOverview {
  dailyLoaded: boolean
  dailySigned: boolean
  dailyStreakDays?: number
  dailyRewardHint?: string
  dailyMilestones: CheckinMilestoneItem[]
  vinylLoaded: boolean
  vinylSigned: boolean
  vinylText?: string
  vinylRecentDays: CheckinDayItem[]
  vinylTodayCover?: string
}

export interface VinylCheckinPrize {
  prizeId: number
  day: number
  prizeShowName: string
  showSubTitle: string
  unitNum: number
  claimed: boolean
}

export interface VinylCheckinDetail {
  time: number
  wishWords: string
  wishUserNickname?: string
  monthCheckInTotalDay?: number
  prizes: VinylCheckinPrize[]
  jumpUrl?: string
  song?: Song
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
  description?: string
}

export interface Song {
  id: number
  neteaseId?: number
  name: string
  ar?: Artist[]
  artists?: Artist[]
  al?: Album
  album?: Album
  dt?: number
  duration?: number
  publishTime?: number
  no?: number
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
  bitDepth?: number
  isPreview?: boolean
  source?: string
}

export interface UnblockResult {
  id: number
  url: string
  level: string
  br: number
  type: string
  source: string
}

export interface AccountQualityRights {
  allowedLevels: AudioQualityLevel[]
  deniedLevels: AudioQualityLevel[]
  complete: boolean
}

export interface RegionCity {
  id: number
  name: string
}

export interface RegionProvince {
  id: number
  name: string
  cities: RegionCity[]
}

export interface RegionTable {
  version: string
  provinces: RegionProvince[]
}

export interface NicknameCheckResult {
  duplicated: boolean
  nickname: string
  candidates: string[]
}

export interface SearchBestMatchResult {
  artists: Artist[]
  albums: Album[]
  playlists: PlaylistSummary[]
  songs: Song[]
}

export interface AudioMatchItem {
  song: Song
  startTimeMs: number
}

export interface FeatureSpan {
  start: number
  end: number
}

export interface SongAudioFeature {
  songId: number
  bpm: number
  repBpm?: number
  mode?: string
  genre?: string
  genreId?: number
  lengthMs: number
  vocalTime?: FeatureSpan
  drumTime?: FeatureSpan
  musicTime?: FeatureSpan
  silenceTime?: FeatureSpan
}

export interface OfficialSoundEffectItem {
  id: number
  name: string
  description: string
  brief: string
  link: string
  md5: string
  featured: boolean
  vipType: number
  canUse: boolean
}

export interface DecodedSoundEffect {
  eqGains: number[]
  preamp: number
  bass: number
  treble: number
  reverb: boolean
  kind: number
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
  errorCode?: number
  errorMessage?: string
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
  pics?: Array<{
    originUrl?: string
    squareUrl?: string
    pcSquareUrl?: string
    rectangleUrl?: string
  }>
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
  if (url.startsWith('http://ctunes-asset.localhost/cover?')) return url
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

export interface SongChorusRange {
  songId: number
  startSec: number
  endSec: number
}

export type PersonalFmModeId =
  | 'DEFAULT'
  | 'AIDJ'
  | 'FAMILIAR'
  | 'EXPLORE'
  | 'SCENE_RCMD:EXERCISE'
  | 'SCENE_RCMD:FOCUS'
  | 'SCENE_RCMD:NIGHT_EMO'
  | 'SCENE_RCMD:SLEEP_HELP'
  | 'SCENE_RCMD:RELAX'
  | 'SCENE_RCMD:CURE'
  | 'SCENE_RCMD:CHEERFUL'

export interface FmModeOption {
  id: PersonalFmModeId
  label: string
  desc: string
  mode: string
  subMode: string
}

export const FM_MODES: readonly FmModeOption[] = [
  { id: 'DEFAULT', label: '默认推荐', desc: '均衡口味日常漫游', mode: 'DEFAULT', subMode: '' },
  { id: 'AIDJ', label: 'AI 漫游', desc: '智能串烧推荐曲风', mode: 'AIDJ', subMode: '' },
  { id: 'FAMILIAR', label: '熟悉红心', desc: '多听常听与偏爱曲目', mode: 'FAMILIAR', subMode: '' },
  { id: 'EXPLORE', label: '小众探索', desc: '挖掘没听过的新鲜宝藏', mode: 'EXPLORE', subMode: '' },
  { id: 'SCENE_RCMD:FOCUS', label: '专注', desc: '沉浸工作学习少打扰', mode: 'SCENE_RCMD', subMode: 'FOCUS' },
  { id: 'SCENE_RCMD:EXERCISE', label: '运动', desc: '强节奏动感提速', mode: 'SCENE_RCMD', subMode: 'EXERCISE' },
  { id: 'SCENE_RCMD:NIGHT_EMO', label: '深夜 emo', desc: '夜深人静情绪共鸣', mode: 'SCENE_RCMD', subMode: 'NIGHT_EMO' },
  { id: 'SCENE_RCMD:SLEEP_HELP', label: '助眠', desc: '轻缓舒睡纯享氛围', mode: 'SCENE_RCMD', subMode: 'SLEEP_HELP' },
  { id: 'SCENE_RCMD:RELAX', label: '放松', desc: '卸下疲惫悠闲慢听', mode: 'SCENE_RCMD', subMode: 'RELAX' },
  { id: 'SCENE_RCMD:CURE', label: '治愈', desc: '温柔抚平日常浮躁', mode: 'SCENE_RCMD', subMode: 'CURE' },
  { id: 'SCENE_RCMD:CHEERFUL', label: '欢快', desc: '明亮轻快好心情', mode: 'SCENE_RCMD', subMode: 'CHEERFUL' },
]

export interface PlayRecordRankItem {
  song: Song
  playCount: number
  score: number
}

export function getSongDurationMs(song: Song): number {
  return song.dt ?? song.duration ?? 0
}
