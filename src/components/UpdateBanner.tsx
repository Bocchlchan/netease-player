import { Download, RefreshCw, Sparkles, X } from '../icons'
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
      className="pointer-events-auto w-[332px] max-w-[calc(100vw-2rem)] am-shell overflow-hidden bg-[var(--am-bg-popover)] text-[var(--am-text-primary)] backdrop-blur-xl am-popover-enter"
    >
      <div className="px-4 py-3.5 flex items-start gap-3">
        <span className="text-[var(--am-accent)] shrink-0 mt-0.5">
          {status === 'downloading' || status === 'installing' ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : status === 'ready' || status === 'countdown' ? (
            <Download className="w-4 h-4" />
          ) : (
            <Sparkles className="w-4 h-4" />
          )}
        </span>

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
              {status === 'installing' && '正在静默更新并重启...'}
              {status === 'error' && '自动更新遇到问题'}
            </span>
            {status !== 'installing' && (
              <button
                type="button"
                aria-label="关闭更新提示"
                onClick={dismissBanner}
                className="p-0.5 text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] cursor-pointer shrink-0"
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
              `${countdownSec} 秒后自动退出并覆盖安装，完成后自动重启`}
            {status === 'ready' &&
              '点击即可静默覆盖安装并自动重启，无需卸载或手动点击'}
            {status === 'available' &&
              '支持后台下载、自动校验并静默覆盖更新'}
            {status === 'installing' &&
              '无需任何点击，几秒后将自动打开新版本'}
            {status === 'error' && (error || '下载或安装失败，请稍后重试')}
          </p>

          {status === 'downloading' && (
            <div className="mt-2.5 h-[3px] w-full rounded-full bg-[var(--am-bg-surface)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--am-accent)] transition-[width] duration-150"
                style={{ width: `${Math.max(4, isVerifying ? 100 : percent)}%` }}
              />
            </div>
          )}
        </div>
      </div>

      {(status === 'countdown' ||
        status === 'ready' ||
        status === 'available' ||
        status === 'error') && (
        <div className="border-t border-[var(--am-border-subtle)] grid grid-cols-2 divide-x divide-[var(--am-border-subtle)]">
          {status === 'available' && info?.downloadUrl && (
            <button
              type="button"
              onClick={() => void startDownload({ autoInstall: true })}
              className="h-9 text-[12px] font-semibold text-[var(--am-accent)] hover:bg-[var(--am-bg-surface-hover)] cursor-pointer transition-colors"
            >
              下载并更新
            </button>
          )}
          {(status === 'countdown' || status === 'ready') && (
            <button
              type="button"
              onClick={() => void installNow({ silent: !info?.isDev })}
              className="h-9 text-[12px] font-semibold text-[var(--am-accent)] hover:bg-[var(--am-bg-surface-hover)] cursor-pointer transition-colors"
            >
              立即更新重启
            </button>
          )}
          {status === 'error' && info?.downloadUrl && (
            <button
              type="button"
              onClick={() => void startDownload({ autoInstall: true })}
              className="h-9 text-[12px] font-semibold text-[var(--am-accent)] hover:bg-[var(--am-bg-surface-hover)] cursor-pointer transition-colors"
            >
              重试
            </button>
          )}
          <button
            type="button"
            onClick={deferUpdate}
            className="h-9 text-[12px] font-medium text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface-hover)] cursor-pointer transition-colors"
          >
            {status === 'countdown' ? '稍后更新' : '稍后'}
          </button>
        </div>
      )}
    </div>
  )
}
