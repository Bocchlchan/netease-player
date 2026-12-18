const STORAGE_KEY = 'netease_player_lyric_offsets'
const MAX_ENTRIES = 500

function readMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, number> = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
        out[k] = Number(Math.max(-10, Math.min(10, v)).toFixed(1))
      }
    }
    return out
  } catch {
    return {}
  }
}

function writeMap(map: Record<string, number>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
  }
}

export function getSavedLyricOffset(songId?: number | null): number {
  if (!songId || !Number.isFinite(songId)) return 0
  return readMap()[String(songId)] ?? 0
}

export function saveSongLyricOffset(songId: number | null | undefined, offsetSec: number): void {
  if (!songId || !Number.isFinite(songId)) return
  const rounded = Number(Math.max(-10, Math.min(10, offsetSec)).toFixed(1))
  const map = readMap()
  const key = String(songId)
  if (rounded === 0) {
    if (key in map) {
      delete map[key]
      writeMap(map)
    }
    return
  }
  delete map[key]
  map[key] = rounded
  const keys = Object.keys(map)
  if (keys.length > MAX_ENTRIES) {
    for (const stale of keys.slice(0, keys.length - MAX_ENTRIES)) {
      delete map[stale]
    }
  }
  writeMap(map)
}
