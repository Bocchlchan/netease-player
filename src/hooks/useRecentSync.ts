import { useCallback, useEffect, useRef, useState } from 'react'
import { getRecentPlayedSongs, type RecentPlayItem, type Song } from '../api/netease'
import type { ViewMode } from '../types/view'
import type { RecordTab } from '../views/types'

export function mergeRecentEntries(
  local: RecentPlayItem[],
  remote: RecentPlayItem[],
): { songs: Song[]; playTimeMap: Record<number, number> } {
  const byId = new Map<number, RecentPlayItem>()
  const upsert = (item: RecentPlayItem) => {
    if (!item?.song?.id) return
    const ms = item.playTime > 0 && item.playTime < 1e11 ? item.playTime * 1000 : item.playTime
    const normalized = { song: item.song, playTime: ms }
    const prev = byId.get(item.song.id)
    if (!prev || normalized.playTime >= prev.playTime) {
      byId.set(item.song.id, normalized)
    }
  }
  for (const item of remote) upsert(item)
  for (const item of local) upsert(item)
  const sorted = Array.from(byId.values()).sort((a, b) => b.playTime - a.playTime)
  const playTimeMap: Record<number, number> = {}
  for (const item of sorted) {
    if (item.playTime > 0) {
      playTimeMap[item.song.id] = item.playTime
    }
  }
  return { songs: sorted.map((item) => item.song), playTimeMap }
}

export function useRecentSync(userId: number | undefined, view: ViewMode, recordType: RecordTab) {
  const [cloudRecentSongs, setCloudRecentSongs] = useState<RecentPlayItem[]>([])
  const lastSyncRef = useRef(0)
  const syncId = useRef(0)

  const syncCloudRecent = useCallback(async (force = false) => {
    const now = Date.now()
    if (!force && now - lastSyncRef.current < 5000) return
    lastSyncRef.current = now
    const id = ++syncId.current
    try {
      const items = await getRecentPlayedSongs(100)
      if (id === syncId.current) setCloudRecentSongs(items)
    } catch {
    }
  }, [])

  const applyCloudRecent = useCallback((items: RecentPlayItem[]) => {
    syncId.current++
    setCloudRecentSongs(items)
    lastSyncRef.current = Date.now()
  }, [])

  const clearCloudRecent = useCallback(() => {
    syncId.current++
    setCloudRecentSongs([])
    lastSyncRef.current = 0
  }, [])

  useEffect(() => {
    if (!userId) return
    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return
      void syncCloudRecent(false)
    }
    window.addEventListener('focus', handleFocusOrVisible)
    document.addEventListener('visibilitychange', handleFocusOrVisible)
    return () => {
      window.removeEventListener('focus', handleFocusOrVisible)
      document.removeEventListener('visibilitychange', handleFocusOrVisible)
    }
  }, [userId, syncCloudRecent])

  useEffect(() => {
    if (!userId) return
    const isWatchingRecent =
      view === 'library' || (view === 'record' && recordType === 'recent') || view === 'profile'
    if (!isWatchingRecent) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncCloudRecent(true)
      }
    }, 20000)
    return () => window.clearInterval(timer)
  }, [userId, view, recordType, syncCloudRecent])

  return {
    cloudRecentSongs,
    syncCloudRecent,
    applyCloudRecent,
    clearCloudRecent,
  }
}
