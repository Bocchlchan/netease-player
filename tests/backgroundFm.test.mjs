import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())

const {
  clampTickDeltaSec,
  createBackgroundFmController,
  formatRoamDuration,
  formatTrackClock,
  getLocalDateKey,
  normalizeBackgroundFmMode,
  normalizeBackgroundFmRunMode,
  resolveTrackDurationSec,
} = await server.ssrLoadModule('/src/core/backgroundFm.ts')

function makeSong(id, dtMs = 20_000, albumId = id * 10) {
  return {
    id,
    name: `Song ${id}`,
    ar: [{ id: id * 100, name: `Artist ${id}` }],
    al: { id: albumId, name: `Album ${id}`, picUrl: `https://example.com/${id}.jpg` },
    dt: dtMs,
  }
}

function createHarness(options = {}) {
  let nowMs = options.startMs ?? Date.UTC(2026, 11, 31, 15, 0, 0)
  const calls = {
    fm: [],
    urls: [],
    starts: [],
    scrobbles: [],
    trashes: [],
  }
  const storedStats = new Map(options.initialStats ?? [])
  const batches = [...(options.batches ?? [[makeSong(1, 20_000), makeSong(2, 20_000), makeSong(3, 20_000)]])]
  let mainPlayingId = options.mainPlayingId ?? null
  let snapshots = []

  const deps = {
    now: () => nowMs,
    getPersonalFm:
      options.getPersonalFm ??
      (async (mode, limit) => {
        calls.fm.push({ mode, limit })
        return batches.shift() ?? []
      }),
    getSongUrl:
      options.getSongUrl ??
      (async (id, level) => {
        calls.urls.push({ id, level })
        return { url: `https://cdn.example.com/${id}.mp3` }
      }),
    reportPlayStart: async (id, sourceId) => {
      calls.starts.push({ id, sourceId })
      return true
    },
    scrobblePlayRecord: async (id, sourceId, timeSec) => {
      calls.scrobbles.push({ id, sourceId, timeSec })
      return true
    },
    trashFmSong: async (id) => {
      calls.trashes.push(id)
      return true
    },
    getMainPlayingSongId: () => mainPlayingId,
    loadDailyStats: (uid) => storedStats.get(uid) ?? null,
    saveDailyStats: (uid, stats) => {
      storedStats.set(uid, { ...stats })
    },
  }

  const controller = createBackgroundFmController(deps, (snap) => {
    snapshots.push(snap)
  })

  return {
    controller,
    calls,
    storedStats,
    snapshots,
    setMainPlayingId: (id) => {
      mainPlayingId = id
    },
    advanceMs: async (ms, stepMs = 1000) => {
      let remaining = ms
      while (remaining > 0) {
        const chunk = Math.min(stepMs, remaining)
        nowMs += chunk
        remaining -= chunk
        await controller.tick(nowMs)
      }
    },
    jumpMs: async (ms) => {
      nowMs += ms
      await controller.tick(nowMs)
    },
    getNow: () => nowMs,
  }
}

test('工具函数正确处理时长归一化、睡眠跳变限幅与文本格式化', () => {
  assert.equal(resolveTrackDurationSec({ id: 1, name: 'Missing' }), 180)
  assert.equal(resolveTrackDurationSec({ id: 2, name: 'Short', dt: 4000 }), 15)
  assert.equal(resolveTrackDurationSec({ id: 3, name: 'Long', dt: 9_999_000 }), 1800)
  assert.equal(resolveTrackDurationSec({ id: 4, name: 'Normal', dt: 215_400 }), 215)

  assert.equal(clampTickDeltaSec(-2), 0)
  assert.equal(clampTickDeltaSec(1.2), 1.2)
  assert.equal(clampTickDeltaSec(3600), 5)

  assert.equal(formatTrackClock(0), '0:00')
  assert.equal(formatTrackClock(65), '1:05')
  assert.equal(formatRoamDuration(42), '42 秒')
  assert.equal(formatRoamDuration(185), '3 分钟')
  assert.equal(formatRoamDuration(3665), '1 小时 1 分钟')
  assert.equal(normalizeBackgroundFmMode('INVALID'), 'DEFAULT')
  assert.equal(normalizeBackgroundFmMode('AIDJ'), 'AIDJ')
  assert.equal(normalizeBackgroundFmRunMode('backgroundOnly'), 'backgroundOnly')
  assert.equal(normalizeBackgroundFmRunMode('other'), 'always')
})

test('登录开启后自动静默漫游、单次上报起播、播完自动上报并续播下一批', async () => {
  const h = createHarness({
    batches: [
      [makeSong(1, 15_000), makeSong(2, 16_000), makeSong(3, 18_000)],
      [makeSong(4, 20_000), makeSong(5, 22_000), makeSong(6, 24_000)],
    ],
  })

  await h.controller.configure({ enabled: true, userId: 1001, fmMode: 'DEFAULT', runMode: 'always' })

  let snap = h.controller.getSnapshot()
  assert.equal(snap.status, 'roaming')
  assert.equal(snap.currentSong?.id, 1)
  assert.equal(snap.durationSec, 15)
  assert.equal(h.calls.urls[0]?.level, 'standard')
  assert.equal(h.calls.starts.length, 0)

  // 前进 2 秒：仅上报一次 startplay
  await h.advanceMs(2000)
  assert.equal(h.calls.starts.length, 1)
  assert.deepEqual(h.calls.starts[0], { id: 1, sourceId: '10' })

  // 模拟电脑睡眠 2 小时（单次 tick 限幅为 5 秒，不会伪造数小时时长）
  await h.jumpMs(2 * 60 * 60 * 1000)
  snap = h.controller.getSnapshot()
  assert.equal(snap.currentSong?.id, 1)
  assert.equal(snap.elapsedSec, 7)

  // 走完剩余 8 秒：触发 scrobble 并自动切到第 2 首
  await h.advanceMs(8000)
  assert.equal(h.calls.scrobbles.length, 1)
  assert.deepEqual(h.calls.scrobbles[0], { id: 1, sourceId: '10', timeSec: 15 })

  snap = h.controller.getSnapshot()
  assert.equal(snap.status, 'roaming')
  assert.equal(snap.currentSong?.id, 2)
  assert.equal(snap.todaySeconds, 15)
  assert.equal(snap.todaySongs, 1)
  assert.equal(snap.sessionSongs, 1)
  assert.equal(snap.recentRoamed[0]?.song.id, 1)
  assert.ok(h.calls.fm.length >= 2, '队列水位偏低时应自动预拉下一批漫游曲目')
})

test('避开主播放器当前正在播放的歌曲且跳过无音源曲目', async () => {
  const h = createHarness({
    mainPlayingId: 11,
    batches: [[makeSong(11, 20_000), makeSong(12, 20_000), makeSong(13, 20_000)]],
    getSongUrl: async (id) => ({
      url: id === 12 ? null : `https://cdn.example.com/${id}.mp3`,
    }),
  })

  await h.controller.configure({ enabled: true, userId: 2002, fmMode: 'EXPLORE', runMode: 'always' })

  const snap = h.controller.getSnapshot()
  assert.equal(snap.status, 'roaming')
  // 11 与主播放冲突被后置，12 无音源被跳过，最终选中 13
  assert.equal(snap.currentSong?.id, 13)
})

test('仅窗口后台模式在前台自动暂停保留进度，切回后台无缝继续', async () => {
  const h = createHarness({
    batches: [[makeSong(21, 20_000), makeSong(22, 20_000)]],
  })

  await h.controller.configure({
    enabled: true,
    userId: 3003,
    runMode: 'backgroundOnly',
    isWindowBackground: false,
  })
  assert.equal(h.controller.getSnapshot().status, 'paused_foreground')
  assert.equal(h.calls.fm.length, 0)

  // 切到后台 -> 开始漫游并前进 6 秒
  await h.controller.configure({ isWindowBackground: true })
  assert.equal(h.controller.getSnapshot().status, 'roaming')
  assert.equal(h.controller.getSnapshot().currentSong?.id, 21)
  await h.advanceMs(6000)
  assert.equal(h.controller.getSnapshot().elapsedSec, 6)
  assert.equal(h.calls.starts.length, 1)

  // 回到前台 -> 暂停且保留歌曲与 6 秒进度
  await h.controller.configure({ isWindowBackground: false })
  assert.equal(h.controller.getSnapshot().status, 'paused_foreground')
  await h.advanceMs(10_000)
  assert.equal(h.controller.getSnapshot().elapsedSec, 6)
  assert.equal(h.calls.scrobbles.length, 0)

  // 再次切到后台 -> 从 6 秒继续，不重复发 startplay
  await h.controller.configure({ isWindowBackground: true })
  assert.equal(h.controller.getSnapshot().status, 'roaming')
  await h.advanceMs(14_000)
  assert.equal(h.calls.starts.length, 1)
  assert.equal(h.calls.scrobbles.length, 1)
  assert.equal(h.calls.scrobbles[0]?.timeSec, 20)
})

test('切歌与关闭时按 4 秒门槛补报进度，不重复上报；不喜欢触发 FM 垃圾桶', async () => {
  const h = createHarness({
    batches: [
      [makeSong(31, 30_000), makeSong(32, 30_000), makeSong(33, 30_000)],
      [makeSong(34, 30_000)],
    ],
  })

  await h.controller.configure({ enabled: true, userId: 4004, runMode: 'always' })
  // 不足 4 秒切歌：不上报
  await h.advanceMs(2000)
  await h.controller.skipNext()
  assert.equal(h.calls.scrobbles.length, 0)
  assert.equal(h.controller.getSnapshot().currentSong?.id, 32)

  // 满 5 秒切歌：补报 5 秒
  await h.advanceMs(5000)
  await h.controller.skipNext()
  assert.equal(h.calls.scrobbles.length, 1)
  assert.deepEqual(h.calls.scrobbles[0], { id: 32, sourceId: '320', timeSec: 5 })
  assert.equal(h.controller.getSnapshot().currentSong?.id, 33)

  // 不喜欢触发 trashFmSong 并切下一首
  const trashed = await h.controller.trashCurrent()
  assert.equal(trashed, true)
  assert.deepEqual(h.calls.trashes, [33])
  assert.equal(h.controller.getSnapshot().currentSong?.id, 34)

  // 退出补报只触发一次，随后关闭开关不会重复上报
  await h.advanceMs(6000)
  h.controller.flushForUnload()
  await h.controller.configure({ enabled: false })
  assert.equal(h.calls.scrobbles.length, 2)
  assert.equal(h.calls.scrobbles[1]?.id, 34)
  assert.equal(h.calls.scrobbles[1]?.timeSec, 6)
})

test('拉取失败进入退避重试，到达重试时间后自动恢复', async () => {
  let attempt = 0
  const h = createHarness({
    getPersonalFm: async () => {
      attempt += 1
      if (attempt === 1) throw new Error('网络超时')
      return [makeSong(51, 20_000)]
    },
  })

  await h.controller.configure({ enabled: true, userId: 5005, runMode: 'always' })
  let snap = h.controller.getSnapshot()
  assert.equal(snap.status, 'error')
  assert.equal(snap.errorMessage, '网络超时')
  assert.ok(snap.retryAt && snap.retryAt > h.getNow())

  // 经过 8 秒退避后自动恢复
  await h.advanceMs(8000)
  snap = h.controller.getSnapshot()
  assert.equal(snap.status, 'roaming')
  assert.equal(snap.currentSong?.id, 51)
})

test('切换账号隔离统计、跨零点重置今日统计，并丢弃过期异步响应', async () => {
  const startOfNight = new Date(2026, 11, 31, 23, 59, 55).getTime()
  const prevDateKey = getLocalDateKey(startOfNight)
  let resolveLateFm
  let callIndex = 0

  const h = createHarness({
    startMs: startOfNight,
    initialStats: [[6001, { dateKey: prevDateKey, totalSeconds: 120, completedSongs: 2 }]],
    getPersonalFm: async () => {
      callIndex += 1
      if (callIndex === 1) {
        return new Promise((resolve) => {
          resolveLateFm = resolve
        })
      }
      return [makeSong(61, 15_000)]
    },
  })

  // 第一次启动挂起，期间切换频道使旧请求过期
  const pending = h.controller.configure({ enabled: true, userId: 6001, fmMode: 'DEFAULT' })
  await h.controller.configure({ fmMode: 'AIDJ' })
  resolveLateFm([makeSong(999, 20_000)])
  await pending

  let snap = h.controller.getSnapshot()
  assert.equal(snap.currentSong?.id, 61, '过期的旧频道响应必须被丢弃')
  assert.equal(snap.todaySeconds, 120)

  // 跨过午夜 00:00 后今日统计自动清零
  await h.advanceMs(6000)
  snap = h.controller.getSnapshot()
  assert.equal(snap.todaySeconds, 0)
  assert.equal(snap.todaySongs, 0)

  // 切换账号后清空旧队列并隔离统计
  await h.controller.configure({ userId: 6002 })
  snap = h.controller.getSnapshot()
  assert.equal(snap.sessionSeconds, 0)
  assert.equal(snap.recentRoamed.length, 0)
})
