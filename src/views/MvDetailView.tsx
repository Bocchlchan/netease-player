import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Download, MessageSquare, Share2 } from 'lucide-react'
import {
  getMvDetail,
  getMvUrl,
  getSimilarMvs,
  type DownloadProgressPayload,
  type MvItem,
} from '../api/netease'
import type { CommentTarget } from '../components/CommentDrawer'
import { MvGrid } from '../components/MediaGrids'
import { SegmentedTabs } from '../components/SegmentedTabs'
import type { ShareTarget } from '../components/ShareModal'
import { resolveMvVolume, useMvStore } from '../store/mvStore'
import { usePlayerStore } from '../store/playerStore'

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
  const [videoUrl, setVideoUrl] = useState('')
  const [selectedBr, setSelectedBr] = useState<number>(1080)
  const [similarMvs, setSimilarMvs] = useState<MvItem[]>([])
  const [loading, setLoading] = useState(true)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const initialSeekAppliedRef = useRef('')
  const volumeReadyRef = useRef(false)

  useEffect(() => {
    if (usePlayerStore.getState().isPlaying) {
      usePlayerStore.getState().setIsPlaying(false)
    }
    let cancelled = false
    const startId = window.requestAnimationFrame(() => {
      if (cancelled) return
      setLoading(true)
      setDetail(null)
      setVideoUrl('')
      setSimilarMvs([])
    })
    void Promise.all([
      getMvDetail(mvId).catch(() => null),
      getMvUrl(mvId, 1080).catch(() => ''),
      getSimilarMvs(mvId).catch(() => [] as MvItem[]),
    ]).then(async ([info, url1080, simi]) => {
      if (cancelled) return
      window.cancelAnimationFrame(startId)
      setDetail(info)
      setSimilarMvs(simi)
      const sortedBrs = (info?.brs ?? [])
        .map((b) => b.br)
        .filter((v, i, a) => a.indexOf(v) === i)
        .sort((a, b) => b - a)
      const bestBr = sortedBrs[0] ?? 1080
      if (url1080) {
        const initialBr = sortedBrs.includes(1080) ? 1080 : bestBr
        setSelectedBr(initialBr)
        setVideoUrl(url1080)
      } else {
        const fallbackUrl = await getMvUrl(mvId, bestBr).catch(() => '')
        if (!cancelled) {
          setSelectedBr(bestBr)
          setVideoUrl(fallbackUrl)
        }
      }
      if (!cancelled) setLoading(false)
    })

    return () => {
      cancelled = true
      window.cancelAnimationFrame(startId)
    }
  }, [mvId])

  const brList = (
    detail?.brs && detail.brs.length > 0 ? detail.brs : [{ br: 1080 }, { br: 720 }, { br: 480 }]
  )
    .map((b) => b.br)
    .filter((v, i, a) => a.indexOf(v) === i)
    .sort((a, b) => b - a)

  const activeBr = brList.includes(selectedBr) ? selectedBr : (brList[0] ?? 1080)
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
    setSelectedBr(br)
    const nextUrl = await getMvUrl(mvId, br).catch(() => '')
    if (nextUrl) setVideoUrl(nextUrl)
  }

  return (
    <div className="w-full max-w-5xl space-y-6">
      <div className="aspect-video w-full rounded-2xl overflow-hidden bg-black ring-1 ring-[var(--am-border)] flex items-center justify-center">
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
            items={brList.map((br) => ({ value: br, label: `${br}P` }))}
            value={activeBr}
            onChange={(br) => void handleChangeBr(br)}
          />
          <button
            type="button"
            disabled={loading || isDownloadingMv}
            onClick={() =>
              void onDownloadMv({
                mvId,
                title: detail?.name ?? 'MV',
                artist: artistName,
                br: activeBr,
                url: videoUrl || undefined,
              })
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[13px] font-semibold text-[var(--am-text-secondary)] am-press cursor-pointer disabled:opacity-60 disabled:cursor-default"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isDownloadingMv ? `下载中 ${mvDownloadTask?.percent ?? 0}%` : '下载'}</span>
          </button>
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
        <section className="space-y-4">
          <h2 className="text-lg font-bold tracking-tight text-[var(--am-text-primary)]">
            相关推荐
          </h2>
          <MvGrid items={similarMvs} onSelect={onOpenMv} />
        </section>
      )}
    </div>
  )
}
