import { useEffect, useRef, useState } from 'react'
import { Loader2, X } from '../icons'
import {
  getSongArtists,
  getSongCover,
  getSongDurationMs,
  getSongsByIds,
  searchMulti,
  type DownloadedFileInfo,
  type Song,
} from '../api/netease'
import { buildDownloadMetadata } from '../core/downloadMetadata'
import { SmoothImage } from './SmoothImage'

interface Props {
  file: DownloadedFileInfo
  onClose: () => void
  onSuccess: (warning?: string) => void
}

function initialQuery(file: DownloadedFileInfo) {
  const name = file.fileName.replace(/\.[^.]+$/, '').replace(/ \(\d+\)$/, '')
  const split = name.lastIndexOf(' - ')
  const title = file.title || (split > 0 ? name.slice(0, split) : name)
  const artist = file.artist || (split > 0 ? name.slice(split + 3) : '')
  return [title, artist === '未知歌手' ? '' : artist].join(' ').trim()
}

function duration(ms?: number) {
  if (!ms) return '—'
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

async function findSongs(query: string, songId?: number) {
  if (songId) {
    const match = (await getSongsByIds([songId])).find((song) => song.id === songId)
    if (match) return [match]
  }
  if (!query) return []
  const res = await searchMulti(query, 1, 20)
  if (res.songs.length === 0 && res.errorMessage) {
    throw new Error(res.errorMessage)
  }
  return res.songs
}

export function RepairDownloadDialog(props: Props) {
  return <RepairDialogContent key={props.file.filePath} {...props} />
}

function RepairDialogContent({ file, onClose, onSuccess }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState(() => initialQuery(file))
  const [search, setSearch] = useState<{ query: string; songId?: number } | null>({ query, songId: file.songId })
  const [results, setResults] = useState<Song[] | null>(null)
  const [selected, setSelected] = useState<Song>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector('input')?.focus()
    return () => el.close()
  }, [])

  useEffect(() => {
    if (!search) return
    let active = true
    void findSongs(search.query, search.songId).then((songs) => {
      if (active) setResults(songs)
    }).catch((err: unknown) => {
      if (!active) return
      setError(err instanceof Error && err.message ? err.message : '搜索失败，请检查网络后重新搜索。')
      setResults([])
    })
    return () => { active = false }
  }, [search])

  function resetSearch(keyword?: string) {
    setSearch(keyword ? { query: keyword } : null)
    setResults(null)
    setSelected(undefined)
    setError('')
  }

  async function save() {
    if (!selected || saving) return
    setSaving(true)
    setError('')
    try {
      const metadata = await buildDownloadMetadata(selected)
      if (!dialog.current?.open) return
      const result = await window.electronAPI!.repairDownloadMetadata(file.filePath, metadata)
      if (dialog.current?.open) onSuccess(result.warning)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err || '写入失败，请重试。'))
      setSaving(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="repair-title"
      aria-describedby="repair-file"
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose() }}
      onClick={(event) => { if (!saving && event.target === event.currentTarget) onClose() }}
      className="m-auto w-[min(92vw,34rem)] am-shell overflow-hidden bg-[var(--am-bg-modal)] text-[var(--am-text-primary)] backdrop:bg-black/55 backdrop:backdrop-blur-xs am-popover-enter p-0"
    >
      <div className="flex max-h-[82vh] flex-col text-xs">
        <header className="am-shell-header px-5 py-4 flex items-start gap-3 shrink-0">
          <div className="min-w-0 flex-1">
            <h3 id="repair-title" className="text-[15px] font-semibold">补全歌曲信息</h3>
            <p id="repair-file" title={file.filePath} className="mt-1 truncate text-[var(--am-text-muted)]">
              {file.durationMs ? `${duration(file.durationMs)} · ` : ''}{file.fileName}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="关闭"
            className="w-7 h-7 rounded-none inline-flex items-center justify-center hover:bg-[var(--am-bg-surface-hover)] disabled:opacity-50 cursor-pointer shrink-0">
            <X className="size-4" />
          </button>
        </header>
        <form className="px-5 py-3 border-b border-[var(--am-border-subtle)] flex gap-2 shrink-0" onSubmit={(event) => {
          event.preventDefault()
          if (!saving && query.trim()) resetSearch(query.trim())
        }}>
          <input
            value={query}
            onChange={(event) => { setQuery(event.target.value); resetSearch() }}
            disabled={saving}
            aria-label="歌名或歌手"
            placeholder="输入歌名或歌手"
            className="h-9 min-w-0 flex-1 rounded-none bg-[var(--am-bg-surface)] border-0 border-b border-[var(--am-border)] focus:border-[var(--am-accent)] px-3 focus:outline-none"
          />
          <button type="submit" disabled={!query.trim() || saving}
            className="rounded-none px-4 bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] disabled:opacity-50 cursor-pointer">
            搜索
          </button>
        </form>
        {!error && !results?.length && (
          <p role="status" className="text-center py-8 px-5 text-[var(--am-text-muted)]">
            {!search ? '输入关键词后按回车搜索' : results ? '没有匹配的歌曲，请换个关键词。' : '正在查找歌曲…'}
          </p>
        )}
        {results && results.length > 0 && (
          <div role="radiogroup" aria-label="选择对应歌曲" className="min-h-0 overflow-y-auto divide-y divide-[var(--am-border-subtle)]/60">
            {results.map((song) => (
              <label key={song.id}
                className="flex items-center gap-3 px-5 py-2.5 rounded-none cursor-pointer hover:bg-[var(--am-bg-surface-hover)] has-checked:bg-[rgba(var(--am-accent-rgb),0.12)] border-l-2 border-l-transparent has-checked:border-l-[var(--am-accent)]">
                <input type="radio" name="repair-song" className="accent-[var(--am-accent)]"
                  checked={selected?.id === song.id} disabled={saving}
                  onChange={() => { setSelected(song); setError('') }} />
                <SmoothImage src={getSongCover(song, '100y100')} alt=""
                  wrapperClassName="size-10 shrink-0 rounded-[4px] overflow-hidden" className="size-full object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium" title={song.name}>{song.name}</p>
                  <p className="truncate mt-0.5 text-[var(--am-text-muted)]">
                    {getSongArtists(song)} · {song.al?.name || song.album?.name || '未知专辑'}
                  </p>
                </div>
                <span className="tabular-nums text-[var(--am-text-muted)]">{duration(getSongDurationMs(song))}</span>
              </label>
            ))}
          </div>
        )}
        {error && <p role="alert" className="px-5 py-2 text-rose-500 break-words">{error}</p>}
        <footer className="flex items-center gap-3 border-t border-[var(--am-border-subtle)] px-5 py-3 shrink-0">
          <p className="flex-1 text-[var(--am-text-muted)] leading-relaxed">
            请核对版本。写入后会更新原文件的封面、歌词和歌曲信息。
          </p>
          <button type="button" disabled={!selected || saving} onClick={() => void save()}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-none bg-[var(--am-accent)] text-[var(--am-accent-fg)] font-semibold cursor-pointer disabled:opacity-50">
            {saving && <Loader2 className="size-3.5 animate-spin" />}
            {saving ? '正在写入…' : '写入原文件'}
          </button>
        </footer>
      </div>
    </dialog>
  )
}
