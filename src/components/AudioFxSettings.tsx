import { AUDIO_FX_OPTIONS } from '../core/audioFx'
import { useAudioFxStore } from '../store/audioFxStore'
import { useListenTogetherStore } from '../store/listenTogetherStore'
import { showToastMessage } from '../store/toastStore'

export function AudioFxSettings() {
  const fxMode = useAudioFxStore((s) => s.mode)
  const reverbEnabled = useAudioFxStore((s) => s.reverbEnabled)
  const setFxMode = useAudioFxStore((s) => s.setMode)
  const setReverbEnabled = useAudioFxStore((s) => s.setReverbEnabled)
  const inRoom = useListenTogetherStore((s) => s.inRoom)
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

    </div>
  )
}

