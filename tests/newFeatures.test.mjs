import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

const storageMap = new Map()
globalThis.localStorage = {
  getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
  setItem: (k, v) => {
    storageMap.set(String(k), String(v))
  },
  removeItem: (k) => {
    storageMap.delete(String(k))
  },
  clear: () => storageMap.clear(),
}

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())

const { getSavedLyricOffset, saveSongLyricOffset } = await server.ssrLoadModule(
  '/src/core/lyricOffsetStore.ts',
)
const { formatPlaylistExport } = await server.ssrLoadModule(
  '/src/core/playlistTools.ts',
)
const { filterSmartPlaylist, loadSmartPlaylists, saveSmartPlaylists, validFilters } =
  await server.ssrLoadModule('/src/core/smartPlaylists.ts')
const { buildSongUrlParams, getMvSource } = await server.ssrLoadModule('/src/api/catalog.ts')
const {
  checkLoginQr,
  findTodayCheckinRecord,
  formatVipExpiry,
  getLoginQrKey,
  isSignedInToday,
  isVinylSignedInToday,
  loginWithCookie,
  markSignedInToday,
  markVinylSignedInToday,
  parseAccountBindings,
  parseMusicSignStatus,
  parseSignCalendar,
  parseSignLotteries,
  parseUserLevel,
  parseVinylCheckinDetail,
  parseVipInfo,
} = await server.ssrLoadModule('/src/api/user.ts')
const {
  getEffectiveConvUnread,
  loadInboxReadState,
  markAllInboxReadInState,
  markConversationReadInState,
  parsePrivateMessage,
} = await server.ssrLoadModule('/src/core/privateMsg.ts')
const { parseNeteaseSongId } = await server.ssrLoadModule('/src/core/cloudMatch.ts')
const {
  ALL_FX_ENGINES,
  CORE_FX_ENGINES,
  FX_ENGINE_LIST,
  FX_GROUPS,
  drawNextUnseenEngine,
  mapCoverPaletteToEngineUniforms,
  parseGroupRandomMode,
  resolveLegacyFxMode,
} = await server.ssrLoadModule('/src/core/lyricFxPresets.ts')
const {
  LAB_ENGINE_IDS,
  buildLabFragSource,
} = await server.ssrLoadModule('/src/core/shaderLab.ts')
const { resolveMvVolume, useMvStore } = await server.ssrLoadModule('/src/store/mvStore.ts')
const { parseLrcWithTranslation } = await server.ssrLoadModule('/src/core/lyricParser.ts')
const { useLyricFxStore } = await server.ssrLoadModule('/src/store/lyricFxStore.ts')
const {
  clearExternalPlaybackClock,
  clearExternalSpectrum,
  fillSpectrumBars,
  getBassEnergy,
  getLiveAudioPlaybackTime,
  getOutputEnergy,
  setExternalPlaybackClock,
  setExternalSpectrum,
  setPlaybackActive,
} = await server.ssrLoadModule('/src/core/audioReactive.ts')

beforeEach(() => {
  storageMap.clear()
})

test('MV 地址与真实清晰度一起返回，失败时不会误用已选清晰度', async (t) => {
  globalThis.window = { electronAPI: {} }
  t.after(() => { delete globalThis.window })
  window.electronAPI.neteasePost = () => ({ data: { url: 'video.mp4', r: 480 } })
  assert.deepEqual(await getMvSource(77, 1080), { url: 'video.mp4', br: 480 })
  window.electronAPI.neteasePost = () => ({ data: { url: 'other.mp4' } })
  assert.deepEqual(await getMvSource(77, 720), { url: 'other.mp4', br: 720 })
  window.electronAPI.neteasePost = () => ({ data: { url: '' } })
  assert.equal(await getMvSource(77, 1080), null)
})

test('lyricOffsetStore persists, clamps, ignores invalid IDs, and removes zeros', () => {
  assert.equal(getSavedLyricOffset(101), 0)
  assert.equal(getSavedLyricOffset(null), 0)

  saveSongLyricOffset(101, 1.54)
  assert.equal(getSavedLyricOffset(101), 1.5)

  saveSongLyricOffset(102, 99)
  assert.equal(getSavedLyricOffset(102), 10)

  saveSongLyricOffset(103, -25)
  assert.equal(getSavedLyricOffset(103), -10)

  saveSongLyricOffset(101, 0)
  assert.equal(getSavedLyricOffset(101), 0)
  const raw = JSON.parse(storageMap.get('netease_player_lyric_offsets') || '{}')
  assert.equal('101' in raw, false)
  assert.equal(raw['102'], 10)
  assert.equal(raw['103'], -10)

  saveSongLyricOffset(undefined, 2)
  assert.equal(Object.keys(JSON.parse(storageMap.get('netease_player_lyric_offsets'))).length, 2)
})

test('智能歌单会随时间、红心和最近播放变化，排序和截取不改原曲库', () => {
  const now = Date.now()
  const songs = [1, 2, 3].map(id => ({ id, name: String(id) }))
  const context = {
    now, likedIds: new Set([2, 3]), cloudIds: new Set(),
    playTimes: { 1: now - 7 * 86400000, 2: now - 1000 },
  }
  const [week, rediscover] = loadSmartPlaylists(1)
  const ids = list => filterSmartPlaylist(songs, list, context).map(song => song.id)
  assert.deepEqual(ids(week), [2, 1])
  assert.deepEqual(ids({ ...week, limit: '1' }), [2])
  assert.deepEqual(songs.map(song => song.id), [1, 2, 3])
  context.now++
  assert.deepEqual(ids(week), [2])
  assert.deepEqual(ids(rediscover), [3])
  context.likedIds.delete(3)
  assert.deepEqual(ids(rediscover), [])
  context.playTimes[3] = context.now
  assert.deepEqual(ids(week), [3, 2])
})

test('智能歌单匹配全部或任一规则，兼容两种歌曲格式，不把未知时长当短歌', () => {
  const songs = [
    { id: 1, name: 'Night', ar: [{ name: '阿明' }], al: { name: 'Demo' }, dt: 240000 },
    { id: 2, name: 'Day', artists: [{ name: 'Alice' }], album: { name: 'Demo' }, duration: 150000, mvid: 5 },
    { id: 3, name: 'Unknown' },
  ]
  const context = { likedIds: new Set([1]), cloudIds: new Set([2]), playTimes: {}, now: Date.now() }
  const ids = (rules, match = 'all') => filterSmartPlaylist(songs, {
    ...loadSmartPlaylists(1)[0], rules, match,
  }, context).map(song => song.id)
  const artist = { kind: 'artist', value: ' alice ' }
  const liked = { kind: 'liked', value: '' }
  assert.deepEqual(ids([artist, liked]), [])
  assert.deepEqual(ids([artist, liked], 'any'), [1, 2])
  assert.deepEqual(ids([{ kind: 'shorter', value: '3' }]), [2])
  assert.deepEqual(ids([artist, { kind: 'album', value: 'demo' }, { kind: 'cloud', value: '' },
    { kind: 'unliked', value: '' }, { kind: 'mv', value: '' }]), [2])
  assert.deepEqual(ids([{ kind: 'name', value: 'night' }, { kind: 'longer', value: '3.5' }]), [1])
})

test('智能歌单只保存规则，按账号隔离，删除全部后不再生成默认歌单', () => {
  const [week] = loadSmartPlaylists(1)
  const list = { ...week, name: '我的歌单' }
  assert.equal(saveSmartPlaylists(1, [list]), true)
  assert.deepEqual(loadSmartPlaylists(1), [list])
  assert.deepEqual(loadSmartPlaylists(2)[0], week)
  assert.equal(saveSmartPlaylists(1, []), true)
  assert.deepEqual(loadSmartPlaylists(1), [])
  assert.equal(validFilters({ ...list, limit: '-1' }), false)
  assert.equal(validFilters({ ...list, rules: [{ kind: 'recent', value: '0' }] }), false)
  assert.equal(validFilters({ ...list, rules: [{ kind: 'name', value: '  ' }] }), false)
  const [key] = storageMap.keys()
  storageMap.set(key, JSON.stringify([null, { ...list, rules: [null] }, list]))
  assert.deepEqual(loadSmartPlaylists(1), [list])
  storageMap.set(key, '{')
  assert.deepEqual(loadSmartPlaylists(1)[0], week)
})

test('formatPlaylistExport outputs valid txt, json, and m3u content', () => {
  const songs = [
    { id: 42, name: 'Test Track', ar: [{ id: 7, name: 'Tester' }], al: { id: 9, name: 'Demo' }, dt: 123400 },
  ]

  const txt = formatPlaylistExport('My List', songs, 'txt')
  assert.match(txt, /My List \(1 首\)/)
  assert.match(txt, /1\. Test Track - Tester — 《Demo》/)

  const jsonParsed = JSON.parse(formatPlaylistExport('My List', songs, 'json'))
  assert.equal(jsonParsed.name, 'My List')
  assert.equal(jsonParsed.count, 1)
  assert.equal(jsonParsed.tracks[0].id, 42)
  assert.equal(jsonParsed.tracks[0].durationSec, 123)
  assert.equal(jsonParsed.tracks[0].url, 'https://music.163.com/#/song?id=42')

  const m3u = formatPlaylistExport('My List', songs, 'm3u')
  assert.match(m3u, /^#EXTM3U\n#PLAYLIST:My List\n#EXTINF:123,Tester - Test Track\nhttps:\/\/music\.163\.com\/#\/song\?id=42$/)
})

test('buildSongUrlParams includes immerseType=c51 for sky and dolby effects for dolby', () => {
  assert.deepEqual(buildSongUrlParams(12345, 'sky'), {
    ids: '[12345]',
    level: 'sky',
    encodeType: 'flac',
    immerseType: 'c51',
  })
  assert.deepEqual(buildSongUrlParams(12345, 'jyeffect'), {
    ids: '[12345]',
    level: 'jyeffect',
    encodeType: 'flac',
  })
  assert.deepEqual(buildSongUrlParams(12345, 'dolby'), {
    ids: '[12345]',
    level: 'hires',
    effects: '["dolby"]',
    encodeType: 'mp4',
  })
})

test('parseNeteaseSongId parses numeric IDs and song URLs cleanly', () => {
  assert.equal(parseNeteaseSongId('186016'), 186016)
  assert.equal(parseNeteaseSongId('  186016  '), 186016)
  assert.equal(parseNeteaseSongId('https://music.163.com/#/song?id=186016'), 186016)
  assert.equal(
    parseNeteaseSongId('https://y.music.163.com/m/song?id=20012345&userid=99'),
    20012345,
  )
  assert.equal(parseNeteaseSongId(''), null)
  assert.equal(parseNeteaseSongId('0'), null)
  assert.equal(parseNeteaseSongId('not-an-id'), null)
})

test('useLyricFxStore defaults to off, migrates legacy preset IDs, and tracks unseen engines silently', () => {
  assert.equal(useLyricFxStore.getState().mode, 'off')

  assert.equal(resolveLegacyFxMode('cau_ocean'), 'caustics')
  assert.equal(resolveLegacyFxMode('x_kal_acid_1'), 'kaleidoscope')
  assert.equal(resolveLegacyFxMode('l_pol_int_cos_acid_1'), 'lab_pol_int_cos')
  assert.equal(resolveLegacyFxMode('unknown_garbage'), 'off')

  useLyricFxStore.getState().setMode('melt')
  assert.equal(useLyricFxStore.getState().mode, 'melt')
  assert.equal(storageMap.get('netease_player_lyric_fx'), 'melt')
  assert.equal(useLyricFxStore.getState().seenHistory.includes('melt'), true)

  useLyricFxStore.getState().setMode('random')
  assert.equal(storageMap.get('netease_player_lyric_fx'), 'random')
  useLyricFxStore.getState().setMode('cau_ocean')
  assert.equal(useLyricFxStore.getState().mode, 'caustics')

  const drawn1 = useLyricFxStore.getState().drawRandomMode('caustics')
  assert.notEqual(drawn1, 'caustics')
  assert.notEqual(drawn1, 'melt')
  const persistedSeen = JSON.parse(storageMap.get('netease_player_lyric_fx_seen') || '[]')
  assert.equal(persistedSeen.includes(drawn1), true)
  assert.equal(persistedSeen.includes('caustics'), true)
  assert.equal(persistedSeen.includes('melt'), true)

  useLyricFxStore.getState().setMode('random_10s')
  assert.equal(useLyricFxStore.getState().mode, 'random_10s')
  assert.equal(storageMap.get('netease_player_lyric_fx'), 'random_10s')

  useLyricFxStore.getState().setMode('off')
  assert.equal(storageMap.get('netease_player_lyric_fx'), 'off')
})

test('mapCoverPaletteToEngineUniforms adapts cover colors cleanly across all 600 unique-geometry engines', () => {
  assert.equal(CORE_FX_ENGINES.length, 31)
  assert.equal(LAB_ENGINE_IDS.length, 569)
  assert.equal(ALL_FX_ENGINES.length, 600)
  assert.equal(new Set(ALL_FX_ENGINES).size, 600)

  // Every lab engine must have a UNIQUE (warp, pattern) geometry pair — never color-only duplicates!
  const warpPatternPairs = new Set(LAB_ENGINE_IDS.map((id) => id.slice(4, 11)))
  assert.equal(warpPatternPairs.size, 569)

  const labSources = new Set(
    LAB_ENGINE_IDS.map((id) => buildLabFragSource(id, 'precision mediump float;', '')),
  )
  assert.equal(labSources.has(null), false)
  assert.equal(labSources.size, 569)

  const palette = [
    [220, 48, 86],
    [40, 140, 230],
    [240, 180, 70],
    [80, 210, 175],
  ]
  for (const engine of ALL_FX_ENGINES) {
    const out = mapCoverPaletteToEngineUniforms(engine, palette)
    for (const key of ['c0', 'c1', 'c2', 'c3']) {
      assert.equal(out[key].length, 3)
      for (const v of out[key]) {
        assert.equal(Number.isFinite(v), true)
        assert.equal(v >= -1 && v <= 1, true)
      }
    }
  }
  const kal = mapCoverPaletteToEngineUniforms('kaleidoscope', palette)
  assert.deepEqual(kal.c2, [0, 0, 0])
  assert.deepEqual(kal.c3, [1, 1, 1])

  // Monochrome cover still produces visible contrast spread for cosine engines.
  const mono = mapCoverPaletteToEngineUniforms('plasma', [[200, 40, 40], [198, 42, 42], [195, 38, 38], [200, 40, 40]])
  assert.equal(Math.max(...mono.c1.map((x) => Math.abs(x))) > 0.1, true)

  // Dark backdrop channels remain low luminance so white lyrics stay legible.
  const aur = mapCoverPaletteToEngineUniforms('aurora', palette)
  assert.equal(Math.max(...aur.c3) <= 0.15, true)
  const neb = mapCoverPaletteToEngineUniforms('nebula', palette)
  assert.equal(Math.max(...neb.c0) <= 0.12, true)
  const cau = mapCoverPaletteToEngineUniforms('caustics', palette)
  assert.equal(Math.max(...cau.c0) <= 0.23, true)
  assert.equal(Math.max(...cau.c3) <= 0.53, true)
})

test('drawNextUnseenEngine visits all 600 distinct engines without repeat and blocks the last 300 on rollover', () => {
  assert.equal(FX_GROUPS.length, 25)
  assert.equal(FX_ENGINE_LIST.length, 600)
  assert.equal(new Set(FX_ENGINE_LIST.map((e) => e.id)).size, 600)
  assert.equal(new Set(FX_ENGINE_LIST.map((e) => `${e.group}|${e.label}`)).size, 600)

  let history = []
  let lastId = null
  const firstCycle = []
  for (let i = 0; i < 600; i++) {
    const res = drawNextUnseenEngine(history, lastId)
    assert.equal(firstCycle.includes(res.nextId), false, `duplicate before full 600 cycle: ${res.nextId}`)
    assert.notEqual(res.nextId, lastId)
    firstCycle.push(res.nextId)
    lastId = res.nextId
    history = res.seenHistory
  }
  assert.equal(new Set(firstCycle).size, 600)

  // Rollover: the most recent 300 engines must NOT repeat in the next 300 draws.
  const recent300 = new Set(firstCycle.slice(-300))
  for (let i = 0; i < 300; i++) {
    const res = drawNextUnseenEngine(history, lastId)
    assert.equal(recent300.has(res.nextId), false, `repeated recent engine on rollover: ${res.nextId}`)
    assert.notEqual(res.nextId, lastId)
    lastId = res.nextId
    history = res.seenHistory
  }
})

test('group random modes stay inside selected group, preserve other groups history, and bump rollNonce', () => {
  const coreGroup = FX_GROUPS[0]
  const labGroup = FX_GROUPS[1]
  const coreIds = FX_ENGINE_LIST.filter((e) => e.group === coreGroup).map((e) => e.id)
  const labIds = FX_ENGINE_LIST.filter((e) => e.group === labGroup).map((e) => e.id)

  assert.deepEqual(parseGroupRandomMode(`group:${coreGroup}`), { group: coreGroup, intervalMs: null })
  assert.deepEqual(parseGroupRandomMode(`group_10s:${labGroup}`), { group: labGroup, intervalMs: 10_000 })
  assert.equal(parseGroupRandomMode('group:不存在分组'), null)
  assert.equal(resolveLegacyFxMode(`group:${coreGroup}`), `group:${coreGroup}`)
  assert.equal(resolveLegacyFxMode(`group_10s:${labGroup}`), `group_10s:${labGroup}`)
  assert.equal(resolveLegacyFxMode('group:不存在分组'), 'off')

  // Seed a seen engine from labGroup and verify coreGroup rollover preserves it.
  let history = [labIds[0]]
  let lastId = null
  const seenCore = []
  for (let i = 0; i < coreIds.length; i++) {
    const res = drawNextUnseenEngine(history, lastId, Math.random, coreGroup)
    assert.equal(coreIds.includes(res.nextId), true, `escaped group: ${res.nextId}`)
    assert.equal(seenCore.includes(res.nextId), false, `duplicate inside group: ${res.nextId}`)
    seenCore.push(res.nextId)
    lastId = res.nextId
    history = res.seenHistory
  }
  const coreRecent = new Set(seenCore.slice(-Math.floor(coreIds.length / 2)))
  const afterRollover = drawNextUnseenEngine(history, lastId, Math.random, coreGroup)
  assert.equal(coreIds.includes(afterRollover.nextId), true)
  assert.equal(coreRecent.has(afterRollover.nextId), false)
  assert.equal(afterRollover.seenHistory.includes(labIds[0]), true)

  const n0 = useLyricFxStore.getState().rollNonce
  useLyricFxStore.getState().setMode(`group:${labGroup}`)
  assert.equal(storageMap.get('netease_player_lyric_fx'), `group:${labGroup}`)
  const n1 = useLyricFxStore.getState().rollNonce
  assert.equal(n1, n0 + 1)
  useLyricFxStore.getState().setMode(`group:${labGroup}`)
  assert.equal(useLyricFxStore.getState().rollNonce, n1 + 1)

  const drawnInGroup = useLyricFxStore.getState().drawRandomMode(null, labGroup)
  assert.equal(labIds.includes(drawnInGroup), true)
  useLyricFxStore.getState().setMode('off')
})

test('mvStore preserves volume and muted across mini-window session changes', () => {
  assert.deepEqual(resolveMvVolume(0.35), { volume: 0.35, muted: false })
  useMvStore.getState().setMvVolume(0.22, true)
  useMvStore.getState().setMvSession({
    mvId: 1001,
    videoUrl: 'https://example.com/a.mp4',
    title: 'A',
    artistName: 'B',
  })
  assert.deepEqual(resolveMvVolume(0.9), { volume: 0.22, muted: true })
  useMvStore.getState().clearMvSession()
  assert.deepEqual(resolveMvVolume(0.9), { volume: 0.22, muted: true })
  useMvStore.getState().setMvVolume(1.5, false)
  assert.deepEqual(resolveMvVolume(0.5), { volume: 1, muted: false })
  useMvStore.getState().setMvVolume(-0.5, false)
  assert.deepEqual(resolveMvVolume(0.5), { volume: 0, muted: false })
})

test('parseLrcWithTranslation normalizes non-breaking spaces so long English lines wrap', () => {
  const lrc = '[00:10.687]Sometimes\u00a0you\u00a0just\u00a0need\u202fto\u00a0kill\u00a0someone'
  const tlrc = '[00:10.687]有时候\u00a0你需要'
  const parsed = parseLrcWithTranslation(lrc, tlrc)
  assert.equal(parsed[0].text, 'Sometimes you just need to kill someone')
  assert.equal(parsed[0].translation, '有时候 你需要')

  const yrc = '[1000,2000](1000,500,0)Poison,\u00a0(1500,500,0)gunshot'
  const parsedYrc = parseLrcWithTranslation('', '', '', yrc)
  assert.equal(parsedYrc[0].text, 'Poison, gunshot')
  assert.equal(parsedYrc[0].words[0].text, 'Poison, ')
})

test('audio preferences default to DSP and send only changed WASAPI parameters', async (t) => {
  const calls = []
  globalThis.window = { electronAPI: {
    hifiSetLoudnessNormalize: (v) => calls.push(['loudness', v]),
    hifiSetBitPerfect: (v) => calls.push(['direct', v]),
  } }
  t.after(() => { delete globalThis.window })
  const { useAudioPrefsStore } = await server.ssrLoadModule('/src/store/audioPrefsStore.ts?defaults')
  const prefs = useAudioPrefsStore.getState()
  assert.equal(prefs.bitPerfect, false)
  prefs.setLoudnessNormalize(true)
  prefs.setOutputEngine('wasapi-exclusive')
  prefs.setWasapiDevice('dac', 'DAC')
  prefs.setFadeOnPause(false)
  assert.deepEqual(calls, [])
  prefs.setLoudnessNormalize(false)
  prefs.setBitPerfect(true)
  prefs.setBitPerfect(true)
  assert.deepEqual(calls, [['loudness', false], ['direct', true]])
  const reloaded = await server.ssrLoadModule('/src/store/audioPrefsStore.ts?explicit')
  assert.equal(reloaded.useAudioPrefsStore.getState().bitPerfect, true)
})

test('audioPrefsStore reports actual WASAPI output and clears stale device or mode status', async () => {
  storageMap.set(
    'netease_player_audio_prefs',
    JSON.stringify({
      outputEngine: 'invalid-mode',
      wasapiDeviceId: 'dev-1',
      wasapiDeviceLabel: 'DAC',
    }),
  )
  const mod = await server.ssrLoadModule('/src/store/audioPrefsStore.ts?t=reload')
  const store = mod.useAudioPrefsStore
  assert.equal(store.getState().outputEngine, 'webview')
  assert.equal(store.getState().wasapiDeviceId, 'dev-1')
  assert.equal(store.getState().bitPerfect, false)

  store.getState().setOutputEngine('wasapi-exclusive')
  store.getState().setBitPerfect(true)
  store.getState().setHifiStatus({
    active: true,
    mode: 'exclusive',
    trackId: 't1',
    deviceName: 'DAC',
    sourceSampleRate: 96000,
    sourceBitDepth: 24,
    outputSampleRate: 96000,
    outputBitDepth: 24,
    outputContainerBits: 32,
    outputFormat: 'int24',
    bitPerfect: true,
    isPlaying: true,
    positionSec: 1,
    durationSec: 200,
    volume: 1,
  })
  assert.equal(store.getState().hifiStatus?.bitPerfect, true)
  const saved = JSON.parse(storageMap.get('netease_player_audio_prefs') || '{}')
  assert.equal(saved.outputEngine, 'wasapi-exclusive')
  assert.equal(saved.bitPerfect, true)

  const status = store.getState().hifiStatus
  assert.match(mod.selectHifiOutput(store.getState()).summary, /WASAPI 独占.*Bit-Perfect/)
  store.getState().setHifiStatus({
    ...status, mode: 'shared', bitPerfect: false, outputSampleRate: 48000,
    outputBitDepth: 32, outputFormat: '32f', warning: '已回退到共享模式',
  })
  const output = mod.selectHifiOutput(store.getState())
  assert.equal(output.mode, 'WASAPI 共享')
  assert.match(output.summary, /Windows 混音 48 kHz \/ 32 bit 浮点/)
  assert.doesNotMatch(output.summary, /Bit-Perfect/)
  assert.equal(output.warning, '已回退到共享模式')
  store.getState().setWasapiDevice('other')
  assert.equal(store.getState().hifiStatus, null)
  store.getState().setHifiStatus(status)
  store.getState().setOutputEngine('webview')
  store.getState().setHifiStatus(status)
  assert.equal(store.getState().hifiStatus, null)
})

test('audioReactive uses external spectrum and clock overrides and restores fallback cleanly', () => {
  const bars = new Float32Array(64)
  setExternalSpectrum(Array.from({ length: 64 }, (_, i) => (i === 0 ? 0.9 : 0.2)), 0.72, 0.55)
  assert.equal(getBassEnergy(), 0.72)
  assert.equal(getOutputEnergy(), 0.55)
  fillSpectrumBars(bars)
  assert.equal(Math.abs(bars[0] - 0.9) < 1e-5, true)
  assert.equal(Math.abs(bars[1] - 0.2) < 1e-5, true)

  clearExternalSpectrum()
  fillSpectrumBars(bars)
  assert.equal(bars[0], 0)

  setPlaybackActive(true)
  setExternalPlaybackClock(12.5, true)
  const advanced = getLiveAudioPlaybackTime(0, performance.now() + 250)
  assert.equal(advanced > 12.7 && advanced < 13.0, true)

  setExternalPlaybackClock(12.5, false)
  assert.equal(getLiveAudioPlaybackTime(0, performance.now() + 500), 12.5)

  clearExternalPlaybackClock()
  setPlaybackActive(false)
  assert.equal(getLiveAudioPlaybackTime(4.2), 4.2)
})

test('lyricScript converts Simplified to Traditional phrase-accurately and persists preference', async () => {
  const prefsMod = await server.ssrLoadModule('/src/store/player/persistence.ts')
  assert.equal(prefsMod.loadPreferences().traditionalLyrics, false)
  prefsMod.savePreference('traditionalLyrics', true)
  assert.equal(prefsMod.loadPreferences().traditionalLyrics, true)

  const script = await server.ssrLoadModule('/src/core/lyricScript.ts')
  const conv = await script.loadTraditionalConverter()
  assert.equal(typeof conv, 'function')
  assert.equal(script.convertLyricText('头发里为爱发声', false, conv), '头发里为爱发声')
  assert.equal(script.convertLyricText('头发里为爱发声', true, conv), '頭髮裡為愛發聲')
  assert.deepEqual(
    script.convertLyricWords(
      [{ text: '头' }, { text: '发' }, { text: '里' }],
      '头发里',
      true,
      conv,
    ),
    ['頭', '髮', '裡'],
  )
})

test('themes module keeps original light/dark/system plus christmas and persists cleanly', async () => {
  const themes = await server.ssrLoadModule('/src/core/themes.ts')
  assert.deepEqual(themes.THEME_PRESETS.map((t) => t.id), ['system', 'light', 'dark', 'christmas'])

  for (const id of ['system', 'light', 'dark', 'christmas']) {
    assert.equal(themes.normalizeThemeMode(id), id)
  }
  for (const removed of ['oled', 'midnight', 'nord', 'forest', 'paper', 'lavender', 'unknown', null]) {
    assert.equal(themes.normalizeThemeMode(removed), 'system')
  }

  assert.equal(themes.resolveThemeAttr('system', true), 'light')
  assert.equal(themes.resolveThemeAttr('system', false), 'dark')
  assert.equal(themes.resolveThemeAttr('christmas', true), 'christmas')
  assert.equal(themes.resolveThemePolarity('christmas', true), 'dark')
  assert.equal(themes.getThemeLabel('christmas'), '圣诞夜')

  const prefsMod = await server.ssrLoadModule('/src/store/player/persistence.ts')
  prefsMod.savePreference('themeMode', 'christmas')
  assert.equal(prefsMod.loadPreferences().themeMode, 'christmas')
  prefsMod.savePreference('themeMode', 'nord')
  assert.equal(prefsMod.loadPreferences().themeMode, 'system')
})

test('libraryData aggregates songs, albums, artists, genres, and sorts cleanly', async () => {
  const lib = await server.ssrLoadModule('/src/core/libraryData.ts')
  const s1 = { id: 1, name: 'B Track', ar: [{ id: 10, name: 'Zed' }], al: { id: 100, name: 'Beta', picUrl: 'p1' } }
  const s2 = { id: 2, name: 'A Track', ar: [{ id: 20, name: 'Amy' }], al: { id: 200, name: 'Alpha', picUrl: 'p2' } }
  const s1Dup = { id: 1, name: 'B Track', ar: [{ id: 10, name: 'Zed' }], al: { id: 100, name: 'Beta' } }

  const songs = lib.aggregateLibrarySongs([s1], [s1Dup, s2], [])
  assert.deepEqual(songs.map((s) => s.id), [1, 2])

  const albums = lib.aggregateLibraryAlbums([{ id: 300, name: 'Sub Album', artist: { id: 30, name: 'Sub' }, size: 5 }], songs)
  assert.equal(albums.length, 3)
  assert.equal(albums[0].isSubscribed, true)

  const artists = lib.aggregateLibraryArtists([{ id: 30, name: 'Sub' }], songs, albums)
  assert.equal(artists.length, 3)
  assert.equal(artists[0].songs.length, 1)

  const genres = lib.aggregateLibraryGenres(
    [
      { id: 9, name: 'Rock List', tags: ['摇滚'] },
      { id: 8, name: 'Plain List', tags: [] },
    ],
    [s1],
    [s2],
  )
  assert.equal(genres[0].name, '我喜欢的音乐')
  assert.equal(genres.some((g) => g.name === '摇滚' && g.playlists.length === 1), true)
  assert.equal(genres[genres.length - 1].name, '未分类歌单')

  assert.deepEqual(lib.sortLibrarySongs(songs, 'name').map((s) => s.id), [2, 1])
  assert.deepEqual(lib.sortLibrarySongs(songs, 'artist').map((s) => s.id), [2, 1])
  assert.deepEqual(lib.sortLibrarySongs(songs, 'album').map((s) => s.id), [2, 1])
})

test('persistence saves playback position per songId and restores top nav tab safely', async () => {
  const persistence = await server.ssrLoadModule('/src/store/player/persistence.ts')

  assert.equal(persistence.loadLastPosition(1001), 0)
  persistence.saveLastPosition(1001, 53.46)
  assert.equal(persistence.loadLastPosition(1001), 53.5)
  assert.equal(persistence.loadLastPosition(2002), 0)

  persistence.saveLastPosition(-1, 20)
  assert.equal(persistence.loadLastPosition(1001), 53.5)
  persistence.saveLastPosition(1001, -5)
  assert.equal(persistence.loadLastPosition(1001), 53.5)

  persistence.clearLastPosition()
  assert.equal(persistence.loadLastPosition(1001), 0)

  persistence.saveLastSession({ id: 1001, name: 'Track' }, [{ id: 1001, name: 'Track' }])
  persistence.saveLastPosition(1001, 42.2)
  persistence.clearLastSession()
  assert.equal(persistence.loadLastSession(), null)
  assert.equal(persistence.loadLastPosition(1001), 0)

  assert.equal(persistence.loadLastNavTab(), 'new')
  for (const tab of ['library', 'new', 'featured', 'discoverPodcasts', 'fm', 'following']) {
    assert.equal(persistence.isNavTab(tab), true)
    persistence.saveLastNavTab(tab)
    assert.equal(persistence.loadLastNavTab(), tab)
  }
  assert.equal(persistence.isNavTab('settings'), false)
  persistence.saveLastNavTab('settings')
  assert.equal(persistence.loadLastNavTab(), 'following')
  storageMap.set('netease_player_last_nav_tab', 'invalid_tab')
  assert.equal(persistence.loadLastNavTab(), 'new')

  persistence.saveLastSession({ id: 2001, name: 'Keep Me' }, [{ id: 2001, name: 'Keep Me' }])
  persistence.saveLastPosition(2001, 18.5)
  const origSetItem = globalThis.localStorage.setItem
  try {
    globalThis.localStorage.setItem = () => { throw new Error('quota') }
    persistence.saveLastSession({ id: 3001, name: 'Too Big' }, [{ id: 3001, name: 'Too Big' }])
  } finally {
    globalThis.localStorage.setItem = origSetItem
  }
  assert.equal(persistence.loadLastSession()?.song.id, 2001)
  assert.equal(persistence.loadLastPosition(2001), 18.5)
})

test('loginWithCookie validates input, checks bridge availability, and verifies profile', async (t) => {
  await assert.rejects(() => loginWithCookie('   '), /请输入有效的 MUSIC_U 或导出的 Cookie/)

  globalThis.window = { electronAPI: {} }
  t.after(() => { delete globalThis.window })
  await assert.rejects(() => loginWithCookie('MUSIC_U=ABCDEFGHIJKLMNOPQRST'), /不支持 Cookie 登录/)

  let captured = null
  globalThis.window.electronAPI.importCookie = async (cookie, body) => {
    captured = { cookie, body }
    return { code: 200, profile: { userId: 42, nickname: 'Tester' } }
  }
  const profile = await loginWithCookie('  MUSIC_U=ABCDEFGHIJKLMNOPQRST; __csrf=tok_123  ')
  assert.deepEqual(profile, { userId: 42, nickname: 'Tester' })
  assert.equal(captured.cookie, 'MUSIC_U=ABCDEFGHIJKLMNOPQRST; __csrf=tok_123')
  assert.match(captured.body, /params=/)
  assert.match(captured.body, /encSecKey=/)

  globalThis.window.electronAPI.importCookie = async () => ({ code: 200, profile: null })
  await assert.rejects(() => loginWithCookie('MUSIC_U=ABCDEFGHIJKLMNOPQRST'), /Cookie 无效或已过期/)
})

test('desktop QR login uses web protocol type 3 with PC weapi profile', async (t) => {
  const calls = []
  globalThis.window = {
    electronAPI: {
      neteasePost: async (path, body, customCookies) => {
        calls.push({ path, body, customCookies })
        return path.includes('unikey') ? { code: 200, unikey: 'qr-key-1' } : { code: 801 }
      },
    },
  }
  t.after(() => { delete globalThis.window })

  assert.equal(await getLoginQrKey(), 'qr-key-1')
  assert.deepEqual(await checkLoginQr('qr-key-1'), { code: 801 })
  assert.equal(calls.length, 2)
  assert.equal(calls[0].path, '/weapi/login/qrcode/unikey')
  assert.deepEqual(calls[0].customCookies, { os: 'pc', appver: '2.10.11.201538' })
  assert.equal(calls[1].path, '/weapi/login/qrcode/client/login')
  assert.deepEqual(calls[1].customCookies, { os: 'pc', appver: '2.10.11.201538' })
})

test('VIP parser, binding parser, and daily signin state helpers work accurately', () => {
  const now = new Date(2026, 11, 22, 12, 0, 0).getTime()
  const future = new Date(2027, 0, 12, 12, 0, 0).getTime()
  const past = new Date(2025, 0, 1, 12, 0, 0).getTime()

  assert.equal(formatVipExpiry(future), '2027.01.12到期')
  assert.equal(formatVipExpiry(0), '')

  assert.deepEqual(
    parseVipInfo({ data: { redVipLevel: 6, associator: { expireTime: future } } }, now),
    { isVip: true, label: '黑胶VIP', expireTime: future, redVipLevel: 6 },
  )
  assert.deepEqual(
    parseVipInfo({ data: { associator: { expireTime: past }, musicPackage: { expireTime: future } } }, now),
    { isVip: true, label: '音乐包', expireTime: future, redVipLevel: undefined },
  )
  assert.deepEqual(
    parseVipInfo({ data: { associator: { expireTime: past } } }, now),
    { isVip: false, label: '普通用户', redVipLevel: undefined },
  )

  assert.deepEqual(
    parseAccountBindings({
      bindings: [
        { id: 1, type: 1, expired: false },
        { id: 2, type: 10, expired: true },
        { id: 3, type: 10, expired: false },
        { id: 4, type: 999, expired: false },
      ],
    }),
    [
      { id: 1, type: 1, label: '手机', expired: false },
      { id: 2, type: 10, label: '微信', expired: true },
    ],
  )

  assert.equal(isSignedInToday(101), false)
  markSignedInToday(101)
  assert.equal(isSignedInToday(101), true)
  assert.equal(isSignedInToday(202), false)

  assert.equal(isVinylSignedInToday(101), false)
  markVinylSignedInToday(101)
  assert.equal(isVinylSignedInToday(101), true)
  assert.equal(isVinylSignedInToday(202), false)

  assert.deepEqual(
    parseUserLevel({
      code: 200,
      full: false,
      data: {
        level: 9,
        progress: 0.42,
        nowPlayCount: 12000,
        nextPlayCount: 20000,
        nowLoginCount: 300,
        nextLoginCount: 350,
        info: '60G音乐云盘$黑名单上限120',
      },
    }),
    {
      level: 9,
      progress: 0.42,
      nowPlayCount: 12000,
      nextPlayCount: 20000,
      nowLoginCount: 300,
      nextLoginCount: 350,
      info: '60G音乐云盘$黑名单上限120',
      full: false,
    },
  )
  assert.equal(parseUserLevel({ code: 301 }), null)

  const dec22 = new Date(2026, 11, 22, 12, 0, 0).getTime()
  const cal = parseSignCalendar(
    {
      code: 200,
      data: { signStr: '0000000000000000000111000000000', curTimeStamp: dec22 },
    },
    dec22,
  )
  assert.deepEqual(cal, {
    loaded: true,
    signedToday: true,
    longestStreak: 3,
    currentStreak: 3,
  })
  const calUnsigned = parseSignCalendar(
    {
      code: 200,
      data: { signStr: '0000000000000000000110000000000', curTimeStamp: dec22 },
    },
    dec22,
  )
  assert.deepEqual(calUnsigned, {
    loaded: true,
    signedToday: false,
    longestStreak: 2,
    currentStreak: 2,
  })

  assert.deepEqual(
    parseSignLotteries(
      {
        code: 200,
        data: {
          lotteryConfig: [
            { signDay: 7, baseLotteryId: 2, baseLotteryStatus: 0 },
            { signDay: 3, baseLotteryId: 1, baseLotteryStatus: 1 },
          ],
        },
      },
      3,
    ),
    [
      { day: 3, lotteryId: 1, claimed: true, reached: true },
      { day: 7, lotteryId: 2, claimed: false, reached: false },
    ],
  )

  assert.deepEqual(
    parseMusicSignStatus({
      code: 200,
      data: {
        text: '黑胶乐签',
        subText: '再打卡6天有惊喜',
        btnText: '查看乐签',
        signInfoList: [
          { dayText: '19日', sign: false, today: false },
          { dayText: '今天', sign: true, today: true },
        ],
      },
    }),
    {
      loaded: true,
      signedToday: true,
      text: '再打卡6天有惊喜',
      days: [
        { label: '19日', signed: false, isToday: false },
        { label: '今天', signed: true, isToday: true },
      ],
    },
  )

  const vinylDetail = parseVinylCheckinDetail({
    code: 200,
    data: {
      time: dec22,
      wishWords: '音乐为媒，期待与你一日一会',
      wishUserNickname: null,
      monthCheckInTotalDay: 1,
      monthCheckInPrizList: [
        { prizeId: 9, day: 7, prizeShowName: '成长值', showSubTitle: '30', unitNum: 30, userPrizeRecordId: 0 },
      ],
      jumpUrl: 'https://music.163.com/member',
      songInfo: {
        songId: 4242,
        songName: 'CHALICE OF MIND',
        artistName: 'Artist A / Artist B',
        album: 'Demo Album',
        cover: 'https://p1.music.126.net/demo.jpg',
        artistIds: [1, 2],
      },
    },
  })
  assert.equal(vinylDetail?.monthCheckInTotalDay, 1)
  assert.equal(vinylDetail?.wishWords, '音乐为媒，期待与你一日一会')
  assert.equal(vinylDetail?.song?.id, 4242)
  assert.deepEqual(vinylDetail?.song?.ar, [
    { id: 1, name: 'Artist A' },
    { id: 2, name: 'Artist B' },
  ])
  assert.equal(vinylDetail?.prizes[0]?.day, 7)
  assert.equal(vinylDetail?.prizes[0]?.unitNum, 30)
  assert.equal(vinylDetail?.jumpUrl, 'https://music.163.com/member')

  assert.deepEqual(
    findTodayCheckinRecord(
      {
        code: 200,
        data: [
          { recordId: 1001, dayTime: dec22 - 86400000, songCover: 'https://p1.music.126.net/old.jpg' },
          { recordId: 1002, dayTime: dec22, songCover: 'https://p1.music.126.net/today.jpg' },
        ],
      },
      new Date(dec22),
    ),
    { recordId: 1002, dayTime: dec22, songCover: 'https://p1.music.126.net/today.jpg' },
  )
})

test('private message parser handles rich cards and unsupported placeholders cleanly', () => {
  assert.deepEqual(parsePrivateMessage('hello world'), {
    kind: 'text',
    text: 'hello world',
    previewText: 'hello world',
  })

  const unsupported = parsePrivateMessage(
    JSON.stringify({ msg: '当前版本无法显示该信息，请在应用市场下载最新版app', type: 22 }),
  )
  assert.equal(unsupported.kind, 'unsupported')
  assert.equal(unsupported.previewText, '[暂不支持的消息]')

  const cardWithPlaceholder = parsePrivateMessage(
    JSON.stringify({
      msg: '当前版本无法显示该信息，请在应用市场下载最新版app',
      generalMsg: {
        title: '一起听邀请',
        subTitle: '快来加入房间',
        webUrl: 'https://music.163.com/test',
      },
    }),
  )
  assert.equal(cardWithPlaceholder.kind, 'card')
  assert.equal(cardWithPlaceholder.title, '一起听邀请')
  assert.equal(cardWithPlaceholder.subtitle, '快来加入房间')
  assert.equal(cardWithPlaceholder.text, '')
  assert.equal(cardWithPlaceholder.webUrl, 'https://music.163.com/test')

  const songMsg = parsePrivateMessage(
    JSON.stringify({
      msg: '听这首',
      song: { id: 123, name: 'Test Song', ar: [{ id: 1, name: 'Artist' }] },
    }),
  )
  assert.equal(songMsg.kind, 'song')
  assert.equal(songMsg.title, 'Test Song')
  assert.equal(songMsg.text, '听这首')

  const imgMsg = parsePrivateMessage(
    JSON.stringify({
      msg: '当前版本无法显示该信息，请在应用市场下载最新版app',
      picInfo: { origUrl: 'https://p1.music.126.net/a.jpg' },
    }),
  )
  assert.equal(imgMsg.kind, 'image')
  assert.equal(imgMsg.imageUrl, 'https://p1.music.126.net/a.jpg')
})

test('inbox read state watermarks clear unread counts persistently until newer messages arrive', () => {
  const conv1 = {
    fromUser: { userId: 20, nickname: 'PeerA', avatarUrl: '' },
    toUser: { userId: 10, nickname: 'Me', avatarUrl: '' },
    lastMsg: 'hi',
    lastMsgTime: 1000,
    newMsgCount: 5,
  }
  const conv2 = {
    fromUser: { userId: 30, nickname: 'PeerB', avatarUrl: '' },
    toUser: { userId: 10, nickname: 'Me', avatarUrl: '' },
    lastMsg: 'hey',
    lastMsgTime: 2000,
    newMsgCount: 12,
  }

  let state = loadInboxReadState(10)
  assert.equal(getEffectiveConvUnread(conv1, 10, state), 5)

  state = markConversationReadInState(10, state, 20, 1000)
  assert.equal(getEffectiveConvUnread(conv1, 10, state), 0)
  assert.equal(getEffectiveConvUnread({ ...conv1, lastMsgTime: 1500, newMsgCount: 1 }, 10, state), 1)
  assert.equal(getEffectiveConvUnread(conv2, 10, state), 12)

  state = markAllInboxReadInState(10, state, [conv1, conv2], 3000, 4000)
  const reloaded = loadInboxReadState(10)
  assert.equal(getEffectiveConvUnread(conv1, 10, reloaded), 0)
  assert.equal(getEffectiveConvUnread(conv2, 10, reloaded), 0)
  assert.equal(reloaded.commentsLastRead, 3000)
  assert.equal(reloaded.atLastRead, 4000)
})

test('lyricUncensor detects masked lines and restores them cleanly with offset alignment', async () => {
  const {
    isMaskedLyricLine,
    hasMaskedLyrics,
    getMaskedTranslationIndices,
    applyRestoredTranslations,
    mergeUncensoredLyrics,
  } = await server.ssrLoadModule('/src/core/lyricUncensor.ts')

  assert.equal(isMaskedLyricLine('I do not give a f***'), true)
  assert.equal(isMaskedLyricLine('f*ck that noise'), true)
  assert.equal(isMaskedLyricLine('别**说话'), true)
  assert.equal(isMaskedLyricLine('你＊＊＊真好'), true)
  assert.equal(isMaskedLyricLine('***'), false)
  assert.equal(isMaskedLyricLine('* * *'), false)
  assert.equal(isMaskedLyricLine('Normal lyric line'), false)
  assert.equal(isMaskedLyricLine('Footnote*'), false)

  const original = [
    { time: 10, text: 'We stay up all night' },
    { time: 14, text: 'Running through the city lights' },
    {
      time: 18,
      text: 'I do not give a f***',
      translation: '我才不**在乎',
      romaji: 'test',
      words: [{ start: 18, duration: 1, text: 'f***' }],
    },
    { time: 22, text: '别**说话', translation: '别瞎说' },
  ]
  assert.equal(hasMaskedLyrics(original), true)
  assert.deepEqual(getMaskedTranslationIndices(original), [2])

  const external = [
    { time: 11.2, text: 'We stay up all night' },
    { time: 15.2, text: 'Running through the city lights' },
    { time: 19.2, text: 'I do not give a fuck' },
    { time: 23.2, text: '别他妈说话' },
    { time: 40, text: 'Unrelated line' },
  ]

  const merged = mergeUncensoredLyrics(original, external)
  assert.equal(merged.restoredCount, 2)
  assert.equal(merged.lyrics[0].text, 'We stay up all night')
  assert.equal(merged.lyrics[2].text, 'I do not give a fuck')
  assert.equal(merged.lyrics[2].translation, '我才不**在乎')
  assert.equal(merged.lyrics[2].romaji, 'test')
  assert.deepEqual(merged.lyrics[2].words, [{ start: 18, duration: 1, text: 'fuck' }])
  assert.equal(merged.lyrics[3].text, '别他妈说话')
  assert.equal(merged.lyrics[3].translation, '别瞎说')
  // Translation is still masked until applyRestoredTranslations runs.
  assert.equal(hasMaskedLyrics(merged.lyrics), true)

  const stillMasked = applyRestoredTranslations(merged.lyrics, [2], ['我才不**在乎'])
  assert.equal(stillMasked.restoredCount, 0)

  const transRestored = applyRestoredTranslations(merged.lyrics, [2], ['我才不在乎'])
  assert.equal(transRestored.restoredCount, 1)
  assert.equal(transRestored.lyrics[2].translation, '我才不在乎')
  assert.equal(hasMaskedLyrics(transRestored.lyrics), false)

  const badExt = [{ time: 18, text: 'Completely different song lyric here' }]
  const untouched = mergeUncensoredLyrics(original, badExt)
  assert.equal(untouched.restoredCount, 0)
  assert.equal(untouched.lyrics[2].text, 'I do not give a f***')
})

test('formatSearchErrorMessage explains Netease -462/50000005 risk-control blocks and error codes clearly', async () => {
  const {
    DESKTOP_DOWNLOAD_URL,
    formatSearchErrorMessage,
    isSearchRiskControlCode,
  } = await server.ssrLoadModule('/src/api/catalog.ts')

  assert.equal(DESKTOP_DOWNLOAD_URL, 'https://github.com/Bocchlchan/netease-player/releases/latest')
  assert.equal(isSearchRiskControlCode(-462), true)
  assert.equal(isSearchRiskControlCode(50000005), true)
  assert.equal(isSearchRiskControlCode(200), false)
  assert.equal(isSearchRiskControlCode(405), false)
  assert.equal(isSearchRiskControlCode(undefined), false)

  assert.equal(formatSearchErrorMessage(200, undefined, true), undefined)
  const webMsg = formatSearchErrorMessage(-462, undefined, true)
  assert.match(webMsg, /网页版服务器出口/)
  assert.match(webMsg, /-462/)
  assert.match(webMsg, /下载桌面端/)

  const webLimitMsg = formatSearchErrorMessage(50000005, undefined, true)
  assert.match(webLimitMsg, /50000005/)
  assert.match(webLimitMsg, /下载桌面端/)

  const desktopMsg = formatSearchErrorMessage(-462, undefined, false)
  assert.match(desktopMsg, /-462/)
  assert.doesNotMatch(desktopMsg, /下载桌面端/)

  const desktopLimitMsg = formatSearchErrorMessage(50000005, undefined, false)
  assert.match(desktopLimitMsg, /50000005/)
  assert.doesNotMatch(desktopLimitMsg, /下载桌面端/)

  assert.equal(formatSearchErrorMessage(400, '参数错误', true), '参数错误（错误码 400）')
  assert.match(formatSearchErrorMessage(405, '', true), /405/)
})

test('buildEventPicCandidates prefers originUrl thumbnail before squareUrl and deduplicates fallbacks', async () => {
  const { buildEventPicCandidates } = await server.ssrLoadModule('/src/components/DynamicEventCard.tsx')
  const list = buildEventPicCandidates(
    {
      originUrl: 'http://p1.music.126.net/origin/1.jpg',
      pcSquareUrl: 'http://p1.music.126.net/pcsq/2.jpg',
      squareUrl: 'http://p1.music.126.net/sq/3.jpg',
      rectangleUrl: 'http://p1.music.126.net/rect/4.jpg',
    },
    '480y480',
  )
  assert.equal(list[0], 'https://p1.music.126.net/origin/1.jpg?imageView=1&thumbnail=480y480&quality=75&type=webp')
  assert.equal(list[1], 'https://p1.music.126.net/pcsq/2.jpg?imageView=1&thumbnail=480y480&quality=75&type=webp')
  assert.equal(list[2], 'https://p1.music.126.net/sq/3.jpg?imageView=1&thumbnail=480y480&quality=75&type=webp')
  assert.equal(list[3], 'https://p1.music.126.net/rect/4.jpg?imageView=1&thumbnail=480y480&quality=75&type=webp')
  assert.equal(list[4], 'https://p1.music.126.net/origin/1.jpg')
  assert.equal(list.length, 8)
})
