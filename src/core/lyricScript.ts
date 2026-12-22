import { useEffect, useState } from 'react'

export type TextConverter = (text: string) => string

let cachedConverter: TextConverter | null = null
let loadingPromise: Promise<TextConverter | null> | null = null
let cachedSimplifiedConverter: TextConverter | null = null
let loadingSimplifiedPromise: Promise<TextConverter | null> | null = null

export function hasHanChars(text: string): boolean {
  return /[\u3400-\u9fff\uf900-\ufaff]/.test(text)
}

export function loadTraditionalConverter(): Promise<TextConverter | null> {
  if (cachedConverter) return Promise.resolve(cachedConverter)
  if (!loadingPromise) {
    loadingPromise = import('opencc-js/cn2t')
      .then(({ Converter }) => {
        const fn = Converter({ from: 'cn', to: 'tw' })
        cachedConverter = fn
        return fn
      })
      .catch(() => {
        loadingPromise = null
        return null
      })
  }
  return loadingPromise
}

export function loadSimplifiedConverter(): Promise<TextConverter | null> {
  if (cachedSimplifiedConverter) return Promise.resolve(cachedSimplifiedConverter)
  if (!loadingSimplifiedPromise) {
    loadingSimplifiedPromise = import('opencc-js/t2cn')
      .then(({ Converter }) => {
        const fn = Converter({ from: 't', to: 'cn' })
        cachedSimplifiedConverter = fn
        return fn
      })
      .catch(() => {
        loadingSimplifiedPromise = null
        return null
      })
  }
  return loadingSimplifiedPromise
}

export function convertLyricText(
  text: string,
  enabled: boolean,
  converter: TextConverter | null = cachedConverter,
): string {
  if (!enabled || !text || !converter) return text
  return converter(text)
}

export function convertLyricWords(
  words: ReadonlyArray<{ text: string }>,
  lineText: string,
  enabled: boolean,
  converter: TextConverter | null = cachedConverter,
): string[] {
  if (!enabled || !converter) return words.map((w) => w.text)
  const joined = words.map((w) => w.text).join('')
  const source = joined || lineText
  const converted = converter(source)
  const srcChars = Array.from(source)
  const outChars = Array.from(converted)
  if (srcChars.length === outChars.length && joined.length > 0) {
    let cursor = 0
    return words.map((w) => {
      const len = Array.from(w.text).length
      const slice = outChars.slice(cursor, cursor + len).join('')
      cursor += len
      return slice
    })
  }
  return words.map((w) => converter(w.text))
}

export function useTraditionalConverter(enabled: boolean): TextConverter | null {
  const [converter, setConverter] = useState<TextConverter | null>(() =>
    enabled ? cachedConverter : null,
  )

  useEffect(() => {
    if (!enabled) return
    if (cachedConverter) {
      queueMicrotask(() => setConverter(() => cachedConverter))
      return
    }
    let cancelled = false
    void loadTraditionalConverter().then((fn) => {
      if (!cancelled && fn) setConverter(() => fn)
    })
    return () => {
      cancelled = true
    }
  }, [enabled])

  return enabled ? (cachedConverter ?? converter) : null
}
