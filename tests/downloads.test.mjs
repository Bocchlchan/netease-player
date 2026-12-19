import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())
const { createDownloadManager } = await server.ssrLoadModule('/src/hooks/useDownloads.ts')
const { buildDownloadMetadata } = await server.ssrLoadModule('/src/core/downloadMetadata.ts')
const { normalizeImgUrl } = await server.ssrLoadModule('/src/api/types.ts')
const { useToastStore } = await server.ssrLoadModule('/src/store/toastStore.ts')

const song = { id: 7, name: 'Song' }
const mv = { mvId: 7, title: 'Video', artist: 'Artist', br: 1080 }

function setup(overrides = {}) {
  const tasks = new Map()
  const calls = []
  const scans = []
  globalThis.window = {
    setTimeout: (fn, ms) => setTimeout(fn, ms).unref(),
    clearTimeout,
    electronAPI: {
      async downloadFile(...args) {
        calls.push(args)
        return { ok: true, filePath: args[2] }
      },
      getDownloadDir: async () => 'local',
      listLocalMusic: async () => [],
      ...overrides,
    },
  }
  const manager = createDownloadManager(
    (id, task) => task ? tasks.set(id, task) : tasks.delete(id),
    (dir, files) => scans.push([dir, files]),
  )
  return { manager, tasks, calls, scans }
}

test('歌曲和 MV 地址解析期间取消，立即清除两项进度并忽略迟到响应', async () => {
  const audio = Promise.withResolvers()
  const video = Promise.withResolvers()
  const { manager, tasks, calls } = setup({
    neteasePost: (path) => path.endsWith('/mv/url') ? video.promise : audio.promise,
  })
  const first = manager.song(song, 'lossless')
  const second = manager.mv(mv)
  assert.deepEqual([...tasks.keys()], [7, -7])
  const old = tasks.get(7)
  await manager.cancel(7)
  await manager.cancel(-7)
  await Promise.all([first, second])
  assert.equal(tasks.size, 0)

  const newRequest = manager.song(song, 'lossless')
  manager.progress({ ...old, percent: 50 })
  assert.equal(tasks.get(7).percent, 0)
  await manager.cancel(7)
  await newRequest
  audio.resolve({ data: [{ url: 'mock-audio' }] })
  video.resolve({ data: { url: 'mock-video' } })
  await tick()
  assert.equal(tasks.size, 0)
  assert.equal(calls.length, 0)
})

test('重复任务去重，取消进行中的传输只影响对应请求', async () => {
  const pending = new Map()
  const { manager, tasks } = setup({
    neteasePost: () => ({ data: [{ url: 'song' }] }),
    downloadFile(id, url, name, token) {
      assert.equal(tasks.get(id).requestId, token)
      assert.ok(!pending.has(id))
      const task = Promise.withResolvers()
      pending.set(id, task)
      return task.promise
    },
    async cancelDownload(id, token) {
      assert.equal(tasks.get(id).requestId, token)
      pending.get(id).resolve({ ok: false })
      return true
    },
  })
  const first = manager.song(song, 'lossless')
  const second = manager.mv({ ...mv, url: 'video' })
  await manager.song(song, 'lossless')
  await tick()
  assert.equal(pending.size, 2)
  const stale = tasks.get(-7)
  await manager.cancel(-7)
  await second
  manager.progress({ ...stale, percent: 95 })
  assert.deepEqual([...tasks.keys()], [7])
  pending.get(7).resolve({ ok: true, filePath: 'Song (1).flac' })
  await first
  assert.equal(tasks.size, 0)
})

test('MV 备用下载地址按实际返回的清晰度命名', async () => {
  const { manager, calls, tasks } = setup({
    neteasePost: async () => ({ data: { url: 'mock-720', r: 720 } }),
  })
  await manager.mv(mv)
  assert.deepEqual(calls[0].slice(0, 3), [-7, 'mock-720', 'Video - Artist (720P).mp4'])
  assert.equal(calls[0][4], undefined)
  assert.equal(tasks.size, 0)
})

test('歌曲下载按 ID 补全资料，传递原始封面、歌词和实际返回的音质', async () => {
  const detail = {
    ...song,
    ar: [{ id: 10, name: '甲' }, { id: 20, name: '乙' }],
    al: { id: 30, name: '专辑', picUrl: 'http://p1.music.126.net/abc/1.jpg?imageView=1&type=webp' },
    no: 4,
    publishTime: Date.parse('2025-12-31T16:00:00Z'),
    dt: 180000,
  }
  const { manager, calls } = setup({
    neteasePost: (path) => {
      if (path.includes('/player/url/')) return { data: [{ url: 'audio', type: 'mp3', br: 320000, sr: 44100 }] }
      if (path.includes('/song/detail')) return { songs: [{ id: 9, name: '其他' }, detail] }
      return { lrc: { lyric: '[00:01.000]歌词\n' } }
    },
  })
  await manager.song(song, 'lossless')
  assert.equal(calls[0][2], 'Song - 甲 / 乙.mp3')
  assert.deepEqual(calls[0][4], {
    songId: 7, title: 'Song', artist: '甲 / 乙', artistId: 10,
    albumId: 30, album: '专辑', date: '2026-01-01', track: 4, durationMs: 180000,
    coverUrl: 'https://p1.music.126.net/abc/1.jpg', lyrics: '[00:01.000]歌词',
    level: 'exhigh', br: 320000, sr: 44100,
  })
})

test('详情失败且歌词超时，仍然用已有的歌曲资料下载并提示封面写入失败', async () => {
  const { manager, tasks } = setup({
    neteasePost: (path) => {
      if (path.includes('/player/url/')) return { data: [{ url: 'audio', type: 'flac' }] }
      if (path.includes('/song/detail')) throw new Error('详情不可用')
      return new Promise(() => {})
    },
    downloadFile: async (...args) => {
      assert.equal(args[4].title, 'Song')
      assert.equal(args[4].artist, 'Artist')
      assert.equal(args[4].coverUrl, 'https://p2.music.126.net/img/2.png')
      assert.equal(args[4].lyrics, undefined)
      return { ok: true, warning: '未写入封面' }
    },
  })
  const schedule = window.setTimeout
  window.setTimeout = (fn, ms) => ms === 4000 ? setTimeout(fn, 0) : schedule(fn, ms)
  await manager.song({
    ...song, artists: [{ name: 'Artist' }],
    album: { name: 'Album', picUrl: 'https://p2.music.126.net/img/2.png?param=200y200' },
  }, 'lossless')
  assert.equal(tasks.size, 0)
  assert.match(useToastStore.getState().toast.msg, /未写入封面/)
})

test('歌曲地址已返回但仍在查资料时，取消后迟到的资料不能再触发下载', async () => {
  const lyric = Promise.withResolvers()
  const { manager, calls, tasks } = setup({
    neteasePost: (path) => path.includes('/lyric') ? lyric.promise : { data: [{ url: 'audio' }] },
  })
  const pending = manager.song(song, 'lossless')
  await tick()
  await manager.cancel(song.id)
  await pending
  lyric.resolve({ lrc: { lyric: '歌词' } })
  await tick()
  assert.equal(tasks.size, 0)
  assert.equal(calls.length, 0)
})

test('旧下载复用在线 ID，逐字歌词转为 LRC，拒绝非音乐站点的封面', async () => {
  setup({
    neteasePost: (path) => path.includes('/song/detail')
      ? { songs: [{ ...song, ar: [{ name: '在线歌手' }] }] }
      : { yrc: { lyric: '[61025,1000](61025,500,0)你(61525,500,0)好' } },
  })
  const metadata = await buildDownloadMetadata({
    ...song, id: -123, neteaseId: song.id, al: { picUrl: 'https://p1.music.126.net.example.org/art.jpg' },
  })
  assert.equal(metadata.songId, song.id)
  assert.equal(metadata.artist, '在线歌手')
  assert.equal(metadata.lyrics, '[01:01.025]你好')
  assert.equal(metadata.coverUrl, undefined)
  const local = 'http://ctunes-asset.localhost/cover?path=D%3A%5CMusic%5CSong.flac'
  assert.equal(normalizeImgUrl(local), local)
})

test('过期的目录扫描不会替换最新的下载记录', async () => {
  const first = Promise.withResolvers()
  const { manager, scans } = setup({ listLocalMusic: () => first.promise })
  const previous = manager.refresh()
  window.electronAPI.listLocalMusic = () => [{ fileName: 'new.mp3', managedDownload: true }]
  await manager.refresh()
  first.resolve([{ fileName: 'old.mp3' }])
  await previous
  assert.deepEqual(scans, [['local', [{ fileName: 'new.mp3', managedDownload: true }]]])
})

test('网页端无桌面桥时走 /api/download 代理下载并记录历史', async () => {
  const records = []
  const opened = []
  const tasks = new Map()
  const { buildWebDownloadUrl } = await server.ssrLoadModule('/src/hooks/useDownloads.ts')
  assert.equal(
    buildWebDownloadUrl('https://m7.music.126.net/song.flac', '歌名 - 歌手.flac'),
    '/api/download?url=https%3A%2F%2Fm7.music.126.net%2Fsong.flac&name=%E6%AD%8C%E5%90%8D+-+%E6%AD%8C%E6%89%8B.flac',
  )
  globalThis.window = {
    setTimeout: (fn, ms) => setTimeout(fn, ms).unref(),
    clearTimeout,
    open: (url) => opened.push(url),
    electronAPI: {
      neteasePost: async () => ({ data: [{ url: 'https://m7.music.126.net/a.flac', type: 'flac', level: 'lossless' }] }),
    },
  }
  const manager = createDownloadManager(
    (id, task) => task ? tasks.set(id, task) : tasks.delete(id),
    () => {},
    (rec) => records.push(rec),
  )
  await manager.song(song, 'lossless')
  assert.equal(tasks.size, 0)
  assert.equal(records.length, 1)
  assert.equal(records[0].kind, 'song')
  assert.equal(records[0].fileName, 'Song - 未知歌手.flac')
  assert.equal(records[0].quality, 'lossless')
  assert.match(opened[0], /^\/api\/download\?url=https%3A%2F%2Fm7\.music\.126\.net%2Fa\.flac/)

  const { handleDownloadRequest } = await server.ssrLoadModule('/api/tools.ts')
  const blocked = await handleDownloadRequest(
    new Request('https://angelic.today/api/download?url=https%3A%2F%2Fevil.example.com%2Fx.mp3&name=x.mp3'),
  )
  assert.equal(blocked.status, 400)
  const crossSite = await handleDownloadRequest(
    new Request('https://angelic.today/api/download?url=https%3A%2F%2Fm7.music.126.net%2Fa.flac&name=a.flac', {
      headers: { 'sec-fetch-site': 'cross-site' },
    }),
  )
  assert.equal(crossSite.status, 403)
  const spoofed = await handleDownloadRequest(
    new Request('https://angelic.today/api/download?url=https%3A%2F%2Fm7.music.126.net.evil.com%2Fa.flac&name=a.flac'),
  )
  assert.equal(spoofed.status, 400)
})
