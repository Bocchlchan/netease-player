import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

let fetchCalls = 0
let nextObjectId = 1

globalThis.window = {
  setTimeout,
  clearTimeout,
}
globalThis.URL.createObjectURL = () => `blob:test-${nextObjectId++}`
globalThis.URL.revokeObjectURL = () => {}
globalThis.fetch = async (_url, init) => {
  fetchCalls += 1
  const signal = init?.signal
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'))
    if (signal?.aborted) {
      onAbort()
      return
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve({
        ok: true,
        status: 200,
        blob: async () => new Blob([new Uint8Array([1, 2, 3])]),
      })
    }, 10)
  })
}

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())

const { loadPrioritizedImage } = await server.ssrLoadModule('/src/core/imageLoader.ts')

test('remounting immediately after abort starts a fresh request instead of reusing aborted inflight entry', async () => {
  fetchCalls = 0
  const url = 'https://p1.music.126.net/test/cover.jpg?imageView=1&thumbnail=400y400&quality=75&type=webp'

  const firstCtrl = new AbortController()
  const firstPromise = loadPrioritizedImage(url, 'high', firstCtrl.signal, 480)
  firstCtrl.abort()

  const secondCtrl = new AbortController()
  const secondPromise = loadPrioritizedImage(url, 'high', secondCtrl.signal, 480)

  await assert.rejects(firstPromise, { name: 'AbortError' })
  const blobUrl = await secondPromise
  assert.match(blobUrl, /^blob:test-\d+$/)
  assert.equal(fetchCalls, 2)
})
