import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseLrcWithTranslation } from '../src/core/lyricParser.ts'

test('逐字歌词保留普通括号、嵌套括号和标点，只有完整的时间标签才断开', () => {
  const [line] = parseLrcWithTranslation('', '', '',
    '[1000,2000](1000,800,0)Hey (you) (1800,1200,0)sing (a (b)) (1,2)!')
  assert.equal(line.text, 'Hey (you) sing (a (b)) (1,2)!')
  assert.deepEqual(line.words, [
    { start: 1, duration: 0.8, text: 'Hey (you) ' },
    { start: 1.8, duration: 1.2, text: 'sing (a (b)) (1,2)!' },
  ])
})

test('间隔 300 毫秒的歌词优先匹配精确时间戳，译文和罗马音各自只用一次', () => {
  const lines = parseLrcWithTranslation(
    '[00:01.00]A\n[00:01.30]B\n[00:01.60]C',
    '[00:01.00]甲\n[00:01.30]乙\n[00:01.60]丙',
    '[00:01.00]aa\n[00:01.60]cc',
  )
  assert.deepEqual(lines.map((line) => line.translation), ['甲', '乙', '丙'])
  assert.deepEqual(lines.map((line) => line.romaji), ['aa', undefined, 'cc'])
})

test('译文缺行时保留更接近下一行的候选，允许 450 毫秒内的误差', () => {
  const lines = parseLrcWithTranslation(
    '[00:01.00]A\n[00:01.30]B\n[00:02.00]C\n[00:03.00]D',
    '[00:01.25]乙\n[00:02.45]丙\n[00:03.451]丁',
  )
  assert.deepEqual(lines.map((line) => line.translation), [undefined, '乙', '丙', undefined])
})

test('同时开始的合唱行按原顺序匹配，重复的旧时间戳不会阻挡后续精确匹配', () => {
  const lines = parseLrcWithTranslation(
    '[00:01.00]A\n[00:01.00]B\n[00:01.30]C',
    '[00:00.90]旧\n[00:00.90]旧\n[00:01.00]甲\n[00:01.00]乙\n[00:01.30]丙',
  )
  assert.deepEqual(lines.map((line) => line.translation), ['甲', '乙', '丙'])
  const partial = parseLrcWithTranslation(
    '[00:01.00]A\n[00:01.00]B\n[00:01.30]C', '[00:01.30]丙',
  )
  assert.deepEqual(partial.map((line) => line.translation), [undefined, undefined, '丙'])
})
