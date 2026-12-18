import { reportPlayStart, scrobblePlayRecord, type Song } from '../../api/netease'

// Count only time when the active deck actually advances. Account for speed changes,
// stalls and seeks without treating the playhead position as elapsed listening time.
export function createPlayReports(start = reportPlayStart, end = scrobblePlayRecord) {
  let id = 0
  let source = ''
  let seconds = 0
  let started = false
  let position = 0
  let timestamp = 0

  function anchor(time: number, now = performance.now()) {
    position = time
    timestamp = now
  }

  function finish() {
    if (id > 0 && seconds >= 4) void end(id, source, Math.round(seconds)).catch(() => {})
    id = 0
    started = false
    seconds = 0
  }

  function select(song: Song | null, time: number, now = performance.now()) {
    if (song?.id !== id) {
      finish()
      id = song?.id ?? 0
      const albumId = song?.al?.id ?? song?.album?.id
      source = albumId ? String(albumId) : ''
    }
    anchor(time, now)
  }

  function sample(audio: Pick<HTMLAudioElement, 'currentTime' | 'playbackRate' | 'seeking'>, now = performance.now()) {
    const elapsed = (now - timestamp) / 1000
    const moved = (audio.currentTime - position) / (audio.playbackRate || 1)
    anchor(audio.currentTime, now)
    if (id <= 0 || audio.seeking || !(moved > 0) || elapsed <= 0 || moved > elapsed + 0.5) return
    seconds += Math.min(moved, elapsed)
    if (!started && seconds >= 1) {
      started = true
      void start(id, source).catch(() => {})
    }
  }

  return { anchor, sample, select, finish }
}
