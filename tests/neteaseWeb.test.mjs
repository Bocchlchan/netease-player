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
