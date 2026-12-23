import type { Song } from '../../api/types'
import { isWordSyncedLyrics, mergeAuxLyrics, parseLrcWithTranslation, type LyricLine } from '../../core/lyricParser'
import { localOffsetKey } from '../../core/lyricOffsetStore'
import {
  fetchExternalUncensorData,
  hasScrapableSources,
  scrapeLyricsForSong,
  type LyricScrapeNotifyMode,
  type LyricScrapeResult,
} from '../../core/lyricScraper'
import { hasHanChars, loadSimplifiedConverter } from '../../core/lyricScript'
import {
  needsLyricTranslation,
  translateLinesWithBing,
  translateLyricsWithBing,
} from '../../core/lyricTranslator'
import {
  applyRestoredTranslations,
  getMaskedTranslationIndices,
  hasMaskedLyrics,
  isMaskedLyricLine,
  mergeUncensoredFromPlainTexts,
  mergeUncensoredLyrics,
  restoreMaskedProfanity,
} from '../../core/lyricUncensor'
import { showToastMessage } from '../toastStore'
import type { PlayerGet, PlayerSet, PlayerState } from './types'

function dispatchLyricFoundNotification(
  song: Song,
  result: LyricScrapeResult,
  _mode: LyricScrapeNotifyMode,
): void {
  const parts = [result.sourceLabel]
  if (result.hasWordSync) parts.push('逐字')
  if (result.hasTranslation) parts.push('含翻译')
  showToastMessage(`已为《${song.name}》找到歌词（${parts.join(' · ')}）`)
}

export function createLyricSession(set: PlayerSet, get: PlayerGet) {
  let lyricSessionSeq = 0
  let activeLocalFilePath: string | null = null
  let activePureMusicFlag = false
  let rawLyricsSnapshot: LyricLine[] | null = null
  let restoreRequest = 0

  function reset(lyrics: LyricLine[] = [], pureMusic = false, filePath: string | null = null) {
    lyricSessionSeq += 1
    activeLocalFilePath = filePath
    activePureMusicFlag = pureMusic
    rawLyricsSnapshot = null
    return {
      lyrics,
      isScrapingLyric: false,
      isTranslatingLyric: false,
      scrapedLyricSource: null,
      bingTranslated: false,
    }
  }

  function autoTranslate() {
    const state = get()
    if (state.showTranslation && state.autoTranslateLyricEnabled && state.lyrics.length > 0) {
      void state.translateCurrentSongLyrics()
    }
  }

  function autoUncensor() {
    const state = get()
    if (state.currentSong && state.autoUncensorLyricEnabled && hasMaskedLyrics(state.lyrics)) {
      void state.uncensorCurrentSongLyrics()
    }
  }

  function revertUncensor() {
    restoreRequest++
    if (!rawLyricsSnapshot) return
    const snapshot = rawLyricsSnapshot
    rawLyricsSnapshot = null
    set({ lyrics: snapshot.map((line, i) => {
      const current = get().lyrics[i]
      if (!current || current.time !== line.time || line.translation || !current.translation) return line
      return { ...line, translation: current.translation }
    }) })
  }

  function autoScrape() {
    const state = get()
    if (!state.currentSong || activePureMusicFlag || !state.autoScrapeLyricEnabled ||
        state.isScrapingLyric || state.isLoadingUrl) {
      return
    }
    if (state.lyrics.length === 0) {
      void state.scrapeCurrentSongLyrics()
    } else if (state.preferWordSyncLyricEnabled && !isWordSyncedLyrics(state.lyrics)) {
      void state.scrapeCurrentSongLyrics({ preferWordSync: true, notify: false })
    }
  }

  async function onTrackReady(hasEmbeddedLyrics = false) {
    // Embedded lyrics belong to the track, even when automatic lookup is off.
    if (hasEmbeddedLyrics && activeLocalFilePath && window.electronAPI?.readLocalLyrics) {
      const expectedSeq = lyricSessionSeq
      set({ isScrapingLyric: true })
      const text = await window.electronAPI.readLocalLyrics(activeLocalFilePath).catch(() => null)
      if (lyricSessionSeq !== expectedSeq) return
      const lyrics = text ? parseLrcWithTranslation(text, '', '', text) : []
      set({ lyrics, isScrapingLyric: false })
    }
    if (get().lyrics.length) {
      autoUncensor()
      autoTranslate()
      autoScrape()
    } else {
      autoScrape()
    }
  }

  const actions: Pick<
    PlayerState,
    'scrapeCurrentSongLyrics' | 'translateCurrentSongLyrics' | 'uncensorCurrentSongLyrics'
  > = {
    scrapeCurrentSongLyrics: async (options) => {
      const force = Boolean(options?.force)
      const preferWordSync = Boolean(options?.preferWordSync)
      const allowNotify = options?.notify !== false
      const st = get()
      const targetSong = st.currentSong
      if (!targetSong) return false
      if (!hasScrapableSources(st.lyricScrapeSources)) {
        if (force) showToastMessage('请先在设置中至少启用一个刮削来源')
        return false
      }

      if (st.isScrapingLyric && !force) return false
      const expectedSeq = force ? ++lyricSessionSeq : lyricSessionSeq
      const expectedSongId = targetSong.id
      const filePath = targetSong.id < 0 ? activeLocalFilePath : null

      // Keep line-by-line lyrics visible while silently searching for a word-synced upgrade.
      const silentUpgrade = preferWordSync && !force && st.lyrics.length > 0
      set(silentUpgrade ? { isScrapingLyric: true } : { isScrapingLyric: true, isTranslatingLyric: false })
      try {
        if (targetSong.id < 0 && get().duration <= 0) {
          await new Promise((resolve) => window.setTimeout(resolve, 90))
          if (lyricSessionSeq !== expectedSeq || get().currentSong?.id !== expectedSongId) {
            return false
          }
        }

        const latest = get()
        const result = await scrapeLyricsForSong(targetSong, {
          filePath,
          durationSec: latest.duration,
          sources: latest.lyricScrapeSources,
          force,
          preferWordSync,
          existingLyrics: latest.lyrics,
        })

        const currentState = get()
        if (lyricSessionSeq !== expectedSeq || currentState.currentSong?.id !== expectedSongId) {
          return false
        }

        if (result && result.lyrics.length > 0 && (!silentUpgrade || result.hasWordSync)) {
          activePureMusicFlag = false
          rawLyricsSnapshot = null
          const nextLyrics = silentUpgrade
            ? mergeAuxLyrics(result.lyrics, currentState.lyrics)
            : result.lyrics
          const hasTranslation = nextLyrics.some((line) => Boolean(line.translation?.trim()))
          set({
            lyrics: nextLyrics,
            isScrapingLyric: false,
            scrapedLyricSource: result.sourceLabel,
            bingTranslated: false,
          })
          if (allowNotify && (currentState.lyricScrapeNotifyEnabled || force)) {
            dispatchLyricFoundNotification(
              targetSong,
              { ...result, lyrics: nextLyrics, hasTranslation },
              currentState.lyricScrapeNotifyMode,
            )
          }
          autoUncensor()
          if (!hasTranslation) autoTranslate()
          return true
        }

        set({ isScrapingLyric: false })
        if (force) {
          showToastMessage(`未找到《${targetSong.name}》的可用歌词`)
        }
        return false
      } catch {
        if (lyricSessionSeq !== expectedSeq || get().currentSong?.id !== expectedSongId) return false
        set({ isScrapingLyric: false })
        if (force) {
          showToastMessage('歌词刮削失败，请稍后重试')
        }
        return false
      }
    },

    translateCurrentSongLyrics: async (options) => {
      const manual = Boolean(options?.manual)
      const st = get()
      const targetSong = st.currentSong
      if (!targetSong || st.lyrics.length === 0) return false
      if (!needsLyricTranslation(st.lyrics)) {
        if (manual) showToastMessage('当前歌词已有译文或无需翻译')
        return false
      }
      if (st.isTranslatingLyric) return false

      const expectedSeq = lyricSessionSeq
      const expectedSongId = targetSong.id
      const sourceLyrics = st.lyrics

      set({ isTranslatingLyric: true })
      try {
        const translated = await translateLyricsWithBing(sourceLyrics, String(expectedSongId))
        const latest = get()
        if (lyricSessionSeq !== expectedSeq || latest.currentSong?.id !== expectedSongId) {
          return false
        }
        if (translated && translated.translatedCount > 0) {
          set({
            lyrics: latest.lyrics.map((line, i) => {
              const result = translated.lyrics[i]
              return result?.time === line.time && !line.translation?.trim() && result.translation
                ? { ...line, translation: result.translation }
                : line
            }),
            isTranslatingLyric: false,
            bingTranslated: true,
          })
          if (manual) {
            if (!latest.showTranslation) {
              latest.setShowTranslation(true)
            }
            showToastMessage(`已通过必应翻译补充 ${translated.translatedCount} 句译文`)
          }
          return true
        }
        set({ isTranslatingLyric: false })
        if (manual) {
          showToastMessage('必应翻译暂未获取到可用译文')
        }
        return false
      } catch {
        if (lyricSessionSeq !== expectedSeq || get().currentSong?.id !== expectedSongId) return false
        set({ isTranslatingLyric: false })
        if (manual) {
          showToastMessage('必应翻译失败，请稍后重试')
        }
        return false
      }
    },

    uncensorCurrentSongLyrics: async (options) => {
      const manual = Boolean(options?.manual)
      const st = get()
      const targetSong = st.currentSong
      if (!targetSong || !hasMaskedLyrics(st.lyrics)) {
        if (manual) showToastMessage('当前歌词未检测到打码内容')
        return false
      }

      const expectedSeq = lyricSessionSeq
      const expectedSongId = targetSong.id
      const request = ++restoreRequest
      const isCurrent = () => request === restoreRequest && lyricSessionSeq === expectedSeq &&
        get().currentSong?.id === expectedSongId
      try {
        const baseLyrics = st.lyrics
        let merged = baseLyrics
        let totalTextRestored = 0
        let totalTransRestored = 0
        const usedSources = new Set<string>()

        if (baseLyrics.some((line) => isMaskedLyricLine(line.text))) {
          const needsCjkScriptNorm = baseLyrics.some(
            (line) => isMaskedLyricLine(line.text) && hasHanChars(line.text),
          )
          const [uncensorData, toSimplified] = await Promise.all([
            fetchExternalUncensorData(targetSong, st.duration, {
              amll: st.lyricScrapeSources.amll,
              qq: st.lyricScrapeSources.qq,
              kugou: st.lyricScrapeSources.kugou,
              kuwo: st.lyricScrapeSources.kuwo,
              lrclib: st.lyricScrapeSources.lrclib,
              youtube: st.lyricScrapeSources.youtube,
            }),
            needsCjkScriptNorm ? loadSimplifiedConverter() : Promise.resolve(null),
          ])
          const { matches, plainTexts } = uncensorData
          if (!isCurrent()) return false
          const mergeOpts = toSimplified ? { normalizeScript: toSimplified } : undefined
          for (const match of matches) {
            if (!merged.some((line) => isMaskedLyricLine(line.text))) break
            const res = mergeUncensoredLyrics(merged, match.result.lyrics, mergeOpts)
            if (res.restoredCount > 0) {
              merged = res.lyrics
              totalTextRestored += res.restoredCount
              usedSources.add(match.result.sourceLabel)
            }
          }
          if (merged.some((line) => isMaskedLyricLine(line.text)) && plainTexts.length > 0) {
            const plainRes = mergeUncensoredFromPlainTexts(merged, plainTexts, mergeOpts)
            if (plainRes.restoredCount > 0) {
              merged = plainRes.lyrics
              totalTextRestored += plainRes.restoredCount
              usedSources.add('LRCLIB 纯文本')
            }
          }
          if (merged.some((line) => isMaskedLyricLine(line.text))) {
            const dictRes = restoreMaskedProfanity(merged)
            if (dictRes.restoredCount > 0) {
              merged = dictRes.lyrics
              totalTextRestored += dictRes.restoredCount
              usedSources.add('词形还原')
            }
          }
        }

        const maskedTransIndices = getMaskedTranslationIndices(merged)
        if (maskedTransIndices.length > 0) {
          const eligibleIndices: number[] = []
          const sourceTexts: string[] = []
          for (const idx of maskedTransIndices) {
            const src = merged[idx]?.text?.trim() ?? ''
            if (src && !isMaskedLyricLine(src)) {
              eligibleIndices.push(idx)
              sourceTexts.push(src)
            }
          }
          if (sourceTexts.length > 0) {
            const translated = await translateLinesWithBing(sourceTexts)
            if (!isCurrent()) return false
            if (translated) {
              const applied = applyRestoredTranslations(merged, eligibleIndices, translated)
              if (applied.restoredCount > 0) {
                merged = applied.lyrics
                totalTransRestored += applied.restoredCount
                usedSources.add('必应翻译')
              }
            }
          }
        }

        const totalRestored = totalTextRestored + totalTransRestored
        if (totalRestored > 0) {
          const current = get().lyrics
          if (!rawLyricsSnapshot) rawLyricsSnapshot = current
          // Only replace fields this request restored. Translation can finish in parallel.
          set({ lyrics: current.map((line, i) => {
            const before = baseLyrics[i]
            const after = merged[i]
            if (!before || !after || before === after || line.time !== after.time) return line
            const updated = after.text === before.text ? line : { ...line, text: after.text, words: after.words }
            return after.translation === before.translation ? updated : { ...updated, translation: after.translation }
          }) })
          if (manual) {
            showToastMessage(`已还原 ${totalRestored} 处打码歌词（${[...usedSources].join(' / ')}）`)
          }
          return true
        }
        if (manual) showToastMessage('暂未匹配到可还原的词句或译文')
        return false
      } catch {
        if (manual) showToastMessage('歌词去码还原失败，请稍后重试')
        return false
      }
    },
  }

  const offsetKey = () => activeLocalFilePath ? localOffsetKey(activeLocalFilePath) : get().currentSong?.id
  return {
    actions,
    reset,
    onTrackReady,
    autoScrape,
    autoTranslate,
    autoUncensor,
    revertUncensor,
    offsetKey,
  }
}
