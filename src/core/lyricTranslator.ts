import type { BingTranslationItem } from '../api/netease'
import type { LyricLine } from './lyricParser'

const HAN_RE = /\p{Script=Han}/gu
const KANA_RE = /[\u3040-\u30ff]/g
const HANGUL_RE = /[\uac00-\ud7af\u1100-\u11ff]/g
const LETTER_RE = /\p{L}/gu
const CREDIT_LINE_RE =
  /^(?:作?词|作?曲|编曲|混音|母带|录音|制作人?|吉他|贝斯|鼓|键盘|和声|和音|监制|出品|策划|统筹|词曲|鸣谢|OP|SP|Lyrics?\s*by|Composed\s*by|Arranged\s*by|Produced\s*by)\s*[:：]/i

const lineTranslationCache = new Map<string, Map<string, string>>()

function countMatches(text: string, re: RegExp): number {
  const m = text.match(re)
  return m ? m.length : 0
}

function extractTranslatableText(raw: string): string {
  const text = raw.trim()
  if (!text) return ''
  if (CREDIT_LINE_RE.test(text)) return ''

  const letters = countMatches(text, LETTER_RE)
  if (letters === 0) return ''

  const han = countMatches(text, HAN_RE)
  const kana = countMatches(text, KANA_RE)
  const hangul = countMatches(text, HANGUL_RE)
  if (kana === 0 && hangul === 0 && han >= 2 && han / letters >= 0.45) {
    return ''
  }
  return text
}

export function needsLyricTranslation(lyrics: LyricLine[]): boolean {
  if (lyrics.length === 0) return false
  if (lyrics.some((line) => Boolean(line.translation && line.translation.trim()))) {
    return false
  }

  let singingLines = 0
  let foreignOnlyLines = 0
  let totalKana = 0
  let totalHangul = 0
  let totalHan = 0
  let totalForeignLetters = 0

  for (const line of lyrics) {
    const text = line.text.trim()
    if (!text || CREDIT_LINE_RE.test(text)) continue

    const letters = countMatches(text, LETTER_RE)
    if (letters === 0) continue

    singingLines += 1
    const han = countMatches(text, HAN_RE)
    const kana = countMatches(text, KANA_RE)
    const hangul = countMatches(text, HANGUL_RE)
    const nonHanLetters = Math.max(0, letters - han)

    totalHan += han
    totalKana += kana
    totalHangul += hangul
    totalForeignLetters += nonHanLetters

    if (han === 0 && nonHanLetters >= 4) {
      foreignOnlyLines += 1
    }
  }

  if (totalKana >= 3 || totalHangul >= 3) return true
  if (singingLines > 0 && foreignOnlyLines >= Math.min(3, Math.max(2, Math.ceil(singingLines * 0.35)))) {
    return true
  }
  return totalForeignLetters >= 12 && totalHan < totalForeignLetters * 0.35
}

function normalizeForDupCheck(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
}

async function fetchBingItems(texts: string[]): Promise<BingTranslationItem[] | null> {
  if (window.electronAPI?.translateLyricsBing) {
    const res = await window.electronAPI
      .translateLyricsBing({ texts, to: 'zh-Hans' })
      .catch(() => null)
    if (res?.ok && Array.isArray(res.items) && res.items.length === texts.length) {
      return res.items
    }
    return null
  }
  if (!window.electronAPI) {
    try {
      const resp = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({ texts, to: 'zh-Hans' }),
        signal: AbortSignal.timeout(15000),
      })
      if (!resp.ok) return null
      const res = (await resp.json()) as { ok?: boolean; items?: BingTranslationItem[] }
      if (res?.ok && Array.isArray(res.items) && res.items.length === texts.length) {
        return res.items
      }
    } catch {
      return null
    }
  }
  return null
}

function applyTranslationMap(
  lyrics: LyricLine[],
  transMap: Map<string, string>,
): { lyrics: LyricLine[]; translatedCount: number } {
  let translatedCount = 0
  const nextLyrics = lyrics.map((line) => {
    if (line.translation && line.translation.trim()) return line
    const src = extractTranslatableText(line.text)
    if (!src) return line
    const translated = transMap.get(src)
    if (!translated) return line
    translatedCount += 1
    return {
      ...line,
      translation: translated,
    }
  })
  return { lyrics: nextLyrics, translatedCount }
}

export async function translateLyricsWithBing(
  lyrics: LyricLine[],
  cacheKeyPrefix = '',
): Promise<{ lyrics: LyricLine[]; translatedCount: number } | null> {
  if (!needsLyricTranslation(lyrics)) return null

  const uniqueTexts: string[] = []
  const seen = new Set<string>()
  for (const line of lyrics) {
    const src = extractTranslatableText(line.text)
    if (!src || seen.has(src)) continue
    seen.add(src)
    uniqueTexts.push(src)
  }

  if (uniqueTexts.length === 0) return null

  const key = `${cacheKeyPrefix}::${uniqueTexts.slice(0, 4).join('|')}::${uniqueTexts.length}`
  const cachedMap = lineTranslationCache.get(key)
  if (cachedMap) {
    const applied = applyTranslationMap(lyrics, cachedMap)
    return applied.translatedCount > 0 ? applied : null
  }

  const items = await fetchBingItems(uniqueTexts)
  if (!items) return null

  const transMap = new Map<string, string>()
  for (let i = 0; i < uniqueTexts.length; i++) {
    const src = uniqueTexts[i]
    const entry = items[i]
    const translated = String(entry?.text || '').trim()
    const lang = String(entry?.detectedLang || '').toLowerCase()
    if (!translated || lang === 'zh-hans') continue
    if (normalizeForDupCheck(translated) === normalizeForDupCheck(src)) continue
    transMap.set(src, translated)
  }

  if (transMap.size === 0) return null
  lineTranslationCache.set(key, transMap)

  const applied = applyTranslationMap(lyrics, transMap)
  return applied.translatedCount > 0 ? applied : null
}
