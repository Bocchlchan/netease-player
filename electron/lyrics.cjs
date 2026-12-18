const { ipcMain, net } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { getLocalMusicDirs } = require('./library.cjs')

function decodeLrcBuffer(buf) {
  if (!buf || buf.length === 0) return ''
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf)
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    try {
      return new TextDecoder('gb18030').decode(buf)
    } catch {
      return buf.toString('utf8')
    }
  }
}

function readLocalLrcForAudio(audioPath) {
  if (!audioPath || typeof audioPath !== 'string') return { ok: false, lrc: '' }
  const resolvedAudio = path.resolve(audioPath)
  const resolvedDir = path.dirname(resolvedAudio)
  const allowed = getLocalMusicDirs().some((dir) => {
    const baseDir = path.resolve(dir)
    const rel = path.relative(baseDir, resolvedDir)
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
  })
  if (!allowed) return { ok: false, lrc: '' }

  const stem = path.basename(resolvedAudio, path.extname(resolvedAudio))
  let targetLrc = path.join(resolvedDir, `${stem}.lrc`)
  if (!fs.existsSync(targetLrc)) {
    try {
      const targetNameLower = `${stem}.lrc`.toLowerCase()
      const entries = fs.readdirSync(resolvedDir, { withFileTypes: true })
      const hit = entries.find((e) => e.isFile() && e.name.toLowerCase() === targetNameLower)
      if (!hit) return { ok: false, lrc: '' }
      targetLrc = path.join(resolvedDir, hit.name)
    } catch {
      return { ok: false, lrc: '' }
    }
  }

  try {
    const buf = fs.readFileSync(targetLrc)
    const lrc = decodeLrcBuffer(buf).trim()
    return lrc ? { ok: true, lrc, fileName: path.basename(targetLrc) } : { ok: false, lrc: '' }
  } catch {
    return { ok: false, lrc: '' }
  }
}

async function fetchJsonWithTimeout(url, timeoutMs = 4800, headers = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const doFetch = net && typeof net.fetch === 'function' ? net.fetch.bind(net) : fetch
  try {
    const res = await doFetch(url, {
      headers: {
        'User-Agent': 'cTunes/1.0.0',
        ...headers,
      },
      signal: controller.signal,
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function unescapeLrcEntities(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

async function scrapeKugouCandidates(title, artist, durationSec) {
  const keyword = [title, artist].filter(Boolean).join(' ').trim()
  if (!keyword) return []

  const searchUrl = `https://mobileservice.kugou.com/api/v3/search/song?format=json&keyword=${encodeURIComponent(keyword)}&page=1&pagesize=8&showtype=1`
  const searchData = await fetchJsonWithTimeout(searchUrl)
  const list = Array.isArray(searchData?.data?.info) ? searchData.data.info : []
  if (list.length === 0) return []

  const normArtist = String(artist || '').toLowerCase().replace(/\s+/g, '')
  const ranked = list
    .filter((item) => item && item.hash)
    .map((item) => {
      const dur = Number(item.duration || 0)
      const durPenalty = durationSec > 0 && dur > 0 ? Math.abs(dur - durationSec) : 0
      const singerNorm = String(item.singername || '').toLowerCase().replace(/\s+/g, '')
      const songNorm = String(item.songname || '').toLowerCase().replace(/\s+/g, '')
      const artistMatched =
        normArtist &&
        (singerNorm.includes(normArtist) ||
          normArtist.includes(singerNorm) ||
          songNorm.includes(normArtist))
      const rankCost = durPenalty - (artistMatched ? 1000 : 0)
      return { item, rankCost }
    })
    .sort((a, b) => a.rankCost - b.rankCost)
    .slice(0, 3)

  const results = []
  for (const { item } of ranked) {
    const durMs = Math.max(0, Math.round(Number(item.duration || 0) * 1000))
    const candUrl = `https://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=${encodeURIComponent(keyword)}&duration=${durMs}&hash=${encodeURIComponent(item.hash)}`
    const candData = await fetchJsonWithTimeout(candUrl)
    const cands = Array.isArray(candData?.candidates) ? candData.candidates.slice(0, 2) : []
    for (const cand of cands) {
      if (!cand?.id || !cand?.accesskey) continue
      const dlUrl = `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(cand.id)}&accesskey=${encodeURIComponent(cand.accesskey)}&fmt=lrc&charset=utf8`
      const dlData = await fetchJsonWithTimeout(dlUrl)
      if (!dlData?.content) continue
      const rawLrc = unescapeLrcEntities(Buffer.from(dlData.content, 'base64').toString('utf8'))
      if (!rawLrc.trim()) continue
      results.push({
        source: 'kugou',
        sourceLabel: '酷狗音乐',
        title: String(item.songname || cand.song || title),
        artist: String(item.singername || cand.singer || artist),
        durationSec: Number(item.duration || Math.round(Number(cand.duration || 0) / 1000) || 0),
        lrc: rawLrc,
      })
      break
    }
  }
  return results
}

async function scrapeLrclibCandidates(title, artist) {
  if (!title) return []
  const urls = []
  if (artist) {
    urls.push(
      `https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}`,
    )
  }
  const q = [title, artist].filter(Boolean).join(' ').trim()
  urls.push(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`)

  const seenIds = new Set()
  const results = []
  for (const url of urls) {
    const data = await fetchJsonWithTimeout(url)
    if (!Array.isArray(data) || data.length === 0) continue
    for (const item of data.slice(0, 8)) {
      if (!item || typeof item.syncedLyrics !== 'string' || !item.syncedLyrics.trim()) continue
      if (seenIds.has(item.id)) continue
      seenIds.add(item.id)
      results.push({
        source: 'lrclib',
        sourceLabel: 'LRCLIB',
        title: String(item.trackName || title),
        artist: String(item.artistName || ''),
        durationSec: Number(item.duration || 0),
        lrc: unescapeLrcEntities(item.syncedLyrics),
      })
    }
    if (results.length >= 3) break
  }
  return results
}

async function translateChunkWithBing(texts, targetLang = 'zh-Hans') {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 7000)
  const doFetch = net && typeof net.fetch === 'function' ? net.fetch.bind(net) : fetch
  try {
    const res = await doFetch(
      `https://edge.microsoft.com/translate/translatetext?from=&to=${encodeURIComponent(targetLang)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
        },
        body: JSON.stringify(texts),
        signal: controller.signal,
      },
    )
    if (!res.ok) return null
    const data = await res.json()
    if (!Array.isArray(data) || data.length !== texts.length) return null
    return data.map((entry) => ({
      text: String(entry?.translations?.[0]?.text || ''),
      detectedLang: String(entry?.detectedLanguage?.language || ''),
    }))
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function registerLyricsIpc() {
  ipcMain.handle('lyric:readLocalLrc', (_event, audioPath) => readLocalLrcForAudio(audioPath))

  ipcMain.handle('lyric:scrapeExternal', async (_event, params) => {
    const title = String(params?.title || '').trim()
    const artist = String(params?.artist || '').trim()
    const durationSec = Number(params?.durationSec || 0)
    const sources = params?.sources || {}
    if (!title) return { ok: true, candidates: [] }

    const tasks = []
    if (sources.kugou !== false) {
      tasks.push(scrapeKugouCandidates(title, artist, durationSec))
    }
    if (sources.lrclib !== false) {
      tasks.push(scrapeLrclibCandidates(title, artist))
    }
    const settled = await Promise.allSettled(tasks)
    const candidates = []
    for (const res of settled) {
      if (res.status === 'fulfilled' && Array.isArray(res.value)) {
        candidates.push(...res.value)
      }
    }
    return { ok: true, candidates }
  })

  ipcMain.handle('lyric:translateBing', async (_event, params) => {
    const rawTexts = Array.isArray(params?.texts)
      ? params.texts.map((t) => String(t ?? ''))
      : []
    const targetLang = String(params?.to || 'zh-Hans')
    if (rawTexts.length === 0) return { ok: true, items: [] }

    const chunks = []
    let cur = []
    let curChars = 0
    for (const line of rawTexts) {
      const clipped = line.slice(0, 400)
      if (cur.length >= 35 || (cur.length > 0 && curChars + clipped.length > 2400)) {
        chunks.push(cur)
        cur = []
        curChars = 0
      }
      cur.push(clipped)
      curChars += clipped.length
    }
    if (cur.length > 0) chunks.push(cur)

    const items = []
    for (const chunk of chunks) {
      const translated = await translateChunkWithBing(chunk, targetLang)
      if (!translated) {
        return { ok: false, items: [] }
      }
      items.push(...translated)
    }
    return { ok: true, items }
  })
}

module.exports = { registerLyricsIpc }
