import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())

const { runAutoCheckin } = await server.ssrLoadModule('/src/core/autoCheckin.ts')

function makeDeps(initial = { daily: false, vinyl: false }) {
  const state = { daily: initial.daily, vinyl: initial.vinyl, dailyCalls: 0, vinylCalls: 0 }
  return {
    state,
    deps: {
      isSignedInToday: () => state.daily,
      isVinylSignedInToday: () => state.vinyl,
      markSignedInToday: () => { state.daily = true },
      markVinylSignedInToday: () => { state.vinyl = true },
      dailySignin: async () => {
        state.dailyCalls++
        return { ok: true, alreadySigned: true, message: '签到成功' }
      },
      vinylCheckin: async () => {
        state.vinylCalls++
        return { ok: true, alreadySigned: true, message: '黑胶乐签打卡成功' }
      },
    },
  }
}

test('今日均已签到时不发起请求', async () => {
  const { state, deps } = makeDeps({ daily: true, vinyl: true })
  const out = await runAutoCheckin(100, deps)
  assert.equal(out.ran, false)
  assert.equal(out.message, '')
  assert.equal(state.dailyCalls, 0)
  assert.equal(state.vinylCalls, 0)
})

test('两项未签到时依次完成并标记本地状态', async () => {
  const { state, deps } = makeDeps()
  const out = await runAutoCheckin(101, deps)
  assert.equal(out.ran, true)
  assert.equal(out.dailyDone, true)
  assert.equal(out.vinylDone, true)
  assert.equal(out.message, '已自动完成每日签到与黑胶乐签')
  assert.equal(state.daily, true)
  assert.equal(state.vinyl, true)
})

test('仅未完成的一项发起请求，并在服务端提示已签到时静默标记', async () => {
  const { state, deps } = makeDeps({ daily: true, vinyl: false })
  deps.vinylCheckin = async () => {
    state.vinylCalls++
    return { ok: true, alreadySigned: true, message: '今日已完成黑胶乐签' }
  }
  const out = await runAutoCheckin(102, deps)
  assert.equal(state.dailyCalls, 0)
  assert.equal(state.vinylCalls, 1)
  assert.equal(state.vinyl, true)
  assert.equal(out.message, '')
})

test('遇到 NEED_LOGIN 静默中止且不继续请求下一项', async () => {
  const { state, deps } = makeDeps()
  deps.dailySignin = async () => {
    state.dailyCalls++
    throw new Error('NEED_LOGIN')
  }
  const out = await runAutoCheckin(103, deps)
  assert.equal(out.needLogin, true)
  assert.equal(state.daily, false)
  assert.equal(state.vinylCalls, 0)
  assert.equal(out.message, '')
})
