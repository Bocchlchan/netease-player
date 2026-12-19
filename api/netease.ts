import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { encryptEapiParams, encryptedRequest } from '../src/api/encrypt.ts'

const qrStart = '/weapi/login/qrcode/unikey'
const qrPoll = '/weapi/login/qrcode/client/login'
const phoneCaptcha = '/weapi/sms/captcha/sent'
const phoneLogin = '/weapi/login/cellphone'
const cookieLogin = '/ctunes/login/cookie'
const logout = '/weapi/logout'
const endpoints = new Set((
  'album/detail/dynamic album/new album/sub album/sublist album/unsub artist/follow/count/get artist/head/info/get ' +
  'artist/introduction artist/mvs artist/sub artist/sublist artist/top artist/unsub batch blacklist/add blacklist/delete ' +
  'cloud/del cloud/user/song/match cloudsearch/get/web discovery/recommend/songs/history/detail ' +
  'discovery/recommend/songs/history/recent discovery/simiArtist discovery/simiMV discovery/simiPlaylist ' +
  'dj/program/byradio djradio/get/subed djradio/hot/v1 djradio/sub djradio/unsub feedback/weblog forwards/get ' +
  'hotsearchlist/get login/cellphone login/qrcode/unikey login/qrcode/client/login logout msg/private/history msg/private/send ' +
  'msg/private/users mv/toplist personalized/playlist play-record/song/list playlist/create playlist/list ' +
  'playlist/manipulate/tracks playlist/remove playlist/subscribe playlist/unsubscribe playmode/intelligence/list ' +
  'point/dailyTask radio/like radio/trash/add resource/comment/floor/get resource/comments/add resource/comments/delete ' +
  'resource/comments/reply resource/like resource/unlike search/suggest/web share/friends/resource sms/captcha/sent song/chorus ' +
  'song/enhance/play/mv/url song/enhance/player/url/v1 song/like song/like/get song/lyric song/lyric/v1 ' +
  'song/music/detail/get toplist user/personal/page/info user/playlist v1/artist/list v1/cloud/get v1/comment/like ' +
  'v1/comment/unlike v1/discovery/new/songs v1/discovery/simiSong v1/event/get v1/mv/detail v1/play/record ' +
  'v1/radio/get v3/discovery/recommend/songs v3/song/detail v6/playlist/detail vipmusic/newrecord/weekflow ' +
  'w/nuser/account/get content/activity/music/first/listen/info song/play/about/block/page song/red/count'
).split(' ').map(s => '/weapi/' + s))

function allowed(path: string) {
  return endpoints.has(path) ||
    /^\/weapi\/(?:artist\/albums|user\/(?:getfollows|getfolloweds|follow|delfollow)|v1\/(?:album|artist|user\/(?:comments|detail)))\/\d+$/.test(path) ||
    /^\/weapi\/v1\/resource\/comments\/[A-Za-z0-9_-]{1,120}$/.test(path)
}

const eapiHosts = new Set([
  'clientlog3.music.163.com',
  'interface3.music.163.com',
  'interface.music.163.com',
  'interfacepc.music.163.com',
  'music.163.com',
])
const eapiEndpoints = new Set((
  'blacklist/add blacklist/delete content/activity/listen/data/realtime/report content/activity/listen/data/report ' +
  'content/activity/listen/data/today/song/play/rank content/activity/listen/data/total ' +
  'content/activity/listen/data/year/report content/activity/music/first/listen/info ' +
  'discovery/recommend/songs/history/detail discovery/recommend/songs/history/recent feedback/weblog ' +
  'listen/together/end/v2 listen/together/heartbeat listen/together/multi/match/ack ' +
  'listen/together/multi/match/exit listen/together/multi/match/heartbeat ' +
  'listen/together/multi/match/msg/history listen/together/multi/match/played/song/list ' +
  'listen/together/multi/match/room/user/list listen/together/multi/match/song/operate ' +
  'listen/together/multi/match/status/get listen/together/multi/match/wait/song/list ' +
  'listen/together/multi/room/create listen/together/play/command/report ' +
  'listen/together/play/invitation/accept listen/together/room/check listen/together/room/create ' +
  'listen/together/status/get listen/together/sync/list/command/report listen/together/sync/playlist/get ' +
  'middle/im/chatroom/send play-record/song/list song/chorus song/enhance/player/url/v1 song/like ' +
  'song/play/about/block/page song/red/count v1/radio/get'
).split(' ').map(s => '/eapi/' + s))

function allowedEapi(path: string) {
  return eapiEndpoints.has(path) || /^\/eapi\/user\/(?:follow|delfollow)\/\d+$/.test(path)
}

type Session = { music?: string; csrf?: string; scan?: string; expires: number }
let cachedDevKey: Buffer | null = null

function getDevKey(): Buffer {
  return (cachedDevKey ??= randomBytes(32))
}

function readSession(cookie: string, name: string, key: Buffer): Session | undefined {
  const raw = cookie.split(/;\s*/).find(p => p.startsWith(name + '='))?.slice(name.length + 1)
  if (!raw || raw.length > 3950) return
  try {
    const data = Buffer.from(raw, 'base64url')
    const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
    decipher.setAAD(Buffer.from(name))
    decipher.setAuthTag(data.subarray(12, 28))
    const json = Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString()
    const value: Session = JSON.parse(json)
    if (value.expires > Date.now()) return value
  } catch {
    // Invalid, expired or rotated sessions simply require another scan.
  }
}

function parseUserCookieInput(raw: string): { music: string; csrf?: string } | null {
  let text = raw.trim().replace(/^cookie\s*:\s*/i, '').trim()
  if (!text) return null
  let music = ''
  let csrf = ''
  if (/(?:^|;\s*)MUSIC_U=/.test(text)) {
    for (const part of text.split(';')) {
      const idx = part.indexOf('=')
      if (idx <= 0) continue
      const k = part.slice(0, idx).trim()
      const v = part.slice(idx + 1).trim()
      if (k === 'MUSIC_U') music = v
      else if (k === '__csrf') csrf = v
    }
  } else {
    music = text
  }
  if (music.length < 16 || music.length > 3500 || !/^[A-Za-z0-9._+/=-]+$/.test(music)) {
    return null
  }
  if (csrf && (csrf.length > 128 || !/^[A-Za-z0-9._-]+$/.test(csrf))) {
    return null
  }
  return csrf ? { music, csrf } : { music }
}

function sessionCookie(name: string, key: Buffer, seconds: number, session?: Omit<Session, 'expires'>) {
  let data = ''
  if (session) {
    const nonce = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, nonce)
    cipher.setAAD(Buffer.from(name))
    const json = JSON.stringify({ ...session, expires: Date.now() + seconds * 1000 })
    const encrypted = Buffer.concat([cipher.update(Buffer.from(json, 'utf8')), cipher.final()])
    data = Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64url')
    if (data.length > 3950) throw new Error('Oversized session')
  }
  return name + '=' + data + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + seconds
}

const auth = '__Host-ctunes'
const scan = '__Host-ctunes-qr'
const batchKeys = new Set(['/api/playlist/update/name', '/api/playlist/desc/update', '/api/playlist/tags/update'])
const BODY_LIMIT = 128 * 1024

function jsonResponse(status: number, data: unknown, setCookies: string[] = []): Response {
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
  })
  for (const line of setCookies) headers.append('Set-Cookie', line)
  return new Response(JSON.stringify(data), { status, headers })
}

async function readNodeBody(req: IncomingMessage & { body?: unknown }) {
  if (Number(req.headers['content-length']) > BODY_LIMIT) throw new Error('Body too large')
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body) : req.body
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > BODY_LIMIT) throw new Error('Body too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}

async function readWebBody(request: Request): Promise<unknown> {
  if (Number(request.headers.get('content-length')) > BODY_LIMIT) throw new Error('Body too large')
  if (!request.body) throw new Error('Empty body')
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > BODY_LIMIT) {
      await reader.cancel()
      throw new Error('Body too large')
    }
    chunks.push(value)
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return JSON.parse(new TextDecoder().decode(merged))
}

interface CoreRequest {
  method: string
  host: string
  originHeader: string
  contentType: string
  cookie: string
  readBody: () => Promise<unknown>
  secret?: string
  allowDevKey: boolean
}

async function processNeteaseRequest(inputReq: CoreRequest): Promise<Response> {
  const { host, allowDevKey } = inputReq
  const local = allowDevKey && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
  const expectedOrigin = (local ? 'http://' : 'https://') + host
  if (inputReq.method !== 'POST') return jsonResponse(405, { error: '只接受 POST 请求' })
  if (
    !host ||
    inputReq.originHeader !== expectedOrigin ||
    !/^application\/json(;|$)/i.test(inputReq.contentType)
  ) {
    return jsonResponse(403, { error: '不允许跨站请求' })
  }
  const secret = inputReq.secret
  const key =
    secret && secret.length >= 32
      ? createHash('sha256').update(Buffer.from(secret, 'utf8')).digest()
      : local
        ? getDevKey()
        : null
  if (!key) return jsonResponse(503, { error: '服务器尚未配置登录密钥' })

  const body = (await inputReq.readBody().catch(() => null)) as Record<string, unknown> | null
  const { protocol, host: targetHostRaw, path, params, pc, omitCsrf, headerOverride } = body ?? {}
  if (protocol === 'eapi') {
    if (
      typeof path !== 'string' ||
      !allowedEapi(path) ||
      !params ||
      typeof params !== 'object' ||
      Array.isArray(params)
    ) {
      return jsonResponse(400, { error: '不支持此请求' })
    }
    const targetHost =
      typeof targetHostRaw === 'string' && eapiHosts.has(targetHostRaw)
        ? targetHostRaw
        : 'interface.music.163.com'
    const session = readSession(inputReq.cookie, auth, key)
    const ov = (headerOverride && typeof headerOverride === 'object' ? headerOverride : {}) as Record<string, unknown>
    const osVal = typeof ov.os === 'string' && /^[a-z]+$/i.test(ov.os) ? ov.os.toLowerCase() : 'osx'
    const isPc = osVal === 'pc'
    const appverVal = typeof ov.appver === 'string' && /^[0-9.]{1,24}$/.test(ov.appver)
      ? ov.appver
      : isPc ? '3.1.44.205670' : '3.1.10.5100'
    const osverVal = typeof ov.osver === 'string' && /^[A-Za-z0-9._-]{1,48}$/.test(ov.osver)
      ? ov.osver
      : isPc ? 'Windows-10' : '15.5'
    const csrf = session?.csrf ?? ''
    const nowMs = Date.now()
    const deviceSeed = session?.music ? `${session.music}:${key.toString('hex')}` : randomBytes(16).toString('hex')
    const deviceId = createHash('sha256').update(Buffer.from(deviceSeed, 'utf8')).digest('hex').slice(0, 52).toUpperCase()
    const signPath = path.replace(/^\/eapi\//, '/api/')
    const eapiHeader: Record<string, unknown> = isPc
      ? {
          os: 'pc',
          appver: appverVal,
          deviceId,
          requestId: String(10_000_000 + Math.floor(Math.random() * 90_000_000)),
          osver: osverVal,
          ...(session?.music ? { MUSIC_U: session.music } : {}),
          ...(csrf ? { __csrf: csrf } : {}),
        }
      : {
          osver: osverVal,
          deviceId,
          os: osVal,
          appver: appverVal,
          versioncode: '140',
          mobilename: '',
          buildver: String(Math.floor(nowMs / 1000)),
          resolution: '1920x1080',
          __csrf: csrf,
          channel: 'netease',
          requestId: `${nowMs}_${String(Math.floor(Math.random() * 1000)).padStart(4, '0')}`,
          ...(session?.music ? { MUSIC_U: session.music } : {}),
        }
    const encPayload: Record<string, unknown> = {
      ...(params as Record<string, unknown>),
      ...(isPc
        ? { e_r: false, https: 'true', header: eapiHeader }
        : { header: JSON.stringify(eapiHeader) }),
    }
    const eapiCookies = [
      `deviceId=${deviceId}`,
      `os=${osVal}`,
      `appver=${appverVal}`,
      `osver=${osverVal}`,
      'channel=netease',
    ]
    if (session?.music) eapiCookies.push('MUSIC_U=' + session.music)
    if (csrf) eapiCookies.push('__csrf=' + csrf)
    const ua = isPc
      ? `Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.164 NeteaseMusicDesktop/${appverVal}`
      : osVal === 'android'
        ? `NeteaseMusic/${appverVal} (Android ${osverVal})`
        : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) NeteaseMusic/3.1.10.5100'
    try {
      const response = await fetch(`https://${targetHost}${path}`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(11000),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Referer: 'https://music.163.com',
          Origin: isPc ? 'orpheus://orpheus' : 'https://music.163.com',
          Cookie: eapiCookies.join('; '),
          'User-Agent': ua,
        },
        body: encryptEapiParams(signPath, encPayload),
      })
      if (!response.ok) return jsonResponse(502, { error: '网易云暂时无法处理请求' })
      const data = await response.json()
      return jsonResponse(200, data)
    } catch (err) {
      const label = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
      console.error('netease_eapi_error', label)
      return jsonResponse(502, { error: '连接网易云失败，请稍后重试' })
    }
  }
  if (
    typeof path !== 'string' ||
    (path !== cookieLogin && !allowed(path)) ||
    !params ||
    typeof params !== 'object' ||
    Array.isArray(params) ||
    (path === '/weapi/batch' && Object.keys(params).some(k => !batchKeys.has(k)))
  ) {
    return jsonResponse(400, { error: '不支持此请求' })
  }

  const paramObj = params as Record<string, unknown>
  if (path === cookieLogin) {
    const parsed = typeof paramObj.cookie === 'string' ? parseUserCookieInput(paramObj.cookie) : null
    if (!parsed) return jsonResponse(400, { error: '请输入有效的 MUSIC_U 或导出的 Cookie' })
    try {
      const upstream = new URL('https://music.163.com/weapi/w/nuser/account/get')
      if (parsed.csrf) upstream.searchParams.set('csrf_token', parsed.csrf)
      const cookies = ['os=pc', 'appver=2.10.11.201538', 'MUSIC_U=' + parsed.music]
      if (parsed.csrf) cookies.push('__csrf=' + parsed.csrf)
      const encrypted = encryptedRequest({ csrf_token: parsed.csrf ?? '' })
      const response = await fetch(upstream, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(11000),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: 'https://music.163.com',
          Referer: 'https://music.163.com/',
          Cookie: cookies.join('; '),
        },
        body: new URLSearchParams(encrypted),
      })
      if (!response.ok) return jsonResponse(502, { error: '网易云暂时无法处理请求' })
      const data = (await response.json()) as Record<string, unknown>
      if (data.code === -462) {
        return jsonResponse(403, { error: '当前服务器出口触发网易云安全验证（-462）' })
      }
      const profile = data.profile as { userId?: number } | null | undefined
      if (data.code !== 200 || !profile?.userId) {
        return jsonResponse(401, { error: 'Cookie 无效或已过期，请重新导出' })
      }
      return jsonResponse(
        200,
        { code: 200, profile },
        [
          sessionCookie(auth, key, 7 * 86400, parsed),
          sessionCookie(scan, key, 0),
        ],
      )
    } catch (err) {
      const label = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
      console.error('netease_cookie_login_error', label)
      return jsonResponse(502, { error: '连接网易云失败，请稍后重试' })
    }
  }

  const cookie = inputReq.cookie
  const login = path === qrStart || path === qrPoll || path === phoneCaptcha || path === phoneLogin
  const session = login ? undefined : readSession(cookie, auth, key)
  if (path === qrPoll && (!paramObj.key || paramObj.key !== readSession(cookie, scan, key)?.scan)) {
    return jsonResponse(200, { code: 800 })
  }
  const phoneInput = path === phoneCaptcha
    ? {
        cellphone: typeof paramObj.cellphone === 'string' ? paramObj.cellphone.trim() : '',
        ctcode: typeof paramObj.ctcode === 'string' && paramObj.ctcode.trim() ? paramObj.ctcode.trim() : '86',
      }
    : path === phoneLogin
      ? {
          phone: typeof paramObj.phone === 'string' ? paramObj.phone.trim() : '',
          countrycode: typeof paramObj.countrycode === 'string' && paramObj.countrycode.trim() ? paramObj.countrycode.trim() : '86',
          captcha: typeof paramObj.captcha === 'string' ? paramObj.captcha.trim() : '',
        }
      : null
  if (path === phoneCaptcha && (!/^\d{6,15}$/.test(phoneInput!.cellphone!) || !/^\d{1,4}$/.test(phoneInput!.ctcode!))) {
    return jsonResponse(400, { error: '请输入有效的手机号' })
  }
  if (
    path === phoneLogin &&
    (!/^\d{6,15}$/.test(phoneInput!.phone!) ||
      !/^\d{1,4}$/.test(phoneInput!.countrycode!) ||
      !/^\d{4,8}$/.test(phoneInput!.captcha!))
  ) {
    return jsonResponse(400, { error: '请输入有效的手机号与验证码' })
  }
  const clearCookies =
    path === logout ? [sessionCookie(auth, key, 0), sessionCookie(scan, key, 0)] : []
  if (!session && path === '/weapi/w/nuser/account/get') {
    return jsonResponse(200, { code: 200, profile: null }, clearCookies)
  }
  const csrf = session?.csrf ?? ''
  const upstream = new URL('https://music.163.com' + path)
  if (csrf && !omitCsrf) upstream.searchParams.set('csrf_token', csrf)
  const cookies = pc ? ['os=pc', 'appver=2.10.11.201538'] : ['os=android', 'appver=9.2.70']
  if (session?.music) cookies.push('MUSIC_U=' + session.music)
  if (csrf) cookies.push('__csrf=' + csrf)

  try {
    const qrType = paramObj.type === 1 ? 1 : 3
    const input = path === qrStart
      ? { type: qrType }
      : path === qrPoll
        ? { key: paramObj.key, type: qrType }
        : path === phoneCaptcha
          ? { cellphone: phoneInput!.cellphone, ctcode: phoneInput!.ctcode }
          : path === phoneLogin
            ? {
                phone: phoneInput!.phone,
                countrycode: phoneInput!.countrycode,
                captcha: phoneInput!.captcha,
                rememberLogin: 'true',
              }
            : paramObj
    const encrypted = encryptedRequest(omitCsrf ? input : { ...input, csrf_token: csrf })
    const response = await fetch(upstream, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(11000),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: 'https://music.163.com',
        Referer: 'https://music.163.com/',
        Cookie: cookies.join('; '),
      },
      body: new URLSearchParams(encrypted),
    })
    if (!response.ok) return jsonResponse(502, { error: '网易云暂时无法处理请求' }, clearCookies)
    const data = (await response.json()) as Record<string, unknown>
    if (path === qrStart) {
      if (typeof data.unikey !== 'string' || !data.unikey) {
        return jsonResponse(502, { error: '无法获取登录二维码' })
      }
      return jsonResponse(
        200,
        { code: data.code, unikey: data.unikey },
        [sessionCookie(scan, key, 180, { scan: data.unikey })],
      )
    }
    if (path === phoneCaptcha) {
      return jsonResponse(200, {
        code: data.code,
        message: typeof data.message === 'string' ? data.message : undefined,
        msg: typeof data.msg === 'string' ? data.msg : undefined,
      })
    }
    if (path === qrPoll || path === phoneLogin) {
      const loginOk = path === qrPoll ? data.code === 803 : data.code === 200
      if (loginOk) {
        const values = new Map<string, string>()
        const collectCookieLine = (line: string) => {
          const pair = line.split(';', 1)[0].trim()
          const split = pair.indexOf('=')
          if (split > 0) values.set(pair.slice(0, split).trim(), pair.slice(split + 1).trim())
        }
        for (const line of response.headers.getSetCookie()) collectCookieLine(line)
        if (!values.get('MUSIC_U') && typeof data.cookie === 'string') {
          for (const part of data.cookie.split(/;\s*/)) {
            if (part.includes('=')) collectCookieLine(part)
          }
        }
        const music = values.get('MUSIC_U')
        if (!music) {
          return jsonResponse(502, {
            error: path === qrPoll ? '未收到登录凭据，请重新扫码' : '未收到登录凭据，请重试或改用扫码登录',
          })
        }
        const body = path === phoneLogin
          ? { code: data.code, profile: data.profile ?? null }
          : { code: data.code }
        return jsonResponse(200, body, [
          sessionCookie(auth, key, 7 * 86400, { music, csrf: values.get('__csrf') }),
          sessionCookie(scan, key, 0),
        ])
      }
      return jsonResponse(
        200,
        path === phoneLogin
          ? {
              code: data.code,
              message: typeof data.message === 'string' ? data.message : undefined,
              msg: typeof data.msg === 'string' ? data.msg : undefined,
            }
          : {
              code: data.code,
              ...(typeof data.message === 'string' ? { message: data.message } : {}),
              ...(typeof data.msg === 'string' ? { msg: data.msg } : {}),
            },
      )
    }
    if (path === '/weapi/w/nuser/account/get') {
      return jsonResponse(200, { code: data.code, profile: data.profile ?? null }, clearCookies)
    }
    return jsonResponse(200, data, clearCookies)
  } catch (err) {
    const label = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
    console.error('netease_upstream_error', label)
    return jsonResponse(502, { error: '连接网易云失败，请稍后重试' }, clearCookies)
  }
}

export async function handleNeteaseRequest(
  request: Request,
  options: { sessionKey?: string; allowDevKey?: boolean } = {},
): Promise<Response> {
  const host = request.headers.get('host') || new URL(request.url).host
  return processNeteaseRequest({
    method: request.method,
    host,
    originHeader: request.headers.get('origin') ?? '',
    contentType: request.headers.get('content-type') ?? '',
    cookie: request.headers.get('cookie') ?? '',
    readBody: () => readWebBody(request),
    secret: options.sessionKey,
    allowDevKey: Boolean(options.allowDevKey),
  })
}

export default async function handle(req: IncomingMessage, res: ServerResponse) {
  const response = await processNeteaseRequest({
    method: req.method ?? '',
    host: req.headers.host ?? '',
    originHeader: req.headers.origin ?? '',
    contentType: req.headers['content-type'] ?? '',
    cookie: req.headers.cookie ?? '',
    readBody: () => readNodeBody(req),
    secret: process.env.CTUNES_SESSION_KEY,
    allowDevKey: !process.env.RENDER,
  })
  response.headers.forEach((value, name) => {
    if (name !== 'set-cookie') res.setHeader(name, value)
  })
  const setCookies = response.headers.getSetCookie()
  if (setCookies.length > 0) res.setHeader('Set-Cookie', setCookies)
  res.statusCode = response.status
  res.end(await response.text())
}
