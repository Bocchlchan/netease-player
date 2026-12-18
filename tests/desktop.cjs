// Run the production bundle in a hidden Electron window with an isolated profile.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')

if (!process.versions.electron) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ctunes-test-'))
  try {
    const result = spawnSync(require('electron'), [__filename, '--user-data-dir=' + profile], {
      stdio: 'inherit', windowsHide: true, timeout: 45000,
    })
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 })
  }
} else {
  const { app } = require('electron')
  const profile = app.commandLine.getSwitchValue('user-data-dir')
  assert.ok(profile && path.basename(profile).startsWith('ctunes-test-'))
  app.setPath('userData', profile)
  app.setPath('downloads', profile)
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
  app.commandLine.appendSwitch('mute-audio')
  app.whenReady().then(run).then(() => app.exit(0)).catch((err) => {
    console.error(err)
    app.exit(1)
  })
}

function silentWav() {
  const data = Buffer.alloc(44 + 8000 * 2 * 30)
  data.write('RIFF')
  data.writeUInt32LE(data.length - 8, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(8000, 24)
  data.writeUInt32LE(16000, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(data.length - 44, 40)
  return 'data:audio/wav;base64,' + data.toString('base64')
}

function createLocalTrack(dir) {
  // A minimal ID3v2.3 tag with a byte-order mark, a big-endian artist and a UTF-8 album.
  const frame = (name, encoding, bytes) => {
    const header = Buffer.alloc(11)
    header.write(name)
    header.writeUInt32BE(1 + bytes.length, 4)
    header[10] = encoding
    return Buffer.concat([header, bytes])
  }
  const tag = Buffer.concat([
    frame('TIT2', 1, Buffer.from('\ufeff本地曲目', 'utf16le')),
    frame('TPE1', 2, Buffer.from('测试歌手', 'utf16le').swap16()),
    frame('TALB', 3, Buffer.from('测试专辑')),
  ])
  assert.ok(tag.length < 128)
  const header = Buffer.from([73, 68, 51, 3, 0, 0, 0, 0, 0, tag.length])
  fs.writeFileSync(path.join(dir, 'offline.mp3'), Buffer.concat([header, tag]))
  fs.writeFileSync(path.join(dir, 'offline.lrc'), Buffer.from('\ufeff[00:00]本地歌词', 'utf16le').swap16())
}

async function run() {
  const { app, BrowserWindow, ipcMain, session } = require('electron')
  const win = new BrowserWindow({
    width: 1160, height: 780, show: false,
    webPreferences: {
      preload: path.resolve(__dirname, '../electron/preload.cjs'),
      nodeIntegration: false, contextIsolation: true, backgroundThrottling: false,
    },
  })
  const errors = []
  win.webContents.on('console-message', (details) => {
    if (details.level === 'error') errors.push(details.message)
  })
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] },
    (_details, callback) => callback({ cancel: true }))
  globalThis.fetch = async () => { throw new Error('Network disabled in desktop tests') }

  require('../electron/config.cjs').registerSettingsIpc('hardware')
  let fontRequests = 0
  let allowDownload = false
  require('../electron/fonts.cjs').registerFontIpc(async (url) => {
    fontRequests++
    if (!allowDownload) throw new Error('Simulated offline startup')
    return new Response(fs.readFileSync(path.join(__dirname, '../src/assets/fonts', path.basename(url))))
  })
  require('../electron/library.cjs').registerLibraryIpc()
  require('../electron/lyrics.cjs').registerLyricsIpc()
  require('../electron/desktop.cjs').registerDesktopControls({ getMainWindow: () => win })
  require('../electron/netease.cjs').registerNeteaseIpc()
  ipcMain.handle('window:isMaximized', () => false)
  ipcMain.handle('app:set-power-save', () => true)
  ipcMain.removeHandler('netease:post')
  for (const name of ['netease:eapiPost', 'netease:getCheckToken']) ipcMain.removeHandler(name)
  ipcMain.handle('netease:getCheckToken', () => '')
  let loggedIn = false
  let dualRoom = false
  const dualReports = []
  const roomPlaySongInfo = {
    playSong: { songId: 22, songBizId: 'song-22' },
    playedTime: 4000, songDuration: 30000, version: 1,
  }
  ipcMain.handle('netease:eapiPost', (_event, _host, route, payload) => {
    if (route.endsWith('/song/chorus')) {
      return { code: 200, chorus: [{ id: 11, startTime: 8000, endTime: 20000 }] }
    }
    if (route.endsWith('/v1/radio/get')) {
      const songName = payload?.mode === 'FAMILIAR' ? '熟悉红心测试曲' : '默认漫游测试曲'
      return { code: 200, data: [{ id: 33, name: songName, dt: 30000 }] }
    }
    if (route.endsWith('/listen/data/today/song/play/rank')) {
      return {
        code: 200,
        data: {
          todaySongPlayCount: 5,
          playRankList: [{ songId: 11, songName: 'Smoke track', artistName: 'Offline Artist', playCount: 5 }],
        },
      }
    }
    if (route.endsWith('/first/listen/info')) {
      return {
        code: 200,
        data: {
          musicFirstListenDto: { date: '2021-05-18' },
          musicTotalPlayDto: { playCount: 88, duration: 210 },
          musicPlayMostDto: { date: '2022-06-01', mostPlayedCount: 14 },
        },
      }
    }
    if (route.endsWith('/about/block/page')) {
      return {
        code: 200,
        data: {
          blocks: [
            {
              code: 'SONG_PLAY_ABOUT_SONG_BASIC',
              creatives: [
                {
                  creativeType: 'songTag',
                  resources: [{ uiElement: { mainTitle: { title: '流行-华语流行' } } }],
                },
              ],
            },
          ],
        },
      }
    }
    if (route.endsWith('/song/red/count')) {
      return { code: 200, data: { count: 12000, countDesc: '1w+' } }
    }
    if (dualRoom) {
      if (route.endsWith('/together/status/get')) {
        return { code: 200, data: { inRoom: true, roomInfo: { roomId: 'dual-1' } } }
      }
      if (route.endsWith('/sync/playlist/get')) return { code: 200, data: {
        playlist: { displayList: [11, 22] },
        playCommand: { type: 'GOTO', songId: 11, playStatus: 'PLAY', progress: 9000, serverSeq: 1 },
      } }
      if (route.endsWith('/report')) dualReports.push(route)
      return { code: 200, data: {} }
    }
    if (route.endsWith('/multi/match/status/get')) {
      return { code: 200, data: { multiLtRoomSnapshot: { roomId: 'room-1', roomPlaySongInfo } } }
    }
    if (route.endsWith('/multi/match/heartbeat')) return { code: 200, data: { roomPlaySongInfo } }
    return { code: 200, data: {} }
  })

  const playlist = { id: 1, name: 'Smoke playlist', tracks: [{ id: 11, name: 'Smoke track', dt: 30000 }] }
  ipcMain.handle('netease:post', (_event, route) => {
    switch (route.split('?')[0]) {
      case '/weapi/personalized/playlist': return { result: [playlist] }
      case '/weapi/v6/playlist/detail': return { playlist }
      case '/weapi/song/enhance/player/url/v1': return { data: [{ url: silentWav(), type: 'wav' }] }
      case '/weapi/song/music/detail/get': return { code: 200, data: { h: {} } }
      case '/weapi/song/lyric/v1': return { lrc: { lyric: '[00:00.00]离线歌词测试' } }
      case '/weapi/w/nuser/account/get':
        return loggedIn ? { profile: { userId: 1, nickname: 'Offline user' } } : {}
      case '/weapi/v3/discovery/recommend/songs':
        return { data: { dailySongs: [{ id: 101, name: '今日日推', dt: 30000 }] } }
      case '/weapi/discovery/recommend/songs/history/recent':
        return { code: 200, data: { dates: ['2026-12-17', '2026-12-16'] } }
      case '/weapi/discovery/recommend/songs/history/detail':
        return { code: 200, data: { songs: [{ id: 102, name: '往日推荐曲目', dt: 30000 }] } }
      case '/weapi/v1/play/record':
        return { code: 200, weekData: [{ song: { id: 11, name: 'Smoke track', dt: 30000 }, playCount: 12 }], allData: [] }
      case '/weapi/vipmusic/newrecord/weekflow':
        return {
          code: 200,
          data: {
            totalTime: 7200,
            detail: [
              {
                rowKey: 'w1',
                data: {
                  weekRange: '2026.12.01 - 2026.12.07',
                  listenDuration: 3600,
                  topSong: { songId: 11, songName: 'Smoke track', playCount: 12 },
                },
              },
            ],
          },
        }
      case '/weapi/v1/user/detail/1':
        return { code: 200, level: 9, listenSongs: 3210, profile: { userId: 1, nickname: 'Offline user' } }
      case '/weapi/v3/song/detail': return { songs: [{ id: 22, name: 'Room track', dt: 30000 }] }
      case '/weapi/login/qrcode/client/login':
        loggedIn = true
        return { code: 803 }
      case '/weapi/login/qrcode/unikey': return { unikey: 'offline-only' }
      default: return {}
    }
  })

  await win.loadFile(path.resolve(__dirname, '../dist/index.html'))
  const evaluate = (code) => win.webContents.executeJavaScript(code, true)
  const waitFor = async (check) => {
    const deadline = Date.now() + 5000
    while (!(await evaluate(check))) {
      if (Date.now() > deadline) {
        const text = await evaluate('document.body.innerText.slice(0, 450)')
        throw new Error('Timed out waiting for ' + check + '\n' + text + '\n' + errors.join('\n'))
      }
      await delay(40)
    }
  }
  const visible = (text) => waitFor('document.body.innerText.includes(' + JSON.stringify(text) + ')')
  const click = (selector) => waitFor('(() => { const el = ' + selector + '; if (!el) return false; el.click(); return true })()')
  const clickButton = (text) => click('[...document.querySelectorAll("button")].find(b => b.innerText.trim() === ' + JSON.stringify(text) + ')')
  const clickTitle = (title) => click('document.querySelector(' + JSON.stringify('[title="' + title + '"]') + ')')

  await visible('Smoke playlist')
  await evaluate('window.electronAPI.updateDesktopLyricStyle({ fontSize: 32, showTranslation: false })')
  await evaluate('window.electronAPI.setDesktopLyricLocked(true)')
  assert.deepEqual(await evaluate('window.electronAPI.getDesktopConfig().then(c => c.desktopLyricStyle)'), {
    fontSize: 32, colorIndex: 0, showTranslation: false, locked: true,
  })
  await evaluate('window.electronAPI.setDesktopLyricLocked(false)')
  await clickButton('音乐')
  await clickButton('偏好设置')
  await visible('自动刮削歌词')
  await visible('歌词页音质规格徽标')
  await visible('歌词页回忆坐标徽标')
  await visible('苹方载入失败')
  const fontOf = (selector) => evaluate('getComputedStyle(document.querySelector(' + JSON.stringify(selector) + ')).fontFamily')
  const select = async (target, value) => {
    const result = await evaluate(`(() => {
      const el = document.getElementById('font-' + ${JSON.stringify(target)})
      el.value = ${JSON.stringify(value)}
      el.dispatchEvent(new Event('change', { bubbles: true }))
      return el.value
    })()`)
    assert.equal(result, value)
  }
  assert.match(await fontOf('body'), /^"Microsoft YaHei"/)
  await select('lyrics', 'local:Arial')
  allowDownload = true
  await clickButton('重试')
  await visible('苹方已缓存')
  assert.match(await fontOf('body'), /cTunes PingFang SC/)
  assert.equal(fontRequests, 6)
  assert.ok(await evaluate("document.querySelector('#font-ui').options.length > 1"))
  const lyric = new BrowserWindow({
    show: false,
    webPreferences: { preload: path.resolve(__dirname, '../electron/preload.cjs'), backgroundThrottling: false },
  })
  await lyric.loadFile(path.resolve(__dirname, '../dist/electron/desktop-lyric.html'))
  const expectLyricFont = async (family) => {
    const deadline = Date.now() + 5000
    while (true) {
      const name = await lyric.webContents.executeJavaScript("getComputedStyle(document.querySelector('.lyric-stage')).fontFamily")
      if (name.includes(family)) break
      if (Date.now() > deadline) throw new Error('Expected ' + family + ', got ' + name)
      await delay(40)
    }
  }
  await expectLyricFont('Arial')
  await select('ui', 'local:Arial')
  await select('lyrics', 'inherit')
  await select('ui', 'local:Microsoft YaHei')
  await expectLyricFont('Microsoft YaHei')
  await clickButton('恢复默认字体')
  await waitFor("getComputedStyle(document.body).fontFamily.includes('cTunes PingFang SC')")
  await expectLyricFont('cTunes PingFang SC')
  await evaluate(`(async () => {
    const [font] = await window.electronAPI.prepareFonts()
    const bytes = await (await fetch(font.url)).arrayBuffer()
    const files = new DataTransfer()
    files.items.add(new File([bytes], 'test.woff2'))
    const input = document.querySelectorAll('input[type=file]')[1]
    input.files = files.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await waitFor("document.getElementById('font-lyrics').value === 'file'")
  await expectLyricFont('cTunes-lyrics')
  await lyric.loadFile(path.resolve(__dirname, '../dist/electron/desktop-lyric.html'))
  await expectLyricFont('cTunes-lyrics')
  await select('lyrics', 'inherit')
  await expectLyricFont('cTunes PingFang SC')
  await select('lyrics', 'file')
  await expectLyricFont('cTunes-lyrics')
  await select('lyrics', 'local:Arial')
  assert.equal(fontRequests, 6)
  lyric.destroy()
  await clickButton('播放与视频')
  await visible('切换界面时小窗播放 MV')
  await clickButton('下载与存储')
  await visible('默认下载音质')
  assert.equal(await evaluate("document.body.innerText.includes('切换界面时小窗播放 MV')"), false)
  await clickButton('音乐')
  await clickButton('下载管理')
  await visible('已下载音乐')
  await clickButton('下载')
  await clickButton('本地音乐')
  await visible('当前目录暂无本地音频文件')
  const musicDir = await evaluate('window.electronAPI.getDownloadDir()')
  assert.equal(musicDir, path.join(app.getPath('userData'), 'NetEaseMusic'))
  createLocalTrack(musicDir)
  const [local] = await evaluate('window.electronAPI.listDownloads()')
  assert.deepEqual([local.title, local.artist, local.album], ['本地曲目', '测试歌手', '测试专辑'])
  const localLyrics = await evaluate('window.electronAPI.readLocalLrc(' + JSON.stringify(local.filePath) + ')')
  assert.equal(localLyrics.lrc, '[00:00]本地歌词')
  await clickButton('为你推荐')
  await visible('Smoke playlist')
  await click('[...document.querySelectorAll("main *")].find(el => el.textContent === "Smoke playlist")')
  await visible('Smoke track')
  await clickButton('播放')
  await waitFor("[...document.querySelectorAll('audio')].some(a => a.currentTime > 0 && !a.paused)")
  await clickTitle('点击展开/收起歌词')
  await visible('离线歌词测试')
  assert.match(await fontOf('.am-lyric-surface'), /^Arial/)
  assert.match(await fontOf('body'), /cTunes PingFang SC/)
  await clickTitle('点击展开/收起歌词')
  await clickTitle('暂停')
  await clickTitle('当前播放列表')
  await visible('清空')
  await clickTitle('一起听')
  await visible('登录后开启一起听')
  await clickTitle('一起听')
  await clickButton('登录')
  await visible('登录网易云音乐')
  await waitFor("document.querySelector('img[alt=登录二维码]')?.complete")
  await visible('Room track')
  await waitFor("[...document.querySelectorAll('audio')].some(a => a.currentTime >= 4 && !a.paused)")
  await clickTitle('一起听（房间中）')
  await visible('待播列表为空')
  await clickButton('已播')
  await visible('暂无已播歌曲记录')
  dualRoom = true
  await clickTitle('刷新房间状态')
  await visible('双人同步房')
  await waitFor("[...document.querySelectorAll('audio')].some(a => a.currentTime >= 9 && !a.paused)")
  assert.deepEqual(dualReports, [])
  await clickButton('结束 / 退出一起听')
  await visible('创建一起听房间')
  await clickTitle('点击展开/收起歌词')
  await visible('初听 2021.05.18')
  await visible('副歌 0:08')
  await clickButton('海报')
  await visible('沉浸流光')
  await visible('极简白纸')
  await evaluate('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))')
  await waitFor("!document.body.innerText.includes('沉浸流光')")
  await clickButton('回忆')
  await visible('第一次听这首歌')
  await visible('2021 年 5 月 18 日')
  await visible('88 次')
  await visible('流行-华语流行')
  await evaluate('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))')
  await waitFor("!document.body.innerText.includes('第一次听这首歌')")
  await clickTitle('点击展开/收起歌词')
  await clickButton('为你推荐')
  await clickButton('每日推荐')
  await visible('今日日推')
  await visible('12/17')
  await click('[...document.querySelectorAll("button")].find(b => b.innerText.includes("12/17"))')
  await visible('往日推荐曲目')
  await clickButton('漫游')
  await visible('默认漫游测试曲')
  await clickButton('熟悉红心')
  await visible('熟悉红心测试曲')
  await click('[...document.querySelectorAll("button")].find(b => b.innerText.trim() === "Offline user")')
  await clickButton('个人主页')
  await visible('累计听歌')
  await clickButton('黑胶时光机')
  await visible('3,210 首')
  await visible('今日单曲循环排行')
  await visible('2026.12.01 - 2026.12.07')
  await clickButton('音乐')
  await clickButton('偏好设置')
  await click('document.querySelector(\'[aria-label="歌词页音质规格徽标"]\')')
  await click('document.querySelector(\'[aria-label="歌词页回忆坐标徽标"]\')')
  await clickTitle('点击展开/收起歌词')
  await visible('副歌 0:08')
  assert.equal(await evaluate("document.body.innerText.includes('初听 2021.05.18')"), false)
  await clickTitle('点击展开/收起歌词')
  assert.deepEqual(errors, [])
  console.log('Desktop smoke passed: settings, downloads, local music, playlist, audio, lyrics, queue, two-person and multi-user rooms, login.')
}
