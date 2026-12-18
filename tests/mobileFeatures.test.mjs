import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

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
  },
})

const { wrapPosterText, dataUrlToPngBlob } = await server.ssrLoadModule('/src/core/lyricPoster.ts')
const { getPersonalFm, getSongChorus } = await server.ssrLoadModule('/src/api/catalog.ts')
const { getHistoryRecommendDates, getHistoryRecommendSongs } = await server.ssrLoadModule('/src/api/library.ts')
const { parseListeningReportBundle, secondsOrMsToMinutes } = await server.ssrLoadModule('/src/api/listeningReport.ts')
const { usePlayerStore } = await server.ssrLoadModule('/src/store/playerStore.ts')

beforeEach(() => {
  storage.clear()
  globalThis.window = { setTimeout, clearTimeout }
  usePlayerStore.setState({
    ...usePlayerStore.getInitialState(),
    adaptiveThemeEnabled: false,
  }, true)
})

test('wrapPosterText wraps mixed CJK and English lines cleanly and dataUrlToPngBlob decodes PNG bytes', () => {
  const lines = wrapPosterText('微风轻轻吹过\nHello World Song', 100, (s) => s.length * 16)
  assert.deepEqual(lines, ['微风轻轻吹过', 'Hello', 'World', 'Song'])

  const blob = dataUrlToPngBlob('data:image/png;base64,AQIDBA==')
  assert.equal(blob.type, 'image/png')
  assert.equal(blob.size, 4)
})

test('history recommend APIs deduplicate dates, normalize songs, and surface 301', async () => {
  globalThis.window = {
    electronAPI: {
      neteasePost: async (path, bodyStr) => {
        if (path.includes('/history/recent')) {
          return { code: 200, data: { dates: ['2026-12-17', '2026-12-16', '2026-12-17'] } }
        }
        if (path.includes('/history/detail')) {
          assert.ok(typeof bodyStr === 'string')
          return { code: 200, data: { dailySongs: [{ id: 88, name: '旧日推荐' }] } }
        }
        throw new Error('Unexpected ' + path)
      },
    },
  }

  const dates = await getHistoryRecommendDates()
  assert.deepEqual(dates, ['2026-12-17', '2026-12-16'])
  const songs = await getHistoryRecommendSongs('2026-12-17')
  assert.equal(songs.length, 1)
  assert.equal(songs[0].name, '旧日推荐')

  globalThis.window = {
    electronAPI: {
      neteasePost: async () => ({ code: 301 }),
    },
  }
  await assert.rejects(getHistoryRecommendDates(), /NEED_LOGIN/)
})

test('getPersonalFm dispatches mobile mode and subMode, and getSongChorus caches seconds', async () => {
  const eapiCalls = []
  globalThis.window = {
    electronAPI: {
      neteaseEapiPost: async (host, apiPath, payload, headerOverride) => {
        eapiCalls.push({ host, apiPath, payload, headerOverride })
        if (apiPath === '/eapi/v1/radio/get') {
          return { code: 200, data: [{ id: 501, name: `${payload.mode}:${payload.subMode}` }] }
        }
        if (apiPath === '/eapi/song/chorus') {
          return { code: 200, chorus: [{ id: 186016, startTime: 84498, endTime: 142301 }] }
        }
        return { code: 200, data: {} }
      },
    },
  }

  const fmFocus = await getPersonalFm('SCENE_RCMD:FOCUS', 3)
  assert.equal(fmFocus[0].name, 'SCENE_RCMD:FOCUS')
  assert.equal(eapiCalls[0].payload.mode, 'SCENE_RCMD')
  assert.equal(eapiCalls[0].payload.subMode, 'FOCUS')

  const chorus1 = await getSongChorus(186016)
  const chorus2 = await getSongChorus(186016)
  assert.equal(chorus1?.startSec, 84.498)
  assert.equal(chorus1?.endSec, 142.301)
  assert.deepEqual(chorus2, chorus1)
  assert.equal(eapiCalls.filter((c) => c.apiPath === '/eapi/song/chorus').length, 1)

  usePlayerStore.setState({
    queue: [{ id: 1, name: 'FM 1' }],
    currentSong: { id: 1, name: 'FM 1' },
    currentIndex: 0,
    activeFmMode: 'FAMILIAR',
  })
  usePlayerStore.getState().appendQueueSongs([
    { id: 1, name: 'FM 1' },
    { id: 2, name: 'FM 2' },
    { id: 3, name: 'FM 3' },
  ])
  assert.deepEqual(usePlayerStore.getState().queue.map((s) => s.id), [1, 2, 3])
  assert.equal(usePlayerStore.getState().currentIndex, 0)
  assert.equal(usePlayerStore.getState().activeFmMode, 'FAMILIAR')
})

test('lyric audio and memory badge toggles default true and persist updates', () => {
  assert.equal(usePlayerStore.getState().showLyricAudioBadge, true)
  assert.equal(usePlayerStore.getState().showLyricMemoryBadge, true)
  usePlayerStore.getState().setShowLyricAudioBadge(false)
  usePlayerStore.getState().setShowLyricMemoryBadge(false)
  assert.equal(usePlayerStore.getState().showLyricAudioBadge, false)
  assert.equal(usePlayerStore.getState().showLyricMemoryBadge, false)
  assert.equal(storage.get('netease_player_show_lyric_audio_badge'), 'false')
  assert.equal(storage.get('netease_player_show_lyric_memory_badge'), 'false')
})

test('parseListeningReportBundle handles durations, weekflow timeline, annual cards, and 301', () => {
  assert.equal(secondsOrMsToMinutes(3600), 60)
  assert.equal(secondsOrMsToMinutes(180_000_000), 3000)

  const report = parseListeningReportBundle({
    period: 'year',
    annualYear: 2024,
    userDetail: { level: 9, listenSongs: 4520 },
    totalRes: { code: 200, data: { totalDuration: 72_000 } },
    todayRes: {
      code: 200,
      data: {
        todaySongPlayCount: 4,
        playRankList: [{ songId: 10, songName: '今日单曲', artistName: '歌手A', playCount: 4 }],
      },
    },
    realtimeRes: { code: 200, data: { listenDuration: 3600, songCount: 28 } },
    weekflowRes: {
      code: 200,
      data: {
        mostPlay: { songId: 10, songName: '循环曲目', playCount: 42 },
        detail: [
          {
            rowKey: 'w1',
            data: { weekRange: '2024.12.01 - 2024.12.07', listenDuration: 1800, topSong: { songId: 10, songName: '周最爱', playCount: 12 } },
          },
        ],
      },
    },
    annualRes: {
      code: 200,
      data: {
        summary: {
          totalListenDuration: 36_000,
          totalListenCount: 900,
          favoriteArtist: { artistId: 8, artistName: '年度歌手', playCount: 300 },
        },
        mostTags: '深夜华语',
      },
    },
    weekTopSongs: [
      { song: { id: 10, name: '周歌1', ar: [{ id: 8, name: '年度歌手' }] }, playCount: 15, score: 100 },
    ],
  })

  assert.equal(report.needLogin, false)
  assert.equal(report.totalListenSongs, 4520)
  assert.equal(report.totalDurationMinutes, 1200)
  assert.equal(report.periodDurationMinutes, 60)
  assert.equal(report.todaySongs[0]?.song.name, '今日单曲')
  assert.equal(report.timeline[0]?.title, '2024.12.01 - 2024.12.07')
  assert.equal(report.topArtists[0]?.name, '年度歌手')
  assert.ok(report.annualHighlights.some((h) => h.value === '深夜华语'))

  const unauth = parseListeningReportBundle({
    period: 'week',
    annualYear: 2024,
    totalRes: { code: 301 },
  })
  assert.equal(unauth.needLogin, true)
})
