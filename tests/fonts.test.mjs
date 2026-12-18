import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

const require = createRequire(import.meta.url)
const { createFontCache } = require('../electron/fonts.cjs')

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fontNames = ['Regular', 'Medium', 'Semibold']
const fontBytes = new Map(await Promise.all(fontNames.map(async (name) => {
  const filename = `PingFangSC-${name}.woff2`
  return [filename, await fs.readFile(path.join(rootDir, 'src/assets/fonts', filename))]
})))

async function withTempDir(run) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ctunes-fonts-test-'))
  try {
    await run(dir)
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
}

test('createFontCache falls back to main on 404, reuses disk cache, and memoizes dev bytes', async () => {
  await withTempDir(async (dir) => {
    const requestedUrls = []
    const load = createFontCache(dir, async (url) => {
      requestedUrls.push(url)
      const filename = url.slice(url.lastIndexOf('/') + 1)
      if (!url.includes('/main/')) return { ok: false, status: 404 }
      const full = fontBytes.get(filename)
      assert.ok(full)
      return {
        ok: true,
        status: 200,
        body: {
          async *[Symbol.asyncIterator]() {
            yield full.subarray(0, 1024)
            yield full.subarray(1024)
          },
        },
      }
    })

    const first = await load()
    assert.equal(requestedUrls.length, 6)
    assert.equal(first.length, 3)

    const second = await load()
    assert.equal(requestedUrls.length, 6)
    assert.deepEqual(second, first)

    const read1 = await load.readBytes(first[0])
    const read2 = await load.readBytes(first[0])
    assert.equal(read1, read2)
    assert.ok(read1.equals(fontBytes.get(first[0].filename)))
  })
})

test('createFontCache does not fall back on non-404 network failures', async () => {
  await withTempDir(async (dir) => {
    let calls = 0
    const load = createFontCache(dir, async () => {
      calls += 1
      throw new Error('network down')
    })

    await assert.rejects(load(), /network down/)
    assert.equal(calls, 3)
  })
})

test('createFontCache cancels oversized streams and cleans up bad payloads', async () => {
  await withTempDir(async (dir) => {
    let cancelled = 0
    const oversized = createFontCache(dir, async () => ({
      ok: true,
      status: 200,
      body: {
        async cancel() {
          cancelled += 1
        },
        async *[Symbol.asyncIterator]() {
          yield Buffer.alloc(6 * 1024 * 1024)
        },
      },
    }))

    await assert.rejects(oversized(), /Unexpected font size/)
    assert.equal(cancelled, 3)
    assert.deepEqual(await fs.readdir(dir), [])

    let checksumCalls = 0
    const checksumBad = createFontCache(dir, async (url) => {
      checksumCalls += 1
      const filename = url.slice(url.lastIndexOf('/') + 1)
      return {
        ok: true,
        status: 200,
        body: {
          async *[Symbol.asyncIterator]() {
            yield Buffer.alloc(fontBytes.get(filename).length)
          },
        },
      }
    })

    await assert.rejects(checksumBad(), /Font checksum mismatch/)
    assert.equal(checksumCalls, 3)
    assert.deepEqual(await fs.readdir(dir), [])
  })
})

const storage = new Map()
const idbFiles = new Map()
const cssVars = new Map()
const fontSet = new Set()
const listeners = new Map()
let loadHandler = async () => {}

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  },
})

globalThis.BroadcastChannel = class {
  onmessage = null
  postMessage() {}
  close() {}
}

globalThis.FontFace = class {
  constructor(family, source, descriptors) {
    this.family = family
    this.source = source
    this.descriptors = descriptors
  }

  async load() {
    await loadHandler(this)
    return this
  }
}

globalThis.document = {
  fonts: fontSet,
  documentElement: {
    style: {
      setProperty: (name, value) => cssVars.set(name, value),
    },
  },
}

globalThis.window = {
  electronAPI: {},
  addEventListener: (type, handler) => {
    const list = listeners.get(type) ?? []
    list.push(handler)
    listeners.set(type, list)
  },
  dispatchEvent: (event) => {
    for (const handler of listeners.get(event.type) ?? []) handler(event)
    return true
  },
}

globalThis.indexedDB = {
  open: () => {
    const request = {
      result: {
        createObjectStore: () => {},
        transaction: () => {
          const transaction = { error: null, oncomplete: null, onabort: null, onerror: null }
          return {
            ...transaction,
            objectStore: () => ({
              get: (key) => {
                const req = { result: idbFiles.get(key) }
                queueMicrotask(() => transaction.oncomplete?.())
                return req
              },
              put: (value, key) => {
                idbFiles.set(key, value)
                const req = { result: key }
                queueMicrotask(() => transaction.oncomplete?.())
                return req
              },
              delete: (key) => {
                idbFiles.delete(key)
                const req = { result: undefined }
                queueMicrotask(() => transaction.oncomplete?.())
                return req
              },
            }),
            set oncomplete(fn) { transaction.oncomplete = fn },
            set onabort(fn) { transaction.onabort = fn },
            set onerror(fn) { transaction.onerror = fn },
          }
        },
        close: () => {},
      },
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
    }
    queueMicrotask(() => request.onsuccess?.())
    return request
  },
}

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())

const { fontStore, chooseFont, importFont, resetFonts } = await server.ssrLoadModule('/src/store/fontStore.ts')

const tick = () => new Promise((resolve) => setTimeout(resolve, 20))

beforeEach(() => {
  loadHandler = async () => {}
  storage.clear()
  idbFiles.clear()
  cssVars.clear()
  fontSet.clear()
  resetFonts()
})

test('fontStore preserves lyrics inherit preference and clears files on resetFonts', async () => {
  await tick()
  await importFont('ui', {
    name: 'custom-ui.woff2',
    size: 4,
    arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
  })
  await importFont('lyrics', {
    name: 'custom-lyrics.ttf',
    size: 4,
    arrayBuffer: async () => new Uint8Array([5, 6, 7, 8]).buffer,
  })

  assert.equal(fontSet.size, 2)
  assert.equal(idbFiles.size, 2)
  assert.match(cssVars.get('--am-font-lyrics') ?? '', /cTunes-lyrics/)

  chooseFont('lyrics', 'inherit')
  assert.equal(cssVars.get('--am-font-lyrics'), 'var(--am-font-ui)')

  storage.set('netease_player_fonts', JSON.stringify({
    ui: 'file',
    lyrics: 'inherit',
    files: { ui: { name: 'custom-ui.woff2', id: 'keep-id' } },
  }))
  window.dispatchEvent({ type: 'storage', key: 'netease_player_fonts' })
  assert.equal(fontStore.getState().choices.lyrics, 'inherit')
  assert.equal(fontStore.getState().choices.ui, 'file')

  resetFonts()
  await tick()

  assert.deepEqual(fontStore.getState().choices, { ui: 'auto', lyrics: 'inherit' })
  assert.deepEqual(fontStore.getState().files, {})
  assert.deepEqual(fontStore.getState().missing, {})
  assert.equal(fontSet.size, 0)
  assert.equal(idbFiles.size, 0)
  assert.equal(cssVars.get('--am-font-lyrics'), 'var(--am-font-ui)')
})

test('fontStore ignores stale restoreFile failure or completion after resetFonts', async () => {
  const bytes = new Uint8Array([9, 8, 7, 6]).buffer
  for (const shouldReject of [true, false]) {
    idbFiles.set('ui', bytes)
    let settleLoad
    loadHandler = () => new Promise((resolve, reject) => {
      settleLoad = shouldReject ? reject : resolve
    })

    storage.set('netease_player_fonts', JSON.stringify({
      ui: 'file',
      lyrics: 'inherit',
      files: { ui: { name: 'slow.ttf', id: `pending-${String(shouldReject)}` } },
    }))
    window.dispatchEvent({ type: 'storage', key: 'netease_player_fonts' })
    await tick()

    resetFonts()
    if (shouldReject) {
      settleLoad(new Error('corrupt'))
    } else {
      settleLoad()
    }
    await tick()

    assert.equal(fontStore.getState().choices.ui, 'auto')
    assert.deepEqual(fontStore.getState().missing, {})
    assert.equal(fontSet.size, 0)
  }
})
