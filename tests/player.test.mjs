import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

// Use the project's TS loader and an in-memory desktop bridge. No account or network required.
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())

const storage = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  },
})
const { usePlayerStore: player } = await server.ssrLoadModule('/src/store/playerStore.ts')
const { parseLrcWithTranslation, findActiveLyricIndex } = await server.ssrLoadModule('/src/core/lyricParser.ts')
const { mergeRecentEntries } = await server.ssrLoadModule('/src/hooks/useRecentSync.ts')
const { createLegacyRoomSync } = await server.ssrLoadModule('/src/store/legacyRoomSync.ts')
const songs = [1, 2, 3, 4].map((id) => ({ id, name: 'Track ' + id }))

function mockPost(path) {
  if (path.includes('/player/url/')) return { data: [{ url: 'https://example.invalid/a', br: 320000, type: 'mp3' }] }
  if (path.includes('/music/detail/')) return { code: 200, data: { sq: {} } }
  if (path.includes('/lyric')) return { lrc: { lyric: '[00:01.00]测试歌词' } }
  throw new Error('Unexpected request ' + path)
}

beforeEach(() => {
  globalThis.window = { setTimeout, clearTimeout, electronAPI: { neteasePost: mockPost } }
  storage.clear()
  player.setState({
    ...player.getInitialState(),
    adaptiveThemeEnabled: false,
    queue: songs,
    currentSong: songs[1],
    currentIndex: 1,
  }, true)
})

async function mockCoreAudio(t) {
  const { createHifiSession } = await server.ssrLoadModule('/src/store/player/hifiSession.ts')
  const { createPlayReports } = await server.ssrLoadModule('/src/store/player/playReports.ts')
  const { useAudioPrefsStore: prefs } = await server.ssrLoadModule('/src/store/audioPrefsStore.ts')
  const calls = { play: [], preload: [], resume: 0 }
  const listeners = {}
  window.setTimeout = () => 0
  Object.assign(window.electronAPI, {
    hifiPlay: async (req) => calls.play.push(req),
    hifiResume: async () => calls.resume++,
    hifiPreload: async (req) => calls.preload.push(req),
    onHifiError: (cb) => { listeners.error = cb },
    onHifiState: (cb) => { listeners.state = cb },
    onHifiGapless: (cb) => { listeners.gapless = cb },
  })
  prefs.setState({ outputEngine: 'coreaudio', nativeDeviceId: 'DAC' })
  window.__CTUNES_MEDIA_URL__ = 'http://127.0.0.1:9172/media/opaque-token'
  player.setState({ audioUrl: `${window.__CTUNES_MEDIA_URL__}?path=%2FUsers%2Fmusic%2Ftest.flac`,
    isPlaying: true, currentTime: 15, volume: 0, automixEnabled: true, playMode: 'sequence' })
  const session = createHifiSession(createPlayReports(async () => {}, async () => {}))
  const unsubscribe = session.subscribe()
  t.after(() => unsubscribe())
  t.after(() => prefs.setState(prefs.getInitialState(), true))
  session.sync(true)
  return { session, calls, listeners, prefs, unsubscribe, trackId: calls.play[0].trackId }
}

test('切回标准输出等待 CoreAudio 释放设备，旧进度不能覆盖续播位置', async (t) => {
  const { session, listeners, prefs, unsubscribe, trackId } = await mockCoreAudio(t)
  const released = Promise.withResolvers()
  window.electronAPI.hifiStop = () => released.promise
  listeners.state({ trackId, active: true, mode: 'shared', positionSec: 16, isPlaying: true })
  prefs.getState().setOutputEngine('webview')
  unsubscribe()
  let ready = false
  const restore = session.whenStopped().then(() => { ready = true })
  listeners.state({ trackId, active: true, positionSec: 0, isPlaying: false })
  await Promise.resolve()
  assert.equal(ready, false)
  released.resolve()
  await restore
  assert.equal(ready, true)
  assert.equal(player.getState().currentTime, 16)
  assert.equal(player.getState().isPlaying, true)
})

test('输出设备繁忙时，CoreAudio 重采样提示只显示一次', async (t) => {
  const { listeners, trackId } = await mockCoreAudio(t)
  const { useToastStore } = await server.ssrLoadModule('/src/store/toastStore.ts')
  useToastStore.getState().clear()
  t.after(() => useToastStore.getState().clear())

  const status = {
    trackId,
    active: true,
    mode: 'shared',
    rateMatchDeferred: true,
    positionSec: 16,
    durationSec: 180,
    isPlaying: true,
  }
  listeners.state(status)
  listeners.state(status)

  const [toast] = useToastStore.getState().toasts
  assert.equal(useToastStore.getState().toasts.length, 1)
  assert.equal(toast.warning, true)
  assert.match(toast.msg, /DAC 采样率暂不切换/)
})

test('CoreAudio 设备失效后重新打开，并忽略旧会话的错误与进度', async (t) => {
  const { session, calls, listeners, prefs, trackId } = await mockCoreAudio(t)
  assert.equal(calls.play[0].source, '/Users/music/test.flac')
  assert.equal(calls.play[0].volume, 0)
  assert.equal(calls.play[0].deviceId, 'DAC')
  listeners.state({ trackId, active: true, mode: 'shared', positionSec: 16, isPlaying: true })
  assert.equal(prefs.getState().hifiStatus.mode, 'shared')
  listeners.error({ trackId, message: '设备断开' })
  assert.equal(player.getState().isPlaying, false)
  player.getState().togglePlay()
  session.sync(false)
  assert.equal(calls.resume, 0)
  assert.equal(calls.play[1].startSec, 16)
  assert.notEqual(calls.play[1].trackId, trackId)
  listeners.state({ trackId, active: true, positionSec: 25 })
  listeners.error({ trackId, message: '旧错误' })
  assert.equal(player.getState().currentTime, 16)
  assert.equal(player.getState().isPlaying, true)
})

test('CoreAudio 预加载遵守开关，切歌时丢弃迟到的音源', async (t) => {
  const { session, calls, listeners, trackId } = await mockCoreAudio(t)
  const tick = { trackId, active: true, isPlaying: true, positionSec: 90, durationSec: 100 }
  const pending = Promise.withResolvers()
  let loads = 0
  player.setState({ automixEnabled: false, prepareSongPayload: () => { loads++; return pending.promise } })
  listeners.state(tick)
  assert.equal(loads, 0)
  player.setState({ automixEnabled: true })
  listeners.state(tick)
  listeners.state(tick)
  assert.equal(loads, 1)
  session.sync(true)
  pending.resolve({ song: songs[2], url: 'next' })
  await pending.promise
  assert.equal(calls.preload.length, 0)
  const newId = calls.play[1].trackId
  listeners.state({ ...tick, trackId: newId })
  await pending.promise
  assert.equal(calls.preload[0].forTrackId, newId)
  session.clearPreload()
  listeners.gapless({ trackId: calls.preload[0].trackId })
  assert.equal(player.getState().currentSong.id, songs[1].id)
})

test('移动和插队保留正在播放的歌曲，重复插队不产生副本', () => {
  const { playNext, reorderQueue, removeFromQueue } = player.getState()
  for (const from of [0, 1, 2, 3]) {
    for (const to of [0, 1, 2, 3]) {
      player.setState({ queue: songs, currentIndex: 1 })
      reorderQueue(from, to)
      const { queue, currentIndex } = player.getState()
      assert.equal(queue[currentIndex], songs[1])
      assert.equal(queue[to], songs[from])
    }
  }
  assert.equal(playNext(songs[1]), 'alreadyCurrent')
  assert.equal(playNext(songs[0]), 'added')
  playNext(songs[0])
  assert.deepEqual(player.getState().queue.map((song) => song.id), [2, 1, 3, 4])
  removeFromQueue(1)
  assert.deepEqual(player.getState().queue.map((song) => song.id), [2, 3, 4])
  assert.equal(player.getState().currentIndex, 0)
})

test('单曲循环不预载下一首，顺序播放到末尾回到第一首', () => {
  const { pickNextQueueSong, setPlayMode } = player.getState()
  player.setState({ currentIndex: 3 })
  assert.equal(pickNextQueueSong(), songs[0])
  setPlayMode('loop')
  assert.equal(pickNextQueueSong(), null)
  setPlayMode('shuffle')
  assert.notEqual(pickNextQueueSong(), songs[3])
})

test('自动混音在设置播完暂停、预载歌曲被删除或顺序改变时停止交接', async () => {
  const { pickNextQueueSong, prepareSongPayload, commitAutoMixTrack, setSleepTimerAfterTrack,
    clearSleepTimer, reorderQueue, removeFromQueue } = player.getState()
  const pending = prepareSongPayload(pickNextQueueSong())
  setSleepTimerAfterTrack()
  assert.equal(pickNextQueueSong(), null)
  const prepared = await pending
  commitAutoMixTrack(prepared, 1)
  assert.equal(player.getState().currentSong, songs[1])
  clearSleepTimer()
  reorderQueue(2, 3)
  commitAutoMixTrack(prepared, 1)
  assert.equal(player.getState().currentSong, songs[1])
  removeFromQueue(3)
  commitAutoMixTrack(prepared, 1)
  assert.deepEqual(player.getState().queue.map((song) => song.id), [1, 2, 4])
  assert.equal(player.getState().currentSong, songs[1])
  assert.equal(pickNextQueueSong(), songs[3])
})

test('长队列续播保留当前歌曲和前后顺序，清空后不再恢复', async () => {
  const list = Array.from({ length: 160 }, (_, i) => ({ id: i + 1, name: 'Song ' + (i + 1) }))
  const { playSong, restoreLastSession, clearQueue, nextSong, removeFromQueue } = player.getState()
  await playSong(list[120], list)
  player.setState({ currentSong: null, queue: [], currentIndex: -1, autoPlayLast: true, startupPlayMode: 'always' })
  restoreLastSession()
  assert.equal(player.getState().currentIndex, 120)
  assert.equal(player.getState().queue.length, 160)
  removeFromQueue(3)
  assert.equal(player.getState().currentSong.id, 121)
  await nextSong()
  assert.equal(player.getState().currentSong.id, 122)
  clearQueue()
  restoreLastSession()
  assert.equal(player.getState().currentSong, null)
  assert.deepEqual(player.getState().queue, [])
})

test('关闭自动续播时仍恢复上次歌曲、队列和进度并保持暂停', async () => {
  const { playSong, seekTo, restoreLastSession } = player.getState()
  await playSong(songs[1], songs)
  seekTo(53.4)
  player.setState({
    currentSong: null, queue: [], currentIndex: -1,
    currentTime: 0, pendingSeekTime: null, isPlaying: false, autoPlayLast: false, startupPlayMode: 'never',
  })
  restoreLastSession()
  assert.equal(player.getState().currentSong?.id, songs[1].id)
  assert.equal(player.getState().currentIndex, 1)
  assert.equal(player.getState().pendingSeekTime, 53.4)
  assert.equal(player.getState().currentTime, 53.4)
  assert.equal(player.getState().isPlaying, false)
})

test('跟随上次播放状态时，暂停退出不自动播放，播放退出自动续播', async () => {
  const { playSong, setIsPlaying, restoreLastSession, setStartupPlayMode } = player.getState()
  setStartupPlayMode('remember')
  await playSong(songs[1], songs)
  setIsPlaying(false)
  player.setState({ currentSong: null, queue: [], currentIndex: -1, isPlaying: false })
  restoreLastSession()
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(player.getState().currentSong?.id, songs[1].id)
  assert.equal(player.getState().isPlaying, false)

  setIsPlaying(true)
  player.setState({ currentSong: null, queue: [], currentIndex: -1, isPlaying: false })
  restoreLastSession()
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(player.getState().currentSong?.id, songs[1].id)
  assert.equal(player.getState().isPlaying, true)
})

test('兼容老版本漏掉当前歌曲的队列，保存空间不足时保留相邻曲目', async () => {
  const { saveLastSession, loadLastSession } = await server.ssrLoadModule('/src/store/player/persistence.ts')
  const key = 'netease_player_last_session'
  storage.set(key, JSON.stringify({ song: songs[3], queue: songs.slice(0, 2) }))
  assert.deepEqual(loadLastSession().queue, [songs[3], songs[0], songs[1]])
  const list = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, name: 'Song ' + (i + 1) }))
  const set = localStorage.setItem
  try {
    localStorage.setItem = (k, v) => {
      if (JSON.parse(v).queue.length > 100) throw new Error('quota')
      set(k, v)
    }
    saveLastSession(list[155], list)
    const { queue } = loadLastSession()
    const index = queue.findIndex((item) => item.id === 156)
    assert.equal(queue[index - 1].id, 155)
    assert.equal(queue[index + 1].id, 157)
  } finally {
    localStorage.setItem = set
  }
})

test('播放队列外的本地文件时，移除队列项保持音源和标题一致，末尾正确停止', async () => {
  const { playLocalFile, removeFromQueue, nextSong } = player.getState()
  player.setState({ autoScrapeLyricEnabled: false })
  playLocalFile('D:/a.mp3', 'Local A', 'Artist', 'mp3', 100)
  const { currentSong, audioUrl } = player.getState()
  assert.equal(player.getState().currentIndex, -1)
  for (const i of [3, 1, 0, 0]) {
    removeFromQueue(i)
    assert.equal(player.getState().currentSong, currentSong)
    assert.equal(player.getState().audioUrl, audioUrl)
  }
  await nextSong(true)
  assert.equal(player.getState().isPlaying, false)
  playLocalFile('D:/b.mp3', 'Local B', 'Artist', 'mp3', 100)
  assert.equal(player.getState().playNext(songs[0]), 'added')
  assert.equal(player.getState().currentSong.name, 'Local B')
  await nextSong(true)
  assert.equal(player.getState().currentSong.id, songs[0].id)
})

test('本地歌词偏移按文件分别保存，可独立重置', () => {
  const { playLocalFile, adjustLyricOffset, resetLyricOffset } = player.getState()
  player.setState({ autoScrapeLyricEnabled: false })
  const local = (path) => playLocalFile(path, 'Song', 'Singer', 'mp3', 100)
  local('D:/A/song.mp3')
  adjustLyricOffset(1.5)
  local('D:/B/song.mp3')
  assert.equal(player.getState().lyricOffsetSec, 0)
  adjustLyricOffset(-1)
  resetLyricOffset()
  local('d:\\a\\song.mp3')
  assert.equal(player.getState().lyricOffsetSec, 1.5)
})

test('加载中切换音质不会丢失歌词或被旧地址覆盖，后续切换保留跳转和暂停', async () => {
  const { playSong, setQuality, seekManually, togglePlay } = player.getState()
  const first = Promise.withResolvers()
  const stream = (level) => ({ data: [{ url: 'https://example.invalid/' + level, type: 'flac', level }] })
  window.electronAPI.neteasePost = (path) => path.includes('/player/url/') ? first.promise : mockPost(path)
  const load = playSong(songs[0], songs)
  window.electronAPI.neteasePost = (path) => path.includes('/player/url/') ? stream('lossless') : mockPost(path)
  await setQuality('lossless')
  first.resolve(stream('exhigh'))
  await load
  assert.equal(player.getState().actualLevel, 'lossless')
  assert.equal(player.getState().lyrics[0].text, '测试歌词')
  assert.equal(player.getState().isPlaying, true)
  const second = Promise.withResolvers()
  window.electronAPI.neteasePost = () => second.promise
  player.setState({ currentTime: 21 })
  const change = setQuality('hires')
  togglePlay()
  seekManually(52)
  second.resolve(stream('hires'))
  await change
  assert.equal(player.getState().pendingSeekTime, 52)
  assert.equal(player.getState().isPlaying, false)
  assert.equal(player.getState().actualLevel, 'hires')
  const event = player.getState().manualSeekEvent
  assert.equal(event.time, 52)
  player.getState().seekTo(65)
  assert.equal(player.getState().pendingSeekTime, 65)
  assert.equal(player.getState().manualSeekEvent, event)
})

test('播放上报只统计实际聆听时间，忽略跳转、停顿和重复结束', async () => {
  const { createPlayReports } = await server.ssrLoadModule('/src/store/player/playReports.ts')
  const starts = []
  const ends = []
  const reports = createPlayReports(async (id) => starts.push(id), async (...args) => ends.push(args))
  const sample = (time, now, playbackRate = 1) => reports.sample({ currentTime: time, playbackRate }, now * 1000)
  reports.select(songs[0], 0, 0)
  sample(12, 12)
  assert.deepEqual(ends, [])
  sample(140, 13)
  sample(140, 40)
  sample(146, 43, 2)
  reports.select(songs[1], 0, 44000)
  reports.anchor(100, 44000)
  sample(105, 49)
  reports.finish()
  reports.finish()
  assert.deepEqual(starts, [1, 2])
  assert.deepEqual(ends, [[1, '', 15], [2, '', 5]])
})

test('手动选歌和 AutoMix 交接使用一致的音质、歌词与历史记录', async () => {
  const { playSong, prepareSongPayload, commitAutoMixTrack } = player.getState()
  await playSong(songs[1], songs, { initialTime: 12, autoPlay: false })
  await new Promise(setImmediate)
  const first = player.getState()
  assert.deepEqual(first.recentHistory, [])
  assert.equal(first.pendingSeekTime, 12)
  assert.equal(first.isPlaying, false)
  assert.equal(first.lyrics[0].text, '测试歌词')
  assert.deepEqual(first.availableQualities, ['lossless', 'exhigh'])
  const next = await prepareSongPayload(songs[2])
  assert.ok(next)
  player.setState({ bingTranslated: true })
  commitAutoMixTrack(next, 3.5)
  await Promise.resolve()
  const state = player.getState()
  assert.equal(state.currentTime, 3.5)
  assert.equal(state.currentIndex, 2)
  assert.equal(state.bingTranslated, false)
  assert.equal(state.isPlaying, true)
  assert.deepEqual(state.audioInfo, first.audioInfo)
  assert.deepEqual(state.lyrics, first.lyrics)
  assert.deepEqual(state.recentHistory.map((item) => item.song.id), [3])
  assert.equal(JSON.parse(storage.get('netease_player_last_session')).song.id, 3)
})

test('重复队列按位置前进、后退、恢复及交接', async () => {
  const list = [songs[0], songs[1], songs[1], songs[2]]
  const { playSong, nextSong, prevSong, commitAutoMixTrack, prepareSongPayload } = player.getState()
  await playSong(list[0], list)
  await nextSong(true)
  assert.equal(player.getState().currentIndex, 1)
  const prepared = await prepareSongPayload(list[2])
  commitAutoMixTrack(prepared, 2)
  assert.equal(player.getState().currentIndex, 2)
  player.setState({ currentSong: null, queue: [], currentIndex: -1, startupPlayMode: 'never' })
  player.getState().restoreLastSession()
  await new Promise(setImmediate)
  assert.equal(player.getState().currentIndex, 2)
  await nextSong(true)
  assert.equal(player.getState().currentIndex, 3)
  await prevSong()
  assert.equal(player.getState().currentIndex, 2)
  await prevSong()
  assert.equal(player.getState().currentIndex, 1)
  await nextSong()
  assert.equal(player.getState().currentIndex, 2)
})

test('随机模式中下一首点播同时约束预载、衔接和实际切歌', async () => {
  const { playShuffled } = await server.ssrLoadModule('/src/store/playerStore.ts')
  const { playNext, nextSong, pickNextQueueSong, prepareSongPayload, commitAutoMixTrack } = player.getState()
  playShuffled(songs)
  await new Promise(setImmediate)
  assert.equal(player.getState().playMode, 'shuffle')
  const candidates = songs.filter((song) => song !== player.getState().currentSong)
  const stale = await prepareSongPayload(candidates[1])
  playNext(candidates[0])
  assert.equal(pickNextQueueSong(), candidates[0])
  commitAutoMixTrack(stale, 0)
  assert.notEqual(player.getState().currentSong, candidates[1])
  await nextSong(true)
  assert.equal(player.getState().currentSong, candidates[0])
  assert.equal(player.getState().queuedNext, null)
})

test('歌词和音质请求不会阻塞起播，换歌后丢弃上首迟到的元数据', async () => {
  const lyric = Promise.withResolvers()
  const quality = Promise.withResolvers()
  window.electronAPI.neteasePost = (path) => {
    if (path.includes('/lyric')) return lyric.promise
    if (path.includes('/music/detail/')) return quality.promise
    return mockPost(path)
  }
  await player.getState().playSong(songs[0])
  assert.equal(player.getState().isPlaying, true)
  assert.equal(player.getState().audioUrl, 'https://example.invalid/a')
  window.electronAPI.neteasePost = mockPost
  await player.getState().playSong(songs[2])
  lyric.resolve({ lrc: { lyric: '[00:00.00]旧歌词' } })
  quality.resolve({ code: 200, data: { hr: {} } })
  await new Promise(setImmediate)
  assert.equal(player.getState().lyrics[0].text, '测试歌词')
  assert.deepEqual(player.getState().availableQualities, ['lossless', 'exhigh'])
})

test('仅恢复不计入最近播放，播放后按用户隔离历史', async () => {
  const { setHistoryUser, playSong, markPlayed, setIsPlaying } = player.getState()
  setHistoryUser(100)
  await playSong(songs[0], songs, { autoPlay: false })
  markPlayed()
  assert.deepEqual(player.getState().recentHistory, [])
  setIsPlaying(true)
  markPlayed()
  const history = player.getState().recentHistory
  markPlayed()
  assert.equal(player.getState().recentHistory, history)
  setHistoryUser(200)
  assert.deepEqual(player.getState().recentHistory, [])
  await playSong(songs[1], songs)
  markPlayed()
  setHistoryUser(null)
  assert.deepEqual(player.getState().recentHistory, [])
  setHistoryUser(100)
  assert.deepEqual(player.getState().recentHistory, history)
  setHistoryUser(200)
  assert.equal(player.getState().recentHistory[0].song.id, 2)
})

test('歌词还原与翻译并发，先返回的译文和后返回的原文均保留', async () => {
  const scrape = Promise.withResolvers()
  window.electronAPI.scrapeExternalLyric = () => scrape.promise
  window.electronAPI.translateLyricsBing = async () => ({
    ok: true, items: [{ text: '明亮的晨光' }, { text: '听风声' }, { text: '早晨来了' }],
  })
  const song = { id: 13, name: 'Sea and Sky', ar: [{ id: 88, name: 'Clouds' }], dt: 180000 }
  const lyrics = [{ time: 1, text: 'The br***t morning light' },
    { time: 4, text: 'Listen to the wind' }, { time: 9, text: 'Morning is coming' }]
  player.setState({ currentSong: song, lyrics, lyricScrapeSources: { lrclib: true, kugou: true } })
  const restore = player.getState().uncensorCurrentSongLyrics()
  assert.equal(await player.getState().translateCurrentSongLyrics(), true)
  scrape.resolve({ ok: true, candidates: [{ source: 'lrclib', sourceLabel: 'LRCLIB',
    title: song.name, artist: 'Clouds', durationSec: 180,
    lrc: '[00:01.00]The bright morning light\n[00:04.00]Listen to the wind\n[00:09.00]Morning is coming' }] })
  assert.equal(await restore, true)
  const state = player.getState()
  assert.equal(state.lyrics[0].text, 'The bright morning light')
  assert.deepEqual(state.lyrics.map((line) => line.translation), ['明亮的晨光', '听风声', '早晨来了'])
  state.setAutoUncensorLyricEnabled(false)
  assert.equal(player.getState().lyrics[0].text, lyrics[0].text)
  assert.equal(player.getState().lyrics[0].translation, '明亮的晨光')
})

test('还原过程中关闭开关会使未完成的请求失效', async () => {
  const result = Promise.withResolvers()
  window.electronAPI.translateLyricsBing = () => result.promise
  const lyrics = [{ time: 2, text: 'The bright morning light', translation: '明**晨光' }]
  player.setState({ lyrics })
  const pending = player.getState().uncensorCurrentSongLyrics()
  player.getState().setAutoUncensorLyricEnabled(false)
  result.resolve({ ok: true, items: [{ text: '明亮的晨光' }] })
  assert.equal(await pending, false)
  assert.deepEqual(player.getState().lyrics, lyrics)
})

test('音乐云盘和收藏列表读取后续页，重复页不会无限循环', async () => {
  const library = await server.ssrLoadModule('/src/api/library.ts')
  const calls = new Map()
  window.electronAPI.neteasePost = (path) => {
    const page = calls.get(path) ?? 0
    calls.set(path, page + 1)
    assert.ok(page <= 1)
    if (path.endsWith('/cloud/get')) return { code: 200, count: 101,
      data: Array.from({ length: page ? 1 : 100 }, (_, i) => ({
        simpleSong: { id: 100 * page + i + 1 }, addTime: 200 + page,
      })),
    }
    const data = Array.from({ length: page ? 1 : 50 }, (_, i) => ({ id: page * 50 + i + 1 }))
    if (path.endsWith('/user/playlist')) return { code: 200, playlist: data, more: !page }
    if (path.endsWith('/artist/sublist')) return { code: 200, data: [{ id: 1 }], hasMore: true }
    return { code: 200, data, hasMore: !page }
  }
  const cloud = await library.getCloudLibrary()
  assert.equal(cloud.songs.length, 101)
  assert.equal(cloud.addTimeBySongId[101], 201)
  assert.equal((await library.getSubAlbums()).length, 51)
  assert.equal((await library.getSubArtists()).length, 1)
  assert.equal((await library.getUserPlaylists(1)).length, 51)
})

test('MP4 音乐和 MV 按轨道或下载记录区分', async () => {
  const { isLocalVideo } = await server.ssrLoadModule('/src/api/types.ts')
  assert.equal(isLocalVideo({ ext: 'MP4', songId: 4, level: 'dolby' }), false)
  assert.equal(isLocalVideo({ ext: 'MP4', hasVideo: false }), false)
  assert.equal(isLocalVideo({ ext: 'MP4', hasVideo: true }), true)
  assert.equal(isLocalVideo({ ext: 'MP4' }), true)
  assert.equal(isLocalVideo({ ext: 'EAC3' }), false)
})

test('标准模式和系统解码曲目通过 WebKit 处理响度均衡', async () => {
  const { useAudioPrefsStore: prefs } = await server.ssrLoadModule('/src/store/audioPrefsStore.ts')
  const calls = []
  window.electronAPI.hifiSetLoudnessNormalize = (enabled) => calls.push(enabled)
  prefs.setState({ outputEngine: 'webview', loudnessNormalize: false })
  player.setState({ actualLevel: 'dolby', audioInfo: { type: 'MP4' } })
  prefs.getState().setLoudnessNormalize(true)
  player.setState({ actualLevel: 'exhigh', audioInfo: { type: 'MP3' } })
  prefs.getState().setLoudnessNormalize(false)
  assert.deepEqual(calls, [])
})

test('逐字歌词优先于普通歌词，并按时间对齐译文和罗马音', () => {
  const lines = parseLrcWithTranslation('[00:00]旧文本', '[00:01.10]译文', '[00:01.00]abc',
    '[1000,700](1000,300,0)A(1300,400,0)B')
  assert.equal(lines[0].text, 'AB')
  assert.equal(lines[0].words[1].start, 1.3)
  assert.equal(lines[0].translation, '译文')
  assert.equal(lines[0].romaji, 'abc')
  assert.equal(findActiveLyricIndex(lines, 0.99), -1)
  assert.equal(findActiveLyricIndex(lines, 1), 0)
})

test('最近播放合并秒和毫秒时间戳，同一曲目仅保留最新记录', () => {
  const result = mergeRecentEntries(
    [{ song: songs[0], playTime: 1700000001 }, { song: songs[1], playTime: 1700000002 }],
    [{ song: songs[0], playTime: 1700000003000 }],
  )
  assert.deepEqual(result.songs, songs.slice(0, 2))
  assert.deepEqual(result.playTimeMap, { 1: 1700000003000, 2: 1700000002000 })
})

test('兼容旧续播设置与历史记录，明确关闭续播优先', async () => {
  const { loadPreferences, loadRecentHistory } = await server.ssrLoadModule('/src/store/player/persistence.ts')
  storage.set('netease_player_auto_play_liked', 'true')
  storage.set('netease_player_volume', '2')
  storage.set('netease_player_quality_level', 'unknown')
  storage.set('netease_player_recent_history', JSON.stringify([songs[0], null, { id: -10 }]))
  assert.equal(loadPreferences().autoPlayLast, true)
  assert.equal(loadPreferences().volume, 1)
  assert.equal(loadPreferences().quality, 'exhigh')
  assert.deepEqual(loadRecentHistory(), [{ song: songs[0], playTime: 0 }])
  player.getState().setAutoPlayLast(false)
  assert.equal(loadPreferences().autoPlayLast, false)
  storage.set('netease_player_recent_history', 'broken')
  assert.deepEqual(loadRecentHistory(), [])
})

test('重复选择同一首歌曲时仅接受最后一次请求返回的地址', async () => {
  const old = Promise.withResolvers()
  window.electronAPI.neteasePost = (path) => path.includes('/player/url/') ? old.promise : mockPost(path)
  const first = player.getState().playSong(songs[0], songs)
  window.electronAPI.neteasePost = mockPost
  await player.getState().playSong(songs[0], songs)
  old.resolve({ data: [{ url: 'https://example.invalid/expired' }] })
  await first
  assert.equal(player.getState().audioUrl, 'https://example.invalid/a')
})

test('切歌失败时无法误播上一首，清空队列取消待处理的跳转', async () => {
  await player.getState().playSong(songs[0])
  window.electronAPI.neteasePost = (path) => {
    if (path.includes('/player/url/')) throw new Error('offline')
    return mockPost(path)
  }
  await player.getState().playSong(songs[1], songs, { initialTime: 20 })
  player.getState().togglePlay()
  assert.equal(player.getState().audioUrl, null)
  assert.equal(player.getState().isPlaying, false)
  assert.equal(player.getState().errorMsg, 'offline')
  player.getState().seekTo(10)
  player.getState().clearQueue()
  assert.equal(player.getState().pendingSeekTime, null)
  assert.equal(player.getState().seekTarget, null)
})

test('翻译状态只属于当前歌曲，切歌后丢弃迟到的译文', async () => {
  const lyrics = ['Hello world', 'Welcome to the show', 'See you again'].map((text, time) => ({ time, text }))
  const translation = { ok: true, items: lyrics.map(() => ({ text: '译文', detectedLang: 'en' })) }
  window.electronAPI.translateLyricsBing = async () => translation
  player.setState({ lyrics })
  assert.equal(await player.getState().translateCurrentSongLyrics(), true)
  assert.equal(player.getState().bingTranslated, true)
  assert.equal(player.getState().lyrics[0].translation, '译文')
  const late = Promise.withResolvers()
  window.electronAPI.translateLyricsBing = () => late.promise
  player.setState({ lyrics, currentSong: songs[2] })
  const pending = player.getState().translateCurrentSongLyrics()
  await player.getState().playSong(songs[0])
  late.resolve(translation)
  assert.equal(await pending, false)
  assert.equal(player.getState().bingTranslated, false)
  assert.equal(player.getState().lyrics[0].translation, undefined)
})

test('关注与粉丝列表保留各自的路由、结果字段和隐私限制', async () => {
  const { getRelationPage } = await server.ssrLoadModule('/src/api/user.ts')
  const user = { userId: 42, nickname: 'Test' }
  window.electronAPI.neteasePost = (path) => {
    if (path.endsWith('/getfollows/1')) return { code: 200, follow: [user], more: true }
    if (path.endsWith('/getfolloweds/1')) return { code: 200, followeds: [user] }
    return { data: { userRelationDTO: { canSeeFansOrFollows: false } } }
  }
  assert.deepEqual(await getRelationPage(1, 'follows', 36, 0, false), { users: [user], more: true })
  assert.deepEqual(await getRelationPage(1, 'fans', 36, 0, false), { users: [user], more: false })
  const blocked = await getRelationPage(1, 'fans', 36, 0, true)
  assert.equal(blocked.privacyBlocked, true)
  assert.deepEqual(blocked.users, [])
  window.electronAPI.neteasePost = () => ({ code: 301 })
  await assert.rejects(getRelationPage(1, 'follows', 36, 0, false), /NEED_LOGIN/)
})

test('一起听区分双人分享、多层编码的多人邀请和无效输入', async () => {
  const { parseListenTogetherInvite, buildMultiShareUrl } = await server.ssrLoadModule('/src/api/roomData.ts')
  const multi = buildMultiShareUrl('room_123', 42)
  assert.deepEqual(parseListenTogetherInvite(encodeURIComponent(encodeURIComponent(multi))), {
    mode: 'multi', roomId: 'room_123', inviterId: '42',
  })
  assert.deepEqual(parseListenTogetherInvite('https://st.music.163.com/listen-together/share/?roomId=room-1&inviterId=56'), {
    mode: 'legacy', roomId: 'room-1', inviterId: '56',
  })
  assert.equal(parseListenTogetherInvite(''), null)
})

test('模拟加入多人房，校验心跳曲目和房间终止信号', async () => {
  const room = await server.ssrLoadModule('/src/api/listenTogether.ts')
  const playSong = { id: 22, bizId: 'abc' }
  const roomPlaySongInfo = { playSong, playedTime: 1250, version: 3, nextSongs: [{ id: -1 }, { id: 23 }] }
  window.electronAPI.neteaseEapiPost = (_host, route, params) => {
    if (route.endsWith('/ack')) return { code: params.roomId === 'abc123' ? 200 : 400 }
    return { code: 200, data: { roomPlaySongInfo, heartBeatDuration: 4 } }
  }
  assert.equal(await room.joinMultiListenTogetherRoom('abc123', 42), true)
  const result = await room.sendMultiHeartbeat('abc123')
  assert.equal(result.playback.song.songId, 22)
  assert.equal(result.playback.playedTimeMs, 1250)
  assert.deepEqual(result.playback.nextSongs.map((item) => item.songId), [23])
  window.electronAPI.neteaseEapiPost = () => ({ code: 488 })
  assert.equal((await room.sendMultiHeartbeat('abc123')).roomEnded, true)
})

test('双人房按远端曲序补齐缺失歌曲，忽略过期指令且不重复上报', async (t) => {
  const { getListenTogetherSyncPlaylist } = await server.ssrLoadModule('/src/api/listenTogether.ts')
  const reports = []
  let fetches = 0
  window.electronAPI.neteasePost = (path) => {
    if (!path.endsWith('/v3/song/detail')) return mockPost(path)
    fetches++
    return {
      songs: [
        { id: 6, name: 'Six', al: { id: 60, name: 'Six', picUrl: 'https://example.invalid/6.jpg' } },
        { id: 5, name: 'Five', al: { id: 50, name: 'Five', picUrl: 'https://example.invalid/5.jpg' } },
      ],
    }
  }
  window.electronAPI.neteaseEapiPost = (_host, path) => {
    if (path.endsWith('/report')) reports.push(path)
    return { code: 200, data: {
      playList: { displayList: { result: ['5', '2', '6', '5'] }, version: [{ uid: '8', version: 1 }] },
      playCommand: { type: 'GOTO', songId: '5', status: 'PAUSED', progressMs: 6100, serverSeq: 3 },
    } }
  }
  const session = createLegacyRoomSync('legacy', 1)
  t.after(session.subscribe())
  const sync = await getListenTogetherSyncPlaylist('legacy')
  await session.apply(sync)
  assert.equal(player.getState().currentSong.id, 5)
  assert.equal(player.getState().currentTime, 6.1)
  assert.equal(player.getState().isPlaying, false)
  assert.deepEqual(player.getState().queue.map((song) => song.id), [5, 2, 6, 5])
  assert.equal(player.getState().queue[1], songs[1])
  await session.apply({ ...sync, songIds: [6, 5], playCommand: { ...sync.playCommand, serverSeq: 2, progress: 0 } })
  assert.equal(player.getState().currentIndex, 1)
  assert.equal(player.getState().currentTime, 6.1)
  assert.equal(fetches, 1)
  assert.deepEqual(reports, [])
})

test('双人房初次对齐后同步进度，离开后忽略迟到的歌曲', async () => {
  const session = createLegacyRoomSync('legacy', 1)
  const stop = session.subscribe()
  const sync = { songIds: [4, 3], versionList: [], anchorSongId: 3, playCommand: null }
  await session.apply(sync)
  assert.equal(player.getState().currentSong.id, 3)
  assert.equal(player.getState().isPlaying, true)
  const command = { commandType: 'PROGRESS', targetSongId: 3, playStatus: 'PAUSE', progress: 7000 }
  await session.apply({ ...sync, playCommand: command })
  assert.equal(player.getState().currentTime, 7)
  assert.equal(player.getState().isPlaying, false)
  const pending = Promise.withResolvers()
  window.electronAPI.neteasePost = () => pending.promise
  const change = session.apply({ ...sync, playCommand: { ...command, targetSongId: 8 } })
  stop()
  pending.resolve({ songs: [{ id: 8, name: 'Late' }] })
  await change
  assert.equal(player.getState().currentSong.id, 3)
})

test('双人房只上报在线歌曲，退出后不再发送本地播放指令', async () => {
  const reports = []
  window.electronAPI.neteaseEapiPost = (_host, path, params) => {
    reports.push(JSON.parse(params.playlistParam ?? params.commandInfo))
    return { code: 200 }
  }
  player.setState({ queue: [...songs, { id: -1 }], currentTime: 3.2 })
  const session = createLegacyRoomSync('legacy', 1)
  const stop = session.subscribe()
  player.getState().setIsPlaying(true)
  await session.publishInitial(2)
  stop()
  player.getState().setIsPlaying(false)
  assert.deepEqual(reports.map((report) => report.commandType), ['PLAY', 'REPLACE', 'GOTO'])
  assert.deepEqual(reports[1].displayList, ['1', '2', '3', '4'])
  assert.equal(reports[2].progress, 3200)
})

test('双人房的手动跳转只上报最后位置，远端校准不会回传', async (t) => {
  const reports = []
  const timers = new Map()
  window.setTimeout = (fn) => { timers.set(fn, fn); return fn }
  window.clearTimeout = (fn) => timers.delete(fn)
  window.electronAPI.neteaseEapiPost = (_host, _path, params) => {
    reports.push(JSON.parse(params.commandInfo))
    return { code: 200 }
  }
  const session = createLegacyRoomSync('legacy', 1)
  t.after(session.subscribe())
  player.getState().seekTo(5)
  assert.equal(timers.size, 0)
  player.getState().seekManually(12)
  player.getState().seekManually(34.5)
  assert.equal(timers.size, 1)
  for (const timer of timers.values()) timer()
  await Promise.resolve()
  assert.deepEqual(reports.map(({ commandType, progress }) => [commandType, progress]), [['PROGRESS', 34500]])
})

test('播放搜索联想等缺封面歌曲时异步补全封面与时长，切歌后忽略迟到详情', async () => {
  const suggestSong = {
    id: 101,
    name: '十年',
    artists: [{ id: 1, name: '陈奕迅' }],
    album: { id: 10, name: '黑白灰' },
  }
  const secondSong = {
    id: 102,
    name: '浮夸',
    al: { id: 11, name: 'U-87', picUrl: 'https://p2.music.126.net/fukua.jpg' },
  }
  const detailCalls = []
  window.electronAPI.neteasePost = (path) => {
    if (!path.endsWith('/v3/song/detail')) return mockPost(path)
    const pending = Promise.withResolvers()
    detailCalls.push(pending)
    return pending.promise
  }

  await player.getState().playSong(suggestSong, [suggestSong])
  assert.equal(player.getState().audioUrl, 'https://example.invalid/a')
  assert.equal(player.getState().currentSong.al?.picUrl, undefined)
  assert.equal(detailCalls.length, 1)

  // Simulate playback already recorded into recent history before metadata resolves.
  player.getState().markPlayed()

  detailCalls[0].resolve({
    songs: [{
      id: 101,
      name: '十年',
      ar: [{ id: 1, name: '陈奕迅' }],
      al: { id: 10, name: '黑白灰', picUrl: 'https://p2.music.126.net/ten-years.jpg' },
      dt: 205000,
    }],
  })
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))

  const after = player.getState()
  assert.equal(after.currentSong.al?.picUrl, 'https://p2.music.126.net/ten-years.jpg')
  assert.equal(after.currentSong.album?.picUrl, 'https://p2.music.126.net/ten-years.jpg')
  assert.equal(after.queue[after.currentIndex].al?.picUrl, 'https://p2.music.126.net/ten-years.jpg')
  assert.equal(after.duration, 205)
  assert.equal(after.recentHistory[0].song.al?.picUrl, 'https://p2.music.126.net/ten-years.jpg')

  // Switching tracks before detail finishes ignores the stale metadata.
  const staleSong = { id: 103, name: '明年今日', album: { id: 12, name: 'The Line-Up' } }
  await player.getState().playSong(staleSong, [staleSong])
  assert.equal(detailCalls.length, 2)
  await player.getState().playSong(secondSong, [secondSong])
  detailCalls[1].resolve({
    songs: [{
      id: 103,
      name: '明年今日',
      al: { id: 12, name: 'The Line-Up', picUrl: 'https://p2.music.126.net/late.jpg' },
    }],
  })
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(player.getState().currentSong.id, 102)
  assert.equal(player.getState().currentSong.al?.picUrl, 'https://p2.music.126.net/fukua.jpg')
})
