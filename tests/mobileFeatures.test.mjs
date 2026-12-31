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
const { getPersonalFm, getSearchBestMatch, getSongChorus } = await server.ssrLoadModule('/src/api/catalog.ts')
const { areBpmsCompatible, areModesHarmonic, planSmartAutoMix } = await server.ssrLoadModule('/src/core/smartAutomix.ts')
const {
  getHistoryRecommendDates,
  getHistoryRecommendSongs,
  reportPlayStart,
  scrobblePlayRecord,
} = await server.ssrLoadModule('/src/api/library.ts')
const {
  computePeriodRange,
  getAvailableAnnualYears,
  parseAnnualFootprintItem,
  parseListeningReportBundle,
  secondsOrMsToMinutes,
} = await server.ssrLoadModule('/src/api/listeningReport.ts')
const {
  formatVipBadgeLabel,
  parseAccountQualityRights,
  parseUserBadgeSummary,
  parseVipDetail,
} = await server.ssrLoadModule('/src/api/user.ts')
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

test('VIP 详情、徽章标签与年度/周月足迹解析准确', () => {
  const now = new Date(2026, 11, 31, 12, 0, 0).getTime()
  const future = new Date(2027, 0, 12, 12, 0, 0).getTime()

  assert.equal(formatVipBadgeLabel('svip', 7), 'SVIP·柒')
  assert.equal(formatVipBadgeLabel('vip', 3), 'VIP·叁')
  assert.equal(formatVipBadgeLabel('package', 2), '音乐包')
  assert.equal(formatVipBadgeLabel('none', 0), '')

  const vip = parseVipDetail({
    now,
    vipRaw: {
      code: 200,
      data: {
        redVipLevel: 7,
        redplus: { expireTime: future },
        associator: { expireTime: future },
        redVipAnnualCount: 1292,
      },
    },
    growthRaw: {
      code: 200,
      data: { growthPoint: 33039, nextGrowthPoint: 40000, assetCount: 109 },
    },
    tasksRaw: {
      code: 200,
      data: {
        taskList: [
          { taskItems: [{ unGetIds: ['t1_7'], taskInfo: { action: '每日听歌' }, growthPoint: 10 }] },
        ],
      },
    },
    benefitsRaw: {
      code: 200,
      data: {
        unreceivedCount: 5,
        benefits: [{ name: '超清母带', subTitle: '限时体验', btnText: '领取' }],
      },
    },
  })
  assert.equal(vip.isSvip, true)
  assert.equal(vip.badgeLabel, 'SVIP·柒')
  assert.equal(vip.growthPoint, 33039)
  assert.equal(vip.assetCount, 109)
  assert.equal(vip.continuousDays, 1292)
  assert.equal(vip.unclaimedPerkCount, 5)
  assert.equal(vip.unclaimedTasks?.[0]?.id, 't1_7')
  assert.equal(vip.perks?.[0]?.title, '超清母带')

  const badge = parseUserBadgeSummary(
    {
      userId: 1,
      nickname: 'Test',
      avatarUrl: '',
      expertTags: ['电音迷', 'house爱好者'],
      allAuthTypes: [{ desc: '音乐达人', tags: ['电音迷'] }],
    },
    { code: 200, data: { totalCount: 27 } },
  )
  assert.equal(badge.medalCount, 27)
  assert.equal(badge.identityTag, '音乐达人')
  assert.deepEqual(badge.tags, ['电音迷', 'house爱好者'])

  const years = getAvailableAnnualYears(now)
  assert.equal(years[0], 2026)
  assert.ok(years.includes(2025))

  const weekRange = computePeriodRange('week', 0, now)
  assert.equal(weekRange.totalDays, 7)
  assert.equal(weekRange.label, '12.27 - 1.2')
  const reportEndDate = new Date(weekRange.reportEndMs)
  assert.equal(reportEndDate.getHours(), 0)
  assert.equal(reportEndDate.getMinutes(), 0)
  assert.equal(reportEndDate.getSeconds(), 0)
  assert.equal(secondsOrMsToMinutes(68_400_000, 86_400 * 1.1), 1140)

  const nestedDuration = parseListeningReportBundle({
    period: 'week',
    periodOffset: 0,
    nowMs: now,
    annualYear: 2026,
    reportRes: {
      code: 200,
      data: {
        summary: { totalListenDuration: 133_200_000 },
        listenData: { dayStats: [{ dayTimestamp: now, playDuration: 3_600_000 }] },
      },
    },
  })
  assert.equal(nestedDuration.periodDurationMinutes, 2220)
  assert.equal(nestedDuration.dailyBars.find((b) => b.isToday)?.minutes, 60)

  const annual = parseAnnualFootprintItem(2026, {
    code: 200,
    data: {
      title: '2026年度听歌报告',
      summary: {
        totalListenDuration: 1545 * 3600,
        totalListenCount: 6852,
        favoriteArtist: { artistName: 'Artist X' },
      },
    },
  })
  assert.equal(annual?.year, 2026)
  assert.equal(annual?.durationMinutes, 1545 * 60)
  assert.equal(annual?.songCount, 6852)
  assert.equal(annual?.topArtistName, 'Artist X')

  const withBars = parseListeningReportBundle({
    period: 'week',
    periodOffset: 0,
    nowMs: now,
    annualYear: 2026,
    reportRes: {
      code: 200,
      data: {
        listenDuration: 37 * 3600,
        dailyList: [{ date: now, listenDuration: 19 * 3600 }],
      },
    },
  })
  assert.equal(withBars.dailyBars.length, 7)
  assert.equal(withBars.listenedDays, 1)
  assert.equal(withBars.dailyBars.find((b) => b.isToday)?.minutes, 19 * 60)
})

test('weblog reporting, personal FM payload, server VIP clock, and quality rights match protocol', async () => {
  const eapiCalls = []
  globalThis.window = {
    electronAPI: {
      neteaseEapiPost: async (host, apiPath, payload, headerOverride) => {
        eapiCalls.push({ host, apiPath, payload, headerOverride })
        return { code: 200, data: [] }
      },
    },
  }

  assert.equal(await reportPlayStart(186016, ''), true)
  const startLog = JSON.parse(eapiCalls[0].payload.logs)[0]
  assert.equal(eapiCalls[0].host, 'clientlog.music.163.com')
  assert.equal(eapiCalls[0].headerOverride.os, 'osx')
  assert.equal(startLog.json.id, 186016)
  assert.equal(startLog.json.content, '')

  assert.equal(await scrobblePlayRecord(186016, '99', 42), true)
  const playLog = JSON.parse(eapiCalls[1].payload.logs)[0]
  assert.equal(playLog.json.id, 186016)
  assert.equal(playLog.json.content, 'id=99')
  assert.equal(playLog.json.time, 42)

  await getPersonalFm('DEFAULT', 3)
  assert.equal(eapiCalls[2].payload.imageFm, 1)
  assert.equal(eapiCalls[2].payload.mode, 'DEFAULT')
  assert.equal('subMode' in eapiCalls[2].payload, false)

  const serverNow = Date.UTC(2027, 0, 10)
  const vip = parseVipDetail({
    vipRaw: {
      code: 200,
      data: {
        now: serverNow,
        redplus: { expireTime: serverNow - 1000 },
        associator: { expireTime: serverNow + 86_400_000 },
      },
    },
  })
  assert.equal(vip.isSvip, false)
  assert.equal(vip.tier, 'vip')

  const rights = parseAccountQualityRights(
    {
      code: 200,
      data: [
        { resourceType: 33, resourceId: 0, canUse: true, expireTime: serverNow + 60_000, userSrc: 1 },
        { resourceType: 32, resourceId: 0, canUse: false, expireTime: serverNow + 60_000 },
        { resourceType: 31, resourceId: 0, canUse: true, expireTime: serverNow - 1000 },
      ],
    },
    serverNow,
  )
  assert.deepEqual(rights.allowedLevels, ['jyeffect'])
  assert.deepEqual(rights.deniedLevels, ['sky'])
  assert.equal(rights.complete, false)
})

test('smartAutomix plans rhythm, vocal, silence, blocked genres, and bestmatch parses DTOs', async () => {
  assert.equal(areModesHarmonic('C:Major', 'G:Major'), true)
  assert.equal(areModesHarmonic('bG:Major', 'Db:Major'), true)
  assert.equal(areModesHarmonic('C:Major', 'F#:Major'), false)
  assert.equal(areBpmsCompatible(120, 126), true)
  assert.equal(areBpmsCompatible(128, 64), true)
  assert.equal(areBpmsCompatible(120, 150), false)

  const rhythm = planSmartAutoMix(
    { songId: 1, bpm: 120, mode: 'C:Major', lengthMs: 180_000, vocalTime: { start: 5000, end: 173_000 } },
    { songId: 2, bpm: 122, mode: 'G:Major', lengthMs: 190_000, vocalTime: { start: 7000, end: 180_000 }, silenceTime: { start: 500, end: 189_000 } },
  )
  assert.equal(rhythm.strategy, 'rhythm')
  assert.equal(rhythm.beatSync, true)

  const blocked = planSmartAutoMix(
    { songId: 1, bpm: 120, genre: '古典', lengthMs: 180_000 },
    { songId: 2, bpm: 120, lengthMs: 180_000 },
  )
  assert.equal(blocked.strategy, 'none')

  const vocal = planSmartAutoMix(
    { songId: 1, bpm: 90, mode: 'C:Major', lengthMs: 180_000, vocalTime: { start: 3000, end: 176_000 } },
    { songId: 2, bpm: 140, mode: 'F#:Major', lengthMs: 180_000, vocalTime: { start: 4000, end: 170_000 } },
  )
  assert.equal(vocal.strategy, 'vocal')

  const calls = []
  globalThis.window = {
    electronAPI: {
      neteaseXeapiPost: async () => {
        calls.push('xeapi')
        throw new Error('offline')
      },
      neteaseEapiPost: async (_host, apiPath) => {
        calls.push(apiPath)
        return {
          code: 200,
          data: {
            resDTOList: [
              {
                resourceType: 'artist',
                resourceDTO: { resourceId: 7, baseInfo: { artistDTO: { id: 7, name: 'Test Artist', picUrl: 'https://img/a.jpg' } } },
              },
            ],
          },
        }
      },
    },
  }
  const best = await getSearchBestMatch('Test')
  assert.deepEqual(calls, ['xeapi', '/eapi/search/bestmatch/get'])
  assert.equal(best.artists[0]?.name, 'Test Artist')
})
