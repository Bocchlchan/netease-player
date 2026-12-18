import { useEffect, useState } from 'react'
import {
  Calendar,
  Clock,
  Disc3,
  Flame,
  Headphones,
  LogIn,
  Music2,
  Play,
  RefreshCw,
  Sparkles,
  User as UserIcon,
} from 'lucide-react'
import {
  getListeningReport,
  getSongArtists,
  getSongCover,
  normalizeImgUrl,
  type ListeningReportBundle,
  type ReportPeriod,
  type Song,
  type UserProfile,
} from '../api/netease'
import { SegmentedTabs } from './SegmentedTabs'
import { SmoothImage } from './SmoothImage'

function formatMinutesLabel(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes) || minutes <= 0) {
    return '暂无统计'
  }
  if (minutes < 60) return `${minutes} 分钟`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`
}

export function ListeningReportPanel({
  user,
  onRequireLogin,
  onPlaySongs,
  onOpenArtist,
}: {
  user: UserProfile | null
  onRequireLogin: () => void
  onPlaySongs: (song: Song, queue: Song[]) => void
  onOpenArtist: (artistId: number) => void
}) {
  const [period, setPeriod] = useState<ReportPeriod>('week')
  const [annualYear, setAnnualYear] = useState(2024)
  const [reloadNonce, setReloadNonce] = useState(0)
  const [bundle, setBundle] = useState<ListeningReportBundle | null>(null)
  const [fetchedKey, setFetchedKey] = useState('')
  const [error, setError] = useState<string | null>(null)

  const uid = user?.userId ?? 0
  const requestKey = uid > 0 ? `${uid}:${period}:${annualYear}:${reloadNonce}` : ''

  useEffect(() => {
    if (!requestKey || uid <= 0) return
    let cancelled = false
    void getListeningReport(uid, { period, annualYear })
      .then((res) => {
        if (cancelled) return
        setBundle(res)
        setError(null)
        setFetchedKey(requestKey)
      })
      .catch((err) => {
        if (cancelled) return
        setBundle(null)
        setError(err instanceof Error ? err.message : '加载黑胶时光机失败')
        setFetchedKey(requestKey)
      })
    return () => {
      cancelled = true
    }
  }, [requestKey, uid, period, annualYear])

  if (!user) {
    return (
      <div className="rounded-2xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] p-10 text-center space-y-3">
        <Disc3 className="w-9 h-9 text-[var(--am-accent)] mx-auto" />
        <h3 className="text-base font-semibold text-[var(--am-text-primary)]">
          登录查看黑胶时光机与听歌报告
        </h3>
        <p className="text-xs text-[var(--am-text-muted)] max-w-md mx-auto">
          登录后可同步你的周/月/年度听歌足迹、今日单曲循环排行、常听歌手与黑胶时光机档案。
        </p>
        <button
          type="button"
          onClick={onRequireLogin}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--am-accent)] text-[var(--am-accent-fg)] text-xs font-semibold hover:brightness-110 am-press cursor-pointer"
        >
          <LogIn className="w-3.5 h-3.5" />
          <span>立即登录</span>
        </button>
      </div>
    )
  }

  const loading = Boolean(requestKey) && fetchedKey !== requestKey
  const report = fetchedKey === requestKey ? bundle : null
  const activeError = fetchedKey === requestKey ? error : null

  if (loading && !report) {
    return (
      <div className="py-16 text-center text-xs text-[var(--am-text-muted)]">
        正在翻阅你的黑胶时光机与听歌报告...
      </div>
    )
  }

  if (activeError && !report) {
    return (
      <div className="rounded-2xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] p-8 text-center space-y-3">
        <p className="text-xs text-[var(--am-text-secondary)]">{activeError}</p>
        <button
          type="button"
          onClick={() => setReloadNonce((n) => n + 1)}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-primary)] cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>重试</span>
        </button>
      </div>
    )
  }

  if (!report || report.needLogin) {
    return (
      <div className="rounded-2xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] p-10 text-center space-y-3">
        <p className="text-sm font-medium text-[var(--am-text-primary)]">登录状态已过期</p>
        <button
          type="button"
          onClick={onRequireLogin}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--am-accent)] text-[var(--am-accent-fg)] text-xs font-semibold cursor-pointer"
        >
          重新登录
        </button>
      </div>
    )
  }

  const periodLabel = period === 'week' ? '本周' : period === 'month' ? '本月' : '年度'
  const rankPreview =
    period === 'week' && report.weekTopSongs.length > 0
      ? report.weekTopSongs
      : report.allTimeTopSongs
  const rankSongs = rankPreview.map((item) => item.song)
  const todaySongList = report.todaySongs.map((item) => item.song)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedTabs<ReportPeriod>
            items={[
              { value: 'week', label: '本周报告' },
              { value: 'month', label: '本月报告' },
              { value: 'year', label: '年度足迹' },
            ]}
            value={period}
            onChange={setPeriod}
            ariaLabel="听歌报告周期"
          />
          {period === 'year' && (
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)]">
              {report.annualAvailableYears.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setAnnualYear(yr)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium tabular-nums cursor-pointer transition ${
                    annualYear === yr
                      ? 'bg-[var(--am-accent)] text-[var(--am-accent-fg)]'
                      : 'text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)]'
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => setReloadNonce((n) => n + 1)}
          className="h-8 px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-secondary)] inline-flex items-center gap-1.5 am-press cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>刷新数据</span>
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-gradient-to-br from-[rgba(var(--am-accent-rgb),0.14)] via-[var(--am-bg-surface)] to-[var(--am-bg-card)] border border-[rgba(var(--am-accent-rgb),0.22)] space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--am-accent)]">
            <Headphones className="w-3.5 h-3.5" />
            <span>历史累计听歌</span>
          </div>
          <div className="text-2xl font-bold text-[var(--am-text-primary)] tabular-nums">
            {report.totalListenSongs !== null
              ? `${report.totalListenSongs.toLocaleString('zh-CN')} 首`
              : '暂无'}
          </div>
          <div className="text-[11px] text-[var(--am-text-muted)]">账号累计听歌档案</div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--am-text-muted)]">
            <Clock className="w-3.5 h-3.5" />
            <span>{periodLabel}听歌时长</span>
          </div>
          <div className="text-2xl font-bold text-[var(--am-text-primary)] tabular-nums">
            {formatMinutesLabel(report.periodDurationMinutes)}
          </div>
          <div className="text-[11px] text-[var(--am-text-muted)]">
            {report.periodPlayCount !== null
              ? `收听 ${report.periodPlayCount.toLocaleString('zh-CN')} 首曲目`
              : `${periodLabel}听歌足迹汇总`}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--am-text-muted)]">
            <Disc3 className="w-3.5 h-3.5" />
            <span>总收听时长</span>
          </div>
          <div className="text-2xl font-bold text-[var(--am-text-primary)] tabular-nums">
            {formatMinutesLabel(report.totalDurationMinutes)}
          </div>
          <div className="text-[11px] text-[var(--am-text-muted)]">黑胶时光机累计记录</div>
        </div>

        <div className="p-4 rounded-2xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--am-text-muted)]">
            <Flame className="w-3.5 h-3.5 text-[var(--am-accent)]" />
            <span>今日已播</span>
          </div>
          <div className="text-2xl font-bold text-[var(--am-text-primary)] tabular-nums">
            {report.todayPlayCount !== null ? `${report.todayPlayCount} 次` : `${report.todaySongs.length} 首`}
          </div>
          <div className="text-[11px] text-[var(--am-text-muted)]">今日实时收听统计</div>
        </div>
      </div>

      {(report.highlights.length > 0 || (period === 'year' && report.annualHighlights.length > 0)) && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--am-accent)]" />
            <h2 className="text-base font-bold text-[var(--am-text-primary)]">
              {period === 'year' ? `${annualYear} 年度报告与黑胶印记` : '黑胶时光机印记'}
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[...report.highlights, ...(period === 'year' ? report.annualHighlights : [])].map(
              (card, idx) => (
                <div
                  key={`${card.label}-${idx}`}
                  className="p-4 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] space-y-1"
                >
                  <div className="text-[11px] font-medium text-[var(--am-text-muted)]">
                    {card.label}
                  </div>
                  <div className="text-sm font-semibold text-[var(--am-text-primary)] truncate">
                    {card.value}
                  </div>
                  {card.detail && (
                    <div className="text-[11px] text-[var(--am-text-faint)] truncate">
                      {card.detail}
                    </div>
                  )}
                </div>
              ),
            )}
          </div>
        </section>
      )}

      {report.topArtists.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--am-text-primary)]">常听歌手</h2>
            <span className="text-[11px] text-[var(--am-text-faint)]">
              {report.topArtists[0]?.fromOfficialReport ? '来自云端听歌报告' : `来自${periodLabel}常听曲目统计`}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {report.topArtists.map((ar, idx) => (
              <button
                key={`${ar.id}-${ar.name}-${idx}`}
                type="button"
                disabled={ar.id <= 0}
                onClick={() => {
                  if (ar.id > 0) onOpenArtist(ar.id)
                }}
                className="flex items-center gap-3 p-3 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border-subtle)] text-left am-press cursor-pointer disabled:cursor-default transition"
              >
                {ar.picUrl ? (
                  <SmoothImage
                    src={normalizeImgUrl(ar.picUrl, '100y100')}
                    alt={ar.name}
                    wrapperClassName="w-10 h-10 rounded-full ring-1 ring-[var(--am-border)] shrink-0"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-[var(--am-bg-card)] border border-[var(--am-border)] flex items-center justify-center text-[var(--am-text-muted)] shrink-0">
                    <UserIcon className="w-4 h-4" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[var(--am-text-primary)] truncate">
                    {ar.name}
                  </div>
                  <div className="text-[11px] text-[var(--am-text-muted)] tabular-nums mt-0.5">
                    上榜 {ar.trackCount} 首{ar.playCount > 0 ? ` · ${ar.playCount} 热度/次` : ''}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {report.todaySongs.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--am-text-primary)]">今日单曲循环排行</h2>
            <button
              type="button"
              onClick={() => onPlaySongs(todaySongList[0], todaySongList)}
              className="text-xs font-medium text-[var(--am-accent)] hover:opacity-80 cursor-pointer"
            >
              播放今日排行
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {report.todaySongs.slice(0, 10).map((entry, idx) => (
              <div
                key={`${entry.song.id}-${idx}`}
                onClick={() => onPlaySongs(entry.song, todaySongList)}
                className="group flex items-center gap-3 p-2.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border-subtle)] cursor-pointer transition"
              >
                <span className="w-5 text-center text-xs font-bold text-[var(--am-text-faint)] tabular-nums">
                  {idx + 1}
                </span>
                <SmoothImage
                  src={getSongCover(entry.song, '80y80')}
                  alt={entry.song.name}
                  wrapperClassName="w-10 h-10 rounded-lg ring-1 ring-[var(--am-border)] shrink-0"
                  className="w-full h-full object-cover"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[var(--am-text-primary)] truncate">
                    {entry.song.name}
                  </div>
                  <div className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5">
                    {getSongArtists(entry.song)}
                  </div>
                </div>
                <span className="text-[11px] font-medium text-[var(--am-text-muted)] tabular-nums shrink-0">
                  {entry.playCount} 次
                </span>
                <Play className="w-3.5 h-3.5 text-[var(--am-accent)] opacity-0 group-hover:opacity-100 fill-current shrink-0 transition" />
              </div>
            ))}
          </div>
        </section>
      )}

      {rankPreview.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--am-text-primary)]">
              {period === 'week' && report.weekTopSongs.length > 0 ? '近一周高频单曲 Top 12' : '历史累计最常听 Top 12'}
            </h2>
            <button
              type="button"
              onClick={() => onPlaySongs(rankSongs[0], rankSongs)}
              className="text-xs font-medium text-[var(--am-accent)] hover:opacity-80 cursor-pointer"
            >
              全部播放
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {rankPreview.slice(0, 12).map((item, idx) => (
              <div
                key={`${item.song.id}-${idx}`}
                onClick={() => onPlaySongs(item.song, rankSongs)}
                className="group flex items-center gap-3 p-2.5 rounded-xl bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border-subtle)] cursor-pointer transition"
              >
                <span className="w-5 text-center text-xs font-bold text-[var(--am-text-faint)] tabular-nums">
                  {idx + 1}
                </span>
                <SmoothImage
                  src={getSongCover(item.song, '80y80')}
                  alt={item.song.name}
                  wrapperClassName="w-10 h-10 rounded-lg ring-1 ring-[var(--am-border)] shrink-0"
                  className="w-full h-full object-cover"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[var(--am-text-primary)] truncate">
                    {item.song.name}
                  </div>
                  <div className="text-[11px] text-[var(--am-text-muted)] truncate mt-0.5">
                    {getSongArtists(item.song)}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  {item.playCount > 0 ? (
                    <span className="text-[11px] font-medium text-[var(--am-text-muted)] tabular-nums">
                      {item.playCount} 次
                    </span>
                  ) : item.score > 0 ? (
                    <span className="text-[11px] font-medium text-[var(--am-text-muted)] tabular-nums">
                      指数 {item.score}
                    </span>
                  ) : (
                    <Music2 className="w-3.5 h-3.5 text-[var(--am-text-faint)]" />
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {report.timeline.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[var(--am-accent)]" />
            <h2 className="text-base font-bold text-[var(--am-text-primary)]">黑胶时光机周报轴</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {report.timeline.slice(0, 12).map((item) => (
              <div
                key={item.key}
                className="p-4 rounded-xl bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-xs font-semibold text-[var(--am-text-primary)] truncate">
                    {item.title}
                  </div>
                  {item.subtitle && (
                    <div className="text-[11px] text-[var(--am-text-muted)] line-clamp-1">
                      {item.subtitle}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--am-text-faint)] tabular-nums">
                    {item.durationMinutes ? <span>收听 {formatMinutesLabel(item.durationMinutes)}</span> : null}
                    {item.topSongName ? (
                      <span>
                        最爱《{item.topSongName}》{item.playCount ? ` · ${item.playCount} 次` : ''}
                      </span>
                    ) : null}
                  </div>
                </div>
                {item.topSong && (
                  <button
                    type="button"
                    onClick={() => onPlaySongs(item.topSong!, [item.topSong!])}
                    title={`播放《${item.topSong.name}》`}
                    className="w-8 h-8 rounded-full bg-[var(--am-accent)] text-[var(--am-accent-fg)] inline-flex items-center justify-center shrink-0 am-press cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
