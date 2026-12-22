import { useEffect, useMemo, useState } from 'react'
import { Pencil, Play, Plus, RefreshCw, Trash2, X } from 'lucide-react'
import type { Song } from '../api/types'
import { CustomSelect } from '../components/CustomSelect'
import { SegmentedTabs } from '../components/SegmentedTabs'
import {
  RULE_TYPES, SMART_SORTS, filterSmartPlaylist, loadSmartPlaylists, saveSmartPlaylists,
  validFilters, type SmartPlaylist, type SmartRule,
} from '../core/smartPlaylists'
import { showToastMessage } from '../store/toastStore'
import type { RenderSongListFn } from './types'

const field = 'min-w-0 max-w-full h-8 px-2 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-surface)] text-[var(--am-text-primary)] outline-none focus:border-[var(--am-accent)]'
const button = 'h-8 px-3 rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium cursor-pointer am-press disabled:opacity-50 disabled:cursor-default'
const secondary = button + ' border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)]'
const primary = button + ' bg-[var(--am-accent)] text-[var(--am-accent-fg)] hover:brightness-110'

function describeRule({ kind, value }: SmartRule) {
  const { label, input } = RULE_TYPES[kind]
  switch (input) {
    case 'days': return `近 ${value} 天${label}`
    case 'minutes': return `${label} ${value} 分钟`
    case 'text': return `${label}「${value.trim()}」`
    case 'none': return label
  }
}

function RuleEditor({ list, onChange, onCancel, onSave }: {
  list: SmartPlaylist
  onChange: (next: SmartPlaylist) => void
  onCancel: () => void
  onSave: () => void
}) {
  const changeRules = (rules: SmartRule[]) => onChange({ ...list, rules })
  const replaceRule = (index: number, rule: SmartRule) =>
    changeRules(list.rules.map((item, i) => i === index ? rule : item))
  const valid = validFilters(list)

  return (
    <form
      className="space-y-3 p-4 rounded-xl border border-[var(--am-border)] bg-[var(--am-bg-card)]"
      onSubmit={e => {
        e.preventDefault()
        if (list.name.trim() && valid) onSave()
      }}
      onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) onCancel() }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <input
          autoFocus aria-label="歌单名称" placeholder="歌单名称" maxLength={60}
          className={field + ' flex-1 basis-48 font-medium'} value={list.name}
          onChange={e => onChange({ ...list, name: e.target.value })}
        />
        <SegmentedTabs
          ariaLabel="匹配方式" size="sm" value={list.match}
          items={[{ value: 'all', label: '满足全部' }, { value: 'any', label: '满足任一' }]}
          onChange={match => onChange({ ...list, match })}
        />
      </div>
      {list.rules.map((rule, i) => {
        const { label, input } = RULE_TYPES[rule.kind]
        return (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] max-w-[420px] items-start gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <CustomSelect<SmartRule['kind']>
                ariaLabel={`条件 ${i + 1}`}
                value={rule.kind}
                className="w-32"
                menuMinWidth={152}
                options={Object.entries(RULE_TYPES).map(([kind, type]) => ({
                  value: kind as SmartRule['kind'],
                  label: type.label,
                }))}
                onChange={(kind) => {
                  const type = RULE_TYPES[kind].input
                  const value = type === input ? rule.value : type === 'days' ? '7' : type === 'minutes' ? '3' : ''
                  replaceRule(i, { kind, value })
                }}
              />
              {input !== 'none' && (
                <label className="inline-flex flex-1 basis-28 items-center gap-2 min-w-0">
                  {input === 'days' && '近'}
                  <input
                    aria-label={`${label} ${i + 1}`} value={rule.value}
                    type={input === 'text' ? 'text' : 'number'}
                    step={input === 'minutes' ? 'any' : 1} min={input === 'days' ? 1 : 0}
                    className={field + (input === 'text' ? ' w-full' : ' w-20')}
                    placeholder={input === 'text' ? '输入关键词' : ''}
                    onChange={e => replaceRule(i, { ...rule, value: e.target.value })}
                  />
                  {input === 'days' ? '天' : input === 'minutes' ? '分钟' : ''}
                </label>
              )}
            </div>
            {list.rules.length > 1 && (
              <button type="button" aria-label={`移除条件 ${i + 1}`} className="p-2 rounded-lg hover:bg-[var(--am-bg-surface-hover)] cursor-pointer"
                onClick={() => changeRules(list.rules.filter((_, index) => index !== i))}>
                <X className="size-3.5" />
              </button>
            )}
          </div>
        )
      })}
      <button type="button" onClick={() => changeRules([...list.rules, { kind: 'artist', value: '' }])}
        className="flex items-center gap-1 text-[var(--am-accent)] cursor-pointer">
        <Plus className="size-3.5" /> 添加条件
      </button>
      <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-[var(--am-border)]">
        <CustomSelect<SmartPlaylist['sort']>
          ariaLabel="排序方式"
          value={list.sort}
          className="min-w-[128px]"
          menuMinWidth={148}
          options={Object.entries(SMART_SORTS).map(([key, name]) => ({
            value: key as SmartPlaylist['sort'],
            label: name,
          }))}
          onChange={(sort) => onChange({ ...list, sort })}
        />
        <label className="inline-flex items-center gap-2">
          最多
          <input type="number" min={1} placeholder="不限" aria-label="最多歌曲数" className={field + ' w-20'}
            value={list.limit} onChange={e => onChange({ ...list, limit: e.target.value })} />
          首
        </label>
        <div className="ml-auto flex gap-2">
          <button type="button" className={secondary} onClick={onCancel}>取消</button>
          <button type="submit" className={primary} disabled={!list.name.trim() || !valid}>保存</button>
        </div>
      </div>
    </form>
  )
}

interface SmartPlaylistsProps {
  userId: number
  songs: Song[]
  cloudSongs: Song[]
  likedIds: ReadonlySet<number>
  playTimes: Record<number, number>
  loading: boolean
  onRefresh: () => void
  onPlaySongs: (song: Song, queue: Song[]) => void
  renderSongList: RenderSongListFn
}

export function SmartPlaylists({
  userId, songs, cloudSongs, likedIds, playTimes, loading, onRefresh, onPlaySongs, renderSongList,
}: SmartPlaylistsProps) {
  const [lists, setLists] = useState(() => loadSmartPlaylists(userId))
  const [selectedId, setSelectedId] = useState(lists[0]?.id)
  const [draft, setDraft] = useState<SmartPlaylist | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [now, setNow] = useState(Date.now)
  const active = draft ?? lists.find(list => list.id === selectedId)
  const cloudIds = useMemo(() => new Set(cloudSongs.map(song => song.id)), [cloudSongs])
  const results = useMemo(() => active
    ? filterSmartPlaylist(songs, active, { likedIds, cloudIds, playTimes, now })
    : [], [songs, active, likedIds, cloudIds, playTimes, now])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  function persist(next: SmartPlaylist[], selected = next[0]?.id) {
    if (!saveSmartPlaylists(userId, next)) {
      showToastMessage('无法保存智能歌单，请检查本地存储空间或权限')
      return
    }
    setLists(next)
    setSelectedId(selected)
    setDraft(null)
    setDeleting(false)
  }

  function save(list: SmartPlaylist) {
    const item = { ...list, name: list.name.trim() }
    if (lists.some(other => other.id !== item.id && other.name === item.name)) {
      showToastMessage('已有同名智能歌单，请换个名称')
      return
    }
    const next = lists.some(other => other.id === item.id)
      ? lists.map(other => other.id === item.id ? item : other)
      : [item, ...lists]
    persist(next, item.id)
  }

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-7 lg:px-10 py-7 space-y-5 text-xs text-[var(--am-text-secondary)] am-fade-y am-panel-enter">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex-1 basis-56">
          <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">智能歌单</h1>
          <p className="mt-1 leading-relaxed text-[var(--am-text-muted)]">
            随已加载的红心歌曲、最近播放和音乐云盘自动更新。规则仅保存在本机。
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!draft && !deleting && (
            <button type="button" className={secondary} onClick={() => setDraft({
              id: String(Date.now()), name: '', match: 'all', sort: 'default', limit: '',
              rules: [{ kind: 'liked', value: '' }],
            })}>
              <Plus className="size-3.5" /> 新建智能歌单
            </button>
          )}
          <button type="button" title="刷新资料库" aria-label="刷新资料库" disabled={loading}
            className={secondary + ' w-8'} onClick={onRefresh}>
            <RefreshCw className={`size-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {draft ? (
        <RuleEditor list={draft} onChange={setDraft} onCancel={() => setDraft(null)} onSave={() => save(draft)} />
      ) : active ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <CustomSelect
              ariaLabel="选择智能歌单"
              value={active.id}
              disabled={deleting}
              className="w-56 font-semibold"
              options={lists.map((list) => ({ value: list.id, label: list.name }))}
              onChange={setSelectedId}
            />
            {deleting ? (
              <>
                <span>仅删除本机规则，保留所有歌曲。</span>
                <button type="button" className={secondary} onClick={() => setDeleting(false)}>取消</button>
                <button type="button" className={primary} onClick={() => persist(lists.filter(list => list.id !== active.id))}>
                  确认删除
                </button>
              </>
            ) : (
              <>
                <button type="button" className={secondary} onClick={() => setDraft(active)}>
                  <Pencil className="size-3.5" /> 编辑规则
                </button>
                <button type="button" aria-label="删除智能歌单" title="删除智能歌单" className={secondary + ' w-8'}
                  onClick={() => setDeleting(true)}>
                  <Trash2 className="size-3.5 shrink-0" />
                </button>
              </>
            )}
          </div>
          <p className="leading-relaxed text-[var(--am-text-muted)] [overflow-wrap:anywhere]">
            {active.rules.map(describeRule).join(active.match === 'all' ? ' 且 ' : ' 或 ')}
            {' · '}{SMART_SORTS[active.sort]}{active.limit && ` · 最多 ${active.limit} 首`}
          </p>
        </div>
      ) : (
        <p className="py-16 text-center text-[var(--am-text-muted)]">新建智能歌单，选择你想听的歌曲。</p>
      )}

      {active && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span aria-live="polite" className="tabular-nums">
              {draft ? '实时预览 · ' : ''}{results.length} 首歌曲{loading && ' · 正在同步资料库…'}
            </span>
            <button type="button" className={primary} disabled={!results.length}
              onClick={() => onPlaySongs(results[0], results)}>
              <Play className="size-3.5 fill-current" /> 播放全部
            </button>
          </div>
          {results.length > 0 ? renderSongList(results, undefined, playTimes) : !loading && (
            <p className="py-12 text-center text-[var(--am-text-muted)]">
              {validFilters(active) ? '没有符合条件的歌曲，试试放宽筛选条件。' : '请补全条件，天数和歌曲数需填写正整数。'}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
