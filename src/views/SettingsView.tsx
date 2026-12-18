import { useEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Info,
  Monitor,
  Moon,
  Palette,
  PlayCircle,
  RotateCw,
  SlidersHorizontal,
  Sun,
  Trash2,
} from 'lucide-react'
import appIcon from '../assets/app-icon.png'
import authorAvatar from '../assets/author-avatar.png'
import {
  QUALITY_OPTIONS,
  type AudioQualityLevel,
  type DesktopConfig,
  type GpuDecodeStatus,
  type VideoDecodeMode,
} from '../api/netease'
import { SegmentedTabs } from '../components/SegmentedTabs'
import { FontSettings } from '../components/FontSettings'
import { EqualizerSettings } from '../components/EqualizerSettings'
import { usePlayerStore, type ThemeMode } from '../store/playerStore'
import { showToastMessage } from '../store/toastStore'

type SettingsSection = 'appearance' | 'playback' | 'downloads' | 'system' | 'about'

const AUTHOR_NAME = 'Bocchichan'
const GITHUB_HANDLE = '@Bocchlchan'
const GITHUB_REPO_URL = 'https://github.com/Bocchlchan/netease-player'

function SettingGroup({
  label,
  children,
}: {
  label?: string
  children: React.ReactNode
}) {
  return (
    <div className="space-y-2">
      {label && (
        <h3 className="px-1 text-[11px] font-semibold tracking-wide text-[var(--am-text-muted)]">
          {label}
        </h3>
      )}
      <div className="rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] divide-y divide-[var(--am-border-subtle)]">
        {children}
      </div>
    </div>
  )
}

function SettingRow({
  title,
  description,
  control,
}: {
  title: string
  description?: string
  control: React.ReactNode
}) {
  return (
    <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-[var(--am-text-primary)] leading-snug">
          {title}
        </div>
        {description && (
          <div className="text-[12px] text-[var(--am-text-muted)] mt-0.5 leading-snug">
            {description}
          </div>
        )}
      </div>
      <div className="shrink-0 flex items-center gap-2">{control}</div>
    </div>
  )
}

function Switch({
  checked,
  label,
  onToggle,
}: {
  checked: boolean
  label: string
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      className={`w-9 h-5 rounded-full p-[2px] transition-colors duration-200 cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--am-accent-rgb),0.55)] ${
        checked ? 'bg-[var(--am-accent)]' : 'bg-[var(--am-switch-off)]'
      }`}
    >
      <span
        className={`block w-4 h-4 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.22)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          checked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  )
}

function QualitySelect({
  value,
  onChange,
}: {
  value: AudioQualityLevel
  onChange: (q: AudioQualityLevel, label: string) => void
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const activeOption = QUALITY_OPTIONS.find((q) => q.value === value) ?? QUALITY_OPTIONS[2]

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="h-8 min-w-[164px] px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-primary)] inline-flex items-center justify-between gap-2 cursor-pointer transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--am-accent-rgb),0.55)]"
      >
        <span className="truncate">{activeOption.label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--am-text-muted)] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1.5 z-40 w-52 p-1 rounded-xl bg-[var(--am-bg-popover)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] am-popover-enter">
          {QUALITY_OPTIONS.map((opt) => {
            const selected = opt.value === value
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value, opt.label)
                  setOpen(false)
                }}
                className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-xs text-left cursor-pointer transition ${
                  selected
                    ? 'bg-[var(--am-seg-track)] text-[var(--am-text-primary)] font-semibold'
                    : 'text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)]'
                }`}
              >
                <span className="truncate flex items-center gap-1.5">
                  <span>{opt.label}</span>
                  {opt.badge && (
                    <span className="px-1 py-[1px] rounded text-[9px] font-semibold bg-[var(--am-bg-surface)] border border-[var(--am-border-subtle)] text-[var(--am-text-muted)]">
                      {opt.badge}
                    </span>
                  )}
                </span>
                {selected && <Check className="w-3.5 h-3.5 text-[var(--am-accent)] shrink-0" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

interface SettingsViewProps {
  downloadDir: string
  desktopLyricOpen: boolean
  onChooseDownloadDir: () => void
  onToggleDesktopLyric: () => void
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB'
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function SettingsView({
  downloadDir,
  desktopLyricOpen,
  onChooseDownloadDir,
  onToggleDesktopLyric,
}: SettingsViewProps) {
  const quality = usePlayerStore((s) => s.quality)
  const downloadQuality = usePlayerStore((s) => s.downloadQuality)
  const themeMode = usePlayerStore((s) => s.themeMode)
  const resolvedTheme = usePlayerStore((s) => s.resolvedTheme)
  const adaptiveThemeEnabled = usePlayerStore((s) => s.adaptiveThemeEnabled)
  const autoPlayLast = usePlayerStore((s) => s.autoPlayLast)
  const showTranslation = usePlayerStore((s) => s.showTranslation)
  const showSpectrum = usePlayerStore((s) => s.showSpectrum)
  const showLyricAudioBadge = usePlayerStore((s) => s.showLyricAudioBadge)
  const showLyricMemoryBadge = usePlayerStore((s) => s.showLyricMemoryBadge)
  const automixEnabled = usePlayerStore((s) => s.automixEnabled)
  const mvMiniWindowEnabled = usePlayerStore((s) => s.mvMiniWindowEnabled)
  const autoScrapeLyricEnabled = usePlayerStore((s) => s.autoScrapeLyricEnabled)
  const lyricScrapeNotifyEnabled = usePlayerStore((s) => s.lyricScrapeNotifyEnabled)
  const autoTranslateLyricEnabled = usePlayerStore((s) => s.autoTranslateLyricEnabled)
  const {
    setQuality,
    setDownloadQuality,
    setThemeMode,
    setAdaptiveThemeEnabled,
    setAutoPlayLast,
    setShowTranslation,
    setShowSpectrum,
    setShowLyricAudioBadge,
    setShowLyricMemoryBadge,
    setAutomixEnabled,
    setMvMiniWindowEnabled,
    setAutoScrapeLyricEnabled,
    setLyricScrapeNotifyEnabled,
    setAutoTranslateLyricEnabled,
  } = usePlayerStore.getState()

  const onSelectDownloadQuality = (quality: AudioQualityLevel, label: string) => {
    setDownloadQuality(quality)
    showToastMessage(`默认下载音质已设为：${label}`)
  }
  const onSelectThemeMode = (mode: ThemeMode) => {
    setThemeMode(mode)
    const labels = { system: '跟随系统', light: '浅色模式', dark: '深色模式' } as const
    showToastMessage(`外观模式已切换为：${labels[mode]}`)
  }
  const onToggleAutoPlayLast = () => {
    const next = !autoPlayLast
    setAutoPlayLast(next)
    showToastMessage(next ? '已开启启动自动续播上次歌曲' : '已关闭启动自动续播')
  }
  const onToggleAutomix = () => {
    const next = !automixEnabled
    setAutomixEnabled(next)
    showToastMessage(next ? '已开启 AutoMix 智能过渡' : '已关闭 AutoMix')
  }
  const onToggleMvMiniWindow = () => {
    const next = !mvMiniWindowEnabled
    setMvMiniWindowEnabled(next)
    showToastMessage(next ? '已开启切换界面时小窗播放 MV' : '已关闭切换界面时小窗播放 MV')
  }
  const onToggleAutoScrapeLyric = () => {
    const next = !autoScrapeLyricEnabled
    setAutoScrapeLyricEnabled(next)
    showToastMessage(next ? '已开启自动刮削歌词' : '已关闭自动刮削歌词')
  }
  const onToggleLyricScrapeNotify = () => {
    const next = !lyricScrapeNotifyEnabled
    setLyricScrapeNotifyEnabled(next)
    showToastMessage(next ? '已开启找到歌词通知' : '已关闭找到歌词通知')
  }
  const onToggleAutoTranslateLyric = () => {
    const next = !autoTranslateLyricEnabled
    setAutoTranslateLyricEnabled(next)
    showToastMessage(next ? '已开启必应自动翻译歌词' : '已关闭自动翻译歌词')
  }

  const hasDesktopBridge = Boolean(window.electronAPI?.getDesktopConfig)
  const [section, setSection] = useState<SettingsSection>('appearance')
  const [desktopConfig, setDesktopConfig] = useState<DesktopConfig | null>(null)
  const [gpuStatus, setGpuStatus] = useState<GpuDecodeStatus | null>(null)
  const [proxyDraft, setProxyDraft] = useState('')
  const [cacheSize, setCacheSize] = useState<number>(0)
  const [clearingCache, setClearingCache] = useState(false)

  useEffect(() => {
    if (!window.electronAPI?.getDesktopConfig) return
    void window.electronAPI.getDesktopConfig().then((cfg) => {
      setDesktopConfig(cfg)
      setProxyDraft(cfg.proxyRules || '')
    })
    if (window.electronAPI?.getGpuStatus) {
      void window.electronAPI.getGpuStatus().then(setGpuStatus)
    }
    if (window.electronAPI?.getCacheSize) {
      void window.electronAPI.getCacheSize().then((s) => setCacheSize(s))
    }
  }, [])

  const applyDesktopPatch = async (patch: Partial<DesktopConfig>, successText?: string) => {
    if (!window.electronAPI?.updateDesktopConfig) return
    const res = await window.electronAPI.updateDesktopConfig(patch)
    setDesktopConfig(res.config)
    setProxyDraft(res.config.proxyRules || '')
    if (successText) {
      showToastMessage(successText)
    }
  }

  const handleClearCache = async () => {
    if (!window.electronAPI?.clearCache || clearingCache) return
    setClearingCache(true)
    try {
      const res = await window.electronAPI.clearCache()
      setCacheSize(res.size)
      showToastMessage(res.ok ? '已清理应用缓存' : '清理缓存失败')
    } finally {
      setClearingCache(false)
    }
  }

  const handleOpenGithub = () => {
    if (window.electronAPI?.openExternal) {
      void window.electronAPI.openExternal(GITHUB_REPO_URL)
      return
    }
    window.open(GITHUB_REPO_URL, '_blank', 'noopener,noreferrer')
  }

  const handleCopyGithub = async () => {
    try {
      await navigator.clipboard.writeText(GITHUB_REPO_URL)
      showToastMessage('已复制 GitHub 仓库链接')
    } catch {
      showToastMessage('复制失败，请手动复制')
    }
  }

  const navItems: Array<{
    id: SettingsSection
    label: string
    icon: React.ReactNode
  }> = [
    { id: 'appearance', label: '外观与歌词', icon: <Palette className="w-4 h-4" /> },
    { id: 'playback', label: '播放与视频', icon: <PlayCircle className="w-4 h-4" /> },
    { id: 'downloads', label: '下载与存储', icon: <Download className="w-4 h-4" /> },
    ...(hasDesktopBridge
      ? [{ id: 'system' as const, label: '系统与网络', icon: <SlidersHorizontal className="w-4 h-4" /> }]
      : []),
    { id: 'about', label: '关于', icon: <Info className="w-4 h-4" /> },
  ]

  const currentNav = navItems.find((n) => n.id === section) ?? navItems[0]

  return (
    <div className="w-full max-w-[900px] mx-auto">
      <div className="mb-7">
        <h1 className="text-[26px] font-bold tracking-[-0.02em] text-[var(--am-text-primary)]">
          设置
        </h1>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[184px_minmax(0,1fr)] gap-7 items-start">
        <nav
          aria-label="设置分类"
          className="flex md:flex-col gap-1 overflow-x-auto no-scrollbar md:sticky md:top-2"
        >
          {navItems.map((item) => {
            const active = item.id === section
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`h-9 px-3 rounded-lg inline-flex items-center gap-2.5 text-[13px] whitespace-nowrap cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--am-accent-rgb),0.55)] ${
                  active
                    ? 'bg-[var(--am-seg-track)] text-[var(--am-text-primary)] font-semibold'
                    : 'text-[var(--am-text-muted)] font-medium hover:text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface)]'
                }`}
              >
                <span className={active ? 'text-[var(--am-accent)]' : 'opacity-75'}>
                  {item.icon}
                </span>
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="min-w-0 space-y-6">
          <div className="pb-2 border-b border-[var(--am-border-subtle)]">
            <h2 className="text-[16px] font-semibold tracking-tight text-[var(--am-text-primary)]">
              {currentNav.label}
            </h2>
          </div>

          {section === 'appearance' && (
            <div className="space-y-6">
              <SettingGroup label="主题">
                <SettingRow
                  title="外观模式"
                  description={
                    themeMode === 'system'
                      ? `跟随系统（当前为${resolvedTheme === 'light' ? '浅色' : '深色'}）`
                      : '固定使用浅色或深色界面'
                  }
                  control={
                    <SegmentedTabs<ThemeMode>
                      items={[
                        {
                          value: 'system',
                          label: (
                            <span className="inline-flex items-center gap-1">
                              <Monitor className="w-3.5 h-3.5" />
                              <span>自动</span>
                            </span>
                          ),
                        },
                        {
                          value: 'light',
                          label: (
                            <span className="inline-flex items-center gap-1">
                              <Sun className="w-3.5 h-3.5" />
                              <span>浅色</span>
                            </span>
                          ),
                        },
                        {
                          value: 'dark',
                          label: (
                            <span className="inline-flex items-center gap-1">
                              <Moon className="w-3.5 h-3.5" />
                              <span>深色</span>
                            </span>
                          ),
                        },
                      ]}
                      value={themeMode}
                      onChange={onSelectThemeMode}
                      ariaLabel="外观模式"
                    />
                  }
                />
                <SettingRow
                  title="封面自适应主题色"
                  description="根据当前播放歌曲的封面自动提取强调色"
                  control={
                    <Switch
                      checked={adaptiveThemeEnabled}
                      label="封面自适应主题色"
                      onToggle={() => setAdaptiveThemeEnabled(!adaptiveThemeEnabled)}
                    />
                  }
                />
              </SettingGroup>

              <SettingGroup label="字体">
                <FontSettings />
              </SettingGroup>

              <SettingGroup label="歌词">
                <SettingRow
                  title="显示歌词翻译"
                  description="在外语歌词下方同步展示中文翻译"
                  control={
                    <Switch
                      checked={showTranslation}
                      label="显示歌词翻译"
                      onToggle={() => setShowTranslation(!showTranslation)}
                    />
                  }
                />
                <SettingRow
                  title="歌词页音频频谱"
                  description="在专辑封面下方展示实时音频频谱"
                  control={
                    <Switch
                      checked={showSpectrum}
                      label="歌词页音频频谱"
                      onToggle={() => setShowSpectrum(!showSpectrum)}
                    />
                  }
                />
                <SettingRow
                  title="歌词页音质规格徽标"
                  description="在专辑封面下方展示音质格式、码率与采样率"
                  control={
                    <Switch
                      checked={showLyricAudioBadge}
                      label="歌词页音质规格徽标"
                      onToggle={() => setShowLyricAudioBadge(!showLyricAudioBadge)}
                    />
                  }
                />
                <SettingRow
                  title="歌词页回忆坐标徽标"
                  description="在专辑封面下方展示初次听歌时间与累计次数"
                  control={
                    <Switch
                      checked={showLyricMemoryBadge}
                      label="歌词页回忆坐标徽标"
                      onToggle={() => setShowLyricMemoryBadge(!showLyricMemoryBadge)}
                    />
                  }
                />
                {hasDesktopBridge && (
                  <SettingRow
                    title="桌面悬浮歌词"
                    description="置顶透明歌词条，支持锁定穿透与调字号"
                    control={
                      <Switch
                        checked={desktopLyricOpen}
                        label="桌面悬浮歌词"
                        onToggle={onToggleDesktopLyric}
                      />
                    }
                  />
                )}
                <SettingRow
                  title="自动刮削歌词"
                  description="没有歌词时自动从本地文件与在线曲库匹配歌词"
                  control={
                    <Switch
                      checked={autoScrapeLyricEnabled}
                      label="自动刮削歌词"
                      onToggle={onToggleAutoScrapeLyric}
                    />
                  }
                />
                <SettingRow
                  title="找到歌词发送通知"
                  description="刮削成功匹配到歌词后发送通知提醒"
                  control={
                    <Switch
                      checked={lyricScrapeNotifyEnabled}
                      label="找到歌词发送通知"
                      onToggle={onToggleLyricScrapeNotify}
                    />
                  }
                />
                <SettingRow
                  title="自动翻译歌词"
                  description="外语歌词缺少译文时，自动使用必应翻译"
                  control={
                    <Switch
                      checked={autoTranslateLyricEnabled}
                      label="自动翻译歌词"
                      onToggle={onToggleAutoTranslateLyric}
                    />
                  }
                />
              </SettingGroup>
            </div>
          )}

          {section === 'playback' && (
            <div className="space-y-6">
              <SettingGroup label="音频">
                <SettingRow
                  title="默认播放音质"
                  description="与顶部播放栏音质设置保持同步"
                  control={<QualitySelect value={quality} onChange={setQuality} />}
                />
                <SettingRow
                  title="启动时续播上次歌曲"
                  description="打开客户端后自动接续上次播放进度"
                  control={
                    <Switch
                      checked={autoPlayLast}
                      label="启动时续播上次歌曲"
                      onToggle={onToggleAutoPlayLast}
                    />
                  }
                />
                <SettingRow
                  title="AutoMix 智能过渡"
                  description="曲末预载下一首并平滑交叉淡入淡出"
                  control={
                    <Switch
                      checked={automixEnabled}
                      label="AutoMix 智能过渡"
                      onToggle={onToggleAutomix}
                    />
                  }
                />
              </SettingGroup>

              <EqualizerSettings />

              {hasDesktopBridge && desktopConfig && (
                <SettingGroup label="视频解码">
                  <SettingRow
                    title="MV 解码方式"
                    description={
                      gpuStatus
                        ? `当前运行：${gpuStatus.activeMode === 'hardware' ? 'GPU 硬件解码' : 'CPU 软件解码'}（${gpuStatus.videoDecode}）`
                        : '选择 GPU 硬件解码或 CPU 软件解码，修改后重启生效'
                    }
                    control={
                      <div className="flex items-center gap-2 flex-wrap">
                        <SegmentedTabs<VideoDecodeMode>
                          items={[
                            { value: 'hardware', label: '硬件解码' },
                            { value: 'software', label: '软件解码' },
                          ]}
                          value={desktopConfig.videoDecodeMode}
                          onChange={(mode) =>
                            void applyDesktopPatch(
                              { videoDecodeMode: mode },
                              `已设为${mode === 'hardware' ? '硬件解码' : '软件解码'}，重启后生效`,
                            )
                          }
                          ariaLabel="MV 解码方式"
                        />
                        {gpuStatus && gpuStatus.activeMode !== desktopConfig.videoDecodeMode && (
                          <button
                            type="button"
                            onClick={() => void window.electronAPI?.relaunchApp?.()}
                            className="h-7 px-2.5 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] inline-flex items-center gap-1 am-press cursor-pointer"
                          >
                            <RotateCw className="w-3 h-3" />
                            <span>重启生效</span>
                          </button>
                        )}
                      </div>
                    }
                  />
                </SettingGroup>
              )}

              <SettingGroup label="MV 播放">
                <SettingRow
                  title="切换界面时小窗播放 MV"
                  description="播放 MV 时切换到其他页面，在右下角保留悬浮小窗继续播放"
                  control={
                    <Switch
                      checked={mvMiniWindowEnabled}
                      onToggle={onToggleMvMiniWindow}
                      label="切换界面时小窗播放 MV"
                    />
                  }
                />
              </SettingGroup>
            </div>
          )}

          {section === 'downloads' && (
            <div className="space-y-6">
              <SettingGroup label="下载">
                <SettingRow
                  title="默认下载音质"
                  description="单曲与批量下载时使用的目标音质"
                  control={
                    <QualitySelect value={downloadQuality} onChange={onSelectDownloadQuality} />
                  }
                />
                <SettingRow
                  title="默认下载目录"
                  description={downloadDir || '未设置'}
                  control={
                    <div className="flex items-center gap-2">
                      {window.electronAPI?.chooseDownloadDir && (
                        <button
                          type="button"
                          onClick={onChooseDownloadDir}
                          className="h-8 px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-primary)] am-press cursor-pointer"
                        >
                          更改目录
                        </button>
                      )}
                      {window.electronAPI?.openDownloadDir && (
                        <button
                          type="button"
                          onClick={() => void window.electronAPI?.openDownloadDir()}
                          className="h-8 px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-secondary)] inline-flex items-center gap-1.5 am-press cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          <span>打开</span>
                        </button>
                      )}
                    </div>
                  }
                />
              </SettingGroup>

              {hasDesktopBridge && (
                <SettingGroup label="缓存">
                  <SettingRow
                    title="网络与图片缓存"
                    description={`当前占用 ${formatBytes(cacheSize)}`}
                    control={
                      <button
                        type="button"
                        onClick={() => void handleClearCache()}
                        disabled={clearingCache}
                        className="h-8 px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-secondary)] inline-flex items-center gap-1.5 am-press cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{clearingCache ? '清理中...' : '清理缓存'}</span>
                      </button>
                    }
                  />
                </SettingGroup>
              )}
            </div>
          )}

          {section === 'system' && desktopConfig && (
            <div className="space-y-6">
              <SettingGroup label="窗口与启动">
                <SettingRow
                  title="关闭主窗口时"
                  description="选择隐藏到系统托盘保持播放，或直接退出程序"
                  control={
                    <SegmentedTabs<'tray' | 'quit'>
                      items={[
                        { value: 'tray', label: '最小化到托盘' },
                        { value: 'quit', label: '直接退出' },
                      ]}
                      value={desktopConfig.closeToTray ? 'tray' : 'quit'}
                      onChange={(val) =>
                        void applyDesktopPatch(
                          { closeToTray: val === 'tray' },
                          val === 'tray' ? '已设为关闭时最小化到托盘' : '已设为关闭时直接退出',
                        )
                      }
                      ariaLabel="关闭主窗口行为"
                    />
                  }
                />
                <SettingRow
                  title="开机自动启动"
                  description="系统登录时自动运行 cTunes"
                  control={
                    <Switch
                      checked={desktopConfig.openAtLogin}
                      label="开机自动启动"
                      onToggle={() =>
                        void applyDesktopPatch(
                          { openAtLogin: !desktopConfig.openAtLogin },
                          !desktopConfig.openAtLogin ? '已开启开机自启' : '已关闭开机自启',
                        )
                      }
                    />
                  }
                />
              </SettingGroup>

              <SettingGroup label="网络">
                <SettingRow
                  title="代理服务器"
                  description="留空跟随系统，支持 http:// 或 socks5:// 地址"
                  control={
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={proxyDraft}
                        onChange={(e) => setProxyDraft(e.target.value)}
                        placeholder="留空跟随系统代理"
                        className="w-48 h-8 bg-[var(--am-bg-main)] border border-[var(--am-border)] rounded-lg px-2.5 text-xs text-[var(--am-text-primary)] placeholder:text-[var(--am-text-faint)] focus:outline-none focus:ring-1 focus:ring-[var(--am-accent)]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void applyDesktopPatch(
                            { proxyRules: proxyDraft },
                            proxyDraft.trim() ? '代理设置已生效' : '已切换为跟随系统代理',
                          )
                        }
                        className="h-8 px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-primary)] am-press cursor-pointer"
                      >
                        应用
                      </button>
                    </div>
                  }
                />
              </SettingGroup>
            </div>
          )}

          {section === 'about' && (
            <div className="space-y-6">
              <SettingGroup>
                <div className="p-5 flex items-center gap-4">
                  <img
                    src={appIcon}
                    alt="cTunes"
                    className="w-14 h-14 rounded-2xl shrink-0 select-none"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[18px] font-bold tracking-tight text-[var(--am-text-primary)]">
                        cTunes
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--am-bg-surface)] border border-[var(--am-border)] text-[11px] font-mono text-[var(--am-text-muted)]">
                        v1.0.0
                      </span>
                    </div>
                    <p className="text-[12.5px] text-[var(--am-text-muted)] mt-1">
                      iTunes 风格网易云音乐桌面播放器，由 {AUTHOR_NAME} 设计与编写
                    </p>
                  </div>
                </div>
              </SettingGroup>

              <SettingGroup label="开发者">
                <div className="p-4 flex items-center gap-4">
                  <img
                    src={authorAvatar}
                    alt={AUTHOR_NAME}
                    className="w-14 h-14 rounded-full object-cover ring-2 ring-[var(--am-border)] shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[15px] font-bold text-[var(--am-text-primary)]">
                        {AUTHOR_NAME}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[rgba(var(--am-accent-rgb),0.14)] text-[10.5px] font-semibold text-[var(--am-accent)]">
                        作者 / Developer
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--am-text-muted)] mt-1">
                      独立开发与维护此播放器客户端
                    </p>
                  </div>
                </div>
                <SettingRow
                  title="GitHub"
                  description={`${GITHUB_HANDLE} · github.com/Bocchlchan/netease-player`}
                  control={
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleOpenGithub}
                        className="h-8 px-3 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] inline-flex items-center gap-1.5 am-press cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>访问 GitHub</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyGithub()}
                        className="h-8 px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-secondary)] inline-flex items-center gap-1.5 am-press cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>复制链接</span>
                      </button>
                    </div>
                  }
                />
                <SettingRow
                  title="技术栈"
                  description="Electron · React 19 · TypeScript · Vite · Tailwind CSS"
                  control={
                    <span className="text-[11px] font-mono text-[var(--am-text-faint)]">
                      Desktop Client
                    </span>
                  }
                />
              </SettingGroup>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
