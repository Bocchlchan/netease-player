import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())
const { startQrLogin } = await server.ssrLoadModule('/src/core/qrLogin.ts')
const { LoginModal } = await server.ssrLoadModule('/src/components/LoginModal.tsx')

test('网页登录提供扫码、手机号和 Cookie 登录，桌面保留扫码与手机号登录', () => {
  const modal = () => renderToStaticMarkup(createElement(LoginModal, { open: true }))
  globalThis.window = {}
  try {
    assert.match(modal(), /扫码登录/)
    assert.match(modal(), /手机号登录/)
    assert.match(modal(), /Cookie/)
    globalThis.window.electronAPI = {}
    assert.match(modal(), /手机号登录/)
    assert.doesNotMatch(modal(), />Cookie</)
  } finally {
    delete globalThis.window
  }
})

function fixture(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const states = []
  const logins = []
  function start(options = {}) {
    const stop = startQrLogin({
      getKey: async () => 'key',
      draw: async () => 'image',
      check: async () => ({ code: 803 }),
      update: (state) => states.push(state),
      success: (profile) => logins.push(profile),
      ...options,
    })
    t.after(stop)
    return stop
  }
  const tick = async (ms = 0) => {
    t.mock.timers.tick(ms)
    await setImmediate()
  }
  return { states, logins, start, tick }
}

test('过期后重新生成并轮询新二维码，网页端只在拿到有效账号后完成登录', async (t) => {
  const { start, tick, states, logins } = fixture(t)
  start({ check: async () => ({ code: 800 }) })
  await tick()
  await tick(2000)
  assert.equal(states.at(-1).retry, true)
  const account = Promise.withResolvers()
  const codes = [801, 802, 803]
  const keys = []
  start({
    getKey: async () => 'new',
    check: async (key) => { keys.push(key); return { code: codes.shift() } },
    account: () => account.promise,
  })
  await tick()
  await tick(2000)
  await tick(2000)
  assert.match(states.at(-1).message, /已扫码/)
  await tick(2000)
  assert.deepEqual(logins, [])
  account.resolve({ userId: 42 })
  await tick(0)
  await tick(20000)
  assert.deepEqual(logins, [{ userId: 42 }])
  assert.deepEqual(keys, ['new', 'new', 'new'])
})

test('轮询不能重叠，取消后不接受迟到的二维码和确认结果', async (t) => {
  const { start, tick, states, logins } = fixture(t)
  const key = Promise.withResolvers()
  const stop = start({ getKey: () => key.promise })
  await tick()
  stop()
  key.resolve('old')
  await tick()
  assert.deepEqual(states, [])
  const pending = Promise.withResolvers()
  const signals = []
  const cancel = start({ check: (_, signal) => { signals.push(signal); return pending.promise } })
  await tick()
  await tick(2000)
  await tick(8000)
  assert.equal(signals.length, 1)
  cancel()
  assert.ok(signals[0].aborted)
  pending.resolve({ code: 803 })
  await tick()
  assert.deepEqual(logins, [])
  assert.equal(states.length, 1)
})

test('二维码请求超时、接口失败、账号缺失都能重试，桌面端保留 803 直接登录', async (t) => {
  const { start, tick, states, logins } = fixture(t)
  start({ getKey: () => new Promise(() => {}) })
  await tick()
  await tick(15000)
  assert.match(states.at(-1).message, /超时/)
  for (const options of [
    { check: async () => { throw new Error('offline') } },
    { account: async () => null },
    { account: async () => ({ userId: 0 }) },
  ]) {
    start(options)
    await tick()
    await tick(2000)
    assert.equal(states.at(-1).retry, true)
  }
  assert.deepEqual(logins, [])
  start()
  await tick()
  await tick(2000)
  assert.deepEqual(logins, [undefined])
})
