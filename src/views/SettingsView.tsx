import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlignLeft,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Info,
  Palette,
  PlayCircle,
  RefreshCw,
  RotateCw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import appIcon from '../assets/app-icon.png'
import authorAvatar from '../assets/author-avatar.png'
import pkg from '../../package.json'
import {
  QUALITY_OPTIONS,
  type AudioQualityLevel,
  type DesktopConfig,
  type DesktopLyricStrokeStyle,
  type GpuDecodeStatus,
  type HifiOutputDevice,
  type OutputEngineMode,
  type VideoDecodeMode,
} from '../api/netease'
import { SegmentedTabs } from '../components/SegmentedTabs'
import { FontSettings } from '../components/FontSettings'
import { EqualizerSettings } from '../components/EqualizerSettings'
import { GlobalHotkeySettings } from '../components/GlobalHotkeySettings'
import { useAppearanceStore } from '../store/appearanceStore'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { useAudioPrefsStore, useHifiOutput, useWasapiPlayback } from '../store/audioPrefsStore'
import { FX_ENGINE_LIST, FX_GROUPS, useLyricFxStore } from '../store/lyricFxStore'
import { THEME_PRESETS, getThemeLabel } from '../core/themes'
import { LYRIC_SOURCE_OPTIONS, type LyricScrapeSourceId } from '../core/lyricScraper'
import { formatBytesMb } from '../core/updateHelpers'
import { UI_SCALE_PRESETS } from '../core/dpr'
import { usePlayerStore, type StartupPlayMode, type ThemeMode } from '../store/playerStore'
import { showToastMessage } from '../store/toastStore'
import { useUpdateStore } from '../store/updateStore'

type SettingsSection = 'appearance' | 'lyrics' | 'playback' | 'downloads' | 'general' | 'about'

const AUTHOR_NAME = 'Bocchichan'
const GITHUB_HANDLE = '@Bocchlchan'
const GITHUB_REPO_URL = 'https://github.com/Bocchlchan/netease-player'
const APP_VERSION = pkg.version
const DESKTOP_LYRIC_COLORS = [
  { hex: '#ffffff', label: '纯白' },
  { hex: '#ffd166', label: '暖黄' },
  { hex: '#ff758f', label: '樱粉' },
  { hex: '#72efdd', label: '薄荷' },
  { hex: '#8ecae6', label: '冰蓝' },
  { hex: '#a7f3d0', label: '青柠' },
] as const

function formatVersion(raw: string): string {
  return `v${raw.trim().replace(/^[vV]+/, '')}`
}

function summarizeReleaseNotes(notes?: string): string {
  if (!notes) return ''
  const firstLine = notes
    .split(/\r?\n/)
    .map((line) => line.replace(/\*\*/g, '').replace(/^#+\s*/, '').trim())
    .find((line) => line && !/^full changelog\s*:/i.test(line))
  return firstLine ? firstLine.slice(0, 64) : ''
}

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
    <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-[1_1_13rem] [overflow-wrap:anywhere]">
        <div className="text-[13px] font-medium text-[var(--am-text-primary)] leading-snug">
          {title}
        </div>
        {description && (
          <div className="text-[12px] text-[var(--am-text-muted)] mt-0.5 leading-snug">
            {description}
          </div>
        )}
      </div>
      <div className="min-w-0 max-w-full flex flex-wrap items-center gap-2">{control}</div>
    </div>
  )
}

function Switch({
  checked,
  label,
  onToggle,
  disabled,
}: {
  checked: boolean
  label: string
  onToggle: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      disabled={disabled}
      className={`w-9 h-5 rounded-full p-[2px] transition-colors duration-200 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--am-accent-rgb),0.55)] ${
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

interface FloatingMenuPlacement {
  left: number
  top?: number
  bottom?: number
  width: number
  maxHeight: number
  openUp: boolean
}

function computeFloatingMenuPlacement(
  trigger: HTMLElement,
  width: number,
  desiredHeight: number,
): FloatingMenuPlacement {
  const rect = trigger.getBoundingClientRect()
  const margin = 12
  const gap = 6
  const spaceBelow = window.innerHeight - rect.bottom - margin - gap
  const spaceAbove = rect.top - margin - gap
  const openUp = spaceBelow < Math.min(240, desiredHeight) && spaceAbove > spaceBelow
  const available = Math.max(120, openUp ? spaceAbove : spaceBelow)
  const clampedWidth = Math.min(window.innerWidth - margin * 2, width)
  const left = Math.max(
    margin,
    Math.min(rect.right - clampedWidth, window.innerWidth - clampedWidth - margin),
  )
  return {
    left,
    top: openUp ? undefined : rect.bottom + gap,
    bottom: openUp ? window.innerHeight - rect.top + gap : undefined,
    width: clampedWidth,
    maxHeight: Math.min(desiredHeight, available),
    openUp,
  }
}

function QualitySelect({
  value,
  onChange,
}: {
  value: AudioQualityLevel
  onChange: (q: AudioQualityLevel, label: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [placement, setPlacement] = useState<FloatingMenuPlacement | null>(null)
  const menu = useAnimatedPresence(open, 160)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const activeOption = QUALITY_OPTIONS.find((q) => q.value === value) ?? QUALITY_OPTIONS[2]

  const toggleOpen = () => {
    if (!open && triggerRef.current) {
      setPlacement(
        computeFloatingMenuPlacement(
          triggerRef.current,
          208,
          QUALITY_OPTIONS.length * 32 + 12,
        ),
      )
    }
    setOpen((v) => !v)
  }

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      const target = e.target as Node
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    const onResize = () => setOpen(false)
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open])

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleOpen}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="h-8 min-w-[164px] px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-primary)] inline-flex items-center justify-between gap-2 cursor-pointer transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--am-accent-rgb),0.55)]"
      >
        <span className="truncate">{activeOption.label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--am-text-muted)] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {menu.rendered &&
        placement &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              left: placement.left,
              top: placement.top,
              bottom: placement.bottom,
              width: placement.width,
              maxHeight: placement.maxHeight,
            }}
            className={`fixed z-[90] overflow-y-auto p-1 rounded-xl bg-[var(--am-bg-popover)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] ${
              placement.openUp ? 'origin-bottom-right' : 'origin-top-right'
            } ${menu.closing ? 'am-popover-exit' : 'am-popover-enter'}`}
          >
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
          </div>,
          document.body,
        )}
    </div>
  )
}

function AudioOutputSelect({
  value,
  selectedLabel,
  devices,
  onChange,
}: {
  value: string
  selectedLabel: string
  devices: Array<{ deviceId: string; label: string }>
  onChange: (deviceId: string, label: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [placement, setPlacement] = useState<FloatingMenuPlacement | null>(null)
  const menu = useAnimatedPresence(open, 160)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const realOptions = devices
    .filter((d) => d.deviceId && d.deviceId !== 'default')
    .map((dev, idx) => ({ id: dev.deviceId, label: dev.label || `输出设备 ${idx + 1}` }))
  const options = [
    { id: '', label: '系统默认设备' },
    ...realOptions,
    ...(value && !realOptions.some((o) => o.id === value)
      ? [{ id: value, label: selectedLabel || '已选输出设备' }]
      : []),
  ]
  const activeOption = options.find((opt) => opt.id === value) ?? options[0]

  const toggleOpen = () => {
    if (!open && triggerRef.current) {
      setPlacement(
        computeFloatingMenuPlacement(
          triggerRef.current,
          256,
          Math.min(240, Math.max(88, options.length * 32 + 12)),
        ),
      )
    }
    setOpen((v) => !v)
  }

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      const target = e.target as Node
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    const onResize = () => setOpen(false)
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open])

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleOpen}
        aria-label="音频输出设备"
        aria-haspopup="listbox"
        aria-expanded={open}
        className="h-8 min-w-[164px] max-w-[230px] px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-primary)] inline-flex items-center justify-between gap-2 cursor-pointer transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--am-accent-rgb),0.55)]"
      >
        <span className="truncate">{activeOption.label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--am-text-muted)] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {menu.rendered &&
        placement &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              left: placement.left,
              top: placement.top,
              bottom: placement.bottom,
              width: placement.width,
              maxHeight: placement.maxHeight,
            }}
            className={`fixed z-[90] flex flex-col overflow-hidden rounded-xl bg-[var(--am-bg-popover)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] ${
              placement.openUp ? 'origin-bottom-right' : 'origin-top-right'
            } ${menu.closing ? 'am-popover-exit' : 'am-popover-enter'}`}
          >
            <div
              className={`min-h-0 flex-1 overflow-y-auto my-1.5 mr-1 pl-1 pr-0.5 ${
                options.length > 6 ? 'pt-3 pb-5 am-fade-y-tight' : ''
              }`}
            >
              {options.map((opt) => {
                const selected = opt.id === activeOption.id
                return (
                  <button
                    key={opt.id || 'default'}
                    type="button"
                    onClick={() => {
                      onChange(opt.id, opt.label)
                      setOpen(false)
                    }}
                    className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-xs text-left cursor-pointer transition ${
                      selected
                        ? 'bg-[var(--am-seg-track)] text-[var(--am-text-primary)] font-semibold'
                        : 'text-[var(--am-text-secondary)] hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)]'
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    {selected && <Check className="w-3.5 h-3.5 text-[var(--am-accent)] shrink-0" />}
                  </button>
                )
              })}
            </div>
          </div>,
          document.body,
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
  const startupPlayMode = usePlayerStore((s) => s.startupPlayMode)
  const showTranslation = usePlayerStore((s) => s.showTranslation)
  const showSpectrum = usePlayerStore((s) => s.showSpectrum)
  const showLyricAudioBadge = usePlayerStore((s) => s.showLyricAudioBadge)
  const showLyricMemoryBadge = usePlayerStore((s) => s.showLyricMemoryBadge)
  const lyricFxMode = useLyricFxStore((s) => s.mode)
  const setLyricFxMode = useLyricFxStore((s) => s.setMode)
  const automixEnabled = usePlayerStore((s) => s.automixEnabled)
  const mvMiniWindowEnabled = usePlayerStore((s) => s.mvMiniWindowEnabled)
  const autoScrapeLyricEnabled = usePlayerStore((s) => s.autoScrapeLyricEnabled)
  const preferWordSyncLyricEnabled = usePlayerStore((s) => s.preferWordSyncLyricEnabled)
  const lyricScrapeSources = usePlayerStore((s) => s.lyricScrapeSources)
  const lyricScrapeNotifyEnabled = usePlayerStore((s) => s.lyricScrapeNotifyEnabled)
  const autoTranslateLyricEnabled = usePlayerStore((s) => s.autoTranslateLyricEnabled)
  const autoUncensorLyricEnabled = usePlayerStore((s) => s.autoUncensorLyricEnabled)
  const traditionalLyrics = usePlayerStore((s) => s.traditionalLyrics)
  const autoCheckinEnabled = usePlayerStore((s) => s.autoCheckinEnabled)
  const {
    setQuality,
    setDownloadQuality,
    setThemeMode,
    setAdaptiveThemeEnabled,
    setStartupPlayMode,
    setShowTranslation,
    setShowSpectrum,
    setShowLyricAudioBadge,
    setShowLyricMemoryBadge,
    setAutomixEnabled,
    setMvMiniWindowEnabled,
    setAutoScrapeLyricEnabled,
    setPreferWordSyncLyricEnabled,
    setLyricScrapeSources,
    setLyricScrapeNotifyEnabled,
    setAutoTranslateLyricEnabled,
    setAutoUncensorLyricEnabled,
    setTraditionalLyrics,
    setAutoCheckinEnabled,
  } = usePlayerStore.getState()

  const onSelectDownloadQuality = (quality: AudioQualityLevel, label: string) => {
    setDownloadQuality(quality)
    showToastMessage(`默认下载音质已设为：${label}`)
  }
  const onSelectThemeMode = (mode: ThemeMode) => {
    setThemeMode(mode)
    showToastMessage(`外观模式已切换为：${getThemeLabel(mode)}`)
  }
  const onSelectStartupPlayMode = (mode: StartupPlayMode) => {
    setStartupPlayMode(mode)
    showToastMessage(
      mode === 'remember'
        ? '启动时将跟随上次退出前的播放/暂停状态'
        : mode === 'always'
          ? '已开启启动自动续播上次歌曲'
          : '已设为启动时仅恢复歌曲和进度',
    )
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
  const onTogglePreferWordSyncLyric = () => {
    const next = !preferWordSyncLyricEnabled
    setPreferWordSyncLyricEnabled(next)
    showToastMessage(next ? '已开启优先匹配逐字歌词' : '已关闭自动补全逐字歌词')
  }
  const onToggleLyricSource = (id: LyricScrapeSourceId, label: string) => {
    const next = { ...lyricScrapeSources, [id]: !lyricScrapeSources[id] }
    setLyricScrapeSources(next)
    showToastMessage(`${next[id] ? '已启用' : '已停用'}歌词源：${label}`)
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
  const onToggleAutoUncensorLyric = () => {
    const next = !autoUncensorLyricEnabled
    setAutoUncensorLyricEnabled(next)
    showToastMessage(next ? '已开启歌词去码还原' : '已关闭歌词去码还原')
  }
  const onToggleTraditionalLyrics = () => {
    const next = !traditionalLyrics
    setTraditionalLyrics(next)
    showToastMessage(next ? '已开启歌词简体转繁体' : '已关闭歌词简体转繁体')
  }
  const onToggleAutoCheckin = () => {
    const next = !autoCheckinEnabled
    setAutoCheckinEnabled(next)
    showToastMessage(next ? '已开启每日自动签到' : '已关闭每日自动签到')
  }

  const ambientIntensity = useAppearanceStore((s) => s.ambientIntensity)
  const overlayBlurEnabled = useAppearanceStore((s) => s.overlayBlurEnabled)
  const uiScaleMode = useAppearanceStore((s) => s.uiScaleMode)
  const effectiveUiScale = useAppearanceStore((s) => s.effectiveUiScale)
  const displayMetrics = useAppearanceStore((s) => s.displayMetrics)
  const setUiScaleMode = useAppearanceStore((s) => s.setUiScaleMode)
  const { setAmbientIntensity, setOverlayBlurEnabled, resetAppearance } = useAppearanceStore.getState()
  const outputDeviceId = useAudioPrefsStore((s) => s.outputDeviceId)
  const outputDeviceLabel = useAudioPrefsStore((s) => s.outputDeviceLabel)
  const outputEngine = useAudioPrefsStore((s) => s.outputEngine)
  const wasapiDeviceId = useAudioPrefsStore((s) => s.wasapiDeviceId)
  const wasapiDeviceLabel = useAudioPrefsStore((s) => s.wasapiDeviceLabel)
  const bitPerfect = useAudioPrefsStore((s) => s.bitPerfect)
  const activeHifi = useHifiOutput()
  const outputError = useAudioPrefsStore((s) => s.hifiStatus?.error)
  const fadeOnPause = useAudioPrefsStore((s) => s.fadeOnPause)
  const loudnessNormalize = useAudioPrefsStore((s) => s.loudnessNormalize)
  const {
    setOutputDevice,
    setOutputEngine,
    setWasapiDevice,
    setBitPerfect,
    setFadeOnPause,
    setLoudnessNormalize,
  } = useAudioPrefsStore.getState()

  const hasDesktopBridge = Boolean(window.electronAPI?.getDesktopConfig)
  const hasWasapiBridge = Boolean(window.electronAPI?.hifiPlay && window.electronAPI?.hifiListOutputDevices)
  const nativePlayback = useWasapiPlayback()
  const isWasapiMode = hasWasapiBridge && nativePlayback
  const mixLabel = isWasapiMode ? '预加载下一首' : 'AutoMix 智能过渡'
  const [section, setSection] = useState<SettingsSection>('appearance')
  const [desktopConfig, setDesktopConfig] = useState<DesktopConfig | null>(null)
  const [gpuStatus, setGpuStatus] = useState<GpuDecodeStatus | null>(null)
  const [cacheSize, setCacheSize] = useState<number>(0)
  const [clearingCache, setClearingCache] = useState(false)
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([])
  const [wasapiDevices, setWasapiDevices] = useState<HifiOutputDevice[]>([])
  const [audioDeviceHint, setAudioDeviceHint] = useState<string>('')
  const autoAudioRefreshTriedRef = useRef(false)
  const updateStatus = useUpdateStore((s) => s.status)
  const updateInfo = useUpdateStore((s) => s.info)
  const updateProgress = useUpdateStore((s) => s.progress)
  const updateCountdown = useUpdateStore((s) => s.countdownSec)
  const updateInstallerPath = useUpdateStore((s) => s.installerPath)
  const updateError = useUpdateStore((s) => s.error)
  const checkingUpdate = updateStatus === 'checking'
  const downloadingUpdate = updateStatus === 'downloading'
  const installingUpdate = updateStatus === 'installing'

  const wasapiScan = useRef({ id: 0 })
  const refreshWasapiDevices = useCallback((notify = false) => {
    const scan = ++wasapiScan.current.id
    return window.electronAPI?.hifiListOutputDevices?.()
      .then((list) => {
        if (scan !== wasapiScan.current.id) return
        setWasapiDevices(list)
        setAudioDeviceHint('')
        if (notify) showToastMessage(list.length ? `已检测到 ${list.length} 个 WASAPI 输出设备` : '未检测到 WASAPI 输出设备')
      })
      .catch((err: unknown) => {
        if (scan !== wasapiScan.current.id) return
        const msg = err instanceof Error ? err.message : String(err || '读取 WASAPI 设备失败')
        setAudioDeviceHint(msg)
        if (notify) showToastMessage(msg)
      })
  }, [])

  const refreshAudioDevices = async (requestPermission = false) => {
    if (isWasapiMode) {
      await refreshWasapiDevices(requestPermission)
      return
    }
    const md = navigator.mediaDevices as
      | (MediaDevices & { selectAudioOutput?: () => Promise<MediaDeviceInfo> })
      | undefined
    if (!md?.enumerateDevices) {
      setAudioDeviceHint('当前运行环境不支持枚举音频输出设备')
      showToastMessage('当前环境不支持枚举音频输出设备')
      return
    }
    try {
      let devices = (await md.enumerateDevices()).filter((d) => d.kind === 'audiooutput')
      let selectable = devices.filter((d) => d.deviceId && d.deviceId !== 'default')

      if (requestPermission && selectable.length === 0) {
        if (typeof md.selectAudioOutput === 'function') {
          try {
            const picked = await md.selectAudioOutput()
            setOutputDevice(picked.deviceId, picked.label || '已选输出设备')
            setAudioDeviceHint('')
            devices = (await md.enumerateDevices()).filter((d) => d.kind === 'audiooutput')
            setAudioDevices(devices)
            return
          } catch (err) {
            const name = (err as { name?: string } | null)?.name ?? 'Error'
            if (name === 'AbortError') return
            setAudioDeviceHint(`WebView2 拒绝了输出选择（${name}）`)
          }
        }
        if (md.getUserMedia) {
          try {
            const stream = await md.getUserMedia({ audio: true })
            stream.getTracks().forEach((t) => t.stop())
            devices = (await md.enumerateDevices()).filter((d) => d.kind === 'audiooutput')
            selectable = devices.filter((d) => d.deviceId && d.deviceId !== 'default')
            setAudioDeviceHint('')
          } catch (err) {
            const name = (err as { name?: string } | null)?.name ?? 'Error'
            const msg = `WebView2 无法枚举独立设备（${name}）`
            setAudioDeviceHint(msg)
            setAudioDevices(devices)
            showToastMessage(msg)
            return
          }
        }
      }

      setAudioDevices(devices)
      if (selectable.length > 0) {
        setAudioDeviceHint('')
      }
      if (requestPermission) {
        showToastMessage(
          selectable.length > 0
            ? `已检测到 ${selectable.length} 个音频输出设备`
            : 'WebView2 未返回独立设备',
        )
      }
    } catch (err) {
      const name = (err as { name?: string } | null)?.name ?? 'Error'
      const msg = `无法读取音频输出设备（${name}）`
      setAudioDeviceHint(msg)
      if (requestPermission) showToastMessage(msg)
    }
  }

  useEffect(() => {
    if (section !== 'playback') return
    if (isWasapiMode) {
      const scan = wasapiScan.current
      void refreshWasapiDevices()
      return () => { scan.id++ }
    }
    const md = navigator.mediaDevices
    if (!md?.enumerateDevices) return
    let active = true
    void (async () => {
      try {
        let devices = (await md.enumerateDevices()).filter((d) => d.kind === 'audiooutput')
        let selectable = devices.filter((d) => d.deviceId && d.deviceId !== 'default')
        if (
          selectable.length === 0 &&
          !autoAudioRefreshTriedRef.current &&
          typeof md.getUserMedia === 'function'
        ) {
          autoAudioRefreshTriedRef.current = true
          try {
            const stream = await md.getUserMedia({ audio: true })
            stream.getTracks().forEach((t) => t.stop())
            devices = (await md.enumerateDevices()).filter((d) => d.kind === 'audiooutput')
            selectable = devices.filter((d) => d.deviceId && d.deviceId !== 'default')
            if (active && selectable.length > 0) setAudioDeviceHint('')
          } catch (err) {
            const name = (err as { name?: string } | null)?.name ?? 'Error'
            if (active) setAudioDeviceHint(`WebView2 无法枚举独立设备（${name}）`)
          }
        }
        if (active) setAudioDevices(devices)
      } catch (err) {
        const name = (err as { name?: string } | null)?.name ?? 'Error'
        if (active) setAudioDeviceHint(`无法读取音频输出设备（${name}）`)
      }
    })()
    return () => {
      active = false
    }
  }, [section, isWasapiMode, refreshWasapiDevices])

  useEffect(() => {
    let active = true
    const syncDevices = () => {
      if (!navigator.mediaDevices?.enumerateDevices) return
      void navigator.mediaDevices
        .enumerateDevices()
        .then((devices) => {
          if (active) setAudioDevices(devices.filter((d) => d.kind === 'audiooutput'))
        })
        .catch(() => {})
    }
    syncDevices()
    navigator.mediaDevices?.addEventListener?.('devicechange', syncDevices)
    if (!window.electronAPI?.getDesktopConfig) {
      return () => {
        active = false
        navigator.mediaDevices?.removeEventListener?.('devicechange', syncDevices)
      }
    }
    void window.electronAPI.getDesktopConfig().then((cfg) => {
      if (!active) return
      setDesktopConfig(cfg)
      useUpdateStore.getState().setAutoInstallEnabled(cfg.autoInstallUpdate !== false)
    })
    const offLyricData = window.electronAPI.onDesktopLyricData?.((payload) => {
      if (!active) return
      setDesktopConfig((prev) =>
        prev
          ? {
              ...prev,
              desktopLyricStyle: {
                ...prev.desktopLyricStyle,
                ...(typeof payload.fontSize === 'number' ? { fontSize: payload.fontSize } : {}),
                ...(typeof payload.colorIndex === 'number' ? { colorIndex: payload.colorIndex } : {}),
                ...(typeof payload.showTranslation === 'boolean'
                  ? { showTranslation: payload.showTranslation }
                  : {}),
                ...(typeof payload.locked === 'boolean' ? { locked: payload.locked } : {}),
                ...(payload.fontWeight === 400 || payload.fontWeight === 700
                  ? { fontWeight: payload.fontWeight }
                  : {}),
                ...(payload.strokeStyle === 'shadow' ||
                payload.strokeStyle === 'outline' ||
                payload.strokeStyle === 'none'
                  ? { strokeStyle: payload.strokeStyle }
                  : {}),
              },
            }
          : prev,
      )
    })
    if (window.electronAPI?.getGpuStatus) {
      void window.electronAPI.getGpuStatus().then((status) => {
        if (active) setGpuStatus(status)
      })
    }
    if (window.electronAPI?.getCacheSize) {
      void window.electronAPI.getCacheSize().then((s) => {
        if (active) setCacheSize(s)
      })
    }
    return () => {
      active = false
      offLyricData?.()
      navigator.mediaDevices?.removeEventListener?.('devicechange', syncDevices)
    }
  }, [])

  const applyDesktopPatch = async (patch: Partial<DesktopConfig>, successText?: string) => {
    if (!window.electronAPI?.updateDesktopConfig) return
    const res = await window.electronAPI.updateDesktopConfig(patch)
    setDesktopConfig(res.config)
    if (patch.autoInstallUpdate !== undefined) {
      useUpdateStore.getState().setAutoInstallEnabled(res.config.autoInstallUpdate !== false)
    }
    if (patch.openAtLogin !== undefined && patch.openAtLogin !== res.config.openAtLogin) {
      showToastMessage('开机启动设置未生效，请检查系统权限')
    } else if (successText) {
      showToastMessage(successText)
    }
  }

  const updateLyricStyle = (
    patch: Partial<DesktopConfig['desktopLyricStyle']>,
    successText?: string,
  ) => {
    window.electronAPI?.updateDesktopLyricStyle?.(patch)
    setDesktopConfig((prev) =>
      prev
        ? {
            ...prev,
            desktopLyricStyle: {
              ...prev.desktopLyricStyle,
              ...patch,
            },
          }
        : prev,
    )
    if (successText) showToastMessage(successText)
  }

  const toggleDesktopLyricLocked = () => {
    if (!desktopConfig) return
    const next = !desktopConfig.desktopLyricStyle.locked
    if (window.electronAPI?.setDesktopLyricLocked) {
      void window.electronAPI.setDesktopLyricLocked(next)
    } else {
      updateLyricStyle({ locked: next })
    }
    setDesktopConfig((prev) =>
      prev
        ? {
            ...prev,
            desktopLyricStyle: {
              ...prev.desktopLyricStyle,
              locked: next,
            },
          }
        : prev,
    )
    showToastMessage(next ? '已锁定桌面歌词（鼠标穿透）' : '已解锁桌面歌词')
  }

  const handleCheckUpdate = async () => {
    if (!window.electronAPI?.checkForUpdate || checkingUpdate) return
    await useUpdateStore.getState().checkUpdate({ silent: false })
  }

  const handleDownloadUpdate = async () => {
    const store = useUpdateStore.getState()
    if (!store.info?.downloadUrl || downloadingUpdate || installingUpdate) {
      return
    }
    if (store.installerPath) {
      await store.installNow({ silent: !store.info.isDev })
      return
    }
    await store.startDownload({ autoInstall: desktopConfig?.autoInstallUpdate !== false })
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
    { id: 'appearance', label: '外观', icon: <Palette className="w-4 h-4" /> },
    { id: 'lyrics', label: '歌词', icon: <AlignLeft className="w-4 h-4" /> },
    { id: 'playback', label: '播放与音频', icon: <PlayCircle className="w-4 h-4" /> },
    { id: 'downloads', label: '下载与缓存', icon: <Download className="w-4 h-4" /> },
    { id: 'general', label: '通用', icon: <SlidersHorizontal className="w-4 h-4" /> },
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

        <div key={section} className="min-w-0 space-y-6 am-panel-enter">
          <div className="pb-2 border-b border-[var(--am-border-subtle)]">
            <h2 className="text-[16px] font-semibold tracking-tight text-[var(--am-text-primary)]">
              {currentNav.label}
            </h2>
          </div>

          {section === 'appearance' && (
            <div className="space-y-6">
              <SettingGroup label="主题">
                <div className="px-4 py-3.5 space-y-3">
                  <div>
                    <div className="text-[13px] font-medium text-[var(--am-text-primary)]">
                      外观模式
                    </div>
                    <div className="text-[11px] text-[var(--am-text-muted)] mt-0.5">
                      {themeMode === 'system'
                        ? `跟随系统（当前为${resolvedTheme === 'light' ? '浅色' : '深色'}）`
                        : `当前：${getThemeLabel(themeMode)}`}
                    </div>
                  </div>
                  <div
                    role="group"
                    aria-label="外观模式"
                    className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
                  >
                    {THEME_PRESETS.map((preset) => {
                      const active = themeMode === preset.id
                      const isSystem = preset.id === 'system'
                      const isChristmas = preset.id === 'christmas'
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => onSelectThemeMode(preset.id)}
                          aria-pressed={active}
                          className={`group rounded-lg p-1.5 text-left transition-colors border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--am-accent)] ${
                            active
                              ? 'border-[var(--am-accent)] bg-[var(--am-bg-surface)]'
                              : 'border-[var(--am-border-subtle)] bg-transparent hover:bg-[var(--am-bg-surface)]'
                          }`}
                        >
                          <div
                            className="relative h-14 rounded-md overflow-hidden border"
                            style={{
                              backgroundColor: preset.preview.bg,
                              backgroundImage: isChristmas
                                ? 'radial-gradient(ellipse 70% 55% at 22% 0%, rgba(227,191,124,0.22) 0%, transparent 70%), radial-gradient(ellipse 65% 55% at 88% 8%, rgba(201,56,74,0.24) 0%, transparent 72%)'
                                : undefined,
                              borderColor: isChristmas
                                ? 'rgba(227,191,124,0.24)'
                                : preset.base === 'light'
                                  ? 'rgba(0,0,0,0.1)'
                                  : 'rgba(255,255,255,0.1)',
                            }}
                          >
                            {isSystem ? (
                              <div className="absolute inset-0 grid grid-cols-2">
                                <div className="flex flex-col" style={{ backgroundColor: '#f5f5f7' }}>
                                  <div className="h-3 border-b border-black/10" style={{ backgroundColor: '#ffffff' }} />
                                  <div className="flex-1 p-1.5 flex flex-col justify-between">
                                    <div className="h-2.5 w-full rounded-[3px]" style={{ backgroundColor: '#e4e4ea' }} />
                                    <div className="h-1.5 w-2/3 rounded-full" style={{ backgroundColor: 'rgba(29,29,31,0.32)' }} />
                                  </div>
                                </div>
                                <div className="flex flex-col" style={{ backgroundColor: '#161618' }}>
                                  <div className="h-3 border-b border-white/10" style={{ backgroundColor: '#1e1e21' }} />
                                  <div className="flex-1 p-1.5 flex flex-col justify-between">
                                    <div className="h-2.5 w-full rounded-[3px]" style={{ backgroundColor: '#26262a' }} />
                                    <div className="flex items-center justify-end">
                                      <span
                                        className="w-2 h-2 rounded-full"
                                        style={{ backgroundColor: preset.preview.accent }}
                                      />
                                    </div>
                                  </div>
                                </div>
                              </div>
                            ) : isChristmas ? (
                              <div className="absolute inset-0 flex flex-col">
                                <div
                                  className="relative h-3.5 px-1.5 flex items-center gap-1"
                                  style={{
                                    backgroundColor: 'rgba(19, 29, 25, 0.92)',
                                    borderBottom: '1px solid rgba(227,191,124,0.28)',
                                  }}
                                >
                                  <span
                                    className="w-1.5 h-1.5 rounded-full"
                                    style={{ backgroundColor: '#e3bf7c', boxShadow: '0 0 4px rgba(227,191,124,0.9)' }}
                                  />
                                  <span
                                    className="h-1 w-6 rounded-full"
                                    style={{ backgroundColor: 'rgba(245,239,230,0.28)' }}
                                  />
                                  <span
                                    className="absolute bottom-0 left-[22%] translate-y-1/2 w-1 h-1 rounded-full"
                                    style={{ backgroundColor: '#f3d79e', boxShadow: '0 0 4px rgba(227,191,124,0.9)' }}
                                  />
                                  <span
                                    className="absolute bottom-0 left-[52%] translate-y-1/2 w-1 h-1 rounded-full"
                                    style={{ backgroundColor: '#fff8ec', boxShadow: '0 0 4px rgba(245,239,230,0.85)' }}
                                  />
                                  <span
                                    className="absolute bottom-0 left-[78%] translate-y-1/2 w-1 h-1 rounded-full"
                                    style={{ backgroundColor: '#dc6573', boxShadow: '0 0 4px rgba(201,56,74,0.9)' }}
                                  />
                                </div>
                                <div className="relative flex-1 p-1.5 flex items-end gap-1.5">
                                  <span className="absolute top-1.5 right-3 w-[2px] h-[2px] rounded-full bg-[#f7f1e7]/60" />
                                  <span className="absolute top-3 left-2 w-[2px] h-[2px] rounded-full bg-[#f7f1e7]/40" />
                                  <span className="absolute top-2 left-[58%] w-[3px] h-[3px] rounded-full bg-[#f7f1e7]/50" />
                                  <div
                                    className="flex-1 h-full rounded-[4px] p-1.5 flex flex-col justify-center gap-1 border"
                                    style={{
                                      backgroundColor: 'rgba(26, 40, 35, 0.78)',
                                      borderColor: 'rgba(227,191,124,0.12)',
                                    }}
                                  >
                                    <span
                                      className="h-1 w-3/4 rounded-full"
                                      style={{ backgroundColor: 'rgba(245,239,230,0.52)' }}
                                    />
                                    <span
                                      className="h-1 w-1/2 rounded-full"
                                      style={{ backgroundColor: 'rgba(227,191,124,0.42)' }}
                                    />
                                  </div>
                                  <div className="flex flex-col items-center gap-1 shrink-0 pb-0.5">
                                    <svg width="7" height="7" viewBox="0 0 10 10" fill="#e3bf7c" aria-hidden="true">
                                      <path d="M5 0L6.1 3.9L10 5L6.1 6.1L5 10L3.9 6.1L0 5L3.9 3.9Z" />
                                    </svg>
                                    <span
                                      className="w-2.5 h-2.5 rounded-full"
                                      style={{
                                        backgroundColor: preset.preview.accent,
                                        boxShadow: '0 0 6px rgba(201,56,74,0.65)',
                                      }}
                                    />
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div className="absolute inset-0 flex flex-col">
                                <div
                                  className="h-3.5 px-1.5 flex items-center gap-1 border-b"
                                  style={{
                                    backgroundColor: preset.preview.topbar,
                                    borderColor: preset.base === 'light' ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)',
                                  }}
                                >
                                  <span
                                    className="w-1.5 h-1.5 rounded-full opacity-80"
                                    style={{ backgroundColor: preset.preview.accent }}
                                  />
                                  <span
                                    className="h-1 w-6 rounded-full"
                                    style={{ backgroundColor: preset.preview.text, opacity: 0.25 }}
                                  />
                                </div>
                                <div className="flex-1 p-1.5 flex items-end gap-1.5">
                                  <div
                                    className="flex-1 h-full rounded-[3px] p-1.5 flex flex-col justify-center gap-1"
                                    style={{ backgroundColor: preset.preview.card }}
                                  >
                                    <span
                                      className="h-1 w-3/4 rounded-full"
                                      style={{ backgroundColor: preset.preview.text, opacity: 0.45 }}
                                    />
                                    <span
                                      className="h-1 w-1/2 rounded-full"
                                      style={{ backgroundColor: preset.preview.text, opacity: 0.2 }}
                                    />
                                  </div>
                                  <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: preset.preview.accent }}
                                  />
                                </div>
                              </div>
                            )}
                            {active && (
                              <span
                                className="absolute top-1 right-1 w-4 h-4 rounded-full flex items-center justify-center bg-[var(--am-accent)] text-[var(--am-accent-fg)] shadow-sm"
                                aria-hidden="true"
                              >
                                <Check className="w-2.5 h-2.5" strokeWidth={3} />
                              </span>
                            )}
                          </div>
                          <div className="mt-1.5 px-0.5 flex items-center justify-between gap-1">
                            <span
                              className={`text-[11px] truncate ${
                                active
                                  ? 'font-semibold text-[var(--am-text-primary)]'
                                  : 'font-medium text-[var(--am-text-muted)] group-hover:text-[var(--am-text-primary)]'
                              }`}
                            >
                              {preset.label}
                            </span>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
                <SettingRow
                  title="封面自适应主题色"
                  description="跟随封面自动换色"
                  control={
                    <Switch
                      checked={adaptiveThemeEnabled}
                      label="封面自适应主题色"
                      onToggle={() => setAdaptiveThemeEnabled(!adaptiveThemeEnabled)}
                    />
                  }
                />
                <SettingRow
                  title="弹窗毛玻璃模糊"
                  description="弹窗磨砂滤镜，关了给显卡放假"
                  control={
                    <Switch
                      checked={overlayBlurEnabled}
                      label="弹窗毛玻璃模糊"
                      onToggle={() => setOverlayBlurEnabled(!overlayBlurEnabled)}
                    />
                  }
                />
                {resolvedTheme === 'dark' && (
                  <SettingRow
                    title="背景氛围光强度"
                    description={`仅深色模式 · ${Math.round(ambientIntensity * 100)}%`}
                    control={
                      <div className="flex items-center gap-2.5">
                        <input
                          type="range"
                          min={0}
                          max={2}
                          step={0.05}
                          value={ambientIntensity}
                          onChange={(e) => setAmbientIntensity(Number(e.target.value))}
                          aria-label="背景氛围光强度"
                          className="w-32 accent-[var(--am-accent)] cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            resetAppearance()
                            showToastMessage('已恢复默认氛围光强度')
                          }}
                          className="h-7 px-2.5 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[11px] font-medium text-[var(--am-text-secondary)] am-press cursor-pointer"
                        >
                          重置
                        </button>
                      </div>
                    }
                  />
                )}
                <SettingRow
                  title="界面缩放 (DPI)"
                  description={
                    uiScaleMode === 'auto'
                      ? `跟系统${displayMetrics ? `（${Math.round(displayMetrics.scaleFactor * 100)}%）` : ''} · Ctrl +/- 缩放`
                      : `当前 ${Math.round(effectiveUiScale * 100)}% · Ctrl 0 归位`
                  }
                  control={
                    <div className="flex flex-wrap items-center gap-1">
                      {UI_SCALE_PRESETS.map((preset) => {
                        const active = uiScaleMode === preset.value
                        return (
                          <button
                            key={String(preset.value)}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setUiScaleMode(preset.value)
                              showToastMessage(
                                preset.value === 'auto'
                                  ? '界面缩放已恢复为跟随系统'
                                  : `界面缩放已设为 ${preset.label}`,
                              )
                            }}
                            className={`h-7 px-2 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                              active
                                ? 'bg-[var(--am-accent)] text-[var(--am-accent-fg)] border-transparent'
                                : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border-[var(--am-border-subtle)] hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)]'
                            }`}
                          >
                            {preset.label}
                          </button>
                        )
                      })}
                    </div>
                  }
                />
              </SettingGroup>

              <SettingGroup label="字体">
                <FontSettings />
              </SettingGroup>
            </div>
          )}

          {section === 'lyrics' && (
            <div className="space-y-6">
              <SettingGroup label="显示">
                <SettingRow
                  title="显示歌词翻译"
                  description="显示中文翻译"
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
                  description="封面下方显示频谱"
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
                  description="封面下方显示音质信息"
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
                  description="封面下方显示初听时间"
                  control={
                    <Switch
                      checked={showLyricMemoryBadge}
                      label="歌词页回忆坐标徽标"
                      onToggle={() => setShowLyricMemoryBadge(!showLyricMemoryBadge)}
                    />
                  }
                />
                <SettingRow
                  title="歌词简体转繁体"
                  description="自动将歌词转为繁体中文"
                  control={
                    <Switch
                      checked={traditionalLyrics}
                      label="歌词简体转繁体"
                      onToggle={onToggleTraditionalLyrics}
                    />
                  }
                />
              </SettingGroup>

              <SettingGroup label="背景特效">
                <div className="px-4 py-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[13px] font-medium text-[var(--am-text-primary)]">
                        歌词背景特效
                      </div>
                      <div className="text-[11.5px] text-[var(--am-text-muted)] mt-0.5">
                        可随机全部或按分组随机 · 切歌换 / 每10秒换 · 跟随封面取色与音频律动
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setLyricFxMode('off')}
                        className={`h-7 px-3 rounded-full text-xs font-medium border cursor-pointer transition-colors ${
                          lyricFxMode === 'off'
                            ? 'bg-[var(--am-accent)] text-[var(--am-accent-fg)] border-transparent'
                            : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border-[var(--am-border-subtle)] hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)]'
                        }`}
                      >
                        关闭
                      </button>
                      <button
                        type="button"
                        onClick={() => setLyricFxMode('random')}
                        className={`h-7 px-3 rounded-full text-xs font-medium border cursor-pointer transition-colors ${
                          lyricFxMode === 'random'
                            ? 'bg-[var(--am-accent)] text-[var(--am-accent-fg)] border-transparent'
                            : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border-[var(--am-border-subtle)] hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)]'
                        }`}
                      >
                        随机全部
                      </button>
                      <button
                        type="button"
                        onClick={() => setLyricFxMode('random_10s')}
                        className={`h-7 px-3 rounded-full text-xs font-medium border cursor-pointer transition-colors ${
                          lyricFxMode === 'random_10s'
                            ? 'bg-[var(--am-accent)] text-[var(--am-accent-fg)] border-transparent'
                            : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border-[var(--am-border-subtle)] hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)]'
                        }`}
                      >
                        全部10秒
                      </button>
                    </div>
                  </div>
                  <div className="border-t border-[var(--am-border-subtle)]">
                    <div
                      className="max-h-56 overflow-y-auto pr-1 pt-5 pb-8 space-y-2.5 am-fade-y"
                      role="group"
                      aria-label="歌词页 GLSL 渲染引擎列表"
                    >
                    {FX_GROUPS.map((group) => {
                      const groupMode = `group:${group}`
                      const group10sMode = `group_10s:${group}`
                      const isGroupRandom = lyricFxMode === groupMode
                      const isGroup10s = lyricFxMode === group10sMode
                      return (
                        <div key={group} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-[11px] font-medium text-[var(--am-text-faint)]">
                              {group}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => setLyricFxMode(groupMode)}
                                aria-label={`随机${group}分组`}
                                className={`h-5 px-2 rounded-full text-[10.5px] font-medium border cursor-pointer transition-colors ${
                                  isGroupRandom
                                    ? 'bg-[var(--am-accent)] text-[var(--am-accent-fg)] border-transparent'
                                    : 'bg-transparent text-[var(--am-text-muted)] border-[var(--am-border-subtle)] hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)]'
                                }`}
                              >
                                随机
                              </button>
                              <button
                                type="button"
                                onClick={() => setLyricFxMode(group10sMode)}
                                aria-label={`每10秒随机${group}分组`}
                                className={`h-5 px-2 rounded-full text-[10.5px] font-medium border cursor-pointer transition-colors ${
                                  isGroup10s
                                    ? 'bg-[var(--am-accent)] text-[var(--am-accent-fg)] border-transparent'
                                    : 'bg-transparent text-[var(--am-text-muted)] border-[var(--am-border-subtle)] hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)]'
                                }`}
                              >
                                10s
                              </button>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {FX_ENGINE_LIST.filter((e) => e.group === group).map((engine) => {
                              const active = lyricFxMode === engine.id
                              return (
                                <button
                                  key={engine.id}
                                  type="button"
                                  onClick={() => setLyricFxMode(engine.id)}
                                  className={`h-6 px-2.5 rounded-full text-[11.5px] font-medium border cursor-pointer transition-colors ${
                                    active
                                      ? 'bg-[var(--am-accent)] text-[var(--am-accent-fg)] border-transparent'
                                      : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border-[var(--am-border-subtle)] hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)]'
                                  }`}
                                >
                                  {engine.label}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                    </div>
                  </div>
                </div>
              </SettingGroup>

              {hasDesktopBridge && (
                <SettingGroup label="桌面悬浮歌词">
                  <SettingRow
                    title="桌面悬浮歌词"
                    description="置顶悬浮显示歌词"
                    control={
                      <Switch
                        checked={desktopLyricOpen}
                        label="桌面悬浮歌词"
                        onToggle={onToggleDesktopLyric}
                      />
                    }
                  />
                  {desktopConfig && (
                    <>
                      <SettingRow
                        title="锁定鼠标穿透"
                        description="防误触，顶部悬停解锁"
                        control={
                          <Switch
                            checked={desktopConfig.desktopLyricStyle.locked}
                            label="锁定鼠标穿透"
                            onToggle={toggleDesktopLyricLocked}
                          />
                        }
                      />
                      <SettingRow
                        title="显示歌词翻译"
                        description="同步双语译文"
                        control={
                          <Switch
                            checked={desktopConfig.desktopLyricStyle.showTranslation}
                            label="桌面歌词显示翻译"
                            onToggle={() =>
                              updateLyricStyle({
                                showTranslation: !desktopConfig.desktopLyricStyle.showTranslation,
                              })
                            }
                          />
                        }
                      />
                      <SettingRow
                        title="桌面歌词字号"
                        description={`${Math.round(desktopConfig.desktopLyricStyle.fontSize)}px`}
                        control={
                          <div className="flex items-center gap-2.5">
                            <input
                              type="range"
                              min={18}
                              max={44}
                              step={2}
                              value={Math.max(18, Math.min(44, desktopConfig.desktopLyricStyle.fontSize))}
                              onChange={(e) => updateLyricStyle({ fontSize: Number(e.target.value) })}
                              aria-label="桌面歌词字号"
                              className="w-32 accent-[var(--am-accent)] cursor-pointer"
                            />
                            <button
                              type="button"
                              onClick={() => updateLyricStyle({ fontSize: 26 }, '已恢复默认桌面歌词字号')}
                              className="h-7 px-2.5 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-[11px] font-medium text-[var(--am-text-secondary)] am-press cursor-pointer"
                            >
                              重置
                            </button>
                          </div>
                        }
                      />
                      <SettingRow
                        title="桌面歌词配色"
                        description={
                          DESKTOP_LYRIC_COLORS[
                            desktopConfig.desktopLyricStyle.colorIndex % DESKTOP_LYRIC_COLORS.length
                          ]?.label ?? '纯白'
                        }
                        control={
                          <div className="flex items-center gap-2" role="radiogroup" aria-label="桌面歌词配色">
                            {DESKTOP_LYRIC_COLORS.map((color, idx) => {
                              const active =
                                desktopConfig.desktopLyricStyle.colorIndex % DESKTOP_LYRIC_COLORS.length === idx
                              return (
                                <button
                                  key={color.hex}
                                  type="button"
                                  role="radio"
                                  aria-checked={active}
                                  aria-label={color.label}
                                  title={color.label}
                                  onClick={() => updateLyricStyle({ colorIndex: idx })}
                                  className={`w-6 h-6 rounded-full border cursor-pointer transition-transform ${
                                    active
                                      ? 'scale-110 ring-2 ring-[var(--am-accent)] ring-offset-2 ring-offset-[var(--am-bg-main)] border-white/60'
                                      : 'border-black/25 hover:scale-105'
                                  }`}
                                  style={{ backgroundColor: color.hex }}
                                />
                              )
                            })}
                          </div>
                        }
                      />
                      <SettingRow
                        title="桌面歌词字重"
                        description="文字粗细"
                        control={
                          <SegmentedTabs<400 | 700>
                            items={[
                              { value: 400, label: '常规' },
                              { value: 700, label: '加粗' },
                            ]}
                            value={desktopConfig.desktopLyricStyle.fontWeight === 400 ? 400 : 700}
                            onChange={(fontWeight) => updateLyricStyle({ fontWeight })}
                            ariaLabel="桌面歌词字重"
                          />
                        }
                      />
                      <SettingRow
                        title="桌面歌词描边"
                        description="文字阴影或描边"
                        control={
                          <SegmentedTabs<DesktopLyricStrokeStyle>
                            items={[
                              { value: 'shadow', label: '阴影' },
                              { value: 'outline', label: '描边' },
                              { value: 'none', label: '无' },
                            ]}
                            value={desktopConfig.desktopLyricStyle.strokeStyle ?? 'shadow'}
                            onChange={(strokeStyle) => updateLyricStyle({ strokeStyle })}
                            ariaLabel="桌面歌词描边"
                          />
                        }
                      />
                    </>
                  )}
                </SettingGroup>
              )}

              <SettingGroup label="刮削与翻译">
                <SettingRow
                  title="自动刮削歌词"
                  description="无歌词时自动多源匹配"
                  control={
                    <Switch
                      checked={autoScrapeLyricEnabled}
                      label="自动刮削歌词"
                      onToggle={onToggleAutoScrapeLyric}
                    />
                  }
                />
                <SettingRow
                  title="优先逐字歌词"
                  description="仅逐行歌词时自动尝试升级为逐字（保留原译文）"
                  control={
                    <Switch
                      checked={preferWordSyncLyricEnabled}
                      disabled={!autoScrapeLyricEnabled}
                      label="优先逐字歌词"
                      onToggle={onTogglePreferWordSyncLyric}
                    />
                  }
                />
                <div className="px-4 py-3 flex flex-col gap-2.5 border-t border-[var(--am-border-subtle)]">
                  <div>
                    <div className="text-[13px] font-medium text-[var(--am-text-primary)]">
                      歌词刮削来源
                    </div>
                    <div className="text-[11px] text-[var(--am-text-tertiary)] mt-0.5">
                      带「字」标记的来源支持逐字时间轴
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="歌词刮削来源">
                    {LYRIC_SOURCE_OPTIONS.map((opt) => {
                      const active = lyricScrapeSources[opt.id]
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => onToggleLyricSource(opt.id, opt.label)}
                          className={`h-7 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1 border am-press cursor-pointer transition ${
                            active
                              ? 'bg-[var(--am-accent)]/16 border-[var(--am-accent)]/45 text-[var(--am-text-primary)]'
                              : 'bg-[var(--am-bg-surface)] border-[var(--am-border)] text-[var(--am-text-tertiary)] hover:text-[var(--am-text-secondary)]'
                          }`}
                        >
                          <span>{opt.label}</span>
                          {opt.wordSync && (
                            <span className="text-[9px] leading-none px-1 py-0.5 rounded bg-[var(--am-text-primary)]/10 text-[var(--am-text-secondary)]">
                              字
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>
                <SettingRow
                  title="找到歌词发送通知"
                  description="匹配成功后提醒"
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
                  description="缺译文时用必应翻译"
                  control={
                    <Switch
                      checked={autoTranslateLyricEnabled}
                      label="自动翻译歌词"
                      onToggle={onToggleAutoTranslateLyric}
                    />
                  }
                />
                <SettingRow
                  title="歌词去码还原"
                  description="还原歌名、原文与译文里的 ***"
                  control={
                    <Switch
                      checked={autoUncensorLyricEnabled}
                      label="歌词去码还原"
                      onToggle={onToggleAutoUncensorLyric}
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
                  description={
                    activeHifi?.decodeLabel
                      ? `同步顶栏音质设置 · 当前解码：${activeHifi.decodeLabel}`
                      : '同步顶栏音质设置'
                  }
                  control={<QualitySelect value={quality} onChange={setQuality} />}
                />
                <SettingRow
                  title="启动时播放状态"
                  description="跟随上次：按退出前状态 · 自动播放：每次启动续播 · 仅恢复：只恢复歌曲和进度"
                  control={
                    <SegmentedTabs<StartupPlayMode>
                      items={[
                        { value: 'remember', label: '跟随上次' },
                        { value: 'always', label: '自动播放' },
                        { value: 'never', label: '仅恢复' },
                      ]}
                      value={startupPlayMode}
                      onChange={onSelectStartupPlayMode}
                      size="sm"
                      ariaLabel="启动时播放状态"
                    />
                  }
                />
                <SettingRow
                  title={mixLabel}
                  description={isWasapiMode ? '提前缓冲下一首，减少切歌等待' : '切歌淡入淡出'}
                  control={
                    <Switch
                      checked={automixEnabled}
                      label={mixLabel}
                      onToggle={() => setAutomixEnabled(!automixEnabled)}
                    />
                  }
                />
                <SettingRow
                  title="暂停 / 恢复淡入淡出"
                  description={isWasapiMode ? '仅适用于标准输出' : '暂停和恢复时渐变音量'}
                  control={
                    <Switch
                      checked={!isWasapiMode && fadeOnPause}
                      disabled={isWasapiMode}
                      label="暂停/恢复淡入淡出"
                      onToggle={() => setFadeOnPause(!fadeOnPause)}
                    />
                  }
                />
                <SettingRow
                  title="响度均衡"
                  description={activeHifi?.bitPerfect ? '当前直通，响度均衡已暂停' : '平衡不同歌曲音量'}
                  control={
                    <Switch
                      checked={loudnessNormalize && !activeHifi?.bitPerfect}
                      disabled={activeHifi?.bitPerfect}
                      label="响度均衡"
                      onToggle={() => setLoudnessNormalize(!loudnessNormalize)}
                    />
                  }
                />
                {hasWasapiBridge && (
                  <SettingRow
                    title="输出模式"
                    description={
                      outputError ||
                      [isWasapiMode && outputEngine === 'webview' && '当前歌曲临时使用 WASAPI 共享',
                        activeHifi?.summary, activeHifi?.warning].filter(Boolean).join(' · ') ||
                      (isWasapiMode ? '播放时显示实际输出模式和格式' : '独占模式绕过系统混音器')
                    }
                    control={
                      <SegmentedTabs<OutputEngineMode>
                        items={[
                          { value: 'webview', label: '标准' },
                          { value: 'wasapi-shared', label: 'WASAPI 共享' },
                          { value: 'wasapi-exclusive', label: 'WASAPI 独占' },
                        ]}
                        value={outputEngine}
                        onChange={(mode) => {
                          setAudioDeviceHint('')
                          setOutputEngine(mode)
                        }}
                        ariaLabel="音频输出模式"
                      />
                    }
                  />
                )}
                {isWasapiMode && outputEngine === 'wasapi-exclusive' && (
                  <SettingRow
                    title="Bit-Perfect 直通"
                    description={
                      activeHifi?.bitPerfect
                        ? '正在直通，已绕过均衡器和响度处理。调低音量即退出直通'
                        : '仅在独占、音量 100% 且格式匹配时生效。请先调低外接设备音量'
                    }
                    control={
                      <Switch
                        checked={bitPerfect}
                        label="Bit-Perfect 直通"
                        onToggle={() => setBitPerfect(!bitPerfect)}
                      />
                    }
                  />
                )}
                <SettingRow
                  title="音频输出设备"
                  description={
                    audioDeviceHint ||
                    (activeHifi?.deviceName && `实际输出 · ${activeHifi.deviceName}`) ||
                    (isWasapiMode
                      ? '选择 WASAPI 输出设备'
                      : audioDevices.some((d) => d.deviceId && d.deviceId !== 'default')
                        ? '选择扬声器、耳机或外接声卡'
                        : '正在检测音频输出设备，或点击右侧刷新按钮重试')
                  }
                  control={
                    <div className="flex items-center gap-2">
                      <AudioOutputSelect
                        value={isWasapiMode ? wasapiDeviceId : outputDeviceId}
                        selectedLabel={isWasapiMode ? wasapiDeviceLabel : outputDeviceLabel}
                        devices={
                          isWasapiMode
                            ? wasapiDevices.map((d) => ({
                                deviceId: d.id,
                                label: d.isDefault ? `${d.name}（默认）` : d.name,
                              }))
                            : audioDevices
                        }
                        onChange={isWasapiMode ? setWasapiDevice : setOutputDevice}
                      />
                      <button
                        type="button"
                        onClick={() => void refreshAudioDevices(true)}
                        title="刷新音频输出设备"
                        aria-label="刷新音频输出设备"
                        className="w-8 h-8 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] inline-flex items-center justify-center text-[var(--am-text-secondary)] am-press cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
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
                  description="切页面时右下角小窗播放"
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
                  description="下载时的默认音质"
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

          {section === 'general' && (
            <div className="space-y-6">
              <SettingGroup label="账号">
                <SettingRow
                  title="自动签到"
                  description="登录后每天自动完成每日签到与黑胶乐签"
                  control={
                    <Switch
                      checked={autoCheckinEnabled}
                      label="自动签到"
                      onToggle={onToggleAutoCheckin}
                    />
                  }
                />
                {hasDesktopBridge && desktopConfig && (
                  <SettingRow
                    title="导出登录 Cookie"
                    description="用于网页版登录，请勿泄露给他人"
                    control={
                      <button
                        type="button"
                        onClick={() => {
                          void (async () => {
                            try {
                              if (!window.electronAPI?.exportCookie) {
                                showToastMessage('当前版本不支持导出 Cookie，请重启客户端')
                                return
                              }
                              const cookie = await window.electronAPI.exportCookie()
                              await navigator.clipboard.writeText(cookie)
                              showToastMessage('已复制登录 Cookie，请勿泄露给他人')
                            } catch (err) {
                              showToastMessage(err instanceof Error ? err.message : String(err || '导出失败'))
                            }
                          })()
                        }}
                        className="h-8 px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-primary)] inline-flex items-center gap-1.5 am-press cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>复制 Cookie</span>
                      </button>
                    }
                  />
                )}
              </SettingGroup>

              {hasDesktopBridge && desktopConfig && (
                <SettingGroup label="窗口与启动">
                <SettingRow
                  title="关闭主窗口时"
                  description="最小化到托盘或直接退出"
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
                  description="登录系统后自动启动"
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
              )}

              {hasDesktopBridge && <GlobalHotkeySettings />}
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
                        v{APP_VERSION}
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
                  description="Tauri v2 · Rust · React 19 · TypeScript · Vite · Tailwind CSS"
                  control={
                    <span className="text-[11px] font-mono text-[var(--am-text-faint)]">
                      Desktop Client
                    </span>
                  }
                />
                <SettingRow
                  title="开源协议"
                  description="MIT License"
                  control={
                    <span className="text-[11px] font-mono text-[var(--am-text-faint)]">
                      MIT
                    </span>
                  }
                />
              </SettingGroup>

              {hasDesktopBridge && desktopConfig && (
                <SettingGroup label="软件更新">
                  <SettingRow
                    title="启动时自动检查更新"
                    description="启动后及运行期间定时检测新版本"
                    control={
                      <Switch
                        checked={desktopConfig.autoCheckUpdate !== false}
                        label="启动时自动检查更新"
                        onToggle={() =>
                          void applyDesktopPatch(
                            { autoCheckUpdate: desktopConfig.autoCheckUpdate === false },
                            desktopConfig.autoCheckUpdate === false
                              ? '已开启启动检查更新'
                              : '已关闭启动检查更新',
                          )
                        }
                      />
                    }
                  />
                  <SettingRow
                    title="自动下载并静默更新"
                    description="发现新版本后后台下载并校验，自动覆盖安装与重启，无需卸载或手动点击"
                    control={
                      <Switch
                        checked={desktopConfig.autoInstallUpdate !== false}
                        label="自动下载并静默更新"
                        onToggle={() =>
                          void applyDesktopPatch(
                            { autoInstallUpdate: desktopConfig.autoInstallUpdate === false },
                            desktopConfig.autoInstallUpdate === false
                              ? '已开启自动静默更新'
                              : '已关闭自动静默更新',
                          )
                        }
                      />
                    }
                  />
                  <SettingRow
                    title="检查更新"
                    description={
                      updateStatus === 'downloading'
                        ? updateProgress?.status === 'verifying'
                          ? '正在校验安装包完整性 (SHA-256)...'
                          : updateProgress && updateProgress.total > 0
                            ? `正在下载新版本：${formatBytesMb(updateProgress.downloaded)} / ${formatBytesMb(updateProgress.total)} (${updateProgress.percent}%)`
                            : `正在下载新版本：已下载 ${formatBytesMb(updateProgress?.downloaded ?? 0)}`
                        : updateStatus === 'countdown' && updateInfo?.latestVersion
                          ? `新版本 ${formatVersion(updateInfo.latestVersion)} 已就绪，${updateCountdown} 秒后自动静默更新并重启`
                          : updateStatus === 'installing'
                            ? '正在退出并静默覆盖安装，完成后自动重启...'
                            : updateInfo
                              ? updateInfo.ok
                                ? updateInfo.hasUpdate && updateInfo.latestVersion
                                  ? (() => {
                                      const note = summarizeReleaseNotes(updateInfo.releaseNotes)
                                      return `${updateInstallerPath ? '已下载新版本' : '发现新版本'} ${formatVersion(updateInfo.latestVersion)}${note ? ` · ${note}` : ''}`
                                    })()
                                  : `当前已是最新版本 ${formatVersion(updateInfo.currentVersion)}`
                                : updateError || updateInfo.error || '检查更新失败'
                              : updateError || `当前版本 v${APP_VERSION}`
                    }
                    control={
                      <div className="flex items-center gap-2 flex-wrap justify-end">
                        {updateInfo?.hasUpdate && updateInfo.downloadUrl && (
                          <button
                            type="button"
                            disabled={downloadingUpdate || installingUpdate}
                            onClick={() => void handleDownloadUpdate()}
                            className="h-8 px-3 rounded-lg bg-[var(--am-accent)] hover:brightness-110 text-xs font-semibold text-[var(--am-accent-fg)] inline-flex items-center gap-1.5 am-press cursor-pointer disabled:opacity-50"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>
                              {installingUpdate
                                ? '正在重启更新...'
                                : downloadingUpdate
                                  ? updateProgress?.status === 'verifying'
                                    ? '校验中...'
                                    : `下载中 ${updateProgress?.percent ?? 0}%`
                                  : updateInstallerPath
                                    ? '立即更新重启'
                                    : '下载并静默更新'}
                            </span>
                          </button>
                        )}
                        {updateInfo?.hasUpdate && updateInfo.releaseUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              if (window.electronAPI?.openExternal) {
                                void window.electronAPI.openExternal(updateInfo.releaseUrl!)
                              }
                            }}
                            className="h-8 px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-secondary)] inline-flex items-center gap-1.5 am-press cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>发布页</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={checkingUpdate || downloadingUpdate || installingUpdate}
                          onClick={() => void handleCheckUpdate()}
                          className="h-8 px-3 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-primary)] inline-flex items-center gap-1.5 am-press cursor-pointer disabled:opacity-50"
                        >
                          <RotateCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                          <span>{checkingUpdate ? '检查中...' : '检查更新'}</span>
                        </button>
                      </div>
                    }
                  />
                </SettingGroup>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
