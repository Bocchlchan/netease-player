import { useEffect, useState } from 'react'
import { FolderPlus, ListPlus, Lock, Pencil, Plus, X } from '../icons'
import {
  createPlaylist,
  manipulatePlaylistTracks,
  normalizeImgUrl,
  updatePlaylistCover,
  updatePlaylistMeta,
  type PlaylistDetail,
  type PlaylistSummary,
  type Song,
  type UserProfile,
} from '../api/netease'
import { cropImageToSquareDataUrl } from '../core/imageCrop'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { showToastMessage } from '../store/toastStore'
import { SmoothHeight } from './SmoothHeight'
import { SmoothImage } from './SmoothImage'

export function AddToPlaylistModal({
  songs,
  user,
  userPlaylists,
  onClose,
  onRequireLogin,
  onPlaylistsChanged,
}: {
  songs: Song[] | null
  user: UserProfile | null
  userPlaylists: PlaylistSummary[]
  onClose: () => void
  onRequireLogin: () => void
  onPlaylistsChanged: () => void
}) {
  const [busyId, setBusyId] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const hasSongs = Boolean(songs && songs.length > 0)
  const [cachedSongs, setCachedSongs] = useState<Song[] | null>(songs)
  if (hasSongs && songs !== cachedSongs) setCachedSongs(songs)
  const { rendered, closing } = useAnimatedPresence(hasSongs, 170)
  const activeSongs = hasSongs ? songs : cachedSongs

  useEffect(() => {
    if (!songs) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [songs, onClose])

  if (!rendered || !activeSongs || activeSongs.length === 0) return null

  const ownedPlaylists = user
    ? userPlaylists.filter(
        (pl) => pl.creator?.userId === undefined || pl.creator.userId === user.userId,
      )
    : []

  const validIds = activeSongs.map((s) => s.id).filter((id) => id > 0)

  const handleAdd = async (playlist: PlaylistSummary) => {
    if (busyId !== null) return
    if (!user) {
      onRequireLogin()
      return
    }
    if (validIds.length === 0) {
      showToastMessage('所选曲目中没有在线歌曲')
      return
    }
    setBusyId(playlist.id)
    try {
      await manipulatePlaylistTracks('add', playlist.id, validIds)
      onPlaylistsChanged()
      showToastMessage(
        validIds.length === 1
          ? `已收藏到歌单《${playlist.name}》`
          : `已将 ${validIds.length} 首歌曲收藏到《${playlist.name}》`,
      )
      onClose()
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToastMessage('登录已过期，请重新登录')
        onRequireLogin()
      } else {
        showToastMessage(err instanceof Error ? err.message : '收藏到歌单失败')
      }
    } finally {
      setBusyId(null)
    }
  }

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (creating) return
    if (!user) {
      onRequireLogin()
      return
    }
    const trimmed = newName.trim()
    if (!trimmed) return
    setCreating(true)
    try {
      const created = await createPlaylist(trimmed)
      if (created?.id && validIds.length > 0) {
        await manipulatePlaylistTracks('add', created.id, validIds)
      }
      setNewName('')
      setShowCreate(false)
      onPlaylistsChanged()
      showToastMessage(`已新建歌单《${trimmed}》并添加歌曲`)
      onClose()
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToastMessage('登录已过期，请重新登录')
        onRequireLogin()
      } else {
        showToastMessage(err instanceof Error ? err.message : '新建歌单失败')
      }
    } finally {
      setCreating(false)
    }
  }

  return (
    <div
      onClick={onClose}
      className={`fixed inset-0 z-[80] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 ${
        closing ? 'am-modal-backdrop-exit' : 'am-modal-backdrop'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[420px] rounded-2xl bg-[var(--am-bg-modal)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] overflow-hidden ${
          closing ? 'am-modal-card-exit' : 'am-modal-card'
        }`}
      >
        <div className="px-5 py-3.5 border-b border-[var(--am-border-subtle)] flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--am-text-primary)]">
            <ListPlus className="w-4 h-4 text-[var(--am-accent)]" />
            <span>收藏到歌单（{activeSongs.length} 首）</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <SmoothHeight duration={240}>
          <div className="px-3 pt-3 pb-6 space-y-2 max-h-[62vh] overflow-y-auto no-scrollbar am-fade-y-tight">
          {showCreate ? (
            <form
              onSubmit={(e) => void handleQuickCreate(e)}
              className="p-2.5 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border)] flex items-center gap-2"
            >
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="输入新歌单标题..."
                maxLength={40}
                autoFocus
                className="flex-1 h-8 bg-[var(--am-bg-main)] border border-[var(--am-border)] rounded-lg px-2.5 text-xs text-[var(--am-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
              />
              <button
                type="submit"
                disabled={creating || !newName.trim()}
                className="h-8 px-3 rounded-lg bg-[var(--am-accent)] text-[var(--am-accent-fg)] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {creating ? '...' : '创建并添加'}
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="w-full px-3 py-2.5 rounded-xl border border-dashed border-[var(--am-border)] hover:border-[var(--am-accent)] hover:bg-[var(--am-bg-surface-hover)] flex items-center gap-3 text-left transition cursor-pointer"
            >
              <div className="w-10 h-10 rounded-lg bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)] flex items-center justify-center shrink-0">
                <Plus className="w-5 h-5" />
              </div>
              <div className="text-[13px] font-semibold text-[var(--am-text-primary)]">
                新建歌单并收藏
              </div>
            </button>
          )}

          {!user ? (
            <div className="py-8 text-center text-xs text-[var(--am-text-muted)]">
              请先登录后收藏到歌单
            </div>
          ) : ownedPlaylists.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--am-text-muted)]">
              暂无自建歌单，可点击上方新建
            </div>
          ) : (
            ownedPlaylists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                disabled={busyId !== null}
                onClick={() => void handleAdd(pl)}
                className="w-full px-3 py-2 rounded-xl hover:bg-[var(--am-bg-surface-hover)] flex items-center gap-3 text-left transition cursor-pointer disabled:opacity-60"
              >
                <SmoothImage
                  src={normalizeImgUrl(pl.coverImgUrl ?? pl.picUrl, '100y100')}
                  alt={pl.name}
                  wrapperClassName="w-10 h-10 rounded-lg ring-1 ring-[var(--am-border)] shrink-0"
                  className="w-full h-full object-cover"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium text-[var(--am-text-primary)] truncate">
                    {pl.name}
                  </div>
                  <div className="text-[11px] text-[var(--am-text-muted)] tabular-nums mt-0.5">
                    {pl.trackCount ?? 0} 首
                  </div>
                </div>
                {busyId === pl.id && (
                  <span className="text-[11px] text-[var(--am-accent)] shrink-0">添加中...</span>
                )}
              </button>
            ))
          )}
          </div>
        </SmoothHeight>
      </div>
    </div>
  )
}

export function PlaylistEditorModal({
  mode,
  playlist,
  onClose,
  onRequireLogin,
  onSaved,
}: {
  mode: 'create' | 'edit' | null
  playlist?: PlaylistDetail | null
  onClose: () => void
  onRequireLogin: () => void
  onSaved: (updated?: { name: string; description: string; tags: string[] }) => void
}) {
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [privacy, setPrivacy] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [uploadingCover, setUploadingCover] = useState(false)
  const [cachedMode, setCachedMode] = useState(mode)
  const [cachedPlaylist, setCachedPlaylist] = useState(playlist)
  if (mode && mode !== cachedMode) setCachedMode(mode)
  if (mode && playlist !== cachedPlaylist) setCachedPlaylist(playlist)
  const { rendered, closing } = useAnimatedPresence(Boolean(mode), 170)
  const activeMode = mode ?? cachedMode
  const activePlaylist = mode ? playlist : cachedPlaylist

  useEffect(() => {
    if (!mode) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mode, onClose])

  if (!rendered || !activeMode) return null

  const initialName = activeMode === 'edit' ? (activePlaylist?.name ?? '') : ''
  const initialDesc = activeMode === 'edit' ? (activePlaylist?.description ?? '') : ''
  const initialTags = activeMode === 'edit' ? (activePlaylist?.tags ?? []).join(' ') : ''
  const currentName = name || initialName
  const currentDesc = desc || initialDesc
  const currentTags = tagsText || initialTags

  const handleClose = () => {
    setName('')
    setDesc('')
    setTagsText('')
    setPrivacy(false)
    onClose()
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    const finalName = (activeMode === 'edit' ? (name === '' ? initialName : name) : name).trim()
    if (!finalName) {
      showToastMessage('请输入歌单名称')
      return
    }
    setSubmitting(true)
    try {
      if (activeMode === 'create') {
        await createPlaylist(finalName, privacy)
        showToastMessage(`已新建歌单《${finalName}》`)
        onSaved()
        handleClose()
      } else if (activePlaylist) {
        const finalDesc = (desc === '' ? initialDesc : desc).trim()
        const finalTags = (tagsText === '' ? initialTags : tagsText)
          .split(/[\s,，;；]+/)
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 3)
        await updatePlaylistMeta(activePlaylist.id, finalName, finalDesc, finalTags)
        showToastMessage('歌单信息已更新')
        onSaved({ name: finalName, description: finalDesc, tags: finalTags })
        handleClose()
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'NEED_LOGIN') {
        showToastMessage('登录已过期，请重新登录')
        onRequireLogin()
      } else {
        showToastMessage(err instanceof Error ? err.message : '保存失败')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleCoverFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !activePlaylist || uploadingCover) return
    setUploadingCover(true)
    try {
      const { dataUrl, ext, size } = await cropImageToSquareDataUrl(file, 200, 640)
      await updatePlaylistCover(activePlaylist.id, dataUrl, ext, size, 0, 0)
      showToastMessage('歌单封面已更新')
      onSaved()
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : '更新封面失败')
    } finally {
      setUploadingCover(false)
    }
  }

  return (
    <div
      onClick={handleClose}
      className={`fixed inset-0 z-[80] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 ${
        closing ? 'am-modal-backdrop-exit' : 'am-modal-backdrop'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[430px] rounded-2xl bg-[var(--am-bg-modal)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] overflow-hidden ${
          closing ? 'am-modal-card-exit' : 'am-modal-card'
        }`}
      >
        <div className="px-5 py-3.5 border-b border-[var(--am-border-subtle)] flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--am-text-primary)]">
            {activeMode === 'create' ? (
              <FolderPlus className="w-4 h-4 text-[var(--am-accent)]" />
            ) : (
              <Pencil className="w-4 h-4 text-[var(--am-accent)]" />
            )}
            <span>{activeMode === 'create' ? '新建歌单' : '编辑歌单信息'}</span>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--am-text-muted)]">歌单名称</label>
            <input
              type="text"
              value={activeMode === 'edit' ? currentName : name}
              onChange={(e) => setName(e.target.value)}
              placeholder="请输入歌单标题..."
              maxLength={40}
              autoFocus
              className="w-full h-9 bg-[var(--am-bg-main)] border border-[var(--am-border)] rounded-lg px-3 text-xs text-[var(--am-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
            />
          </div>

          {activeMode === 'create' ? (
            <label className="flex items-center gap-2 text-xs text-[var(--am-text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={privacy}
                onChange={(e) => setPrivacy(e.target.checked)}
                className="rounded accent-[var(--am-accent)]"
              />
              <Lock className="w-3.5 h-3.5 text-[var(--am-text-muted)]" />
              <span>设为隐私歌单（仅自己可见）</span>
            </label>
          ) : (
            <>
              {activePlaylist && window.electronAPI?.uploadImageNos && (
                <div className="flex items-center gap-3">
                  <SmoothImage
                    src={normalizeImgUrl(activePlaylist.coverImgUrl ?? activePlaylist.picUrl, '120y120')}
                    alt={activePlaylist.name}
                    wrapperClassName="w-12 h-12 rounded-lg ring-1 ring-[var(--am-border)] shrink-0"
                    className="w-full h-full object-cover"
                  />
                  <label className="h-7 px-3 rounded-md bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[11.5px] font-medium text-[var(--am-text-primary)] inline-flex items-center cursor-pointer">
                    <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void handleCoverFile(e)} />
                    <span>{uploadingCover ? '上传中…' : '更换封面'}</span>
                  </label>
                </div>
              )}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--am-text-muted)]">
                  歌单标签（空格分隔，最多 3 个）
                </label>
                <input
                  type="text"
                  value={currentTags}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="例如：华语 流行 夜晚"
                  className="w-full h-9 bg-[var(--am-bg-main)] border border-[var(--am-border)] rounded-lg px-3 text-xs text-[var(--am-text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--am-text-muted)]">歌单简介</label>
                <textarea
                  value={currentDesc}
                  onChange={(e) => setDesc(e.target.value)}
                  rows={3}
                  maxLength={300}
                  placeholder="介绍一下这个歌单..."
                  className="w-full rounded-xl bg-[var(--am-bg-main)] border border-[var(--am-border)] px-3 py-2 text-xs text-[var(--am-text-primary)] resize-none focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
                />
              </div>
            </>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleClose}
              className="h-8 px-3.5 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-secondary)] cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-8 px-4 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] cursor-pointer disabled:opacity-60"
            >
              {submitting ? '保存中...' : activeMode === 'create' ? '创建' : '保存修改'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
