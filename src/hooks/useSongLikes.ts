import { useCallback, useEffect, useRef, useState } from 'react'
import { toggleLikeSong, type Song } from '../api/netease'
import { showToastMessage } from '../store/toastStore'

interface PendingLike {
  confirmed: boolean
  desired: boolean
  timer?: number
  sending: boolean
}

export function useSongLikes(userId: number | undefined, openLogin: () => void) {
  const [likedIds, setLikedIds] = useState(() => new Set<number>())
  const ids = useRef(likedIds)
  const pending = useRef(new Map<number, PendingLike>())

  const cancelPending = useCallback(() => {
    for (const entry of pending.current.values()) window.clearTimeout(entry.timer)
    pending.current.clear()
  }, [])

  useEffect(() => cancelPending, [userId, cancelPending])

  const replaceLikes = useCallback((values: number[]) => {
    cancelPending()
    ids.current = new Set(values)
    setLikedIds(ids.current)
  }, [cancelPending])

  function setLiked(id: number, liked: boolean) {
    const next = new Set(ids.current)
    if (liked) next.add(id)
    else next.delete(id)
    ids.current = next
    setLikedIds(next)
  }

  async function flush(song: Song, uid: number, entry: PendingLike) {
    if (entry.sending || pending.current.get(song.id) !== entry) return
    entry.sending = true
    try {
      // Clicks during a request update the desired value, never start a parallel write.
      while (entry.desired !== entry.confirmed) {
        const desired = entry.desired
        await toggleLikeSong(song.id, desired, uid)
        if (pending.current.get(song.id) !== entry) return
        entry.confirmed = desired
        if (entry.desired === desired) {
          showToastMessage(desired ? `已喜欢《${song.name}》` : `已取消喜欢《${song.name}》`)
        }
      }
    } catch (err) {
      if (pending.current.get(song.id) !== entry) return
      setLiked(song.id, entry.confirmed)
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        openLogin()
        showToastMessage('登录已过期，请重新登录')
      } else {
        showToastMessage(err instanceof Error ? err.message : '操作失败，请稍后重试')
      }
    } finally {
      if (pending.current.get(song.id) === entry) pending.current.delete(song.id)
    }
  }

  function handleToggleLike(song: Song) {
    if (!userId) return openLogin()
    const liked = ids.current.has(song.id)
    const entry: PendingLike = pending.current.get(song.id) ?? {
      confirmed: liked, desired: liked, sending: false,
    }
    entry.desired = !liked
    pending.current.set(song.id, entry)
    setLiked(song.id, entry.desired)
    if (entry.sending) return
    window.clearTimeout(entry.timer)
    entry.timer = window.setTimeout(() => void flush(song, userId, entry), 350)
  }

  return { likedIds, replaceLikes, handleToggleLike }
}
