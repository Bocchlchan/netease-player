import type { LyricLine } from './lyricParser'

const MASK_RUN_RE = /[*＊]{2,}|(?<=[A-Za-z0-9\u4e00-\u9fff])[*＊]+(?=[A-Za-z0-9\u4e00-\u9fff])/
const MASK_SPLIT_RE = /([*＊]+)/
const HAS_CONTENT_RE = /[A-Za-z0-9\u4e00-\u9fff]/
const PUNCT_RE = /[\s,.!?;:'"“”‘’()（）[\]【】\-—–…·、，。！？；：~`]/g
const MASKED_TOKEN_RE = /([A-Za-z][A-Za-z*＊]*[*＊]+[A-Za-z*＊'’]*|[*＊]+[A-Za-z][A-Za-z*＊'’]*)/g
const MASK_SPAN_RE = /[A-Za-z][A-Za-z*＊]*[*＊]+[A-Za-z*＊'’]*|[*＊]+[A-Za-z][A-Za-z*＊'’]*|[*＊]{2,}/g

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

function stripForComparison(str: string): string {
  return normalizeText(str).toLowerCase().replace(PUNCT_RE, '')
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

function buildMaskRegex(origText: string): RegExp | null {
  const normalized = normalizeText(origText)
  if (!normalized) return null
  const parts = normalized.split(MASK_SPLIT_RE)
  if (parts.length < 3) return null
  let pattern = '^\\s*'
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (!part) continue
    if (/^[*＊]+$/.test(part)) {
      const maxLen = Math.max(12, part.length + 10)
      pattern += `[A-Za-z0-9\\u4e00-\\u9fff'’-]{1,${maxLen}}?`
    } else {
      // Allow apostrophe after a mask run (e.g. f*****') to match fuckin', fuckin, or fucking.
      const prevWasMask = i > 0 && /^[*＊]+$/.test(parts[i - 1])
      if (prevWasMask && part.startsWith("'")) {
        const rest = part.slice(1)
        pattern += "['’g]?"
        if (rest) {
          pattern += escapeRegExp(rest)
            .replace(/,/g, ',?')
            .replace(/\s+/g, '\\s+')
        }
      } else {
        pattern += escapeRegExp(part)
          .replace(/'/g, "['’]?")
          .replace(/,/g, ',?')
          .replace(/\s+/g, '\\s+')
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

function computeMedianOffsetSec(original: LyricLine[], external: LyricLine[]): number {
  const extByKey = new Map<string, number[]>()
  for (const line of external) {
    if (isMaskedLyricLine(line.text)) continue
    const key = stripForComparison(line.text)
    if (key.length < 4) continue
    const list = extByKey.get(key)
    if (list) list.push(line.time)
    else extByKey.set(key, [line.time])
  }

  const diffs: number[] = []
  for (const line of original) {
    if (isMaskedLyricLine(line.text)) continue
    const key = stripForComparison(line.text)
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

function computeTokenOverlap(origText: string, extText: string): number {
  const cleanOrig = origText.replace(/[*＊]+/g, ' ').toLowerCase()
  const extLower = normalizeText(extText).toLowerCase()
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

function encodeLiteralFragment(rawSlice: string, isStart: boolean, isEnd: boolean): string {
  if (!rawSlice) return ''
  const leadSpace = !isStart && /^\s/.test(rawSlice) ? '\\s+' : ''
  const trailSpace = !isEnd && /\s$/.test(rawSlice) ? '\\s+' : ''
  const core = normalizeText(rawSlice)
  if (!core) {
    return !isStart && !isEnd && /\s/.test(rawSlice) ? '\\s+' : ''
  }
  const escaped = escapeRegExp(core)
    .replace(/'/g, "['’]?")
    .replace(/,/g, ',?\\s*')
    .replace(/\s+/g, '\\s+')
  return leadSpace + escaped + trailSpace
}

function buildCaptureRegexForSpans(
  joined: string,
  spans: Array<{ start: number; end: number; token: string }>,
): RegExp | null {
  if (spans.length === 0) return null
  let pattern = '^\\s*'
  let pos = 0
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i]
    pattern += encodeLiteralFragment(joined.slice(pos, span.start), i === 0, false)
    const maxLen = Math.max(14, span.token.length + 10)
    pattern += `([A-Za-z0-9\\u4e00-\\u9fff'’-]{1,${maxLen}}?)`
    pos = span.end
  }
  pattern += encodeLiteralFragment(joined.slice(pos), false, true)
  pattern += '[,.!?;:，。！？；：~"\']*\\s*$'
  try {
    return new RegExp(pattern, 'i')
  } catch {
    return null
  }
}

function remapWordsToReplacement(
  words: NonNullable<LyricLine['words']>,
  replacement: string,
  explicitSpanValues?: string[],
  origText?: string,
): NonNullable<LyricLine['words']> | null {
  const joined = words.map((w) => w.text).join('')
  const spans: Array<{ start: number; end: number; token: string }> = []
  for (const m of joined.matchAll(MASK_SPAN_RE)) {
    const start = m.index ?? 0
    spans.push({ start, end: start + m[0].length, token: m[0] })
  }
  if (spans.length === 0) return words

  let spanValues = explicitSpanValues
  if (!spanValues || spanValues.length !== spans.length) {
    const captureRe = buildCaptureRegexForSpans(joined, spans)
    const match = captureRe ? normalizeText(replacement).match(captureRe) : null
    if (match && match.length >= spans.length + 1) {
      spanValues = spans.map((s, idx) => preserveCasingAndQuote(s.token, match[idx + 1]))
    } else if (origText && origText !== joined) {
      const origSpans: Array<{ start: number; end: number; token: string }> = []
      for (const m of origText.matchAll(MASK_SPAN_RE)) {
        const start = m.index ?? 0
        origSpans.push({ start, end: start + m[0].length, token: m[0] })
      }
      if (origSpans.length === spans.length) {
        const origCaptureRe = buildCaptureRegexForSpans(origText, origSpans)
        const origMatch = origCaptureRe ? normalizeText(replacement).match(origCaptureRe) : null
        if (origMatch && origMatch.length >= spans.length + 1) {
          spanValues = spans.map((s, idx) => preserveCasingAndQuote(s.token, origMatch[idx + 1]))
        }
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

  if (nextWords.some((w) => /[*＊]/.test(w.text))) return null
  return nextWords
}

function buildLineWithReplacement(
  line: LyricLine,
  replacement: string,
  explicitSpanValues?: string[],
): LyricLine {
  const restored: LyricLine = { ...line, text: replacement }
  if (line.words?.length) {
    const joinedOrig = line.words.map((w) => w.text).join('')
    const remapped = remapWordsToReplacement(line.words, replacement, explicitSpanValues, line.text)
    if (remapped) {
      restored.words = remapped
      if (normalizeText(joinedOrig) === normalizeText(line.text)) {
        restored.text = remapped.map((w) => w.text).join('').trim() || replacement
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
): { lyrics: LyricLine[]; restoredCount: number } {
  if (original.length === 0 || external.length === 0) {
    return { lyrics: original, restoredCount: 0 }
  }

  const offsetSec = computeMedianOffsetSec(original, external)
  let restoredCount = 0

  const nextLyrics = original.map((line) => {
    if (!isMaskedLyricLine(line.text)) return line

    const expectedTime = line.time + offsetSec
    const maskRegex = buildMaskRegex(line.text)

    let bestRegexMatch: { text: string; delta: number } | null = null
    let bestOverlapMatch: { text: string; score: number } | null = null

    for (const candidate of external) {
      const candText = candidate.text.trim()
      if (!candText || isMaskedLyricLine(candText)) continue
      const delta = Math.abs(candidate.time - expectedTime)
      if (delta > 3.5) continue
      if (!isReasonableLength(line.text, candText)) continue

      if (maskRegex && maskRegex.test(normalizeText(candText))) {
        if (!bestRegexMatch || delta < bestRegexMatch.delta) {
          bestRegexMatch = { text: candText, delta }
        }
        continue
      }

      if (delta <= 2.0) {
        const overlap = computeTokenOverlap(line.text, candText)
        if (overlap >= 0.55) {
          const score = overlap * 10 - delta
          if (!bestOverlapMatch || score > bestOverlapMatch.score) {
            bestOverlapMatch = { text: candText, score }
          }
        }
      }
    }

    const replacement = bestRegexMatch?.text ?? bestOverlapMatch?.text
    if (!replacement || replacement === line.text) return line

    restoredCount += 1
    return buildLineWithReplacement(line, replacement)
  })

  return {
    lyrics: restoredCount > 0 ? nextLyrics : original,
    restoredCount,
  }
}

export function mergeUncensoredFromPlainTexts(
  original: LyricLine[],
  plainTexts: string[],
): { lyrics: LyricLine[]; restoredCount: number } {
  if (original.length === 0 || plainTexts.length === 0) {
    return { lyrics: original, restoredCount: 0 }
  }

  const cleanLines = plainTexts
    .flatMap((doc) => doc.split(/\r?\n/))
    .map((l) => l.trim())
    .filter((l) => Boolean(l) && !isMaskedLyricLine(l))
  if (cleanLines.length === 0) return { lyrics: original, restoredCount: 0 }

  let restoredCount = 0
  const nextLyrics = original.map((line, idx) => {
    if (!isMaskedLyricLine(line.text)) return line
    const maskRegex = buildMaskRegex(line.text)
    if (!maskRegex) return line

    const prevKey = idx > 0 ? stripForComparison(original[idx - 1].text) : ''
    const nextKey = idx + 1 < original.length ? stripForComparison(original[idx + 1].text) : ''

    let best: { text: string; score: number } | null = null
    for (let i = 0; i < cleanLines.length; i++) {
      const cand = cleanLines[i]
      if (!isReasonableLength(line.text, cand)) continue
      if (!maskRegex.test(normalizeText(cand))) continue
      let score = 1
      if (prevKey.length >= 4 && i > 0 && stripForComparison(cleanLines[i - 1]) === prevKey) {
        score += 2
      }
      if (nextKey.length >= 4 && i + 1 < cleanLines.length && stripForComparison(cleanLines[i + 1]) === nextKey) {
        score += 2
      }
      if (!best || score > best.score) {
        best = { text: cand, score }
      }
    }
    if (!best || best.text === line.text) return line
    restoredCount += 1
    return buildLineWithReplacement(line, best.text)
  })

  return {
    lyrics: restoredCount > 0 ? nextLyrics : original,
    restoredCount,
  }
}

export function restoreMaskedText(text: string): string {
  if (!text || !/[*＊]/.test(text)) return text
  return text.replace(MASKED_TOKEN_RE, (token) => {
    const key = normalizeText(token).toLowerCase().replace(/＊/g, '*')
    const hit = EXACT_PROFANITY_MAP[key]
    return hit ? preserveCasingAndQuote(token, hit) : token
  })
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
    const spanValues = line.words?.length
      ? [...line.words.map((w) => w.text).join('').matchAll(MASK_SPAN_RE)].map((m) =>
          restoreMaskedText(m[0]),
        )
      : undefined
    return buildLineWithReplacement(line, replaced, spanValues)
  })

  return {
    lyrics: restoredCount > 0 ? nextLyrics : lyrics,
    restoredCount,
  }
}
