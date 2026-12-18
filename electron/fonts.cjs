const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { pathToFileURL } = require('node:url')

// Pin the revision and verify each weight before exposing it to either window.
const source = 'https://raw.githubusercontent.com/Bocchlchan/netease-player/b0cd8d9fde0f8197550f33d2f875728336366157/src/assets/fonts/'
const fallbackSource = 'https://raw.githubusercontent.com/Bocchlchan/netease-player/main/src/assets/fonts/'
const fonts = [
  { name: 'Regular', weight: '400', size: 5243184, sha256: 'fabe4031b34bdff17782010741f0c4f8a3317ffb7c5ec6cbee247f7a9430f6e1' },
  { name: 'Medium', weight: '500', size: 5312036, sha256: 'f739ed5cbe1039ecba230708844906e5c16bc4106b0a627b6da227307369289d' },
  { name: 'Semibold', weight: '600 700', size: 5140204, sha256: 'aa40b5f72b9e1dcb69a19dc88123c25736e80b41bda8dfa2b0c613c7601d43b5' },
]

function valid(bytes, font) {
  return bytes?.length === font.size && createHash('sha256').update(bytes).digest('hex') === font.sha256
}

async function fetchFontBytes(font, url, request) {
  const response = await request(url, {
    signal: AbortSignal.timeout(60000),
    credentials: 'omit',
    cache: 'no-store',
  })
  if (response.status === 404) {
    const err = new Error('Font not found: 404')
    err.code = 'FONT_404'
    throw err
  }
  if (!response.ok || !response.body) throw new Error('Font download failed: ' + response.status)
  const bytes = Buffer.alloc(font.size)
  let offset = 0
  for await (const chunk of response.body) {
    if (offset + chunk.length > bytes.length) {
      await response.body.cancel?.().catch(() => {})
      throw new Error('Unexpected font size')
    }
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  if (!valid(bytes.subarray(0, offset), font)) throw new Error('Font checksum mismatch')
  return bytes
}

async function download(font, filename, request) {
  try {
    return await fetchFontBytes(font, source + filename, request)
  } catch (error) {
    if (error?.code !== 'FONT_404') throw error
    return await fetchFontBytes(font, fallbackSource + filename, request)
  }
}

function createFontCache(dir, request) {
  const devBytesCache = new Map()

  async function prepare(font) {
    const filename = 'PingFangSC-' + font.name + '.woff2'
    const file = path.join(dir, filename)
    const cached = await fs.readFile(file).catch(() => null)
    if (!valid(cached, font)) {
      const bytes = await download(font, filename, request)
      const temp = file + '.part'
      try {
        await fs.writeFile(temp, bytes)
        await fs.rename(temp, file)
        devBytesCache.delete(filename)
      } finally {
        await fs.rm(temp, { force: true }).catch(() => {})
      }
    }
    return { url: pathToFileURL(file).href, weight: font.weight, filename }
  }

  let pending
  async function load() {
    if (!pending) {
      pending = (async () => {
        await fs.mkdir(dir, { recursive: true })
        // Finish all writes before a retry can start, even when one weight fails.
        const results = await Promise.allSettled(fonts.map(prepare))
        return results.map((result) => {
          if (result.status === 'rejected') throw result.reason
          return result.value
        })
      })().finally(() => { pending = undefined })
    }
    return pending
  }

  load.readBytes = async (face) => {
    const hit = devBytesCache.get(face.filename)
    if (hit) return hit
    const bytes = await fs.readFile(new URL(face.url))
    devBytesCache.set(face.filename, bytes)
    return bytes
  }
  return load
}

function registerFontIpc(request) {
  const { app, ipcMain, net } = require('electron')
  const load = createFontCache(path.join(app.getPath('userData'), 'fonts'), request ?? net.fetch.bind(net))
  ipcMain.handle('fonts:prepare', async (event) => {
    try {
      const faces = await load()
      const frameUrl = event.senderFrame?.url || ''
      if (frameUrl.startsWith('file:')) {
        return faces.map(({ url, weight }) => ({ url, weight }))
      }
      // Vite's HTTP origin cannot load a file: URL.
      return await Promise.all(faces.map(async (face) => ({
        bytes: await load.readBytes(face), weight: face.weight,
      })))
    } catch (error) {
      console.warn('Cloud fonts unavailable:', error.message)
      return null
    }
  })
}

module.exports = { createFontCache, registerFontIpc }
