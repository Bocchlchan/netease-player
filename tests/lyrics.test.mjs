import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  isWordSyncedLyrics,
  mergeAuxLyrics,
  parseLrcWithTranslation,
  parseRichLyric,
} from '../src/core/lyricParser.ts'
import {
  formatDisplaySongName,
  mergeUncensoredFromPlainTexts,
  mergeUncensoredLyrics,
  restoreMaskedProfanity,
  restoreMaskedText,
} from '../src/core/lyricUncensor.ts'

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

test('解析酷狗 KRC 逐字歌词并提取内嵌译文与罗马音', () => {
  const langJson = JSON.stringify({
    content: [
      { type: 1, lyricContent: [['要是这是场梦']] },
      { type: 0, lyricContent: [['yu me ', 'na ', 'ra ', 'ba']] },
    ],
  })
  const b64 = Buffer.from(langJson, 'utf8').toString('base64')
  const krc = `[language:${b64}]\n[1000,1200]<0,300,0>夢<300,300,0>な<600,300,0>ら<900,300,0>ば`
  const [line] = parseRichLyric(krc, 'krc')
  assert.equal(line.time, 1)
  assert.equal(line.text, '夢ならば')
  assert.equal(line.translation, '要是这是场梦')
  assert.equal(line.romaji, 'yu me na ra ba')
  assert.equal(line.words?.length, 4)
  assert.deepEqual(line.words?.[1], { start: 1.3, duration: 0.3, text: 'な' })
  assert.equal(isWordSyncedLyrics([line]), true)
})

test('解析 QQ QRC 逐字歌词与 QRC 罗马音并解码 XML 实体', () => {
  const qrc = '<QrcInfos><Lyric_1 LyricContent="[1000,2000]I&apos;m(1000,500) here(1500,500)"/></QrcInfos>'
  const roma = '<QrcInfos><Lyric_1 LyricContent="[1000,2000]wo(1000,500) zai(1500,500)"/></QrcInfos>'
  const [line] = parseRichLyric(qrc, 'qrc', '[00:01.00]我在这里', roma)
  assert.equal(line.text, "I'm here")
  assert.equal(line.translation, '我在这里')
  assert.equal(line.romaji, 'wo zai')
  assert.deepEqual(line.words, [
    { start: 1, duration: 0.5, text: "I'm" },
    { start: 1.5, duration: 0.5, text: ' here' },
  ])
})

test('解析酷我 LRCX 八进制逐字时间戳', () => {
  // [kuwo:127] => octal 87 => k1=8, k2=7
  const lrcx = '[kuwo:127]\n[00:02.250]<3150,-3150>词<6750,450>：<10350,4050>周'
  const [line] = parseRichLyric(lrcx, 'lrcx')
  assert.equal(line.text, '词：周')
  assert.deepEqual(line.words, [
    { start: 2.25, duration: 0.45, text: '词' },
    { start: 2.7, duration: 0.45, text: '：' },
    { start: 3.15, duration: 0.45, text: '周' },
  ])
})

test('解析 AMLL TTML 逐字歌词并保留英文词间空格与中文翻译', () => {
  const ttml =
    '<tt xmlns="http://www.w3.org/ns/ttml" itunes:timing="Word"><body><div>' +
    '<p begin="00:10.000" end="00:12.000">' +
    '<span begin="00:10.000" end="00:10.800">Hello</span> ' +
    '<span begin="00:11.000" end="00:12.000">world</span>' +
    '<span ttm:role="x-translation" xml:lang="ko">안녕 세상</span>' +
    '<span ttm:role="x-translation" xml:lang="zh-Hans">你好世界</span>' +
    '<span ttm:role="x-roman">he-llo world</span>' +
    '</p></div></body></tt>'
  const [line] = parseRichLyric(ttml, 'ttml')
  assert.equal(line.text, 'Hello world')
  assert.equal(line.translation, '你好世界')
  assert.equal(line.romaji, 'he-llo world')
  assert.deepEqual(line.words, [
    { start: 10, duration: 0.8, text: 'Hello ' },
    { start: 11, duration: 1, text: 'world' },
  ])
})

test('解析增强型 LRC 并支持升级逐字歌词时保留原有译文', () => {
  const [enhanced] = parseLrcWithTranslation('[00:05.00]<00:05.00>Hi <00:05.60>there')
  assert.equal(enhanced.text, 'Hi there')
  assert.equal(enhanced.words?.length, 2)
  assert.equal(isWordSyncedLyrics([enhanced]), true)

  const merged = mergeAuxLyrics(
    [enhanced],
    [{ time: 5.1, text: 'Hi there', translation: '嗨，在吗', romaji: 'hai' }],
  )
  assert.equal(merged[0].translation, '嗨，在吗')
  assert.equal(merged[0].romaji, 'hai')
  assert.equal(merged[0].words?.length, 2)
})

test('去码还原支持省略号撇号变体、纯文本上下文匹配、词形兜底并保留逐字时间轴', () => {
  const synced = mergeUncensoredLyrics(
    [
      {
        time: 10,
        text: 'F*****’ these hoes, f*****’ these hoes',
        words: [
          { start: 10, duration: 0.4, text: 'F*****’ ' },
          { start: 10.4, duration: 0.4, text: 'these ' },
          { start: 10.8, duration: 0.4, text: 'hoes, ' },
          { start: 11.2, duration: 0.4, text: 'f*****’ ' },
          { start: 11.6, duration: 0.4, text: 'these ' },
          { start: 12.0, duration: 0.4, text: 'hoes' },
        ],
      },
    ],
    [{ time: 12.6, text: 'Fucking these hoes, fucking these hoes' }],
  )
  assert.equal(synced.restoredCount, 1)
  assert.equal(synced.lyrics[0].text, 'Fucking these hoes, fucking these hoes')
  assert.equal(synced.lyrics[0].words?.[0].text, 'Fucking ')
  assert.equal(synced.lyrics[0].words?.[3].text, 'fucking ')

  const plain = mergeUncensoredFromPlainTexts(
    [
      { time: 1, text: 'Let the beat drop' },
      { time: 2, text: 'All the b***** pop' },
    ],
    ['Intro line\nLet the beat drop\nAll the bitches pop'],
  )
  assert.equal(plain.restoredCount, 1)
  assert.equal(plain.lyrics[1].text, 'All the bitches pop')

  const dict = restoreMaskedProfanity([
    { time: 3, text: 'a n**** hit' },
    { time: 4, text: 'w a n**** be f*****’' },
    { time: 5, text: 'F*****’ these hoes' },
    { time: 6, text: 'All the b***** pop that ass' },
  ])
  assert.equal(dict.restoredCount, 4)
  assert.equal(dict.lyrics[0].text, 'a nigga hit')
  assert.equal(dict.lyrics[1].text, 'w a nigga be fuckin’')
  assert.equal(dict.lyrics[2].text, 'Fuckin’ these hoes')
  assert.equal(dict.lyrics[3].text, 'All the bitches pop that ass')
  assert.equal(restoreMaskedText('Can A n***a Hit It'), 'Can A nigga Hit It')
})

test('网易云 YRC 与 LRC 存在 >450ms 偏移时仍按原文对齐并保留译文', () => {
  const lrc =
    '[00:19.840] Make it pop on me\n' +
    '[00:23.148] Have we met before? You sure you don\'t owe me one?\n' +
    '[00:26.646] F*** a n**** b****, you don\'t like that, huh?'
  const tlyric =
    '[00:19.840] 为我扭动\n' +
    '[00:23.148] 我们见过吗？你确定不欠我一次？\n' +
    '[00:26.646] 去他妈的 你不喜欢是吧？'
  const yrc =
    '[19590,2000](19590,1000,0)Make it pop on me\n' +
    '[23910,2000](23910,1000,0)Have we met before? You sure you don\'t owe me one?\n' +
    '[27240,2000](27240,1000,0)F*** a n**** b****, you don\'t like that, huh?'
  const parsed = parseLrcWithTranslation(lrc, tlyric, '', yrc)
  assert.deepEqual(
    parsed.map((line) => line.translation),
    ['为我扭动', '我们见过吗？你确定不欠我一次？', '去他妈的 你不喜欢是吧？'],
  )
})

test('网易云逐字拆分星号的 YRC 行去码后仍保留逐字时间轴，并支持歌名去码显示', () => {
  const yrc =
    "[15570,1830](15570,60,0)F(15630,0,0)*(15630,0,0)*(15630,0,0)*(15630,0,0)*(15630,0,0)*(15630,0,0)' (15630,120,0)them (15750,300,0)hoes\n" +
    '[27240,2070](27240,60,0)F(27300,0,0)*(27300,0,0)*(27300,0,0)* (27300,30,0)a (27330,60,0)n(27390,0,0)*(27390,0,0)*(27390,0,0)*(27390,0,0)* (27390,90,0)b(27480,160,0)*(27640,160,0)*(27800,160,0)*(27960,160,0)*'
  const parsed = parseLrcWithTranslation('', '', '', yrc)
  const fromPlain = mergeUncensoredFromPlainTexts(parsed, ['Fuck a nigga bitch'])
  const final = restoreMaskedProfanity(fromPlain.lyrics).lyrics

  assert.equal(final[0].text, "Fuckin' them hoes")
  assert.equal(final[0].words?.length, 3)
  assert.equal(final[0].words?.[0].text, "Fuckin' ")
  assert.equal(final[0].words?.[0].start, 15.57)

  assert.equal(final[1].text, 'Fuck a nigga bitch')
  assert.equal(final[1].words?.length, 4)
  assert.deepEqual(
    final[1].words?.map((w) => w.text),
    ['Fuck ', 'a ', 'nigga ', 'bitch'],
  )

  assert.equal(formatDisplaySongName('Can A n***a Hit It', true), 'Can A nigga Hit It')
  assert.equal(formatDisplaySongName('Can A n***a Hit It', false), 'Can A n***a Hit It')
})
