import { useEffect, useState } from 'react'
import { RotateCcw, X } from 'lucide-react'
import type { HotkeyConfig, HotkeyStatus } from '../api/types'
import { formatHotkeyEvent } from '../core/audioFx'
import { showToastMessage } from '../store/toastStore'

type HotkeyField = Exclude<keyof HotkeyConfig, 'enabled'>

const DEFAULT_HOTKEYS: HotkeyConfig = {
  enabled: true,
  togglePlay: 'Ctrl+Alt+Space',
  prevTrack: 'Ctrl+Alt+Left',
  nextTrack: 'Ctrl+Alt+Right',
  toggleLyric: 'Ctrl+Alt+L',
  toggleLike: 'Ctrl+Alt+H',
  volUp: 'Ctrl+Alt+Up',
  volDown: 'Ctrl+Alt+Down',
  cycleFx: 'Ctrl+Alt+S',
}

const HOTKEY_ROWS: Array<{ field: HotkeyField; label: string; desc: string }> = [
  { field: 'togglePlay', label: '播放 / 暂停', desc: '后台也能一键控制播控' },
  { field: 'prevTrack', label: '上一首', desc: '切换至播放队列上一曲' },
  { field: 'nextTrack', label: '下一首', desc: '切换至播放队列下一曲' },
  { field: 'toggleLyric', label: '显示 / 隐藏桌面歌词', desc: '快速呼出或收起悬浮歌词' },
  { field: 'toggleLike', label: '喜欢 / 取消喜欢当前歌曲', desc: '游戏或全屏时顺手加红心' },
  { field: 'cycleFx', label: '切换音效模式', desc: '原声 → Slowed + Reverb → Nightcore' },
  { field: 'volUp', label: '提高音量', desc: '每次增加 8%' },
  { field: 'volDown', label: '降低音量', desc: '每次降低 8%' },
]

export function GlobalHotkeySettings() {
  const [status, setStatus] = useState<HotkeyStatus | null>(null)
  const [recording, setRecording] = useState<HotkeyField | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let alive = true
    void window.electronAPI?.getHotkeys?.().then((res) => {
      if (alive && res) setStatus(res)
    })
    return () => {
      alive = false
    }
  }, [])

  const save = async (nextConfig: HotkeyConfig, notice?: string) => {
    if (!window.electronAPI?.setHotkeys) return
    setSaving(true)
    try {
      const updated = await window.electronAPI.setHotkeys(nextConfig)
      setStatus(updated)
      if (updated.conflicts.length > 0) {
        showToastMessage('部分热键已被其他程序占用，已标红提示')
      } else if (notice) {
        showToastMessage(notice)
      }
    } catch {
      showToastMessage('保存全局热键失败')
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    if (!recording || !status) return
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        setRecording(null)
        return
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        const next = { ...status.config, [recording]: '' }
        setRecording(null)
        void save(next, '已清除该全局热键')
        return
      }
      const combo = formatHotkeyEvent(e)
      if (!combo) {
        showToastMessage('请搭配 Ctrl / Alt / Shift 组合按键（媒体键可单键绑定）')
        return
      }
      const next = { ...status.config, [recording]: combo }
      setRecording(null)
      void save(next, `已绑定为 ${combo}`)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [recording, status])

  if (!status || !status.supported) return null
  const cfg = status.config

  return (
    <section className="space-y-2">
      <div className="px-1 text-[11px] font-semibold tracking-wider text-[var(--am-text-muted)]">
        全局热键
      </div>
      <div className="rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] divide-y divide-[var(--am-border-subtle)] overflow-hidden">
        <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-[var(--am-text-primary)]">
              启用全局热键
            </div>
            <p className="text-xs text-[var(--am-text-muted)] mt-0.5 leading-relaxed">
              窗口最小化或切到其他应用时仍生效。点击右侧按键录入，Esc 取消，Backspace 清除
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={() => void save({ ...DEFAULT_HOTKEYS, enabled: cfg.enabled }, '已恢复默认全局热键')}
              className="h-7 px-2.5 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-secondary)] inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
            >
              <RotateCcw className="w-3 h-3" />
              <span>恢复默认</span>
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={cfg.enabled}
              aria-label="启用全局热键"
              disabled={saving}
              onClick={() =>
                void save(
                  { ...cfg, enabled: !cfg.enabled },
                  !cfg.enabled ? '已启用全局热键' : '已禁用全局热键',
                )
              }
              className={`relative inline-flex h-[22px] w-10 shrink-0 rounded-full p-0.5 transition-colors duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--am-accent-rgb),0.55)] ${
                cfg.enabled ? 'bg-[var(--am-accent)]' : 'bg-[var(--am-switch-off)]'
              }`}
            >
              <span
                className={`block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  cfg.enabled ? 'translate-x-[18px]' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        <div className={`divide-y divide-[var(--am-border-subtle)] ${cfg.enabled ? '' : 'opacity-55'}`}>
          {HOTKEY_ROWS.map((row) => {
            const value = cfg[row.field]
            const isRecording = recording === row.field
            const hasConflict = status.conflicts.includes(row.field)
            return (
              <div
                key={row.field}
                className="px-4 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[var(--am-text-primary)] flex items-center gap-2">
                    <span>{row.label}</span>
                    {hasConflict && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-[10px] font-semibold text-rose-500">
                        已被占用
                      </span>
                    )}
                  </div>
                  <p className="text-[11.5px] text-[var(--am-text-muted)] mt-0.5">{row.desc}</p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setRecording(isRecording ? null : row.field)}
                    className={`h-7 min-w-[126px] px-2.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer ${
                      isRecording
                        ? 'bg-[rgba(var(--am-accent-rgb),0.14)] border-[var(--am-accent)] text-[var(--am-accent)]'
                        : hasConflict
                          ? 'bg-rose-500/10 border-rose-500/40 text-rose-500 hover:bg-rose-500/15'
                          : 'bg-[var(--am-bg-surface)] border-[var(--am-border)] text-[var(--am-text-primary)] hover:bg-[var(--am-bg-surface-hover)]'
                    }`}
                  >
                    {isRecording ? '请按下快捷键…' : value || '未设置'}
                  </button>
                  {value && !isRecording && (
                    <button
                      type="button"
                      title="清除热键"
                      aria-label={`清除${row.label}热键`}
                      onClick={() => void save({ ...cfg, [row.field]: '' }, `已清除「${row.label}」热键`)}
                      className="w-7 h-7 rounded-lg hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-muted)] hover:text-[var(--am-text-primary)] inline-flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
