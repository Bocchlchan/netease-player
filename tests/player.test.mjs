import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

// Use the project's TS loader and an in-memory desktop bridge. No account or network required.
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())

const storage = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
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

test('手动选歌和 AutoMix 交接使用一致的音质、歌词与历史记录', async () => {
  const { playSong, prepareSongPayload, commitAutoMixTrack } = player.getState()
  await playSong(songs[1], songs, { initialTime: 12, autoPlay: false })
  const first = player.getState()
  assert.equal(first.pendingSeekTime, 12)
  assert.equal(first.isPlaying, false)
  assert.equal(first.lyrics[0].text, '测试歌词')
  assert.deepEqual(first.availableQualities, ['lossless', 'exhigh'])
  const next = await prepareSongPayload(songs[2])
  assert.ok(next)
  player.setState({ bingTranslated: true })
  commitAutoMixTrack(next, 3.5)
  const state = player.getState()
  assert.equal(state.currentTime, 3.5)
  assert.equal(state.currentIndex, 2)
  assert.equal(state.bingTranslated, false)
  assert.equal(state.isPlaying, true)
  assert.deepEqual(state.audioInfo, first.audioInfo)
  assert.deepEqual(state.lyrics, first.lyrics)
  assert.deepEqual(state.recentHistory.map((item) => item.song.id), [3, 2])
  assert.equal(JSON.parse(storage.get('netease_player_last_session')).song.id, 3)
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
    return { songs: [{ id: 6, name: 'Six' }, { id: 5, name: 'Five' }] }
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
