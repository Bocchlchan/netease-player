import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())

const { usePlayerStore: player } = await server.ssrLoadModule('/src/store/playerStore.ts')
const { getSongCover } = await server.ssrLoadModule('/src/api/types.ts')
const { formatAudioInfo } = await server.ssrLoadModule('/src/core/audioInfo.ts')
const { isRemoteHttpUrl } = await server.ssrLoadModule('/src/core/imageLoader.ts')
const settle = () => new Promise((resolve) => setImmediate(resolve))

beforeEach(() => {
  globalThis.window = { __TAURI_INTERNALS__: {}, __CTUNES_MEDIA_URL__: 'http://127.0.0.1:12345/media/test-token', electronAPI: {}, setTimeout, clearTimeout }
  player.setState({
    ...player.getInitialState(),
    adaptiveThemeEnabled: false,
    autoScrapeLyricEnabled: false,
    autoTranslateLyricEnabled: false,
    lyricScrapeNotifyEnabled: false,
  }, true)
})

test('离线播放优先使用内嵌封面和歌词，保留专辑、音质、时长与原曲编号', async () => {
  const path = '/Users/music/本地音乐/A & B #1.flac'
  window.electronAPI.readLocalLyrics = async (filePath) => {
    assert.equal(filePath, path)
    return '[00:01.25]内嵌歌词'
  }
  player.getState().playLocalFile(path, '歌曲', '歌手', 'FLAC', 1048576, '专辑', {
    hasCover: true, coverUrl: 'https://example.invalid/online.jpg', hasLyrics: true,
    songId: 104, artistId: 113, albumId: 126, date: '2022-09-01', track: 5,
    br: 1411200, level: 'lossless', sr: 44100, bitDepth: 16, durationMs: 184250,
  })
  await settle()
  const { currentSong, audioUrl, audioInfo, actualLevel, duration, lyrics } = player.getState()
  assert.ok(currentSong.id < 0)
  assert.equal(currentSong.neteaseId, 104)
  assert.equal(currentSong.artists[0].id, 113)
  assert.equal(currentSong.al.id, 126)
  assert.equal(currentSong.al.name, '专辑')
  assert.equal(currentSong.no, 5)
  assert.equal(currentSong.publishTime, Date.parse('2022-09-01'))
  assert.equal(duration, 184.25)
  assert.equal(actualLevel, 'lossless')
  assert.equal(formatAudioInfo(audioInfo, true), 'FLAC · 1411 kbps · 16 bit · 44.1 kHz · 1.0 MB')
  assert.equal(new URL(audioUrl).pathname, '/media/test-token')
  assert.equal(new URL(audioUrl).searchParams.get('path'), path)
  const cover = getSongCover(currentSong, '400y400')
  assert.equal(isRemoteHttpUrl(cover), false)
  assert.equal(new URL(cover).protocol, 'ctunes-asset:')
  assert.equal(new URL(cover).hostname, 'localhost')
  assert.equal(new URL(cover).pathname, '/cover')
  assert.equal(new URL(cover).searchParams.get('path'), path)
  assert.equal(new URL(cover).searchParams.get('v'), '1048576')
  assert.equal(getSongCover(currentSong, '100y100'), cover)
  assert.deepEqual(lyrics, [{ time: 1.25, text: '内嵌歌词' }])
})

test('切换本地歌曲后忽略迟到的内嵌歌词，未嵌入封面时使用下载记录中的图片', async () => {
  const first = Promise.withResolvers()
  window.electronAPI.readLocalLyrics = () => first.promise
  const { playLocalFile } = player.getState()
  playLocalFile('D:/1.flac', '甲', '歌手', 'FLAC', 123, '专辑', { hasCover: true, hasLyrics: true })
  window.electronAPI.readLocalLyrics = async () => '[2000,500](2000,500,0)乙'
  playLocalFile('D:/2.mp3', '乙', '歌手', 'MP3', 321, undefined, {
    coverUrl: 'https://p1.music.126.net/test.jpg', hasLyrics: true,
  })
  first.resolve('[00:01.00]甲')
  await settle()
  const { lyrics, currentSong, audioInfo, isScrapingLyric } = player.getState()
  assert.equal(lyrics[0].words[0].text, '乙')
  assert.equal(isScrapingLyric, false)
  assert.equal(isRemoteHttpUrl(getSongCover(currentSong)), true)
  assert.equal(formatAudioInfo(audioInfo), 'MP3')
})

test('内嵌歌词无时间戳时按设置回退到同名 LRC，再按已知曲目编号获取歌词', async () => {
  player.setState({
    autoScrapeLyricEnabled: true,
    lyricScrapeSources: { local: true, netease: true, kugou: false, lrclib: false },
  })
  const requests = []
  window.electronAPI.neteasePost = async (path) => {
    requests.push(path)
    return { lrc: { lyric: '[00:05.00]原曲歌词' } }
  }
  window.electronAPI.readLocalLyrics = async () => '没有时间戳'
  window.electronAPI.readLocalLrc = async () => ({ ok: true, lrc: '[00:03.00]本地 LRC' })
  const { playLocalFile } = player.getState()
  const details = { durationMs: 100000, hasLyrics: true, songId: 123 }
  playLocalFile('D:/3.mp3', '丙', '歌手', 'MP3', 321, '专辑', details)
  await settle()
  assert.equal(player.getState().lyrics[0].text, '本地 LRC')
  assert.deepEqual(requests, [])
  window.electronAPI.readLocalLyrics = async () => { throw new Error('读取失败') }
  window.electronAPI.readLocalLrc = async () => ({ ok: false })
  playLocalFile('D:/4.mp3', '丁', '歌手', 'MP3', 321, '专辑', details)
  await settle()
  assert.equal(player.getState().lyrics[0].text, '原曲歌词')
  assert.deepEqual(requests, ['/weapi/song/lyric/v1'])
})
