import { RotateCcw } from 'lucide-react'
import { AUDIO_FX_OPTIONS } from '../core/audioFx'
import {
  EQ_BANDS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  EQ_PRESETS,
  EQ_STEP_DB,
  formatDb,
} from '../core/equalizer'
import { useAudioFxStore } from '../store/audioFxStore'
import { useEqualizerStore } from '../store/equalizerStore'
import { useListenTogetherStore } from '../store/listenTogetherStore'
import { showToastMessage } from '../store/toastStore'

export function EqualizerSettings() {
  const fxMode = useAudioFxStore((s) => s.mode)
  const reverbEnabled = useAudioFxStore((s) => s.reverbEnabled)
  const setFxMode = useAudioFxStore((s) => s.setMode)
  const setReverbEnabled = useAudioFxStore((s) => s.setReverbEnabled)
  const inRoom = useListenTogetherStore((s) => s.inRoom)
  const enabled = useEqualizerStore((s) => s.enabled)
  const presetId = useEqualizerStore((s) => s.presetId)
  const gains = useEqualizerStore((s) => s.gains)
  const setEnabled = useEqualizerStore((s) => s.setEnabled)
  const applyPreset = useEqualizerStore((s) => s.applyPreset)
  const setBandGain = useEqualizerStore((s) => s.setBandGain)
  const resetEqualizer = useEqualizerStore((s) => s.resetEqualizer)

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <div className="px-1 text-[11px] font-semibold tracking-wider text-[var(--am-text-muted)]">
          音效
        </div>
        <div className="rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] divide-y divide-[var(--am-border-subtle)] overflow-hidden">
          <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[var(--am-text-primary)]">
                模式
              </div>
              {inRoom && (
                <p className="text-xs text-[var(--am-text-muted)] mt-0.5 leading-relaxed">
                  一起听中暂不可用
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="音效模式">
              {AUDIO_FX_OPTIONS.map((opt) => {
                const active = fxMode === opt.id
                const blocked = inRoom && opt.id !== 'off'
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      if (!setFxMode(opt.id)) {
                        showToastMessage('一起听中暂不可用')
                        return
                      }
                      showToastMessage(`已切换音效：${opt.label}`)
                    }}
                    className={`h-7 px-3 rounded-full text-xs font-medium border cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--am-accent)] text-[var(--am-accent-fg)] border-transparent'
                        : blocked
                          ? 'bg-[var(--am-bg-surface)] text-[var(--am-text-faint)] border-[var(--am-border-subtle)] opacity-55'
                          : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border-[var(--am-border-subtle)] hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-[13px] font-medium text-[var(--am-text-primary)]">
              混响 Reverb
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={reverbEnabled}
              aria-label="混响 Reverb"
              onClick={() => {
                const next = !reverbEnabled
                setReverbEnabled(next)
                showToastMessage(next ? '已开启混响' : '已关闭混响')
              }}
              className={`relative inline-flex h-[22px] w-10 shrink-0 rounded-full p-0.5 transition-colors duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--am-accent-rgb),0.55)] ${
                reverbEnabled ? 'bg-[var(--am-accent)]' : 'bg-[var(--am-switch-off)]'
              }`}
            >
              <span
                className={`block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  reverbEnabled ? 'translate-x-[18px]' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </section>

      <section className="space-y-2">
      <div className="px-1 text-[11px] font-semibold tracking-wider text-[var(--am-text-muted)]">
        均衡器
      </div>
      <div className="rounded-xl bg-[var(--am-bg-card)] border border-[var(--am-border-subtle)] divide-y divide-[var(--am-border-subtle)] overflow-hidden">
        <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-[var(--am-text-primary)]">
              10 段均衡器
            </div>
            <p className="text-xs text-[var(--am-text-muted)] mt-0.5 leading-relaxed">
              开启时自动进行防削波电平补偿，选择预设会立即生效
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={resetEqualizer}
              className="h-7 px-2.5 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-secondary)] inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>重置</span>
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label="启用均衡器"
              onClick={() => setEnabled(!enabled)}
              className={`relative inline-flex h-[22px] w-10 shrink-0 rounded-full p-0.5 transition-colors duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--am-accent-rgb),0.55)] ${
                enabled ? 'bg-[var(--am-accent)]' : 'bg-[var(--am-switch-off)]'
              }`}
            >
              <span
                className={`block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  enabled ? 'translate-x-[18px]' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        <div className="px-4 py-3.5 space-y-4">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="均衡器预设">
            {EQ_PRESETS.map((preset) => {
              const active = presetId === preset.id && (preset.id === 'flat' ? !enabled : enabled)
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  className={`h-7 px-3 rounded-full text-xs font-medium border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--am-accent)] text-[var(--am-accent-fg)] border-transparent'
                      : 'bg-[var(--am-bg-surface)] text-[var(--am-text-secondary)] border-[var(--am-border-subtle)] hover:bg-[var(--am-bg-surface-hover)] hover:text-[var(--am-text-primary)]'
                  }`}
                >
                  {preset.label}
                </button>
              )
            })}
            {presetId === 'custom' && (
              <span
                className={`h-7 px-3 rounded-full text-xs font-medium inline-flex items-center border ${
                  enabled
                    ? 'bg-[rgba(var(--am-accent-rgb),0.14)] text-[var(--am-accent)] border-[rgba(var(--am-accent-rgb),0.3)]'
                    : 'bg-[var(--am-bg-surface)] text-[var(--am-text-muted)] border-[var(--am-border-subtle)]'
                }`}
              >
                自定义
              </span>
            )}
          </div>

          <div
            className={`grid grid-cols-10 gap-1.5 pt-1 transition-opacity duration-200 ${
              enabled ? 'opacity-100' : 'opacity-65'
            }`}
          >
            {EQ_BANDS.map((band, index) => {
              const val = gains[index] ?? 0
              const pct = ((val - EQ_MIN_DB) / (EQ_MAX_DB - EQ_MIN_DB)) * 100
              const fillTop = val >= 0 ? 50 - (val / EQ_MAX_DB) * 50 : 50
              const fillHeight = (Math.abs(val) / EQ_MAX_DB) * 50
              return (
                <div key={band.frequency} className="flex flex-col items-center gap-2 min-w-0">
                  <button
                    type="button"
                    title="双击归零"
                    onDoubleClick={() => setBandGain(index, 0)}
                    className={`text-[10px] font-medium tabular-nums leading-none h-3.5 cursor-default ${
                      enabled && val !== 0
                        ? 'text-[var(--am-accent)]'
                        : 'text-[var(--am-text-faint)]'
                    }`}
                  >
                    {formatDb(val)}
                  </button>

                  <div className="relative w-7 h-32 flex items-center justify-center">
                    <div className="relative w-1.5 h-full rounded-full bg-[var(--am-slider-track)] overflow-hidden pointer-events-none">
                      <div className="absolute inset-x-0 top-1/2 h-px bg-[var(--am-border)]" />
                      {val !== 0 && (
                        <div
                          className="absolute inset-x-0 rounded-full transition-colors"
                          style={{
                            top: `${fillTop}%`,
                            height: `${fillHeight}%`,
                            backgroundColor: enabled
                              ? 'var(--am-accent)'
                              : 'var(--am-text-muted)',
                          }}
                        />
                      )}
                    </div>
                    <div
                      className={`w-3.5 h-3.5 rounded-full bg-white border shadow-sm absolute left-1/2 -translate-x-1/2 pointer-events-none ${
                        enabled ? 'border-[var(--am-accent)]' : 'border-[var(--am-border)]'
                      }`}
                      style={{ bottom: `calc(${pct}% - 7px)` }}
                    />
                    <input
                      type="range"
                      min={EQ_MIN_DB}
                      max={EQ_MAX_DB}
                      step={EQ_STEP_DB}
                      value={val}
                      aria-label={`${band.label} Hz`}
                      onChange={(e) => setBandGain(index, Number(e.target.value))}
                      onDoubleClick={() => setBandGain(index, 0)}
                      className="absolute w-32 h-7 -rotate-90 opacity-0 cursor-pointer"
                    />
                  </div>

                  <span className="text-[10px] font-medium text-[var(--am-text-muted)] tabular-nums leading-none">
                    {band.label}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </section>
    </div>
  )
}
