import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createNavigation } from '../src/hooks/useNavigation.ts'

test('不同专辑共享详情页，后到的旧响应不能覆盖当前专辑，前进后退按专辑恢复', async () => {
  let state
  const nav = createNavigation('new', (next) => { state = next })
  const first = Promise.withResolvers()
  const shown = []
  const open = (id, result) => nav.runLoader('album', async () => {
    const album = await result
    return () => shown.push(album)
  }, id)
  const slow = open(11, first.promise)
  await open(22, Promise.resolve(22))
  first.resolve(11)
  await slow
  assert.deepEqual(shown, [22])
  assert.equal(state.loading, false)
  await nav.goBack()
  await nav.goForward()
  assert.deepEqual(shown, [22, 11, 22])
  await nav.goBack()
  nav.setView('settings')
  assert.equal(state.canGoForward, false)
})

test('搜索取消和切换页签后，旧请求的成功与失败都不能修改新页面', async () => {
  let state
  const nav = createNavigation('new', (next) => { state = next })
  const results = []
  const first = Promise.withResolvers()
  const second = Promise.withResolvers()
  const rejected = nav.runLoader('search', () => first.promise, '1:test')
  const slow = nav.runLoader('search', () => second.promise, '10:test')
  first.reject(new Error('stale'))
  await rejected
  assert.equal(state.loading, true)
  nav.setView('downloads')
  second.resolve(() => results.push('stale'))
  await slow
  assert.deepEqual(results, [])
  assert.equal(state.view, 'downloads')
  assert.equal(state.loadFailed, false)
  assert.equal(state.loading, false)
})

test('返回私人 FM 不会重新发起自动播放', async () => {
  const nav = createNavigation('new', () => {})
  let starts = 0
  await nav.runLoader('fm', async () => () => { starts++ })
  nav.setView('settings')
  await nav.goBack()
  assert.equal(starts, 1)
})

test('页面加载失败后可重试，重试不会增加历史记录', async (t) => {
  t.mock.method(console, 'error', () => {})
  let state
  const nav = createNavigation('new', (next) => { state = next })
  let calls = 0
  await nav.runLoader('playlist', async () => {
    if (!calls++) throw new Error('offline')
  }, 7)
  assert.equal(state.loadFailed, true)
  await nav.retry()
  assert.equal(state.loadFailed, false)
  assert.equal(calls, 2)
  await nav.goBack()
  assert.equal(state.view, 'new')
})
