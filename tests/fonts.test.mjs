import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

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
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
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
