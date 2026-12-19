import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { encryptedRequest } from '../src/api/encrypt.ts'

const qrStart = '/weapi/login/qrcode/unikey'
const qrPoll = '/weapi/login/qrcode/client/login'
const logout = '/weapi/logout'
const endpoints = new Set((
  'album/detail/dynamic album/new album/sub album/sublist album/unsub artist/follow/count/get artist/head/info/get ' +
  'artist/introduction artist/mvs artist/sub artist/sublist artist/top artist/unsub batch blacklist/add blacklist/delete ' +
  'cloud/del cloud/user/song/match cloudsearch/get/web discovery/recommend/songs/history/detail ' +
  'discovery/recommend/songs/history/recent discovery/simiArtist discovery/simiMV discovery/simiPlaylist ' +
  'dj/program/byradio djradio/get/subed djradio/hot/v1 djradio/sub djradio/unsub feedback/weblog forwards/get ' +
  'hotsearchlist/get login/qrcode/unikey login/qrcode/client/login logout msg/private/history msg/private/send ' +
  'msg/private/users mv/toplist personalized/playlist play-record/song/list playlist/create playlist/list ' +
  'playlist/manipulate/tracks playlist/remove playlist/subscribe playlist/unsubscribe playmode/intelligence/list ' +
  'point/dailyTask radio/like radio/trash/add resource/comment/floor/get resource/comments/add resource/comments/delete ' +
  'resource/comments/reply resource/like resource/unlike search/suggest/web share/friends/resource song/chorus ' +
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

type Session = { music?: string; csrf?: string; scan?: string; expires: number }
const devKey = randomBytes(32)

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

function sessionCookie(name: string, key: Buffer, seconds: number, session?: Omit<Session, 'expires'>) {
  let data = ''
  if (session) {
    const nonce = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, nonce)
    cipher.setAAD(Buffer.from(name))
    const json = JSON.stringify({ ...session, expires: Date.now() + seconds * 1000 })
    const encrypted = Buffer.concat([cipher.update(json), cipher.final()])
    data = Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64url')
    if (data.length > 3950) throw new Error('Oversized session')
  }
  return name + '=' + data + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + seconds
}

const auth = '__Host-ctunes'
const scan = '__Host-ctunes-qr'
const batchKeys = new Set(['/api/playlist/update/name', '/api/playlist/desc/update', '/api/playlist/tags/update'])

async function readBody(req: IncomingMessage & { body?: unknown }) {
  const limit = 128 * 1024
  if (Number(req.headers['content-length']) > limit) throw new Error('Body too large')
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body) : req.body
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > limit) throw new Error('Body too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}

export default async function handle(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  const send = (status: number, data: unknown) => {
    res.statusCode = status
    res.end(JSON.stringify(data))
  }
  const host = req.headers.host
  const local = !process.env.RENDER && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host ?? '')
  const origin = (local ? 'http://' : 'https://') + host
  if (req.method !== 'POST') return send(405, { error: '只接受 POST 请求' })
  if (!host || req.headers.origin !== origin || !/^application\/json(;|$)/i.test(req.headers['content-type'] ?? '')) {
    return send(403, { error: '不允许跨站请求' })
  }
  const secret = process.env.CTUNES_SESSION_KEY
  const key = secret && secret.length >= 32 ? createHash('sha256').update(secret).digest() : local ? devKey : null
  if (!key) return send(503, { error: '服务器尚未配置登录密钥' })

  const body = await readBody(req).catch(() => null)
  const { path, params, pc, omitCsrf } = body ?? {}
  if (typeof path !== 'string' || !allowed(path) || !params || typeof params !== 'object' || Array.isArray(params) ||
      (path === '/weapi/batch' && Object.keys(params).some(k => !batchKeys.has(k)))) {
    return send(400, { error: '不支持此请求' })
  }

  const cookie = req.headers.cookie ?? ''
  const login = path === qrStart || path === qrPoll
  const session = login ? undefined : readSession(cookie, auth, key)
  if (path === qrPoll && (!params.key || params.key !== readSession(cookie, scan, key)?.scan)) {
    return send(200, { code: 800 })
  }
  if (path === logout) res.setHeader('Set-Cookie', [sessionCookie(auth, key, 0), sessionCookie(scan, key, 0)])
  if (!session && path === '/weapi/w/nuser/account/get') return send(200, { code: 200, profile: null })
  const csrf = session?.csrf ?? ''
  const upstream = new URL('https://music.163.com' + path)
  if (csrf && !omitCsrf) upstream.searchParams.set('csrf_token', csrf)
  const cookies = pc ? ['os=pc', 'appver=2.10.11.201538'] : ['os=android', 'appver=9.2.70']
  if (session?.music) cookies.push('MUSIC_U=' + session.music)
  if (csrf) cookies.push('__csrf=' + csrf)

  try {
    const input = path === qrStart ? { type: 1 } : path === qrPoll ? { key: params.key, type: 1 } : params
    const encrypted = encryptedRequest(omitCsrf ? input : { ...input, csrf_token: csrf })
    const response = await fetch(upstream, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(11000),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: 'https://music.163.com', Referer: 'https://music.163.com/',
        Cookie: cookies.join('; '),
      },
      body: new URLSearchParams(encrypted),
    })
    if (!response.ok) return send(502, { error: '网易云暂时无法处理请求' })
    const data = await response.json() as Record<string, unknown>
    if (path === qrStart) {
      if (typeof data.unikey !== 'string' || !data.unikey) return send(502, { error: '无法获取登录二维码' })
      res.setHeader('Set-Cookie', sessionCookie(scan, key, 180, { scan: data.unikey }))
      return send(200, { code: data.code, unikey: data.unikey })
    }
    if (path === qrPoll) {
      if (data.code === 803) {
        const values = new Map(response.headers.getSetCookie().map(line => {
          const pair = line.split(';', 1)[0]
          const split = pair.indexOf('=')
          return [pair.slice(0, split), pair.slice(split + 1)]
        }))
        const music = values.get('MUSIC_U')
        if (!music) return send(502, { error: '未收到登录凭据，请重新扫码' })
        res.setHeader('Set-Cookie', [
          sessionCookie(auth, key, 7 * 86400, { music, csrf: values.get('__csrf') }),
          sessionCookie(scan, key, 0),
        ])
      }
      return send(200, { code: data.code })
    }
    if (path === '/weapi/w/nuser/account/get') return send(200, { code: data.code, profile: data.profile ?? null })
    return send(200, data)
  } catch {
    return send(502, { error: '连接网易云失败，请稍后重试' })
  }
}
