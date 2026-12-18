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
  assert.equal(tasks.size, 0)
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
