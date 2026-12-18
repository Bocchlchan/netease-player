const { ipcMain, session } = require('electron')
const crypto = require('node:crypto')
const { loadConfig, saveConfig, loadCookies, saveCookies } = require('./config.cjs')

let cookieJar

const PC_APP_VER_WEAPI = '2.10.11.201538'
const PC_APP_VER_EAPI = '3.1.44.205670'
const PC_OS_VER = 'Microsoft-Windows-10-Home-China-build-22621-64bit'
const PC_CLIENT_SIGN =
  'A0:29:42:EA:F5:F6@@@303030305F303030305F303030305F303030315F363437395F413741305F464132305F304430462@@@@@@916b3d6e-c58d-47f7-a316-8f753e2a075a31244077e6f6945327b380d9d975dbb7'
const PC_DEFAULT_DEVICE_ID = '85AB8BCFA09AAC6B2AB29B93E50D6106B4F62F1D00FF20E0DCB8'
const PC_DEFAULT_NMTID = '00O32WKpzDkizLXCkO0in9gTPrjP8MAAAGJ3_q0hg'
const PC_DEFAULT_WNMCID = 'ymuzcu.1691681952443.01.0'
const PC_WEAPI_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.2 Safari/605.1.15'
const WATCHMAN_KEY = [31, 125, -12, 60, 32, 48]
const WATCHMAN_SALT_1 = 'dAWsBhCqtOaNLLJ25hBzWbqWXwiK99Wd'
const WATCHMAN_SALT_2 = 'WoeTpXnDDPhiAvsJUUIY3RdAo2PKaVwi'
const WATCHMAN_DEVICE_ID = 'Eyj1ZVEWep5ERQEFFVMuN0xNxLvKykXT'

function toSigned8(n) {
  return ((n & 0xff) << 24) >> 24
}

function generateWatchmanToken() {
  const nowMs = Date.now()
  const hi = Math.floor(nowMs / 4294967296)
  const lo = nowMs % 4294967296
  const cArr = [
    toSigned8(hi >> 24),
    toSigned8(hi >> 16),
    toSigned8(hi >> 8),
    toSigned8(hi),
    toSigned8(lo >> 24),
    toSigned8(lo >> 16),
    toSigned8(lo >> 8),
    toSigned8(lo),
  ]
  const rnd = crypto.randomBytes(8)
  const dRnd = Array.from(rnd, (b) => toSigned8(b))
  const editE = new Array(16)
  for (let g = 0; g < 16; g++) {
    const f = g >> 1
    if (g % 2 === 0) {
      editE[g] = toSigned8(
        ((dRnd[f] & 16) >> 4) |
          ((dRnd[f] & 32) >> 3) |
          ((dRnd[f] & 64) >> 2) |
          ((dRnd[f] & 128) >> 1) |
          ((cArr[f] & 16) >> 3) |
          ((cArr[f] & 32) >> 2) |
          ((cArr[f] & 64) >> 1) |
          (cArr[f] & 128),
      )
    } else {
      editE[g] = toSigned8(
        (dRnd[f] & 1) |
          ((dRnd[f] & 2) << 1) |
          ((dRnd[f] & 4) << 2) |
          ((dRnd[f] & 8) << 3) |
          ((cArr[f] & 1) << 1) |
          ((cArr[f] & 2) << 2) |
          ((cArr[f] & 4) << 3) |
          ((cArr[f] & 8) << 4),
      )
    }
  }
  const editHex = Buffer.from(editE.map((v) => v & 0xff)).toString('hex')
  const cHashHex = crypto
    .createHash('md5')
    .update(editHex + WATCHMAN_SALT_1)
    .digest('hex')
  const otp = Buffer.from(cHashHex.slice(0, 16) + editHex, 'hex').toString('base64')
  const tHex = crypto
    .createHash('md5')
    .update('1' + WATCHMAN_DEVICE_ID + otp + WATCHMAN_SALT_2)
    .digest('hex')
  const mappedT = Buffer.from(tHex, 'hex').toString('base64')
  const jsonStr = JSON.stringify({ r: 1, d: WATCHMAN_DEVICE_ID, b: otp, t: mappedT })
  const out = Buffer.alloc(jsonStr.length)
  for (let q = 0; q < jsonStr.length; q++) {
    const ch = toSigned8(jsonStr.charCodeAt(q))
    const k = WATCHMAN_KEY[q % WATCHMAN_KEY.length]
    const x = toSigned8(ch ^ k)
    out[q] = toSigned8(-x) & 0xff
  }
  return out.toString('hex')
}

function buildPcCookies(customCookies) {
  const deviceId = cookieJar.deviceId || getOrCreateDeviceId() || PC_DEFAULT_DEVICE_ID
  const merged = {
    __remember_me: 'true',
    deviceId,
    osver: PC_OS_VER,
    appver: PC_APP_VER_WEAPI,
    channel: 'netease',
    ntes_kaola_ad: '1',
    NMTID: PC_DEFAULT_NMTID,
    WEVNSM: '1.0.0',
    WNMCID: PC_DEFAULT_WNMCID,
    os: 'pc',
    ...cookieJar,
    ...(customCookies || {}),
  }
  if (merged.MUSIC_U) {
    delete merged.MUSIC_A
  }
  return merged
}

const ALLOWED_EAPI_HOSTS = new Set([
  'clientlog3.music.163.com',
  'interface3.music.163.com',
  'interface.music.163.com',
  'interfacepc.music.163.com',
  'music.163.com',
])

function getOrCreateDeviceId() {
  const cfg = loadConfig()
  if (cfg.deviceId && typeof cfg.deviceId === 'string') {
    return cfg.deviceId
  }
  const generated = crypto.randomBytes(26).toString('hex').toUpperCase()
  cfg.deviceId = generated
  saveConfig(cfg)
  return generated
}

function encryptEapiParams(apiPath, data) {
  const text = JSON.stringify(data)
  const message = `nobody${apiPath}use${text}md5forencrypt`
  const digest = crypto.createHash('md5').update(message).digest('hex')
  const raw = `${apiPath}-36cd479b6b5-${text}-36cd479b6b5-${digest}`
  const cipher = crypto.createCipheriv('aes-128-ecb', Buffer.from('e82ckenh8dichen8'), null)
  const encrypted = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()])
    .toString('hex')
    .toUpperCase()
  return new URLSearchParams({ params: encrypted }).toString()
}

function registerNeteaseIpc() {
  cookieJar = loadCookies()

  ipcMain.handle('netease:clearCookies', () => {
    cookieJar = {}
    saveCookies(cookieJar)
    return true
  })

  ipcMain.handle('netease:getCsrf', () => cookieJar.__csrf || '')

  ipcMain.handle('netease:post', async (_event, apiPath, body, customCookies) => {
    const usePcProfile = customCookies && customCookies.os === 'pc'
    const merged = usePcProfile
      ? buildPcCookies(customCookies)
      : {
          ...cookieJar,
          os: 'android',
          appver: '9.2.70',
          ...(customCookies || {}),
        }
    const cookieHeader = Object.entries(merged)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ')

    const reqHeaders = usePcProfile
      ? {
          Accept: '*/*',
          'Content-Type': 'application/x-www-form-urlencoded',
          Referer: 'https://music.163.com',
          Cookie: cookieHeader,
          'User-Agent': PC_WEAPI_UA,
        }
      : {
          'Content-Type': 'application/x-www-form-urlencoded',
          Referer: 'https://music.163.com',
          Origin: 'https://music.163.com',
          Cookie: cookieHeader,
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        }

    const res = await fetch(`https://music.163.com${apiPath}`, {
      method: 'POST',
      headers: reqHeaders,
      body,
    })

    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : []
    if (setCookies.length > 0) {
      for (const raw of setCookies) {
        const firstPart = raw.split(';')[0]
        const eqIdx = firstPart.indexOf('=')
        if (eqIdx > 0) {
          const name = firstPart.slice(0, eqIdx).trim()
          const val = firstPart.slice(eqIdx + 1).trim()
          if (val) {
            cookieJar[name] = val
          }
        }
      }
      saveCookies(cookieJar)
    }

    if (!res.ok) {
      throw new Error(`API 请求失败 (${apiPath}): ${res.status} ${res.statusText}`)
    }

    return res.json()
  })

  ipcMain.handle('netease:eapiPost', async (_event, host, apiPath, payload, headerOverride) => {
    const targetHost = ALLOWED_EAPI_HOSTS.has(host) ? host : 'clientlog3.music.163.com'
    const signPath = String(apiPath || '').replace(/^\/eapi\//, '/api/')
    const reqPath = signPath.replace(/^\/api\//, '/eapi/')
    const deviceId = cookieJar.deviceId || getOrCreateDeviceId()
    const nowSec = String(Math.floor(Date.now() / 1000)).slice(0, 10)
    const randSuffix = String(Math.floor(Math.random() * 1000)).padStart(4, '0')
    const ov = headerOverride && typeof headerOverride === 'object' ? headerOverride : {}
    const osVal = typeof ov.os === 'string' ? ov.os : 'osx'
    const isPcEapi = osVal === 'pc'
    const appverVal =
      typeof ov.appver === 'string' ? ov.appver : isPcEapi ? PC_APP_VER_EAPI : '3.1.10.5100'
    const osverVal = typeof ov.osver === 'string' ? ov.osver : isPcEapi ? PC_OS_VER : '15.5'
    const antiCheatToken = ov.useWatchman
      ? generateWatchmanToken()
      : typeof ov.checkToken === 'string'
        ? ov.checkToken
        : ''

    let body
    let reqHeaders

    if (isPcEapi) {
      const pcReqId = String(10000000 + Math.floor(Math.random() * 90000000))
      const eapiHeader = {
        os: 'pc',
        appver: appverVal,
        deviceId,
        requestId: pcReqId,
        clientSign: PC_CLIENT_SIGN,
        osver: osverVal,
        'Nm-GCore-Status': '1',
        ...(antiCheatToken ? { 'X-antiCheatToken': antiCheatToken } : {}),
        ...(cookieJar.MUSIC_U ? { MUSIC_U: cookieJar.MUSIC_U } : {}),
        ...(cookieJar.__csrf ? { __csrf: cookieJar.__csrf } : {}),
      }
      const mergedCookies = buildPcCookies({
        os: 'pc',
        appver: appverVal,
        osver: osverVal,
        deviceId,
      })
      const cookieHeader = Object.entries(mergedCookies)
        .map(([k, v]) => `${k}=${v}`)
        .join('; ')

      body = encryptEapiParams(signPath, {
        ...(payload || {}),
        ...(antiCheatToken ? { checkToken: antiCheatToken } : {}),
        e_r: false,
        https: 'true',
        header: eapiHeader,
      })

      reqHeaders = {
        Accept: '*/*',
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: 'orpheus://orpheus',
        'MConfig-Info': `{"IuRPVVmc3WWul9fT":{"version":401408,"appver":"${appverVal}"}}`,
        'MG-Product-Name': 'music',
        'Nm-GCore-Status': '1',
        Cookie: cookieHeader,
        'User-Agent': `Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36 Chrome/91.0.4472.164 NeteaseMusicDesktop/${appverVal}`,
        ...(antiCheatToken ? { 'X-antiCheatToken': antiCheatToken } : {}),
      }
    } else {
      const eapiHeader = {
        osver: osverVal,
        deviceId,
        os: osVal,
        appver: appverVal,
        versioncode: '140',
        mobilename: '',
        buildver: nowSec,
        resolution: '1920x1080',
        __csrf: cookieJar.__csrf || '',
        channel: 'netease',
        requestId: `${Date.now()}_${randSuffix}`,
        ...(cookieJar.MUSIC_U ? { MUSIC_U: cookieJar.MUSIC_U } : {}),
        ...(cookieJar.NMTID ? { NMTID: cookieJar.NMTID } : {}),
        ...(antiCheatToken ? { 'X-antiCheatToken': antiCheatToken } : {}),
      }

      const mergedCookies = {
        ...cookieJar,
        deviceId,
        os: osVal,
        appver: appverVal,
        osver: osverVal,
        channel: 'netease',
      }
      const cookieHeader = Object.entries(mergedCookies)
        .map(([k, v]) => `${k}=${v}`)
        .join('; ')

      body = encryptEapiParams(signPath, {
        ...(payload || {}),
        header: JSON.stringify(eapiHeader),
      })

      const ua =
        osVal === 'android'
          ? `NeteaseMusic/${appverVal} (Android ${osverVal})`
          : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) NeteaseMusic/3.1.10.5100'

      reqHeaders = {
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: 'https://music.163.com',
        Cookie: cookieHeader,
        'User-Agent': ua,
        ...(antiCheatToken ? { 'X-antiCheatToken': antiCheatToken } : {}),
      }
    }

    const res = await fetch(`https://${targetHost}${reqPath}`, {
      method: 'POST',
      headers: reqHeaders,
      body,
    })

    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : []
    if (setCookies.length > 0) {
      let changed = false
      for (const raw of setCookies) {
        const firstPart = raw.split(';')[0]
        const eqIdx = firstPart.indexOf('=')
        if (eqIdx > 0) {
          const name = firstPart.slice(0, eqIdx).trim()
          const val = firstPart.slice(eqIdx + 1).trim()
          if (val && cookieJar[name] !== val) {
            cookieJar[name] = val
            changed = true
          }
        }
      }
      if (changed) saveCookies(cookieJar)
    }

    if (!res.ok) {
      throw new Error(`EAPI 请求失败 (${reqPath}): ${res.status} ${res.statusText}`)
    }
    return res.json()
  })

  ipcMain.handle('netease:getCheckToken', async () => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000)
    try {
      const res = await fetch('https://ac.dun.163yun.com/v3/b?pn=YD00000558929251', {
        method: 'GET',
        signal: controller.signal,
      })
      if (!res.ok) return ''
      const text = await res.text()
      const m = text.match(/null\(\[(\d+),\d+,"([^"]+)"\]\)/)
      if (m && m[1] === '200' && m[2]) {
        return m[2]
      }
      return ''
    } catch {
      return ''
    } finally {
      clearTimeout(timer)
    }
  })

  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['*://*.music.126.net/*', '*://*.126.net/*'] },
    (details, callback) => {
      details.requestHeaders['Referer'] = 'https://music.163.com/'
      callback({ requestHeaders: details.requestHeaders })
    },
  )

  session.defaultSession.webRequest.onHeadersReceived(
    { urls: ['*://*.music.126.net/*', '*://*.126.net/*'] },
    (details, callback) => {
      const isImg =
        details.resourceType === 'image' ||
        /\.(?:jpg|jpeg|png|webp|gif|bmp)(?:[?#]|$)/i.test(details.url)
      if (details.resourceType === 'media' || isImg) {
        const headers = { ...details.responseHeaders }
        headers['Access-Control-Allow-Origin'] = ['*']
        if (isImg) {
          headers['Cache-Control'] = ['public, max-age=604800']
        }
        callback({ responseHeaders: headers })
        return
      }
      callback({ responseHeaders: details.responseHeaders })
    },
  )
}

module.exports = { registerNeteaseIpc }
