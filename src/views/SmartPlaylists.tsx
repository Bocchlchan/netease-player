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

const field = 'min-w-0 max-w-full h-8 px-2.5 rounded-lg border border-[var(--am-border)] bg-[var(--am-bg-surface)] text-[var(--am-text-primary)] outline-none focus:border-[var(--am-accent)]'
const button = 'h-8 px-3 rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium cursor-pointer am-press disabled:opacity-50 disabled:cursor-default'
const secondary = button + ' border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)]'
const primary = button + ' bg-[var(--am-accent)] text-[var(--am-accent-fg)] hover:brightness-110'
const iconButton = 'size-8 rounded-lg inline-flex items-center justify-center shrink-0 border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] cursor-pointer am-press disabled:opacity-50 disabled:cursor-default'

const QUICK_PRESETS: ReadonlyArray<{
  label: string
  name: string
  match: SmartPlaylist['match']
  sort: SmartPlaylist['sort']
  rules: SmartRule[]
}> = [
  { label: '红心', name: '红心歌曲', match: 'all', sort: 'default', rules: [{ kind: 'liked', value: '' }] },
  { label: '近 7 天听过', name: '最近 7 天听过', match: 'all', sort: 'recent', rules: [{ kind: 'recent', value: '7' }] },
  {
    label: '红心重温',
    name: '红心重温',
    match: 'all',
    sort: 'default',
    rules: [{ kind: 'liked', value: '' }, { kind: 'notRecent', value: '30' }],
  },
  { label: '云盘', name: '音乐云盘', match: 'all', sort: 'default', rules: [{ kind: 'cloud', value: '' }] },
  { label: '有 MV', name: 'MV 精选', match: 'all', sort: 'default', rules: [{ kind: 'mv', value: '' }] },
]

function describeRule({ kind, value }: SmartRule) {
  const { label, input } = RULE_TYPES[kind]
  switch (input) {
    case 'days': return `近 ${value} 天${label}`
    case 'minutes': return `${label} ${value} 分钟`
    case 'text': return `${label}「${value.trim()}」`
    case 'none': return label
  }
}

function RuleEditor({
  list,
  isNew,
  onChange,
  onCancel,
  onSave,
}: {
  list: SmartPlaylist
  isNew: boolean
  onChange: (next: SmartPlaylist) => void
  onCancel: () => void
  onSave: () => void
}) {
  const changeRules = (rules: SmartRule[]) => onChange({ ...list, rules })
  const replaceRule = (index: number, rule: SmartRule) =>
    changeRules(list.rules.map((item, i) => i === index ? rule : item))
  const valid = validFilters(list)
  const canSave = Boolean(list.name.trim()) && valid

  return (
    <form
      className="space-y-2.5 p-3.5 rounded-xl border border-[var(--am-border)] bg-[var(--am-bg-card)]"
      onSubmit={e => {
        e.preventDefault()
        if (canSave) onSave()
      }}
      onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) onCancel() }}
    >
      <div className="flex items-center gap-2">
        <input
          autoFocus
          aria-label="歌单名称"
          placeholder="输入歌单名称"
          maxLength={60}
          className={field + ' flex-1 font-medium'}
          value={list.name}
          onChange={e => onChange({ ...list, name: e.target.value })}
        />
        <button type="button" className={secondary} onClick={onCancel}>取消</button>
        <button type="submit" className={primary} disabled={!canSave}>保存</button>
      </div>

      {isNew && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[var(--am-text-muted)] mr-0.5">模板</span>
          {QUICK_PRESETS.map(preset => (
            <button
              key={preset.label}
              type="button"
              onClick={() => onChange({
                ...list,
                name: list.name.trim() ? list.name : preset.name,
                match: preset.match,
                sort: preset.sort,
                rules: preset.rules.map(r => ({ ...r })),
              })}
              className="h-6 px-2.5 rounded-full border border-[var(--am-border)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-secondary)] cursor-pointer am-press"
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-2">
        {list.rules.map((rule, i) => {
          const { label, input } = RULE_TYPES[rule.kind]
          return (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <CustomSelect<SmartRule['kind']>
                ariaLabel={`条件 ${i + 1}`}
                value={rule.kind}
                className="w-32 shrink-0"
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
                <label className="inline-flex items-center gap-1.5 min-w-0">
                  {input === 'days' && <span className="text-[var(--am-text-muted)]">近</span>}
                  <input
                    aria-label={`${label} ${i + 1}`}
                    value={rule.value}
                    type={input === 'text' ? 'text' : 'number'}
                    step={input === 'minutes' ? 'any' : 1}
                    min={input === 'days' ? 1 : 0}
                    className={field + (input === 'text' ? ' w-44' : ' w-16')}
                    placeholder={input === 'text' ? '关键词' : ''}
                    onChange={e => replaceRule(i, { ...rule, value: e.target.value })}
                  />
                  {input === 'days' && <span className="text-[var(--am-text-muted)]">天</span>}
                  {input === 'minutes' && <span className="text-[var(--am-text-muted)]">分钟</span>}
                </label>
              )}
              {list.rules.length > 1 && (
                <button
                  type="button"
                  aria-label={`移除条件 ${i + 1}`}
                  className="p-1.5 rounded-md text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] cursor-pointer"
                  onClick={() => changeRules(list.rules.filter((_, index) => index !== i))}
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[var(--am-border)]">
        <button
          type="button"
          onClick={() => changeRules([...list.rules, { kind: 'artist', value: '' }])}
          className="inline-flex items-center gap-1 text-[var(--am-accent)] hover:brightness-110 font-medium cursor-pointer"
        >
          <Plus className="size-3.5" /> 加条件
        </button>
        {list.rules.length > 1 && (
          <SegmentedTabs
            ariaLabel="匹配方式"
            size="sm"
            value={list.match}
            items={[{ value: 'all', label: '全部满足' }, { value: 'any', label: '任一满足' }]}
            onChange={match => onChange({ ...list, match })}
          />
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <CustomSelect<SmartPlaylist['sort']>
            ariaLabel="排序方式"
            value={list.sort}
            className="min-w-[116px]"
            menuMinWidth={140}
            options={Object.entries(SMART_SORTS).map(([key, name]) => ({
              value: key as SmartPlaylist['sort'],
              label: name,
            }))}
            onChange={(sort) => onChange({ ...list, sort })}
          />
          <label className="inline-flex items-center gap-1.5 text-[var(--am-text-muted)]">
            上限
            <input
              type="number"
              min={1}
              placeholder="不限"
              aria-label="最多歌曲数"
              className={field + ' w-16'}
              value={list.limit}
              onChange={e => onChange({ ...list, limit: e.target.value })}
            />
          </label>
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
  const active = draft ?? lists.find(list => list.id === selectedId) ?? lists[0]
  const isNewDraft = Boolean(draft && !lists.some(list => list.id === draft.id))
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

  const ruleSummary = active
    ? [
        active.rules.map(describeRule).join(active.match === 'all' ? ' 且 ' : ' 或 '),
        active.sort !== 'default' ? SMART_SORTS[active.sort] : '',
        active.limit ? `最多 ${active.limit} 首` : '',
      ].filter(Boolean).join(' · ')
    : ''

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-7 lg:px-10 py-6 space-y-4 text-xs text-[var(--am-text-secondary)] am-fade-y am-panel-enter">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h1 className="text-[28px] font-bold tracking-tight text-[var(--am-text-primary)]">智能歌单</h1>
          <span className="text-[var(--am-text-muted)] truncate">按规则自动筛选</span>
        </div>
        <div className="flex items-center gap-2">
          {!draft && !deleting && (
            <button
              type="button"
              className={secondary}
              onClick={() => setDraft({
                id: String(Date.now()), name: '', match: 'all', sort: 'default', limit: '',
                rules: [{ kind: 'liked', value: '' }],
              })}
            >
              <Plus className="size-3.5" /> 新建
            </button>
          )}
          <button
            type="button"
            title="刷新资料库"
            aria-label="刷新资料库"
            disabled={loading}
            className={iconButton}
            onClick={onRefresh}
          >
            <RefreshCw className={`size-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {draft ? (
        <RuleEditor
          list={draft}
          isNew={isNewDraft}
          onChange={setDraft}
          onCancel={() => setDraft(null)}
          onSave={() => save(draft)}
        />
      ) : active ? (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
            {lists.map(list => {
              const selected = list.id === active.id
              return (
                <button
                  key={list.id}
                  type="button"
                  disabled={deleting}
                  onClick={() => setSelectedId(list.id)}
                  className={`h-8 px-3 rounded-full text-xs font-medium transition-colors cursor-pointer am-press disabled:opacity-50 ${
                    selected
                      ? 'bg-[var(--am-accent)] text-[var(--am-accent-fg)]'
                      : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border border-[var(--am-border)] hover:bg-[var(--am-bg-surface-hover)]'
                  }`}
                >
                  {list.name}
                </button>
              )
            })}
          </div>
          {deleting ? (
            <div className="flex items-center gap-2">
              <span className="text-[var(--am-text-muted)]">仅删规则</span>
              <button type="button" className={secondary} onClick={() => setDeleting(false)}>取消</button>
              <button
                type="button"
                className={primary}
                onClick={() => persist(lists.filter(list => list.id !== active.id))}
              >
                确认删除
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <button type="button" className={secondary} onClick={() => setDraft(active)}>
                <Pencil className="size-3.5" /> 编辑
              </button>
              <button
                type="button"
                aria-label="删除智能歌单"
                title="删除智能歌单"
                className={iconButton}
                onClick={() => setDeleting(true)}
              >
                <Trash2 className="size-3.5 shrink-0" />
              </button>
            </div>
          )}
        </div>
      ) : (
        <p className="py-16 text-center text-[var(--am-text-muted)]">点击右上角「新建」创建你的第一个智能歌单。</p>
      )}

      {active && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span aria-live="polite" className="text-[var(--am-text-muted)] tabular-nums [overflow-wrap:anywhere]">
              {draft ? '预览 · ' : ''}{ruleSummary ? `${ruleSummary} · ` : ''}{results.length} 首{loading && ' · 同步中…'}
            </span>
            <button
              type="button"
              className={primary}
              disabled={!results.length}
              onClick={() => onPlaySongs(results[0], results)}
            >
              <Play className="size-3.5 fill-current" /> 播放全部
            </button>
          </div>
          {results.length > 0 ? renderSongList(results, undefined, playTimes) : !loading && (
            <p className="py-12 text-center text-[var(--am-text-muted)]">
              {validFilters(active) ? '没有符合条件的歌曲' : '请补全筛选条件（天数和上限需为正整数）'}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
