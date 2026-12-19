import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

// Run the handler in memory with its ephemeral localhost session key.
const server = await createServer({
  configFile: false,
  envDir: false,
  define: {
    'process.env.CTUNES_SESSION_KEY': 'undefined',
    'process.env.RENDER': 'undefined',
    'process.env.VERCEL': 'undefined',
  },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())
const { default: handle } = await server.ssrLoadModule('/api/netease.ts')
const { default: worker } = await server.ssrLoadModule('/api/worker.ts')
const { handleLyricScrapeRequest, handleTranslateRequest } = await server.ssrLoadModule('/api/tools.ts')
const start = '/weapi/login/qrcode/unikey'
const poll = '/weapi/login/qrcode/client/login'
const account = '/weapi/w/nuser/account/get'
const logout = '/weapi/logout'

function browser() {
  const cookies = new Map()
  return async (path, params = {}, headers = {}) => {
    const req = {
      method: 'POST',
      headers: {
        host: 'localhost:5173',
        origin: 'http://localhost:5173',
        'content-type': 'application/json',
        cookie: [...cookies].map(([name, value]) => name + '=' + value).join('; '),
        ...headers,
      },
      body: JSON.stringify({ path, params }),
    }
    const result = { headers: new Headers() }
    const res = {
      setHeader(name, values) {
        for (const value of [values].flat()) result.headers.append(name, value)
      },
      end(body) {
        result.status = this.statusCode
        result.data = JSON.parse(body)
      },
    }
    await handle(req, res)
    assert.match(result.headers.get('cache-control'), /no-store/)
    result.cookies = result.headers.getSetCookie()
    for (const line of result.cookies) {
      const [name, value] = line.split(';')[0].split('=')
      if (line.includes('Max-Age=0')) cookies.delete(name)
      else cookies.set(name, value)
    }
    return result
  }
}

function upstream(t, ...responses) {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options])
    const next = responses.shift()
    if (next instanceof Error) throw next
    return next
  })
  t.after(() => {
    assert.equal(responses.length, 0)
    for (const [url, options] of calls) {
      assert.equal(url.origin, 'https://music.163.com')
      assert.equal(options.method, 'POST')
      assert.equal(options.redirect, 'error')
    }
  })
  return calls
}

function qr(key) {
  return Response.json({ code: 200, unikey: key })
}

function confirmed(id) {
  const headers = new Headers()
  headers.append('Set-Cookie', 'MUSIC_U=test-user-' + id + '; Path=/')
  headers.append('Set-Cookie', '__csrf=test-token-' + id + '; Path=/')
  return Response.json({ code: 803, cookie: 'private' }, { headers })
}

test('仅允许同源请求及支持的网易云接口', async (t) => {
  const calls = upstream(t)
  const post = browser()
  assert.equal((await post(start, {}, { origin: 'https://other.invalid' })).status, 403)
  assert.equal((await post('https://other.invalid/')).status, 400)
  assert.equal((await post('/weapi/unknown')).status, 400)
  assert.equal(calls.length, 0)
})

test('扫码只允许发起登录的浏览器查询，确认后凭据只保存在 HttpOnly Cookie', async (t) => {
  const calls = upstream(t, qr('first'), qr('second'), Response.json({ code: 801 }),
    Response.json({ code: 802 }), confirmed(1))
  const a = browser()
  const b = browser()
  const { unikey: key } = (await a(start)).data
  await b(start)
  assert.equal((await b(poll, { key })).data.code, 800)
  assert.equal(calls.length, 2)
  assert.equal((await a(poll, { key })).data.code, 801)
  assert.equal((await a(poll, { key })).data.code, 802)
  const result = await a(poll, { key })
  assert.deepEqual(result.data, { code: 803 })
  const auth = result.cookies.find(line => line.startsWith('__Host-ctunes='))
  assert.match(auth, /^__Host-ctunes=[^;]+;/)
  for (const attr of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) assert.ok(auth.includes(attr))
  assert.doesNotMatch(auth, /test-user|test-token|MUSIC_U|__csrf/)
  assert.equal((await a(poll, { key })).data.code, 800)
  assert.equal(calls.length, 5)
})

test('两个浏览器的会话独立，退出一方不影响另一方', async (t) => {
  const profile = userId => Response.json({ code: 200, profile: { userId }, cookie: 'private' })
  const calls = upstream(t, qr('a'), confirmed(1), qr('b'), confirmed(2),
    profile(1), profile(2), Response.json({ code: 200 }), profile(2))
  const a = browser()
  const b = browser()
  for (const post of [a, b]) {
    const { unikey: key } = (await post(start)).data
    assert.equal((await post(poll, { key })).data.code, 803)
  }
  assert.deepEqual((await a(account)).data, { code: 200, profile: { userId: 1 } })
  assert.equal((await b(account)).data.profile.userId, 2)
  const result = await a(logout)
  assert.ok(result.cookies.some(line => line.startsWith('__Host-ctunes=') && line.includes('Max-Age=0')))
  assert.equal((await a(account)).data.profile, null)
  assert.equal((await b(account)).data.profile.userId, 2)
  assert.equal(calls.length, 8)
  for (const [index, id] of [[4, 1], [5, 2], [6, 1], [7, 2]]) {
    const [url, options] = calls[index]
    const cookie = new Headers(options.headers).get('cookie')
    assert.ok(cookie.includes('MUSIC_U=test-user-' + id))
    assert.ok(!cookie.includes('MUSIC_U=test-user-' + (3 - id)))
    assert.equal(url.searchParams.get('csrf_token'), 'test-token-' + id)
  }
})

test('无登录状态或已过期时不转发账号请求，二维码也会过期', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const calls = upstream(t, qr('old'), qr('current'), confirmed(1))
  const post = browser()
  assert.equal((await post(account)).data.profile, null)
  await post(start)
  t.mock.timers.tick(181000)
  assert.equal((await post(poll, { key: 'old' })).data.code, 800)
  await post(start)
  await post(poll, { key: 'current' })
  t.mock.timers.tick(8 * 86400000)
  assert.equal((await post(account)).data.profile, null)
  assert.equal(calls.length, 3)
})

test('网易云连接失败、返回错误或缺失登录凭据时不会误报成功', async (t) => {
  upstream(t, new Error('private'), new Response('private', { status: 503 }),
    Response.json({ code: 200 }), qr('test'), Response.json({ code: 803 }))
  const post = browser()
  for (let i = 0; i < 3; i++) {
    const result = await post(start)
    assert.equal(result.status, 502)
    assert.doesNotMatch(result.data.error, /private/)
  }
  await post(start)
  const result = await post(poll, { key: 'test' })
  assert.equal(result.status, 502)
  assert.equal((await post(account)).data.profile, null)
})

test('Cloudflare Worker 入口支持 /healthz、强制要求密钥并透传静态资源', async (t) => {
  upstream(t, qr('worker-qr'))
  const assetCalls = []
  const envBase = {
    ASSETS: {
      fetch: async (req) => {
        assetCalls.push(new URL(req.url).pathname)
        return new Response('<html>ok</html>', { headers: { 'Content-Type': 'text/html' } })
      },
    },
  }
  const health = await worker.fetch(new Request('https://angelic.today/healthz'), envBase)
  assert.equal(health.status, 200)
  assert.equal(await health.text(), 'ok')
  assert.equal(health.headers.get('X-Content-Type-Options'), 'nosniff')

  const missingKey = await worker.fetch(
    new Request('https://angelic.today/api/netease', {
      method: 'POST',
      headers: {
        Origin: 'https://angelic.today',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ path: start, params: {} }),
    }),
    envBase,
  )
  assert.equal(missingKey.status, 503)

  const okRes = await worker.fetch(
    new Request('https://angelic.today/api/netease', {
      method: 'POST',
      headers: {
        Origin: 'https://angelic.today',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ path: start, params: {} }),
    }),
    { ...envBase, CTUNES_SESSION_KEY: 'a'.repeat(48) },
  )
  assert.equal(okRes.status, 200)
  assert.equal((await okRes.json()).unikey, 'worker-qr')
  assert.match(okRes.headers.get('Set-Cookie') ?? '', /__Host-ctunes-qr=/)

  const page = await worker.fetch(new Request('https://angelic.today/'), envBase)
  assert.equal(page.status, 200)
  assert.deepEqual(assetCalls, ['/'])
  assert.equal(page.headers.get('Referrer-Policy'), 'no-referrer')
})

test('手机号验证码登录在网页端校验参数并仅将凭据写入 HttpOnly Cookie', async (t) => {
  const headers = new Headers()
  headers.append('Set-Cookie', 'MUSIC_U=phone-secret-token; Path=/')
  headers.append('Set-Cookie', '__csrf=phone-csrf-token; Path=/')
  const calls = upstream(
    t,
    Response.json({ code: 200 }),
    Response.json(
      { code: 200, cookie: 'MUSIC_U=phone-secret-token', token: 'leak-me', profile: { userId: 77, nickname: 'tester' } },
      { headers },
    ),
    Response.json({ code: 200, profile: { userId: 77, nickname: 'tester' } }),
  )
  const post = browser()

  assert.equal((await post('/weapi/sms/captcha/sent', { cellphone: 'abc', ctcode: '86' })).status, 400)
  assert.equal((await post('/weapi/login/cellphone', { phone: '13800138000', captcha: 'x' })).status, 400)

  const sent = await post('/weapi/sms/captcha/sent', { cellphone: '13800138000', ctcode: '86' })
  assert.equal(sent.status, 200)
  assert.equal(sent.data.code, 200)

  const loginRes = await post('/weapi/login/cellphone', {
    phone: '13800138000',
    countrycode: '86',
    captcha: '1234',
  })
  assert.equal(loginRes.status, 200)
  assert.deepEqual(loginRes.data, { code: 200, profile: { userId: 77, nickname: 'tester' } })
  assert.equal('cookie' in loginRes.data, false)
  assert.equal('token' in loginRes.data, false)
  assert.ok(loginRes.cookies.some((c) => c.startsWith('__Host-ctunes=') && /HttpOnly/i.test(c) && /Secure/i.test(c)))

  const acct = await post(account)
  assert.equal(acct.data.profile.userId, 77)
  assert.equal(calls.length, 3)
  assert.ok(calls[2][1].headers.Cookie.includes('MUSIC_U=phone-secret-token'))
})

test('Cookie 登录校验格式、验证账号有效并仅将凭据写入 HttpOnly Cookie', async (t) => {
  const calls = upstream(
    t,
    Response.json({ code: 200, profile: { userId: 99, nickname: 'cookie-user' } }),
    Response.json({ code: 200, profile: null }),
    Response.json({ code: -462 }),
    Response.json({ code: 200, profile: { userId: 99, nickname: 'cookie-user' } }),
  )
  const post = browser()

  assert.equal((await post('/ctunes/login/cookie', { cookie: 'bad' })).status, 400)
  assert.equal((await post('/ctunes/login/cookie', { cookie: 'MUSIC_U=short' })).status, 400)

  const ok = await post('/ctunes/login/cookie', {
    cookie: 'MUSIC_U=abcdef0123456789abcdef; __csrf=csrf99',
  })
  assert.equal(ok.status, 200)
  assert.deepEqual(ok.data, { code: 200, profile: { userId: 99, nickname: 'cookie-user' } })
  assert.ok(ok.cookies.some((c) => c.startsWith('__Host-ctunes=') && /HttpOnly/i.test(c) && /Secure/i.test(c)))
  assert.ok(calls[0][1].headers.Cookie.includes('MUSIC_U=abcdef0123456789abcdef'))
  assert.ok(calls[0][1].headers.Cookie.includes('__csrf=csrf99'))

  const expired = await post('/ctunes/login/cookie', { cookie: '1234567890abcdef123456' })
  assert.equal(expired.status, 401)

  const blocked = await post('/ctunes/login/cookie', { cookie: '1234567890abcdef123456' })
  assert.equal(blocked.status, 403)

  const acct = await post(account)
  assert.equal(acct.data.profile.userId, 99)
  assert.ok(calls[3][1].headers.Cookie.includes('MUSIC_U=abcdef0123456789abcdef'))
})

test('EAPI 代理仅放行白名单主机和路径并附带会话 Cookie', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([new URL(String(url)), options])
    return Response.json({ code: 200, data: { ok: true } })
  })
  const req = (body, headers = {}) =>
    worker.fetch(
      new Request('https://angelic.today/api/netease', {
        method: 'POST',
        headers: {
          Origin: 'https://angelic.today',
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify(body),
      }),
      { ASSETS: { fetch: async () => new Response('ok') }, CTUNES_SESSION_KEY: 'b'.repeat(48) },
    )

  const blocked = await req({ protocol: 'eapi', host: 'evil.invalid', path: '/eapi/evil/path', params: {} })
  assert.equal(blocked.status, 400)
  assert.equal(calls.length, 0)

  const ok = await req({
    protocol: 'eapi',
    host: 'interface3.music.163.com',
    path: '/eapi/song/chorus',
    params: { ids: '[123]' },
    headerOverride: { os: 'android', appver: '9.2.70', osver: '14' },
  })
  assert.equal(ok.status, 200)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0].origin, 'https://interface3.music.163.com')
  assert.equal(calls[0][0].pathname, '/eapi/song/chorus')
  assert.match(String(calls[0][1].body), /^params=[0-9A-F%]+$/)
})

test('网页端 /api/translate 与 /api/lyrics 校验同源和参数并返回结果', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    const s = String(url)
    if (s.includes('edge.microsoft.com/translate')) {
      return Response.json([
        { translations: [{ text: '你好' }], detectedLanguage: { language: 'en' } },
      ])
    }
    if (s.includes('lrclib.net/api/search')) {
      return Response.json([
        { id: 1, trackName: 'Hello', artistName: 'Adele', duration: 295, syncedLyrics: '[00:00.00]Hello' },
      ])
    }
    return Response.json({ data: { info: [] } })
  })

  const badOrigin = await handleTranslateRequest(
    new Request('https://angelic.today/api/translate', {
      method: 'POST',
      headers: { Origin: 'https://evil.invalid', 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts: ['Hello'] }),
    }),
  )
  assert.equal(badOrigin.status, 403)

  const tr = await handleTranslateRequest(
    new Request('https://angelic.today/api/translate', {
      method: 'POST',
      headers: { Origin: 'https://angelic.today', 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts: ['Hello'], to: 'zh-Hans' }),
    }),
  )
  assert.equal(tr.status, 200)
  assert.deepEqual(await tr.json(), { ok: true, items: [{ text: '你好', detectedLang: 'en' }] })

  const lyr = await handleLyricScrapeRequest(
    new Request('https://angelic.today/api/lyrics', {
      method: 'POST',
      headers: { Origin: 'https://angelic.today', 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Hello', artist: 'Adele', sources: { kugou: false, lrclib: true } }),
    }),
  )
  assert.equal(lyr.status, 200)
  const lyrData = await lyr.json()
  assert.equal(lyrData.ok, true)
  assert.equal(lyrData.candidates[0].source, 'lrclib')
  assert.equal(lyrData.candidates[0].lrc, '[00:00.00]Hello')
})
