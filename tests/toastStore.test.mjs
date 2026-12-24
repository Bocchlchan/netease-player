import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { MAX_VISIBLE_TOASTS, useToastStore } from '../src/store/toastStore.ts'

beforeEach(() => {
  useToastStore.getState().clear()
})

after(() => {
  useToastStore.getState().clear()
})

test('distinct messages stack instead of overwriting each other', () => {
  const { show } = useToastStore.getState()
  show('第一条通知')
  show('第二条通知')
  show('第三条通知')

  const list = useToastStore.getState().toasts
  assert.equal(list.length, 3)
  assert.deepEqual(
    list.map((t) => t.msg),
    ['第一条通知', '第二条通知', '第三条通知'],
  )
  assert.ok(list.every((t) => !t.leaving && t.count === 1))
})

test('identical active messages merge count and bump pulseKey to replay wobble', () => {
  const { show } = useToastStore.getState()
  show('已切换音效：Nightcore')
  show('已切换音效：Nightcore')
  show('已切换音效：Nightcore')

  const list = useToastStore.getState().toasts
  assert.equal(list.length, 1)
  assert.equal(list[0].count, 3)
  assert.equal(list[0].pulseKey, 2)
})

test('warning notifications keep their emphasized presentation', () => {
  const { show } = useToastStore.getState()
  show('输出设备正在使用', true)

  const [toast] = useToastStore.getState().toasts
  assert.equal(toast.warning, true)
})

test('exceeding MAX_VISIBLE_TOASTS marks oldest toast as leaving without dropping newest', () => {
  const { show } = useToastStore.getState()
  for (let i = 1; i <= MAX_VISIBLE_TOASTS + 1; i++) {
    show(`消息 ${i}`)
  }

  const list = useToastStore.getState().toasts
  const active = list.filter((t) => !t.leaving)
  assert.equal(active.length, MAX_VISIBLE_TOASTS)
  assert.equal(list[0].leaving, true)
  assert.equal(active[active.length - 1].msg, `消息 ${MAX_VISIBLE_TOASTS + 1}`)
})

test('dismiss only exits the targeted toast', () => {
  const { show, dismiss } = useToastStore.getState()
  show('A')
  show('B')
  const firstId = useToastStore.getState().toasts[0].id
  dismiss(firstId)

  const list = useToastStore.getState().toasts
  assert.equal(list[0].leaving, true)
  assert.equal(list[1].leaving, false)
})
