import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())

const {
  clearSongListenMemoryCache,
  getSongListenMemory,
  parseCalendarDate,
  parseSongListenMemory,
} = await server.ssrLoadModule('/src/api/songMemory.ts')

beforeEach(() => {
  clearSongListenMemoryCache()
  globalThis.window = {}
})

test('parseCalendarDate parses mobile date formats and computes local companionship days', () => {
  const nowMs = new Date(2026, 11, 18, 22, 40, 0).getTime()
  const sameDay = parseCalendarDate('2026-12-18', nowMs)
  assert.ok(sameDay)
  assert.equal(sameDay.dateText, '2026-12-18')
  assert.equal(sameDay.formattedDate, '2026 年 12 月 18 日')
  assert.equal(sameDay.shortDate, '2026.12.18')
  assert.equal(sameDay.weekday, '星期五')
  assert.equal(sameDay.daysAgo, 0)
  assert.equal(sameDay.companionshipDays, 1)

  const dotted = parseCalendarDate('2021.05.18', nowMs)
  assert.ok(dotted)
  assert.equal(dotted.dateText, '2021-05-18')
  assert.equal(dotted.weekday, '星期二')

  const chinese = parseCalendarDate('首次收听 2024年3月1日', nowMs)
  assert.ok(chinese)
  assert.equal(chinese.dateText, '2024-03-01')

  const epochSec = parseCalendarDate(Math.floor(new Date(2026, 11, 17, 9, 0, 0).getTime() / 1000), nowMs)
  assert.ok(epochSec)
  assert.equal(epochSec.daysAgo, 1)
  assert.equal(epochSec.companionshipDays, 2)

  assert.equal(parseCalendarDate('2021-02-30', nowMs), null)
  assert.equal(parseCalendarDate('', nowMs), null)
})

test('parseSongListenMemory merges first-listen DTO, block wiki, red count, and estimates duration', () => {
  const nowMs = new Date(2026, 11, 18, 12, 0, 0).getTime()
  const stats = parseSongListenMemory({
    songId: 186016,
    songDurationMs: 240_000,
    nowMs,
    infoRes: {
      code: 200,
      data: {
        musicFirstListenDto: {
          date: '2021-05-18',
          season: '春天',
          period: '深夜',
        },
        musicTotalPlayDto: {
          playCount: 15,
          duration: 0,
        },
        musicPlayMostDto: {
          date: new Date(2022, 6, 7, 10, 0, 0).getTime(),
          mostPlayedCount: 19,
        },
      },
    },
    blockRes: {
      code: 200,
      data: {
        blocks: [
          {
            code: 'SONG_PLAY_ABOUT_SONG_BASIC',
            creatives: [
              {
                creativeType: 'songTag',
                resources: [{ uiElement: { mainTitle: { title: '流行-华语流行' } } }],
              },
              {
                creativeType: 'songBizTag',
                resources: [
                  { uiElement: { mainTitle: { title: '治愈' } } },
                  { uiElement: { mainTitle: { title: '深夜' } } },
                ],
              },
              {
                creativeType: 'bpm',
                resources: [{ uiElement: { mainTitle: { title: '92' } } }],
              },
            ],
          },
        ],
      },
    },
    redRes: {
      code: 200,
      data: { count: 6840582, countDesc: '100w+' },
    },
  })

  assert.equal(stats.needLogin, false)
  assert.equal(stats.firstListen?.dateText, '2021-05-18')
  assert.equal(stats.firstListen?.season, '春天')
  assert.equal(stats.firstListen?.period, '深夜')
  assert.equal(stats.totalPlayCount, 15)
  assert.equal(stats.totalDurationMinutes, null)
  assert.equal(stats.estimatedDurationMinutes, 60)
  assert.equal(stats.playMost?.dateText, '2022-07-07')
  assert.equal(stats.playMost?.count, 19)
  assert.equal(stats.redHeartDesc, '100w+')
  assert.deepEqual(stats.wiki.genres, ['流行-华语流行'])
  assert.deepEqual(stats.wiki.tags, ['治愈', '深夜'])
  assert.equal(stats.wiki.bpm, '92')
})

test('parseSongListenMemory falls back to SONG_PLAY_ABOUT_MUSIC_MEMORY block and handles 301 login', () => {
  const blockFallback = parseSongListenMemory({
    songId: 42,
    nowMs: new Date(2026, 11, 18, 12, 0, 0).getTime(),
    infoRes: { code: 200, data: {} },
    blockRes: {
      code: 200,
      data: {
        blocks: [
          {
            code: 'SONG_PLAY_ABOUT_MUSIC_MEMORY',
            creatives: [
              {
                resources: [
                  {
                    resourceType: 'FIRST_LISTEN',
                    resourceExt: { musicFirstListenDto: { date: '2023-08-09', desc: '首次相遇' } },
                    uiElement: { mainTitle: { title: '2023.08.09' } },
                  },
                  {
                    resourceType: 'TOTAL_PLAY',
                    resourceExt: { musicTotalPlayDto: { playCount: 33, duration: 120 } },
                  },
                ],
              },
            ],
          },
        ],
      },
    },
  })

  assert.equal(blockFallback.firstListen?.dateText, '2023-08-09')
  assert.equal(blockFallback.firstListen?.desc, '首次相遇')
  assert.equal(blockFallback.totalPlayCount, 33)
  assert.equal(blockFallback.totalDurationMinutes, 120)

  const unauth = parseSongListenMemory({
    songId: 42,
    infoRes: { code: 301, data: null },
    blockRes: { code: 200, data: { blocks: [] } },
  })
  assert.equal(unauth.needLogin, true)
})

test('getSongListenMemory falls back across EAPI hosts, caches per account, and surfaces total failure', async () => {
  const calls = []
  let failAll = false
  globalThis.window = {
    electronAPI: {
      neteaseEapiPost: async (host, apiPath, payload, headerOverride) => {
        calls.push({ host, apiPath, payload, headerOverride })
        if (failAll) throw new Error('offline')
        if (host === 'interface3.music.163.com' && apiPath.includes('first/listen')) {
          throw new Error('primary timeout')
        }
        if (apiPath.includes('first/listen')) {
          return {
            code: 200,
            data: {
              musicFirstListenDto: { date: '2020-01-02' },
              musicTotalPlayDto: { playCount: 7, duration: 25 },
            },
          }
        }
        if (apiPath.includes('block/page')) {
          return { code: 200, data: { blocks: [] } }
        }
        return { code: 200, data: { count: 99, countDesc: '99' } }
      },
    },
  }

  const first = await getSongListenMemory(777, { userId: 1001 })
  assert.equal(first.firstListen?.dateText, '2020-01-02')
  assert.equal(first.totalPlayCount, 7)
  assert.equal(first.totalDurationMinutes, 25)
  assert.equal(calls[0].headerOverride.os, 'android')
  const countAfterFirst = calls.length

  const cached = await getSongListenMemory(777, { userId: 1001 })
  assert.equal(cached.firstListen?.dateText, '2020-01-02')
  assert.equal(calls.length, countAfterFirst)

  await getSongListenMemory(777, { userId: 1002 })
  assert.ok(calls.length > countAfterFirst)

  failAll = true
  await assert.rejects(
    getSongListenMemory(888, { userId: 1001 }),
    /offline/,
  )
})
