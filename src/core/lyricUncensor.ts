import type { LyricLine } from './lyricParser'

const MASK_RUN_RE =
  /[*＊]{2,}|[*＊](?:\s+[*＊])+|(?<=[A-Za-z0-9\u4e00-\u9fff])[*＊]+(?=[A-Za-z0-9\u4e00-\u9fff])|(?<=[\u4e00-\u9fff])[*＊]|[*＊](?=[\u4e00-\u9fff])/
const MASK_SPLIT_RE = /([*＊](?:\s*[*＊])*)/
const MASK_PART_RE = /^[*＊](?:\s*[*＊])*$/
const HAS_CONTENT_RE = /[A-Za-z0-9\u4e00-\u9fff]/
const CJK_RE = /[\u4e00-\u9fff]/
const PUNCT_RE = /[\s,.!?;:'"“”‘’()（）[\]【】\-—–…·、，。！？；：~`]/g
const MASKED_TOKEN_RE = /([A-Za-z][A-Za-z*＊]*[*＊]+[A-Za-z*＊'’]*|[*＊]+[A-Za-z][A-Za-z*＊'’]*)/g
const MASK_SPAN_RE =
  /[A-Za-z][A-Za-z*＊]*[*＊]+[A-Za-z*＊'’]*|[*＊]+[A-Za-z][A-Za-z*＊'’]*|[*＊](?:\s*[*＊])+|(?<=[\u4e00-\u9fff])[*＊]|[*＊](?=[\u4e00-\u9fff])/g

export interface UncensorMergeOptions {
  normalizeScript?: (text: string) => string
}

const CHINESE_PROFANITY_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/操你[*＊](?![*＊])/g, '操你妈'],
  [/草你[*＊](?![*＊])/g, '草你妈'],
  [/肏你[*＊](?![*＊])/g, '肏你妈'],
  [/干你[*＊](?![*＊])/g, '干你妈'],
  [/幹你[*＊](?![*＊])/g, '幹你媽'],
  [/日你[*＊](?![*＊])/g, '日你妈'],
  [/去你[*＊](?![*＊])/g, '去你妈'],
  [/去他[*＊](?![*＊])/g, '去他妈'],
  [/操[*＊]妈/g, '操你妈'],
  [/草[*＊]妈/g, '草你妈'],
  [/去[*＊]妈/g, '去你妈'],
  [/操[*＊]媽/g, '操你媽'],
  [/草[*＊]媽/g, '草你媽'],
  [/去[*＊]媽/g, '去你媽'],
  [/草泥[*＊](?![*＊])/g, '草泥马'],
  [/你妈[*＊](?![*＊])/g, '你妈逼'],
  [/你媽[*＊](?![*＊])/g, '你媽逼'],
  [/妈的[*＊](?![*＊])/g, '妈的逼'],
  [/媽的[*＊](?![*＊])/g, '媽的逼'],
  [/妈卖[*＊](?![*＊])/g, '妈卖批'],
  [/媽賣[*＊](?![*＊])/g, '媽賣批'],
  [/妈[*＊]的/g, '妈逼的'],
  [/媽[*＊]的/g, '媽逼的'],
  [/他[*＊]的/g, '他妈的'],
  [/你[*＊]的/g, '你妈的'],
  [/狗[*＊]的/g, '狗日的'],
  [/王八[*＊](?![*＊])/g, '王八蛋'],
  [/他[*＊](?![*＊])/g, '他妈'],
  [/妈[*＊](?![*＊])/g, '妈逼'],
  [/媽[*＊](?![*＊])/g, '媽逼'],
  [/傻[*＊](?![*＊])/g, '傻逼'],
  [/煞[*＊](?![*＊])/g, '煞笔'],
  [/牛[*＊](?![*＊])/g, '牛逼'],
  [/装[*＊](?![*＊])/g, '装逼'],
  [/裝[*＊](?![*＊])/g, '裝逼'],
  [/撕[*＊](?![*＊])/g, '撕逼'],
  [/二[*＊](?![*＊0-9一二三四五六七八九十])/g, '二逼'],
  [/苦[*＊](?![*＊])/g, '苦逼'],
  [/逗[*＊](?![*＊])/g, '逗逼'],
  [/懵[*＊](?![*＊])/g, '懵逼'],
  [/卧[*＊](?![*＊])/g, '卧槽'],
  [/臥[*＊](?![*＊])/g, '臥槽'],
  [/婊[*＊](?![*＊])/g, '婊子'],
  [/鸡[*＊](?![*＊])/g, '鸡巴'],
  [/雞[*＊](?![*＊])/g, '雞巴'],
]

const EXACT_PROFANITY_MAP: Readonly<Record<string, string>> = {
  'f***': 'fuck',
  'f****': 'fuck',
  'f**k': 'fuck',
  'f*ck': 'fuck',
  'f***in': 'fuckin',
  'f****n': 'fuckin',
  'f*****n': 'fuckin',
  "f*****'": "fuckin'",
  "f****n'": "fuckin'",
  'f**kin': 'fuckin',
  'f*ckin': 'fuckin',
  "f**kin'": "fuckin'",
  "f*ckin'": "fuckin'",
  'f******': 'fucking',
  'f*****g': 'fucking',
  'f****ng': 'fucking',
  'f***ing': 'fucking',
  'f**king': 'fucking',
  'f*cking': 'fucking',
  's***': 'shit',
  's**t': 'shit',
  'sh*t': 'shit',
  's*****': 'shitty',
  'b****': 'bitch',
  'b*****': 'bitches',
  'b**ch': 'bitch',
  'b*tch': 'bitch',
  'b***h': 'bitch',
  'b******': 'bitches',
  'b*****s': 'bitches',
  'b**ches': 'bitches',
  'b*tches': 'bitches',
  'n****': 'nigga',
  'n**ga': 'nigga',
  'n*gga': 'nigga',
  'n***a': 'nigga',
  'n*****': 'niggas',
  'n**gas': 'niggas',
  'n*ggas': 'niggas',
  'n***as': 'niggas',
  'n****s': 'niggas',
  'p****': 'pussy',
  'p**sy': 'pussy',
  'p*ssy': 'pussy',
  'a**': 'ass',
  'a******': 'asshole',
  'a**hole': 'asshole',
  'a*shole': 'asshole',
  'w****': 'whore',
  'wh*re': 'whore',
  'c***': 'cunt',
  'c*nt': 'cunt',
  'c*ck': 'cock',
  'd*ck': 'dick',
  'd*mn': 'damn',
  'sl*t': 'slut',
  'b*stard': 'bastard',
  'm***********': 'motherfucker',
  'm*****f*****': 'motherfucker',
  'm****f*****': 'motherfucker',
  'motherf**ker': 'motherfucker',
  'motherf*cker': 'motherfucker',
  'm*therf*cker': 'motherfucker',
  'm*****f******': 'motherfucking',
  "m*****f*****'": "motherfuckin'",
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function normalizeText(str: string): string {
  return str
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

function applyScriptNorm(str: string, normalizeScript?: (text: string) => string): string {
  return normalizeScript ? normalizeScript(str) : str
}

function stripForComparison(str: string, normalizeScript?: (text: string) => string): string {
  return normalizeText(applyScriptNorm(str, normalizeScript)).toLowerCase().replace(PUNCT_RE, '')
}

export function isMaskedLyricLine(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed || !HAS_CONTENT_RE.test(trimmed)) return false
  return MASK_RUN_RE.test(trimmed)
}

export function hasMaskedLyrics(lyrics: LyricLine[]): boolean {
  return lyrics.some(
    (line) => isMaskedLyricLine(line.text) || (Boolean(line.translation) && isMaskedLyricLine(line.translation!)),
  )
}

export function getMaskedTranslationIndices(lyrics: LyricLine[]): number[] {
  const indices: number[] = []
  for (let i = 0; i < lyrics.length; i++) {
    const tr = lyrics[i]?.translation
    if (tr && isMaskedLyricLine(tr)) indices.push(i)
  }
  return indices
}

export function applyRestoredTranslations(
  lyrics: LyricLine[],
  indices: number[],
  translations: string[],
): { lyrics: LyricLine[]; restoredCount: number } {
  if (indices.length === 0 || translations.length === 0) {
    return { lyrics, restoredCount: 0 }
  }
  const updates = new Map<number, string>()
  const limit = Math.min(indices.length, translations.length)
  for (let i = 0; i < limit; i++) {
    const idx = indices[i]
    const next = translations[i]?.trim()
    const orig = lyrics[idx]?.translation?.trim() ?? ''
    if (!next || next === orig || isMaskedLyricLine(next)) continue
    updates.set(idx, next)
  }
  if (updates.size === 0) return { lyrics, restoredCount: 0 }
  const nextLyrics = lyrics.map((line, idx) => {
    const replacement = updates.get(idx)
    return replacement ? { ...line, translation: replacement } : line
  })
  return { lyrics: nextLyrics, restoredCount: updates.size }
}

function buildMaskRegex(
  origText: string,
  normalizeScript?: (text: string) => string,
): RegExp | null {
  const normalized = normalizeText(applyScriptNorm(origText, normalizeScript))
  if (!normalized) return null
  const parts = normalized.split(MASK_SPLIT_RE)
  if (parts.length < 3) return null
  const hasCjk = CJK_RE.test(normalized)
  let pattern = '^\\s*'
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (!part) continue
    if (MASK_PART_RE.test(part)) {
      const maxLen = Math.max(12, part.length + 10)
      pattern += `[A-Za-z0-9\\u4e00-\\u9fff'’-]{1,${maxLen}}?`
    } else {
      // Allow apostrophe after a mask run (e.g. f*****') to match fuckin', fuckin, or fucking.
      const prevWasMask = i > 0 && MASK_PART_RE.test(parts[i - 1])
      const nextIsMask = i + 1 < parts.length && MASK_PART_RE.test(parts[i + 1])
      const encodeSpaces = (raw: string) => {
        if (!hasCjk) return raw.replace(/\s+/g, '\\s+')
        return raw
          .replace(/(?<=[\u4e00-\u9fff])\s+|\s+(?=[\u4e00-\u9fff])/g, '\\s*')
          .replace(/^\s+/, prevWasMask ? '\\s*' : '\\s+')
          .replace(/\s+$/, nextIsMask ? '\\s*' : '\\s+')
          .replace(/\s+/g, '\\s+')
      }
      if (prevWasMask && part.startsWith("'")) {
        const rest = part.slice(1)
        pattern += "['’g]?"
        if (rest) {
          pattern += encodeSpaces(escapeRegExp(rest).replace(/,/g, ',?'))
        }
      } else {
        pattern += encodeSpaces(escapeRegExp(part).replace(/'/g, "['’]?").replace(/,/g, ',?'))
      }
    }
  }
  pattern += '[,.!?;:，。！？；：~"\']*\\s*$'
  try {
    return new RegExp(pattern, 'i')
  } catch {
    return null
  }
}

function computeMedianOffsetSec(
  original: LyricLine[],
  external: LyricLine[],
  normalizeScript?: (text: string) => string,
): number {
  const extByKey = new Map<string, number[]>()
  for (const line of external) {
    if (isMaskedLyricLine(line.text)) continue
    const key = stripForComparison(line.text, normalizeScript)
    if (key.length < 4) continue
    const list = extByKey.get(key)
    if (list) list.push(line.time)
    else extByKey.set(key, [line.time])
  }

  const diffs: number[] = []
  for (const line of original) {
    if (isMaskedLyricLine(line.text)) continue
    const key = stripForComparison(line.text, normalizeScript)
    const times = extByKey.get(key)
    if (!times || times.length === 0) continue
    let bestDiff = Infinity
    for (const extTime of times) {
      const diff = extTime - line.time
      if (Math.abs(diff) < Math.abs(bestDiff)) bestDiff = diff
    }
    if (Math.abs(bestDiff) <= 12) {
      diffs.push(bestDiff)
      if (diffs.length >= 24) break
    }
  }

  if (diffs.length < 2) return 0
  diffs.sort((a, b) => a - b)
  const mid = Math.floor(diffs.length / 2)
  return diffs.length % 2 === 1 ? diffs[mid] : (diffs[mid - 1] + diffs[mid]) / 2
}

function computeTokenOverlap(
  origText: string,
  extText: string,
  normalizeScript?: (text: string) => string,
): number {
  const cleanOrig = applyScriptNorm(origText, normalizeScript)
    .replace(/[*＊]+/g, ' ')
    .toLowerCase()
  const extLower = normalizeText(applyScriptNorm(extText, normalizeScript)).toLowerCase()
  const origWords = cleanOrig
    .split(/[^a-z0-9\u4e00-\u9fff']+/i)
    .filter((w) => w.length >= 2 || /[\u4e00-\u9fff]/.test(w))
  if (origWords.length === 0) return 0

  let matched = 0
  for (const w of origWords) {
    if (extLower.includes(w)) matched += 1
  }
  return matched / origWords.length
}

function expandCandidateVariants(origText: string, candText: string): string[] {
  const out = [candText]
  if (!CJK_RE.test(origText)) return out
  const candClauses = candText
    .split(/\s+|[，。；！？、]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (candClauses.length < 2) return out

  const origCompact = normalizeText(origText).replace(/\s*([*＊](?:\s*[*＊])*)\s*/g, '$1')
  const origClauseCount = origCompact
    .split(/\s+|[，。；！？、]+/)
    .map((s) => s.trim())
    .filter(Boolean).length
  if (origClauseCount < 1 || origClauseCount >= candClauses.length || origClauseCount > 3) {
    return out
  }
  for (let i = 0; i <= candClauses.length - origClauseCount; i++) {
    const joined = candClauses.slice(i, i + origClauseCount).join(' ')
    if (joined && joined !== candText) out.push(joined)
  }
  return out
}

function isReasonableLength(origText: string, extText: string): boolean {
  const origLen = normalizeText(origText).length
  const extLen = normalizeText(extText).length
  if (origLen === 0 || extLen === 0) return false
  return extLen >= Math.max(1, Math.floor(origLen * 0.5)) && extLen <= Math.ceil(origLen * 1.9) + 6
}

function preserveCasingAndQuote(original: string, replacement: string): string {
  const usesCurly = original.includes('’')
  let out = usesCurly ? replacement.replace(/'/g, '’') : replacement
  const letters = original.replace(/[^A-Za-z]/g, '')
  if (letters.length > 1 && letters === letters.toUpperCase()) {
    out = out.toUpperCase()
  } else if (original[0] && original[0] >= 'A' && original[0] <= 'Z') {
    out = out[0].toUpperCase() + out.slice(1)
  }
  return out
}

function encodeLiteralFragment(
  rawSlice: string,
  isStart: boolean,
  isEnd: boolean,
  flexibleCjkSpace = false,
): string {
  if (!rawSlice) return ''
  const spaceToken = flexibleCjkSpace ? '\\s*' : '\\s+'
  const leadSpace = !isStart && /^\s/.test(rawSlice) ? spaceToken : ''
  const trailSpace = !isEnd && /\s$/.test(rawSlice) ? spaceToken : ''
  const core = normalizeText(rawSlice)
  if (!core) {
    return !isStart && !isEnd && /\s/.test(rawSlice) ? spaceToken : ''
  }
  const escaped = escapeRegExp(core)
    .replace(/'/g, "['’]?")
    .replace(/,/g, ',?\\s*')
  const spaced = flexibleCjkSpace
    ? escaped
        .replace(/(?<=[\u4e00-\u9fff])\s+|\s+(?=[\u4e00-\u9fff])/g, '\\s*')
        .replace(/\s+/g, '\\s+')
    : escaped.replace(/\s+/g, '\\s+')
  return leadSpace + spaced + trailSpace
}

function buildCaptureRegexForSpans(
  joined: string,
  spans: Array<{ start: number; end: number; token: string }>,
  allowRemainingMask = false,
): RegExp | null {
  if (spans.length === 0) return null
  const flexibleCjkSpace = CJK_RE.test(joined)
  const charClass = allowRemainingMask
    ? "[A-Za-z0-9\\u4e00-\\u9fff'’\\-*＊]"
    : "[A-Za-z0-9\\u4e00-\\u9fff'’-]"
  let pattern = '^\\s*'
  let pos = 0
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i]
    pattern += encodeLiteralFragment(joined.slice(pos, span.start), i === 0, false, flexibleCjkSpace)
    const maxLen = Math.max(14, span.token.length + 10)
    pattern += `(${charClass}{1,${maxLen}}?)`
    pos = span.end
  }
  pattern += encodeLiteralFragment(joined.slice(pos), false, true, flexibleCjkSpace)
  pattern += '[,.!?;:，。！？；：~"\']*\\s*$'
  try {
    return new RegExp(pattern, 'i')
  } catch {
    return null
  }
}

function findMaskSpans(text: string): Array<{ start: number; end: number; token: string }> {
  const spans: Array<{ start: number; end: number; token: string }> = []
  for (const m of text.matchAll(MASK_SPAN_RE)) {
    const start = m.index ?? 0
    spans.push({ start, end: start + m[0].length, token: m[0] })
  }
  return spans
}

function captureSpanValues(
  sourceText: string,
  spans: Array<{ start: number; end: number; token: string }>,
  replacement: string,
  normalizeScript?: (text: string) => string,
  allowRemainingMask = false,
): string[] | null {
  const origIsSimplified = !normalizeScript || normalizeScript(sourceText) === sourceText
  const cmpSource = applyScriptNorm(sourceText, normalizeScript)
  const cmpSpans = cmpSource === sourceText ? spans : findMaskSpans(cmpSource)
  if (cmpSpans.length !== spans.length) return null
  const captureRe = buildCaptureRegexForSpans(cmpSource, cmpSpans, allowRemainingMask)
  const cmpReplacement = normalizeText(applyScriptNorm(replacement, normalizeScript))
  const match = captureRe ? cmpReplacement.match(captureRe) : null
  if (!match || match.length < spans.length + 1) return null
  return spans.map((s, idx) => {
    const rawCap = match[idx + 1]
    const scripted = origIsSimplified && normalizeScript ? normalizeScript(rawCap) : rawCap
    return preserveCasingAndQuote(s.token, scripted)
  })
}

function spliceSpansIntoText(
  origText: string,
  spans: Array<{ start: number; end: number; token: string }>,
  spanValues: string[],
  replacement: string,
): string {
  let out = ''
  let pos = 0
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i]
    let chunk = origText.slice(pos, span.start)
    const val = spanValues[i]
    if (
      /[\u4e00-\u9fff]\s+$/.test(chunk) &&
      /^[\u4e00-\u9fff]/.test(val) &&
      !new RegExp(`\\s${escapeRegExp(val)}`).test(replacement)
    ) {
      chunk = chunk.replace(/\s+$/, '')
    }
    out += chunk + val
    pos = span.end
  }
  out += origText.slice(pos)
  return out
}

function remapWordsToReplacement(
  words: NonNullable<LyricLine['words']>,
  replacement: string,
  explicitSpanValues?: string[],
  origText?: string,
  normalizeScript?: (text: string) => string,
): NonNullable<LyricLine['words']> | null {
  const joined = words.map((w) => w.text).join('')
  const spans = findMaskSpans(joined)
  if (spans.length === 0) return words

  const allowRemainingMask = isMaskedLyricLine(replacement)
  let spanValues = explicitSpanValues
  if (!spanValues || spanValues.length !== spans.length) {
    spanValues =
      captureSpanValues(joined, spans, replacement, normalizeScript, allowRemainingMask) ?? undefined
    if (!spanValues && origText && origText !== joined) {
      const origSpans = findMaskSpans(origText)
      if (origSpans.length === spans.length) {
        spanValues =
          captureSpanValues(origText, origSpans, replacement, normalizeScript, allowRemainingMask) ??
          undefined
      }
    }
    if (!spanValues || spanValues.length !== spans.length) return null
  }

  // Record character offsets for every word entry so multi-chunk masks (e.g. F, *, *, *, *, *, ')
  // collapse cleanly into a single word entry preserving the original start/end timing.
  const ranges: Array<{ start: number; end: number }> = []
  let cursor = 0
  for (const w of words) {
    ranges.push({ start: cursor, end: cursor + w.text.length })
    cursor += w.text.length
  }

  const nextWords: NonNullable<LyricLine['words']> = []
  let wordIdx = 0
  for (let sIdx = 0; sIdx < spans.length; sIdx++) {
    const span = spans[sIdx]
    const rep = spanValues[sIdx]
    while (wordIdx < words.length && ranges[wordIdx].end <= span.start) {
      nextWords.push(words[wordIdx])
      wordIdx++
    }
    const firstIdx = wordIdx
    let lastIdx = firstIdx
    while (lastIdx < words.length && ranges[lastIdx].start < span.end) {
      lastIdx++
    }
    lastIdx -= 1
    if (firstIdx > lastIdx || firstIdx >= words.length) return null

    const firstRange = ranges[firstIdx]
    const lastRange = ranges[lastIdx]
    const prefix = span.start > firstRange.start
      ? words[firstIdx].text.slice(0, span.start - firstRange.start)
      : ''
    const suffix = span.end < lastRange.end
      ? words[lastIdx].text.slice(span.end - lastRange.start)
      : ''

    if (prefix) {
      nextWords.push({
        start: words[firstIdx].start,
        duration: Math.max(0.01, words[firstIdx].duration),
        text: prefix,
      })
    } else if (
      nextWords.length > 0 &&
      /[\u4e00-\u9fff]\s+$/.test(nextWords[nextWords.length - 1].text) &&
      /^[\u4e00-\u9fff]/.test(rep) &&
      !new RegExp(`\\s${escapeRegExp(rep)}`).test(replacement)
    ) {
      const prev = nextWords[nextWords.length - 1]
      nextWords[nextWords.length - 1] = { ...prev, text: prev.text.replace(/\s+$/, '') }
    }

    const startSec = words[firstIdx].start
    let endSec = startSec + words[firstIdx].duration
    for (let k = firstIdx; k <= lastIdx; k++) {
      endSec = Math.max(endSec, words[k].start + words[k].duration)
    }
    // If another masked span starts inside the same last word entry, only consume up to span.end.
    const nextSpanStart = spans[sIdx + 1]?.start ?? Infinity
    if (nextSpanStart < lastRange.end) {
      nextWords.push({
        start: startSec,
        duration: Math.max(0.01, Math.round((endSec - startSec) * 1000) / 1000),
        text: rep,
      })
      words = words.map((w, i) =>
        i === lastIdx ? { ...w, text: w.text.slice(span.end - lastRange.start) } : w,
      )
      ranges[lastIdx] = { start: span.end, end: lastRange.end }
      wordIdx = lastIdx
      continue
    }

    nextWords.push({
      start: startSec,
      duration: Math.max(0.01, Math.round((endSec - startSec) * 1000) / 1000),
      text: rep + suffix,
    })
    wordIdx = lastIdx + 1
  }
  while (wordIdx < words.length) {
    nextWords.push(words[wordIdx])
    wordIdx++
  }

  if (!allowRemainingMask && nextWords.some((w) => /[*＊]/.test(w.text))) return null
  return nextWords
}

function buildLineWithReplacement(
  line: LyricLine,
  replacement: string,
  explicitSpanValues?: string[],
  normalizeScript?: (text: string) => string,
): LyricLine {
  let finalText = replacement
  if (normalizeScript) {
    const origSpans = findMaskSpans(line.text)
    const captured = origSpans.length
      ? captureSpanValues(line.text, origSpans, replacement, normalizeScript, isMaskedLyricLine(replacement))
      : null
    if (captured) {
      finalText = spliceSpansIntoText(line.text, origSpans, captured, replacement)
    } else if (normalizeScript(line.text) === line.text) {
      finalText = normalizeScript(replacement)
    }
  }
  const restored: LyricLine = { ...line, text: finalText }
  if (line.words?.length) {
    const joinedOrig = line.words.map((w) => w.text).join('')
    const remapped = remapWordsToReplacement(
      line.words,
      finalText,
      explicitSpanValues,
      line.text,
      normalizeScript,
    )
    if (remapped) {
      restored.words = remapped
      if (normalizeText(joinedOrig) === normalizeText(line.text)) {
        restored.text = remapped.map((w) => w.text).join('').trim() || finalText
      }
      return restored
    }
    delete restored.words
  }
  return restored
}

export function mergeUncensoredLyrics(
  original: LyricLine[],
  external: LyricLine[],
  options?: UncensorMergeOptions,
): { lyrics: LyricLine[]; restoredCount: number } {
  if (original.length === 0 || external.length === 0) {
    return { lyrics: original, restoredCount: 0 }
  }

  const normalizeScript = options?.normalizeScript
  const offsetSec = computeMedianOffsetSec(original, external, normalizeScript)
  let restoredCount = 0

  const nextLyrics = original.map((line) => {
    if (!isMaskedLyricLine(line.text)) return line

    const expectedTime = line.time + offsetSec
    const maskRegex = buildMaskRegex(line.text, normalizeScript)

    let bestRegexMatch: { text: string; delta: number } | null = null
    let bestOverlapMatch: { text: string; score: number } | null = null

    for (const candidate of external) {
      const rawCand = candidate.text.trim()
      if (!rawCand || isMaskedLyricLine(rawCand)) continue
      const delta = Math.abs(candidate.time - expectedTime)
      if (delta > 3.5) continue

      const variants = expandCandidateVariants(line.text, rawCand)
      let matchedVariantByRegex = false
      for (const candText of variants) {
        if (!isReasonableLength(line.text, candText)) continue
        const cmpCand = normalizeText(applyScriptNorm(candText, normalizeScript))
        if (maskRegex && maskRegex.test(cmpCand)) {
          if (!bestRegexMatch || delta < bestRegexMatch.delta) {
            bestRegexMatch = { text: candText, delta }
          }
          matchedVariantByRegex = true
          break
        }
      }
      if (matchedVariantByRegex) continue

      if (delta <= 2.0 && isReasonableLength(line.text, rawCand)) {
        const overlap = computeTokenOverlap(line.text, rawCand, normalizeScript)
        if (overlap >= 0.55) {
          const score = overlap * 10 - delta
          if (!bestOverlapMatch || score > bestOverlapMatch.score) {
            bestOverlapMatch = { text: rawCand, score }
          }
        }
      }
    }

    const replacement = bestRegexMatch?.text ?? bestOverlapMatch?.text
    if (!replacement || replacement === line.text) return line

    restoredCount += 1
    return buildLineWithReplacement(line, replacement, undefined, normalizeScript)
  })

  return {
    lyrics: restoredCount > 0 ? nextLyrics : original,
    restoredCount,
  }
}

export function mergeUncensoredFromPlainTexts(
  original: LyricLine[],
  plainTexts: string[],
  options?: UncensorMergeOptions,
): { lyrics: LyricLine[]; restoredCount: number } {
  if (original.length === 0 || plainTexts.length === 0) {
    return { lyrics: original, restoredCount: 0 }
  }

  const normalizeScript = options?.normalizeScript
  const cleanLines = plainTexts
    .flatMap((doc) => doc.split(/\r?\n/))
    .map((l) => l.trim())
    .filter((l) => Boolean(l) && !isMaskedLyricLine(l))
  if (cleanLines.length === 0) return { lyrics: original, restoredCount: 0 }

  let restoredCount = 0
  const nextLyrics = original.map((line, idx) => {
    if (!isMaskedLyricLine(line.text)) return line
    const maskRegex = buildMaskRegex(line.text, normalizeScript)
    if (!maskRegex) return line

    const prevKey = idx > 0 ? stripForComparison(original[idx - 1].text, normalizeScript) : ''
    const nextKey = idx + 1 < original.length ? stripForComparison(original[idx + 1].text, normalizeScript) : ''

    let best: { text: string; score: number } | null = null
    for (let i = 0; i < cleanLines.length; i++) {
      const variants = expandCandidateVariants(line.text, cleanLines[i])
      let matchedText: string | null = null
      for (const cand of variants) {
        if (!isReasonableLength(line.text, cand)) continue
        if (maskRegex.test(normalizeText(applyScriptNorm(cand, normalizeScript)))) {
          matchedText = cand
          break
        }
      }
      if (!matchedText) continue
      let score = 1
      if (prevKey.length >= 4 && i > 0 && stripForComparison(cleanLines[i - 1], normalizeScript) === prevKey) {
        score += 2
      }
      if (nextKey.length >= 4 && i + 1 < cleanLines.length && stripForComparison(cleanLines[i + 1], normalizeScript) === nextKey) {
        score += 2
      }
      if (!best || score > best.score) {
        best = { text: matchedText, score }
      }
    }
    if (!best || best.text === line.text) return line
    restoredCount += 1
    return buildLineWithReplacement(line, best.text, undefined, normalizeScript)
  })

  return {
    lyrics: restoredCount > 0 ? nextLyrics : original,
    restoredCount,
  }
}

export function restoreMaskedText(text: string): string {
  if (!text || !/[*＊]/.test(text)) return text
  let out = text.replace(MASKED_TOKEN_RE, (token) => {
    const key = normalizeText(token).toLowerCase().replace(/＊/g, '*')
    const hit = EXACT_PROFANITY_MAP[key]
    return hit ? preserveCasingAndQuote(token, hit) : token
  })
  if (CJK_RE.test(out) && /[*＊]/.test(out)) {
    for (const [pattern, replacement] of CHINESE_PROFANITY_RULES) {
      out = out.replace(pattern, replacement)
    }
  }
  return out
}

export function formatDisplaySongName(name: string, uncensorEnabled: boolean): string {
  if (!uncensorEnabled || !name) return name
  return restoreMaskedText(name)
}

export function restoreMaskedProfanity(
  lyrics: LyricLine[],
): { lyrics: LyricLine[]; restoredCount: number } {
  if (lyrics.length === 0) return { lyrics, restoredCount: 0 }

  let restoredCount = 0
  const nextLyrics = lyrics.map((line) => {
    if (!isMaskedLyricLine(line.text)) return line
    const replaced = restoreMaskedText(line.text)
    if (replaced === line.text) return line
    restoredCount += 1
    const rawSpanValues = line.words?.length
      ? findMaskSpans(line.words.map((w) => w.text).join('')).map((s) => restoreMaskedText(s.token))
      : undefined
    const explicitSpanValues =
      rawSpanValues && rawSpanValues.every((v) => !/[*＊]/.test(v)) ? rawSpanValues : undefined
    return buildLineWithReplacement(line, replaced, explicitSpanValues)
  })

  return {
    lyrics: restoredCount > 0 ? nextLyrics : lyrics,
    restoredCount,
  }
}
