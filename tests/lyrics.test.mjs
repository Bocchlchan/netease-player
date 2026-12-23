import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  isWordSyncedLyrics,
  mergeAuxLyrics,
  parseLrcWithTranslation,
  parseRichLyric,
} from '../src/core/lyricParser.ts'
import { loadSimplifiedConverter } from '../src/core/lyricScript.ts'
import {
  formatDisplaySongName,
  isMaskedLyricLine,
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

test('中文打码歌词支持繁简跨库对齐、合并句精准截取、保留逐字时间轴与中文半打码词形还原', async () => {
  const toSimplified = await loadSimplifiedConverter()
  assert.ok(toSimplified)

  // 1. QQ QRC 简体逐字 + 空格打码 对齐 繁体合并行外部词源（关于小熊）
  const qrc =
    '[51703,1229]他(51703,143)看(51846,150)着(51996,144)他(52140,173)们(52313,177)打(52490,261)闹(52751,181)\n' +
    '[54561,939]看(54561,133)过(54694,134)他(54828,138)们 (54966,160)**(55126,374)\n' +
    '[55758,1048]看(55758,117)过(55875,153)女(56028,140)孩(56168,206)抽(56374,282)搐(56656,150)'
  const origQrc = parseRichLyric(qrc, 'qrc')
  const extTrad = parseLrcWithTranslation(
    '[00:51.16] 他看著他們打鬧 有時被丟來丟去\n' +
      '[00:54.28] 看過他們打砲 看過女孩抽搐',
  )
  const merged = mergeUncensoredLyrics(origQrc, extTrad, { normalizeScript: toSimplified })
  assert.equal(merged.restoredCount, 1)
  assert.equal(merged.lyrics[1].text, '看过他们打砲')
  assert.deepEqual(
    merged.lyrics[1].words?.map((w) => w.text),
    ['看', '过', '他', '们', '打砲'],
  )

  // 2. 纯文本繁简对齐时保留原句简体用字（贫民百万歌星）
  const plainMerged = mergeUncensoredFromPlainTexts(
    [{ time: 75.6, text: '我也是******* 我很俗气 我也想要Rich' }],
    ['我也是Bitches 我很俗氣 我也想要Rich'],
    { normalizeScript: toSimplified },
  )
  assert.equal(plainMerged.restoredCount, 1)
  assert.equal(plainMerged.lyrics[0].text, '我也是Bitches 我很俗气 我也想要Rich')

  // 3. 中文单星号半打码识别与无歧义词形还原（不误伤双星号和算式）
  assert.equal(isMaskedLyricLine('这是犯傻* 穷人在欺负穷人'), true)
  assert.equal(isMaskedLyricLine('挣钱的人能让女人帮他 * * *'), true)
  const cnDict = restoreMaskedProfanity([
    { time: 10, text: '车里的人在喊 你他*挤什么挤' },
    { time: 12, text: '这是犯傻* 穷人在欺负穷人' },
    { time: 14, text: '因为**都给了医生' },
    { time: 16, text: '钱才是他**' },
    { time: 18, text: '二*二等于四' },
  ])
  assert.equal(cnDict.restoredCount, 2)
  assert.equal(cnDict.lyrics[0].text, '车里的人在喊 你他妈挤什么挤')
  assert.equal(cnDict.lyrics[1].text, '这是犯傻逼 穷人在欺负穷人')
  assert.equal(cnDict.lyrics[2].text, '因为**都给了医生')
  assert.equal(cnDict.lyrics[3].text, '钱才是他**')
  assert.equal(cnDict.lyrics[4].text, '二*二等于四')
})

test('酷我双语 lrcx 把 <0,0> 翻译行归属到上一句原文，不拆成独立主歌词也不串行', () => {
  const kuwoBilingual = [
    '[ml:1.0]',
    '[kuwo:060]',
    '[00:00.000]<7520,-7520>FORFEIT<11280,-3760> <15040,0>-<18800,3760> <22560,7520>2hollis',
    '[00:04.707]<0,0>以<0,0>下<0,0>歌<0,0>词<0,0>翻<0,0>译<0,0>由<0,0>文<0,0>曲<0,0>大<0,0>模<0,0>型<0,0>提<0,0>供',
    '[00:04.707]<3520,-3520>Done <6496,-160>done <10856,2520>done',
    '[00:06.946]<0,0>结<0,0>束<0,0> <0,0>结<0,0>束<0,0> <0,0>结<0,0>束',
    '[00:06.946]<3328,-3328>Two',
    '[00:12.802]<0,0>二',
    '[00:12.802]<2376,-2376>For-<3484,-1108>for-<5600,-928>for-<12288,-4352>forfeit',
    '[00:15.570]<0,0>放<0,0>-<0,0>放<0,0>-<0,0>放<0,0>-<0,0>放<0,0>弃',
    '[00:33.605]<2752,-2752>Uh <6304,-96>aye <9952,2144>aye',
    '[00:35.781]<0,0> <0,0> <0,0> ',
  ].join('\n')

  const parsed = parseRichLyric(kuwoBilingual, 'lrcx')
  assert.deepEqual(
    parsed.map((line) => ({ text: line.text, translation: line.translation ?? null, hasWords: Boolean(line.words?.length) })),
    [
      { text: 'FORFEIT - 2hollis', translation: null, hasWords: true },
      { text: 'Done done done', translation: '结束 结束 结束', hasWords: true },
      { text: 'Two', translation: '二', hasWords: true },
      { text: 'For-for-for-forfeit', translation: '放-放-放-放弃', hasWords: true },
      { text: 'Uh aye aye', translation: null, hasWords: true },
    ],
  )
  assert.equal(isWordSyncedLyrics(parsed), true)

  // 全 <0,0> 无逐字时间轴的酷我歌词仍保留为主歌词，不被误删
  const allZeroOnly = [
    '[kuwo:060]',
    '[00:01.000]<0,0>第一句',
    '[00:04.000]<0,0>第二句',
  ].join('\n')
  assert.deepEqual(
    parseRichLyric(allZeroOnly, 'lrcx').map((l) => l.text),
    ['第一句', '第二句'],
  )

  // 合并辅助译文时先按文本精确匹配，避免临近未匹配行抢走下一行译文
  const merged = mergeAuxLyrics(
    [
      { time: 6.94, text: 'Some unmatched adlib' },
      { time: 6.94, text: 'Two' },
    ],
    [{ time: 6.94, text: 'Two', translation: '二' }],
  )
  assert.equal(merged[0].translation, undefined)
  assert.equal(merged[1].translation, '二')
})
