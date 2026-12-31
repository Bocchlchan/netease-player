import { useEffect, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Disc3,
  LogIn,
  Play,
  RefreshCw,
  User as UserIcon,
} from '../icons'
import {
  computePeriodRange,
  getAnnualFootprints,
  getListeningReport,
  getSongArtists,
  getSongCover,
  normalizeImgUrl,
  type AnnualFootprintItem,
  type DailyListenBucket,
  type ListeningReportBundle,
  type ReportPeriod,
  type Song,
  type UserProfile,
} from '../api/netease'
import { SegmentedTabs } from './SegmentedTabs'
import { SmoothImage } from './SmoothImage'

function formatMinutesLabel(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes) || minutes <= 0) {
    return '—'
  }
  if (minutes < 60) return `${minutes} 分钟`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`
}

function formatHoursShort(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes) || minutes <= 0) {
    return '—'
  }
  if (minutes < 60) return `${minutes} 分钟`
  return `${Math.round(minutes / 60).toLocaleString('zh-CN')} 小时`
}

function DailyBarChart({
  bars,
  period,
}: {
  bars: DailyListenBucket[]
  period: ReportPeriod
}) {
  const defaultIdx = Math.max(
    0,
    bars.findIndex((b) => b.isToday),
  )
  const [activeIdx, setActiveIdx] = useState<number>(defaultIdx)
  const safeIdx = Math.min(bars.length - 1, Math.max(0, activeIdx))
  const activeBar = bars[safeIdx]
  const maxMinutes = Math.max(60, ...bars.map((b) => b.minutes))
  const midLabel = maxMinutes >= 60 ? `${Math.round(maxMinutes / 2 / 60)} 小时` : `${Math.round(maxMinutes / 2)} 分钟`
  const topLabel = maxMinutes >= 60 ? `${Math.ceil(maxMinutes / 60)} 小时` : `${maxMinutes} 分钟`
  const isMonth = period === 'month'

  const formatBarDateLabel = (bar: DailyListenBucket) => {
    if (bar.isToday) return '今日'
    const dt = new Date(bar.dateMs)
    return `${dt.getMonth() + 1}.${dt.getDate()}`
  }

  return (
    <div className="pt-4 space-y-3">
      {activeBar && (
        <div className="flex items-center justify-end gap-2 text-[12px] text-[var(--am-text-muted)] tabular-nums">
          <span>{formatBarDateLabel(activeBar)}</span>
          <span className="font-semibold text-[var(--am-text-primary)]">
            {activeBar.minutes > 0 ? formatMinutesLabel(activeBar.minutes) : '无记录'}
          </span>
        </div>
      )}

      <div className="grid grid-cols-[44px_minmax(0,1fr)] gap-3 items-end">
        <div className="h-[156px] flex flex-col justify-between text-[10.5px] text-[var(--am-text-faint)] tabular-nums pb-6 text-right select-none">
          <span>{topLabel}</span>
          <span>{midLabel}</span>
          <span>0</span>
        </div>

        <div className="min-w-0">
          <div
            className={`relative h-[132px] flex items-end border-b border-[var(--am-border-subtle)] ${
              isMonth ? 'gap-[3px]' : 'gap-4 sm:gap-6 px-2'
            }`}
          >
            <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-[var(--am-border-subtle)]" />
            <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[var(--am-border-subtle)]" />
            {bars.map((bar, idx) => {
              const selected = idx === safeIdx
              const ratio = bar.minutes > 0 ? Math.max(0.08, bar.minutes / maxMinutes) : 0.025
              return (
                <button
                  key={bar.key}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onFocus={() => setActiveIdx(idx)}
                  onClick={() => setActiveIdx(idx)}
                  aria-label={`${formatBarDateLabel(bar)} ${formatMinutesLabel(bar.minutes)}`}
                  className="group relative flex-1 h-full flex items-end justify-center cursor-pointer focus:outline-none"
                >
                  <span
                    className={`w-full transition-all duration-300 ease-out ${
                      isMonth ? 'max-w-[10px] rounded-t-full' : 'max-w-[30px] rounded-t-full rounded-b-[4px]'
                    } ${
                      bar.minutes <= 0
                        ? 'bg-[var(--am-border-subtle)] opacity-60'
                        : bar.isToday
                          ? 'bg-[var(--am-accent)]'
                          : selected
                            ? 'bg-[var(--am-text-primary)]'
                            : 'bg-[rgba(var(--am-accent-rgb),0.45)] group-hover:bg-[rgba(var(--am-accent-rgb),0.75)]'
                    }`}
                    style={{ height: `${Math.round(ratio * 100)}%` }}
                  />
                </button>
              )
            })}
          </div>

          <div
            className={`pt-2 flex items-center ${isMonth ? 'gap-[3px]' : 'gap-4 sm:gap-6 px-2'}`}
          >
            {bars.map((bar, idx) => {
              const showLabel =
                !isMonth || idx === 0 || idx === bars.length - 1 || (idx + 1) % 5 === 0 || bar.isToday
              return (
                <div key={`lbl-${bar.key}`} className="flex-1 flex justify-center">
                  {showLabel && (
                    <span
                      className={`text-[10.5px] leading-none tabular-nums ${
                        bar.isToday
                          ? 'w-[18px] h-[18px] rounded-full bg-[var(--am-accent)] text-[var(--am-accent-fg)] font-semibold inline-flex items-center justify-center'
                          : idx === safeIdx
                            ? 'text-[var(--am-text-primary)] font-medium'
                            : 'text-[var(--am-text-faint)]'
                      }`}
                    >
                      {bar.label}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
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
  const [periodOffset, setPeriodOffset] = useState(0)
  const [reloadNonce, setReloadNonce] = useState(0)
  const [bundle, setBundle] = useState<ListeningReportBundle | null>(null)
  const [fetchedKey, setFetchedKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [annualList, setAnnualList] = useState<AnnualFootprintItem[]>([])
  const [annualFetchedKey, setAnnualFetchedKey] = useState('')

  const uid = user?.userId ?? 0
  const requestKey = uid > 0 ? `${uid}:${period}:${periodOffset}:${reloadNonce}` : ''

  useEffect(() => {
    if (!requestKey || uid <= 0) return
    let cancelled = false
    void getListeningReport(uid, { period, periodOffset })
      .then((res) => {
        if (cancelled) return
        setBundle(res)
        setError(null)
        setFetchedKey(requestKey)
      })
      .catch((err) => {
        if (cancelled) return
        setBundle(null)
        setError(err instanceof Error ? err.message : '加载听歌足迹失败')
        setFetchedKey(requestKey)
      })
    return () => {
      cancelled = true
    }
  }, [requestKey, uid, period, periodOffset])

  const annualKey = uid > 0 && period === 'year' ? `${uid}:${reloadNonce}` : ''
  useEffect(() => {
    if (!annualKey) return
    let cancelled = false
    void getAnnualFootprints()
      .then((items) => {
        if (cancelled) return
        setAnnualList(items)
        setAnnualFetchedKey(annualKey)
      })
      .catch(() => {
        if (cancelled) return
        setAnnualList([])
        setAnnualFetchedKey(annualKey)
      })
    return () => {
      cancelled = true
    }
  }, [annualKey])

  if (!user) {
    return (
      <div className="rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] p-12 text-center space-y-3">
        <Disc3 className="w-8 h-8 text-[var(--am-text-faint)] mx-auto opacity-70" />
        <h3 className="text-[15px] font-semibold text-[var(--am-text-primary)]">
          登录查看听歌足迹
        </h3>
        <p className="text-[12px] text-[var(--am-text-muted)] max-w-sm mx-auto">
          登录后可同步周、月、年度收听时长、每日分布与常听曲目。
        </p>
        <button
          type="button"
          onClick={onRequireLogin}
          className="inline-flex items-center gap-1.5 h-8 px-4 rounded-full bg-[var(--am-accent)] text-[var(--am-accent-fg)] text-[12px] font-medium hover:brightness-110 am-press cursor-pointer"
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
      <div className="py-16 text-center text-[12px] text-[var(--am-text-muted)]">
        正在载入听歌足迹…
      </div>
    )
  }

  if (activeError && !report) {
    return (
      <div className="rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] p-8 text-center space-y-3">
        <p className="text-[12.5px] text-[var(--am-text-secondary)]">{activeError}</p>
        <button
          type="button"
          onClick={() => setReloadNonce((n) => n + 1)}
          className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-primary)] cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>重试</span>
        </button>
      </div>
    )
  }

  if (!report || report.needLogin) {
    return (
      <div className="rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] p-10 text-center space-y-3">
        <p className="text-sm font-medium text-[var(--am-text-primary)]">登录状态已过期</p>
        <button
          type="button"
          onClick={onRequireLogin}
          className="inline-flex items-center gap-1.5 h-8 px-4 rounded-full bg-[var(--am-accent)] text-[var(--am-accent-fg)] text-xs font-medium cursor-pointer"
        >
          重新登录
        </button>
      </div>
    )
  }

  const periodLabel = period === 'week' ? '本周' : period === 'month' ? '本月' : '年度'
  const rangeLabel = report.periodRangeLabel || computePeriodRange(period, periodOffset).label
  const rankPreview =
    period === 'week' && report.weekTopSongs.length > 0
      ? report.weekTopSongs
      : report.allTimeTopSongs
  const rankSongs = rankPreview.map((item) => item.song)
  const todaySongList = report.todaySongs.map((item) => item.song)
  const annualLoading = period === 'year' && annualFetchedKey !== annualKey

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[12px] text-[var(--am-text-muted)] tabular-nums">
            <span>
              总时长{' '}
              <strong className="text-[var(--am-text-primary)] font-semibold">
                {formatMinutesLabel(report.totalDurationMinutes)}
              </strong>
            </span>
            {report.totalListenSongs !== null && (
              <span>
                累计听歌{' '}
                <strong className="text-[var(--am-text-primary)] font-semibold">
                  {report.totalListenSongs.toLocaleString('zh-CN')} 首
                </strong>
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <SegmentedTabs<ReportPeriod>
            items={[
              { value: 'week', label: '周' },
              { value: 'month', label: '月' },
              { value: 'year', label: '年' },
            ]}
            value={period}
            onChange={(next) => {
              setPeriod(next)
              setPeriodOffset(0)
            }}
            size="sm"
            ariaLabel="听歌足迹周期"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => setReloadNonce((n) => n + 1)}
            title="刷新足迹"
            aria-label="刷新听歌足迹"
            className="w-8 h-8 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border-subtle)] inline-flex items-center justify-center text-[var(--am-text-secondary)] am-press cursor-pointer disabled:opacity-45"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {period !== 'year' && (
        <>
          <div className="flex items-center justify-center gap-6">
            <button
              type="button"
              onClick={() => setPeriodOffset((n) => n - 1)}
              aria-label={period === 'week' ? '上一周' : '上一月'}
              className="w-7 h-7 rounded-full hover:bg-[var(--am-bg-surface)] inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] cursor-pointer transition"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-[13px] font-medium text-[var(--am-text-primary)] tabular-nums min-w-[116px] text-center">
              {rangeLabel}
            </span>
            <button
              type="button"
              disabled={periodOffset >= 0}
              onClick={() => setPeriodOffset((n) => Math.min(0, n + 1))}
              aria-label={period === 'week' ? '下一周' : '下一月'}
              className="w-7 h-7 rounded-full hover:bg-[var(--am-bg-surface)] inline-flex items-center justify-center text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] cursor-pointer transition disabled:opacity-30 disabled:pointer-events-none"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <section className="rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] px-6 py-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="text-[12px] font-medium text-[var(--am-text-muted)]">
                  {periodLabel}收听时长
                </div>
                <div className="mt-1 text-[30px] font-bold tracking-[-0.025em] leading-none text-[var(--am-text-primary)] tabular-nums">
                  {formatMinutesLabel(report.periodDurationMinutes)}
                </div>
              </div>
              <div className="text-right space-y-0.5 text-[12px] text-[var(--am-text-muted)] tabular-nums">
                {report.listenedDays !== null && (
                  <div>
                    已听 {report.listenedDays}/{report.periodTotalDays} 天
                  </div>
                )}
                {report.periodPlayCount !== null && (
                  <div>{report.periodPlayCount.toLocaleString('zh-CN')} 首曲目</div>
                )}
              </div>
            </div>

            {report.dailyBars.length > 0 ? (
              <DailyBarChart
                key={`${period}:${periodOffset}:${report.dailyBars[0]?.key}`}
                bars={report.dailyBars}
                period={period}
              />
            ) : (
              <div className="mt-4 pt-3.5 border-t border-[var(--am-border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--am-text-muted)] tabular-nums">
                <span>
                  今日收听{' '}
                  <strong className="text-[var(--am-text-primary)] font-medium">
                    {report.todayPlayCount !== null
                      ? `${report.todayPlayCount} 次`
                      : `${report.todaySongs.length} 首`}
                  </strong>
                </span>
                <span className="text-[var(--am-text-faint)]">
                  {report.periodDurationMinutes === null
                    ? '云端暂未返回该周期的收听时长与每日明细'
                    : '当前周期暂无每日明细分布'}
                </span>
              </div>
            )}
          </section>
        </>
      )}

      {period === 'year' && (
        <section className="space-y-4">
          <div className="px-1">
            <h2 className="text-[16px] font-semibold tracking-tight text-[var(--am-text-primary)]">
              年度听歌足迹
            </h2>
            <p className="text-[12px] text-[var(--am-text-muted)] mt-0.5">
              按年份汇总收听时长、听歌总数与年度报告
            </p>
          </div>

          {annualLoading ? (
            <div className="py-12 text-center text-[12px] text-[var(--am-text-muted)]">
              正在读取历年听歌足迹…
            </div>
          ) : annualList.length > 0 ? (
            <div className="space-y-4">
              {annualList.map((item) => (
                <div
                  key={item.year}
                  className="rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] overflow-hidden"
                >
                  <div className="px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="text-[34px] font-bold tracking-[-0.03em] leading-none text-[var(--am-accent)] tabular-nums">
                      {item.year}
                    </div>
                    <div className="flex items-center gap-8 sm:gap-12">
                      <div>
                        <div className="text-[11px] font-medium text-[var(--am-text-muted)]">
                          听歌时长
                        </div>
                        <div className="text-[20px] font-semibold text-[var(--am-text-primary)] tabular-nums mt-0.5">
                          {formatHoursShort(item.durationMinutes)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-[var(--am-text-muted)]">
                          听歌总数
                        </div>
                        <div className="text-[20px] font-semibold text-[var(--am-text-primary)] tabular-nums mt-0.5">
                          {item.songCount !== null
                            ? `${item.songCount.toLocaleString('zh-CN')} 首`
                            : '—'}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="px-6 py-3.5 border-t border-[var(--am-border-subtle)] flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[var(--am-text-primary)] truncate">
                        {item.title}
                      </div>
                      <div className="text-[11.5px] text-[var(--am-text-muted)] truncate mt-0.5">
                        {[
                          item.subtitle,
                          item.topArtistName ? `最常陪伴：${item.topArtistName}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || `${item.year} 年收听档案`}
                      </div>
                    </div>
                    {item.topSong && (
                      <button
                        type="button"
                        onClick={() => onPlaySongs(item.topSong!, [item.topSong!])}
                        className="inline-flex items-center gap-2 h-8 px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border-subtle)] text-[12px] font-medium text-[var(--am-text-primary)] cursor-pointer shrink-0 transition"
                      >
                        <Play className="w-3 h-3 fill-current text-[var(--am-accent)]" />
                        <span className="max-w-[160px] truncate">{item.topSong.name}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] px-6 py-10 text-center text-[12px] text-[var(--am-text-faint)]">
              暂无可用的年度听歌足迹数据
            </div>
          )}
        </section>
      )}

      {report.highlights.length > 0 && (
        <div className="rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--am-border-subtle)]">
          {report.highlights.slice(0, 3).map((card, idx) => (
            <div key={`${card.label}-${idx}`} className="px-4 py-3.5 min-w-0">
              <div className="text-[11px] text-[var(--am-text-muted)]">{card.label}</div>
              <div className="text-[14px] font-semibold text-[var(--am-text-primary)] truncate mt-0.5">
                {card.value}
              </div>
              {card.detail && (
                <div className="text-[11px] text-[var(--am-text-faint)] truncate mt-0.5">
                  {card.detail}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {report.todaySongs.length > 0 && (
        <section className="rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] overflow-hidden">
          <div className="px-5 py-3 border-b border-[var(--am-border-subtle)] flex items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <h2 className="text-[13px] font-semibold text-[var(--am-text-primary)]">
                今日收听
              </h2>
              <span className="text-[11.5px] text-[var(--am-text-muted)] tabular-nums">
                {report.todayPlayCount !== null
                  ? `${report.todayPlayCount} 次`
                  : `${report.todaySongs.length} 首`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onPlaySongs(todaySongList[0], todaySongList)}
              className="text-[12px] font-medium text-[var(--am-accent)] hover:underline cursor-pointer"
            >
              全部播放
            </button>
          </div>
          <div className="py-1">
            {report.todaySongs.slice(0, 10).map((entry, idx) => (
              <div key={`${entry.song.id}-${idx}`}>
                {idx > 0 && <div className="ml-[68px] mr-5 h-px bg-[var(--am-border-subtle)]" />}
                <button
                  type="button"
                  onClick={() => onPlaySongs(entry.song, todaySongList)}
                  className="group w-full px-5 h-[52px] flex items-center gap-3 text-left hover:bg-[var(--am-bg-surface)] transition-colors cursor-pointer"
                >
                  <div className="relative w-9 h-9 rounded-[6px] overflow-hidden shrink-0 border border-[var(--am-border-subtle)]">
                    <SmoothImage
                      src={getSongCover(entry.song, '100y100')}
                      alt={entry.song.name}
                      thumbSize={80}
                      wrapperClassName="w-full h-full"
                      className="w-full h-full object-cover"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
                    >
                      <Play className="w-3.5 h-3.5 text-white fill-current translate-x-[0.5px]" />
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-[var(--am-text-primary)] truncate">
                      {entry.song.name}
                    </div>
                    <div className="text-[11.5px] text-[var(--am-text-muted)] truncate mt-0.5">
                      {getSongArtists(entry.song)}
                    </div>
                  </div>
                  <span className="text-[11.5px] tabular-nums text-[var(--am-text-faint)] shrink-0">
                    {entry.playCount} 次
                  </span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {rankPreview.length > 0 && (
        <section className="rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] overflow-hidden">
          <div className="px-5 py-3 border-b border-[var(--am-border-subtle)] flex items-center justify-between gap-3">
            <h2 className="text-[13px] font-semibold text-[var(--am-text-primary)]">
              {period === 'week' && report.weekTopSongs.length > 0 ? '近一周高频单曲' : '最常听'}
            </h2>
            <button
              type="button"
              onClick={() => onPlaySongs(rankSongs[0], rankSongs)}
              className="text-[12px] font-medium text-[var(--am-accent)] hover:underline cursor-pointer"
            >
              全部播放
            </button>
          </div>
          <div className="py-1">
            {rankPreview.slice(0, 12).map((item, idx) => (
              <div key={`${item.song.id}-${idx}`}>
                {idx > 0 && <div className="ml-[92px] mr-5 h-px bg-[var(--am-border-subtle)]" />}
                <button
                  type="button"
                  onClick={() => onPlaySongs(item.song, rankSongs)}
                  className="group w-full px-5 h-[52px] flex items-center gap-3 text-left hover:bg-[var(--am-bg-surface)] transition-colors cursor-pointer"
                >
                  <span className="w-5 text-right text-[12px] tabular-nums text-[var(--am-text-faint)] shrink-0">
                    {idx + 1}
                  </span>
                  <div className="relative w-9 h-9 rounded-[6px] overflow-hidden shrink-0 border border-[var(--am-border-subtle)]">
                    <SmoothImage
                      src={getSongCover(item.song, '100y100')}
                      alt={item.song.name}
                      thumbSize={80}
                      wrapperClassName="w-full h-full"
                      className="w-full h-full object-cover"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
                    >
                      <Play className="w-3.5 h-3.5 text-white fill-current translate-x-[0.5px]" />
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-[var(--am-text-primary)] truncate">
                      {item.song.name}
                    </div>
                    <div className="text-[11.5px] text-[var(--am-text-muted)] truncate mt-0.5">
                      {getSongArtists(item.song)}
                    </div>
                  </div>
                  <span className="text-[11.5px] tabular-nums text-[var(--am-text-faint)] shrink-0">
                    {item.playCount > 0 ? `${item.playCount} 次` : item.score > 0 ? `${item.score}` : ''}
                  </span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {report.topArtists.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[13px] font-semibold text-[var(--am-text-primary)]">常听歌手</h2>
            <span className="text-[11px] text-[var(--am-text-faint)]">
              {report.topArtists[0]?.fromOfficialReport ? '来自云端报告' : `来自${periodLabel}排行`}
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
                className="flex items-center gap-3 p-3 rounded-xl bg-[var(--am-bg-card)] hover:bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] text-left am-press cursor-pointer disabled:cursor-default transition"
              >
                {ar.picUrl ? (
                  <SmoothImage
                    src={normalizeImgUrl(ar.picUrl, '100y100')}
                    alt={ar.name}
                    wrapperClassName="w-10 h-10 rounded-full border border-[var(--am-border-subtle)] shrink-0"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] flex items-center justify-center text-[var(--am-text-muted)] shrink-0">
                    <UserIcon className="w-4 h-4" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium text-[var(--am-text-primary)] truncate">
                    {ar.name}
                  </div>
                  <div className="text-[11px] text-[var(--am-text-faint)] tabular-nums mt-0.5">
                    {ar.trackCount} 首
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {report.timeline.length > 0 && (
        <section className="rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] overflow-hidden">
          <div className="px-5 py-3 border-b border-[var(--am-border-subtle)]">
            <h2 className="text-[13px] font-semibold text-[var(--am-text-primary)]">周报时间轴</h2>
          </div>
          <div className="divide-y divide-[var(--am-border-subtle)]">
            {report.timeline.slice(0, 10).map((item) => (
              <div key={item.key} className="px-5 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium text-[var(--am-text-primary)] truncate">
                    {item.title}
                  </div>
                  <div className="text-[11.5px] text-[var(--am-text-muted)] truncate mt-0.5 tabular-nums">
                    {[
                      item.durationMinutes ? formatMinutesLabel(item.durationMinutes) : '',
                      item.topSongName ? `最爱《${item.topSongName}》` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ') || item.subtitle}
                  </div>
                </div>
                {item.topSong && (
                  <button
                    type="button"
                    onClick={() => onPlaySongs(item.topSong!, [item.topSong!])}
                    aria-label={`播放《${item.topSong.name}》`}
                    className="w-7 h-7 rounded-full hover:bg-[var(--am-bg-surface-hover)] inline-flex items-center justify-center text-[var(--am-accent)] shrink-0 cursor-pointer transition"
                  >
                    <Play className="w-3.5 h-3.5 fill-current translate-x-[0.5px]" />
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
