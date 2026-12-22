import { Download, RefreshCw, Sparkles, X } from 'lucide-react'
import { formatBytesMb, normalizeVersionString } from '../core/updateHelpers'
import { useUpdateStore } from '../store/updateStore'

export function UpdateBanner() {
  const status = useUpdateStore((s) => s.status)
  const info = useUpdateStore((s) => s.info)
  const progress = useUpdateStore((s) => s.progress)
  const countdownSec = useUpdateStore((s) => s.countdownSec)
  const error = useUpdateStore((s) => s.error)
  const bannerVisible = useUpdateStore((s) => s.bannerVisible)
  const startDownload = useUpdateStore((s) => s.startDownload)
  const installerPath = useUpdateStore((s) => s.installerPath)
  const installNow = useUpdateStore((s) => s.installNow)
  const deferUpdate = useUpdateStore((s) => s.deferUpdate)
  const dismissBanner = useUpdateStore((s) => s.dismissBanner)

  if (!bannerVisible || status === 'idle' || status === 'checking') {
    return null
  }

  const versionLabel = normalizeVersionString(info?.latestVersion)
  const percent = Math.max(0, Math.min(100, progress?.percent ?? 0))
  const isVerifying = progress?.status === 'verifying'

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 right-6 z-40 w-[332px] max-w-[calc(100vw-2rem)] rounded-2xl bg-[var(--am-bg-popover)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] p-3.5 text-[var(--am-text-primary)] backdrop-blur-xl am-popover-enter"
    >
      <div className="flex items-start gap-2.5">
        <div className="w-8 h-8 rounded-xl bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)] flex items-center justify-center shrink-0 mt-0.5">
          {status === 'downloading' || status === 'installing' ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : status === 'ready' || status === 'countdown' ? (
            <Download className="w-4 h-4" />
          ) : (
            <Sparkles className="w-4 h-4" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-semibold truncate">
              {status === 'downloading' &&
                (isVerifying
                  ? `正在校验 v${versionLabel || '新版本'}...`
                  : `正在下载新版本 v${versionLabel}`)}
              {status === 'countdown' && `新版本 v${versionLabel} 已就绪`}
              {status === 'ready' && `新版本 v${versionLabel} 已下载`}
              {status === 'available' && `发现新版本 v${versionLabel}`}
              {status === 'installing' && '正在安装更新并重启...'}
              {status === 'error' && '自动更新遇到问题'}
            </span>
            {status !== 'installing' && (
              <button
                type="button"
                aria-label="关闭更新提示"
                onClick={dismissBanner}
                className="p-0.5 rounded-md text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)] cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <p className="text-[11.5px] text-[var(--am-text-muted)] mt-1 leading-relaxed">
            {status === 'downloading' &&
              (progress && progress.total > 0
                ? `${formatBytesMb(progress.downloaded)} / ${formatBytesMb(progress.total)} · ${percent}%`
                : `已下载 ${formatBytesMb(progress?.downloaded ?? 0)}`)}
            {status === 'countdown' &&
              `${countdownSec} 秒后自动退出并覆盖安装，完成后重新打开 cTunes`}
            {status === 'ready' &&
              (info?.isDev ? '打开磁盘映像后手动安装' : '点击即可覆盖安装并重启')}
            {status === 'available' &&
              '支持后台下载、自动校验并覆盖更新'}
            {status === 'installing' &&
              '正在校验并替换应用，完成后重新打开 cTunes'}
            {status === 'error' && (error || '下载或安装失败，请稍后重试')}
          </p>

          {status === 'downloading' && (
            <div className="mt-2 h-1.5 w-full rounded-full bg-[var(--am-bg-surface)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--am-accent)] transition-[width] duration-150"
                style={{ width: `${Math.max(4, isVerifying ? 100 : percent)}%` }}
              />
            </div>
          )}

          {(status === 'countdown' ||
            status === 'ready' ||
            status === 'available' ||
            status === 'error') && (
            <div className="mt-2.5 flex items-center gap-2">
              {status === 'available' && info?.downloadUrl && (
                <button
                  type="button"
                  onClick={() => void startDownload({ autoInstall: true })}
                  className="h-7 px-3 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-[11.5px] font-semibold text-[var(--am-accent-fg)] am-press cursor-pointer"
                >
                  下载并更新
                </button>
              )}
              {(status === 'countdown' || status === 'ready') && (
                <button
                  type="button"
                  onClick={() => void installNow({ silent: !info?.isDev })}
                  className="h-7 px-3 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-[11.5px] font-semibold text-[var(--am-accent-fg)] am-press cursor-pointer"
                >
                  {info?.isDev ? '打开磁盘映像' : '立即更新重启'}
                </button>
              )}
              {status === 'error' && installerPath && (
                <button type="button" onClick={() => void installNow({ silent: false })} className="h-7 px-3 rounded-lg bg-[var(--am-accent)] text-[11.5px] font-semibold text-[var(--am-accent-fg)] cursor-pointer">打开磁盘映像</button>
              )}
              {status === 'error' && info?.downloadUrl && !installerPath && (
                <button
                  type="button"
                  onClick={() => void startDownload({ autoInstall: true })}
                  className="h-7 px-3 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-[11.5px] font-semibold text-[var(--am-accent-fg)] am-press cursor-pointer"
                >
                  重试
                </button>
              )}
              <button
                type="button"
                onClick={deferUpdate}
                className="h-7 px-2.5 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[11.5px] font-medium text-[var(--am-text-secondary)] am-press cursor-pointer"
              >
                {status === 'countdown' ? '稍后更新' : '稍后'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
