import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Download, MessageSquare, Play, Share2 } from 'lucide-react'
import {
  getMvDetail,
  getMvSource,
  getSimilarMvs,
  normalizeImgUrl,
  type DownloadProgressPayload,
  type MvItem,
} from '../api/netease'
import type { CommentTarget } from '../components/CommentDrawer'
import { MvGrid } from '../components/MediaGrids'
import { SegmentedTabs } from '../components/SegmentedTabs'
import type { ShareTarget } from '../components/ShareModal'
import { SmoothImage } from '../components/SmoothImage'
import { resolveMvVolume, useMvStore } from '../store/mvStore'
import { usePlayerStore } from '../store/playerStore'
import { showToastMessage } from '../store/toastStore'

function resolutions(detail: MvItem | null) {
  const rates = detail?.brs?.map((b) => b.br).filter((br) => br > 0)
  return [...new Set(rates?.length ? rates : [1080, 720, 480])].sort((a, b) => b - a)
}

export function MvDetailView({
  mvId,
  downloads,
  onDownloadMv,
  onOpenArtist,
  onOpenMv,
  onOpenComments,
  onShare,
}: {
  mvId: number
  downloads: Record<number, DownloadProgressPayload>
  onDownloadMv: (mv: { mvId: number; title: string; artist: string; br: number; url?: string }) => Promise<void>
  onOpenArtist: (artistId: number) => void
  onOpenMv: (mvId: number) => void
  onOpenComments: (target: CommentTarget) => void
  onShare: (target: ShareTarget) => void
}) {
  const [detail, setDetail] = useState<MvItem | null>(null)
  const [source, setSource] = useState<Awaited<ReturnType<typeof getMvSource>>>(null)
  const [switching, setSwitching] = useState<number | null>(null)
  const sourceRequest = useRef(0)
  const nextRequest = useCallback(() => ++sourceRequest.current, [])
  const videoUrl = source?.url ?? ''
  const [similarMvs, setSimilarMvs] = useState<MvItem[]>([])
  const [loading, setLoading] = useState(true)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const initialSeekAppliedRef = useRef('')
  const volumeReadyRef = useRef(false)

  useEffect(() => {
    if (usePlayerStore.getState().isPlaying) {
      usePlayerStore.getState().setIsPlaying(false)
    }
    const request = nextRequest()
    let disposed = false
    void getSimilarMvs(mvId).then((items) => {
      if (!disposed) setSimilarMvs(items)
    }).catch(() => {})
    void getMvDetail(mvId).catch(() => null).then(async (info) => {
      if (request !== sourceRequest.current) return
      const rates = resolutions(info)
      const preferred = rates.includes(1080) ? 1080 : rates[0]
      let initial = await getMvSource(mvId, preferred).catch(() => null)
      if (request !== sourceRequest.current) return
      const fallback = rates.find((br) => br !== preferred)
      if (!initial && fallback) {
        initial = await getMvSource(mvId, fallback).catch(() => null)
        if (request !== sourceRequest.current) return
      }
      setDetail(info)
      setSource(initial)
      setLoading(false)
    })

    return () => {
      disposed = true
      nextRequest()
    }
  }, [mvId, nextRequest])

  const brList = resolutions(detail)
  if (source && !brList.includes(source.br)) brList.push(source.br)
  const activeBr = source?.br ?? brList[0]
  const artistId = detail?.artistId ?? detail?.artists?.[0]?.id
  const artistName = detail?.artistName ?? detail?.artists?.map((a) => a.name).join(' / ') ?? ''

  useLayoutEffect(() => {
    volumeReadyRef.current = false
    const el = videoRef.current
    if (!el || !videoUrl) return
    const { volume, muted } = resolveMvVolume(usePlayerStore.getState().volume)
    el.volume = volume
    el.muted = muted
    volumeReadyRef.current = true
  }, [mvId, videoUrl])

  useEffect(() => {
    if (!videoUrl) return
    useMvStore.getState().setMvSession({
      mvId,
      videoUrl,
      title: detail?.name ?? 'MV 播放',
      artistName,
      isPlaying: true,
    })
  }, [mvId, videoUrl, detail?.name, artistName])

  const mvDownloadTask = downloads[-Math.abs(mvId)]
  const isDownloadingMv = mvDownloadTask?.status === 'downloading'

  const handleChangeBr = async (br: number) => {
    if (loading || br === switching) return
    const request = nextRequest()
    if (br === source?.br) {
      setSwitching(null)
      return
    }
    setSwitching(br)
    const next = await getMvSource(mvId, br).catch(() => null)
    if (request !== sourceRequest.current) return
    setSwitching(null)
    if (!next) {
      showToastMessage(`无法加载 ${br}P，请稍后重试`)
      return
    }
    if (next.br !== br) showToastMessage(`当前可用清晰度为 ${next.br}P`)
    setSource(next)
  }

  return (
    <div
      className={`w-full mx-auto ${
        similarMvs.length > 0
          ? 'max-w-[1480px] grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start'
          : 'max-w-5xl'
      }`}
    >
      <div className="min-w-0 space-y-5">
      <div className="aspect-video w-full max-h-[calc(100vh-220px)] rounded-2xl overflow-hidden bg-black ring-1 ring-[var(--am-border)] flex items-center justify-center">
        {loading ? (
          <span className="text-sm text-white/60">正在加载高清 MV...</span>
        ) : videoUrl ? (
          <video
            ref={videoRef}
            key={videoUrl}
            src={videoUrl}
            controls
            controlsList="nodownload"
            autoPlay
            playsInline
            preload="auto"
            onLoadedMetadata={(e) => {
              const el = e.currentTarget
              const { volume, muted } = resolveMvVolume(usePlayerStore.getState().volume)
              el.volume = volume
              el.muted = muted
              volumeReadyRef.current = true
              const key = `${mvId}-${videoUrl}`
              if (initialSeekAppliedRef.current !== key) {
                initialSeekAppliedRef.current = key
                const mvState = useMvStore.getState()
                if (
                  mvState.activeMvId === mvId &&
                  mvState.currentTime > 0.5 &&
                  Number.isFinite(el.duration) &&
                  mvState.currentTime < el.duration
                ) {
                  el.currentTime = mvState.currentTime
                }
              }
            }}
            onVolumeChange={(e) => {
              if (!volumeReadyRef.current) return
              useMvStore.getState().setMvVolume(e.currentTarget.volume, e.currentTarget.muted)
            }}
            onTimeUpdate={(e) => useMvStore.getState().updateMvTime(e.currentTarget.currentTime)}
            onPlay={() => useMvStore.getState().setMvPlaying(true)}
            onPause={() => useMvStore.getState().setMvPlaying(false)}
            onEnded={() => useMvStore.getState().setMvPlaying(false)}
            className="w-full h-full object-contain"
          />
        ) : (
          <span className="text-sm text-white/60">暂时无法获取该 MV 的播放地址</span>
        )}
      </div>

      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--am-text-primary)]">
            {detail?.name ?? 'MV 播放'}
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--am-text-muted)]">
            {artistName && (
              <button
                type="button"
                onClick={() => {
                  if (artistId) onOpenArtist(artistId)
                }}
                disabled={!artistId}
                className="text-[13px] text-[var(--am-accent)] font-medium hover:opacity-80 cursor-pointer disabled:cursor-default disabled:hover:opacity-100"
              >
                {artistName}
              </button>
            )}
            {detail?.publishTime && <span>发布时间：{detail.publishTime}</span>}
            {detail?.playCount !== undefined && (
              <span>播放：{detail.playCount.toLocaleString()} 次</span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <SegmentedTabs<number>
            size="sm"
            ariaLabel="清晰度切换"
            items={brList.map((br) => ({ value: br, label: `${br}P${br === switching ? '…' : ''}` }))}
            value={activeBr}
            onChange={(br) => void handleChangeBr(br)}
          />
          {window.electronAPI?.downloadFile && (
            <button
              type="button"
              disabled={loading || !source || switching !== null || isDownloadingMv}
              onClick={() =>
                source && void onDownloadMv({
                  mvId,
                  title: detail?.name ?? 'MV',
                  artist: artistName,
                  ...source,
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer disabled:opacity-60 disabled:cursor-default"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isDownloadingMv ? `下载中 ${mvDownloadTask?.percent ?? 0}%` : '下载'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              onShare({
                type: 'mv',
                id: mvId,
                title: detail?.name ?? 'MV',
                subtitle: artistName || undefined,
                cover: detail?.cover ?? detail?.imgurl16v9 ?? detail?.imgurl,
                url: `https://music.163.com/#/mv?id=${mvId}`,
              })
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" /> 分享
          </button>
          <button
            type="button"
            onClick={() =>
              onOpenComments({
                type: 'mv',
                id: mvId,
                title: detail?.name ?? 'MV',
                subtitle: artistName || undefined,
              })
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5" /> 评论
          </button>
        </div>
      </div>

      {detail?.desc && (
        <div className="rounded-2xl bg-[var(--am-bg-card)] border border-[var(--am-border)] p-5">
          <h2 className="text-sm font-semibold text-[var(--am-text-primary)] mb-2">简介</h2>
          <p className="text-[13px] leading-relaxed text-[var(--am-text-secondary)] whitespace-pre-line">
            {detail.desc}
          </p>
        </div>
      )}

      {similarMvs.length > 0 && (
        <section className="space-y-4 xl:hidden">
          <h2 className="text-lg font-bold tracking-tight text-[var(--am-text-primary)]">
            相关推荐
          </h2>
          <MvGrid items={similarMvs} onSelect={onOpenMv} />
        </section>
      )}
      </div>

      {similarMvs.length > 0 && (
        <aside className="hidden xl:block space-y-3 min-w-0">
          <h2 className="text-sm font-semibold text-[var(--am-text-primary)] px-0.5">
            相关推荐
          </h2>
          <div className="space-y-2.5">
            {similarMvs.map((mv) => {
              const cover = normalizeImgUrl(mv.cover ?? mv.imgurl16v9 ?? mv.imgurl, '320y180')
              const artist = mv.artistName ?? mv.artists?.map((a) => a.name).join(' / ') ?? ''
              return (
                <button
                  key={mv.id}
                  type="button"
                  onClick={() => onOpenMv(mv.id)}
                  className="group w-full flex items-start gap-3 p-1.5 rounded-xl hover:bg-[var(--am-bg-surface-hover)] text-left transition cursor-pointer am-press"
                >
                  <div className="relative w-[152px] shrink-0 aspect-video rounded-lg overflow-hidden bg-[var(--am-bg-surface)] ring-1 ring-[var(--am-border)]">
                    {cover && (
                      <SmoothImage
                        src={cover}
                        alt={mv.name}
                        thumbSize={240}
                        wrapperClassName="w-full h-full"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    )}
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition flex items-center justify-center">
                      <span className="w-7 h-7 rounded-full bg-[var(--am-accent)] text-[var(--am-accent-fg)] flex items-center justify-center opacity-0 group-hover:opacity-100 scale-90 group-hover:scale-100 transition shadow">
                        <Play className="w-3 h-3 fill-current ml-0.5" />
                      </span>
                    </div>
                    {mv.playCount !== undefined && (
                      <span className="absolute top-1.5 right-1.5 px-1 py-0.5 rounded bg-black/60 text-[10px] leading-none text-white tabular-nums">
                        {mv.playCount >= 10000 ? `${(mv.playCount / 10000).toFixed(1)}万` : mv.playCount}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 pt-0.5 space-y-1">
                    <div className="text-[13px] font-medium text-[var(--am-text-primary)] leading-snug line-clamp-2">
                      {mv.name}
                    </div>
                    {artist && (
                      <div className="text-xs text-[var(--am-text-muted)] truncate">
                        {artist}
                      </div>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        </aside>
      )}
    </div>
  )
}
