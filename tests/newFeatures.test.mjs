import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

const storageMap = new Map()
globalThis.localStorage = {
  getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
  setItem: (k, v) => {
    storageMap.set(String(k), String(v))
  },
  removeItem: (k) => {
    storageMap.delete(String(k))
  },
  clear: () => storageMap.clear(),
}

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())

const { getSavedLyricOffset, saveSongLyricOffset } = await server.ssrLoadModule(
  '/src/core/lyricOffsetStore.ts',
)
const { findDuplicateSongs, formatPlaylistExport } = await server.ssrLoadModule(
  '/src/core/playlistTools.ts',
)
const { buildSongUrlParams } = await server.ssrLoadModule('/src/api/catalog.ts')

beforeEach(() => {
  storageMap.clear()
})

test('lyricOffsetStore persists, clamps, ignores invalid IDs, and removes zeros', () => {
  assert.equal(getSavedLyricOffset(101), 0)
  assert.equal(getSavedLyricOffset(null), 0)

  saveSongLyricOffset(101, 1.54)
  assert.equal(getSavedLyricOffset(101), 1.5)

  saveSongLyricOffset(102, 99)
  assert.equal(getSavedLyricOffset(102), 10)

  saveSongLyricOffset(103, -25)
  assert.equal(getSavedLyricOffset(103), -10)

  saveSongLyricOffset(101, 0)
  assert.equal(getSavedLyricOffset(101), 0)
  const raw = JSON.parse(storageMap.get('netease_player_lyric_offsets') || '{}')
  assert.equal('101' in raw, false)
  assert.equal(raw['102'], 10)
  assert.equal(raw['103'], -10)

  saveSongLyricOffset(undefined, 2)
  assert.equal(Object.keys(JSON.parse(storageMap.get('netease_player_lyric_offsets'))).length, 2)
})

test('findDuplicateSongs detects same-ID and normalized title+artist duplicates', () => {
  const songs = [
    { id: 1, name: 'Night Song', ar: [{ id: 10, name: 'Alice' }], al: { id: 100, name: 'A1' }, dt: 185000 },
    { id: 1, name: 'Night Song', ar: [{ id: 10, name: 'Alice' }], al: { id: 100, name: 'A1' }, dt: 185000 },
    { id: 2, name: '  night   song ', ar: [{ id: 10, name: 'alice' }], al: { id: 101, name: 'A2' }, dt: 185000 },
    { id: 3, name: 'Daylight', ar: [{ id: 11, name: 'Bob' }], al: { id: 102, name: 'B1' }, dt: 210000 },
  ]
  const groups = findDuplicateSongs(songs)
  assert.equal(groups.length, 2)
  assert.equal(groups[0].reason, 'id')
  assert.equal(groups[0].duplicates.length, 1)
  assert.equal(groups[0].duplicates[0].index, 1)
  assert.equal(groups[1].reason, 'title')
  assert.equal(groups[1].duplicates.length, 1)
  assert.equal(groups[1].duplicates[0].song.id, 2)
})

test('formatPlaylistExport outputs valid txt, json, and m3u content', () => {
  const songs = [
    { id: 42, name: 'Test Track', ar: [{ id: 7, name: 'Tester' }], al: { id: 9, name: 'Demo' }, dt: 123400 },
  ]

  const txt = formatPlaylistExport('My List', songs, 'txt')
  assert.match(txt, /My List \(1 首\)/)
  assert.match(txt, /1\. Test Track - Tester — 《Demo》/)

  const jsonParsed = JSON.parse(formatPlaylistExport('My List', songs, 'json'))
  assert.equal(jsonParsed.name, 'My List')
  assert.equal(jsonParsed.count, 1)
  assert.equal(jsonParsed.tracks[0].id, 42)
  assert.equal(jsonParsed.tracks[0].durationSec, 123)
  assert.equal(jsonParsed.tracks[0].url, 'https://music.163.com/#/song?id=42')

  const m3u = formatPlaylistExport('My List', songs, 'm3u')
  assert.match(m3u, /^#EXTM3U\n#PLAYLIST:My List\n#EXTINF:123,Tester - Test Track\nhttps:\/\/music\.163\.com\/#\/song\?id=42$/)
})

test('buildSongUrlParams includes immerseType=c51 for sky and dolby effects for dolby', () => {
  assert.deepEqual(buildSongUrlParams(12345, 'sky'), {
    ids: '[12345]',
    level: 'sky',
    encodeType: 'flac',
    immerseType: 'c51',
  })
  assert.deepEqual(buildSongUrlParams(12345, 'jyeffect'), {
    ids: '[12345]',
    level: 'jyeffect',
    encodeType: 'flac',
  })
  assert.deepEqual(buildSongUrlParams(12345, 'dolby'), {
    ids: '[12345]',
    level: 'hires',
    effects: '["dolby"]',
    encodeType: 'mp4',
  })
})
