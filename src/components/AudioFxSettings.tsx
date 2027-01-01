import { useState } from 'react'
import {
  getMasterSoundEffect,
  getOfficialSoundEffects,
  type OfficialSoundEffectItem,
} from '../api/netease'
import { AUDIO_FX_OPTIONS } from '../core/audioFx'
import { normalizeBand } from '../core/equalizer'
import { useAudioFxStore } from '../store/audioFxStore'
import { useEqualizerStore } from '../store/equalizerStore'
import { useListenTogetherStore } from '../store/listenTogetherStore'
import { usePlayerStore } from '../store/playerStore'
import { showToastMessage } from '../store/toastStore'
import { Switch } from './Switch'

const EQ_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]

export function AudioFxSettings() {
  const fxMode = useAudioFxStore((s) => s.mode)
  const reverbEnabled = useAudioFxStore((s) => s.reverbEnabled)
  const setFxMode = useAudioFxStore((s) => s.setMode)
  const setReverbEnabled = useAudioFxStore((s) => s.setReverbEnabled)
  const inRoom = useListenTogetherStore((s) => s.inRoom)
  const currentSongId = usePlayerStore((s) => s.currentSong?.id ?? 0)
  const [presets, setPresets] = useState<OfficialSoundEffectItem[]>([])
  const [loadingPresets, setLoadingPresets] = useState(false)
  const [applyingId, setApplyingId] = useState<number | null>(null)

  const applyEffect = async (item: OfficialSoundEffectItem) => {
    if (!window.electronAPI?.decodeSoundEffect || !item.link) {
      showToastMessage('当前环境不支持解析官方音效')
      return
    }
    setApplyingId(item.id)
    try {
      const decoded = await window.electronAPI.decodeSoundEffect({
        url: item.link,
        expectedMd5: item.md5 || undefined,
      })
      const cur = useEqualizerStore.getState().config
      const nextBands = EQ_FREQS.map((frequency, i) =>
        normalizeBand({
          enabled: true,
          frequency,
          gain: decoded.eqGains[i] ?? 0,
          type: i === 0 ? 'lowshelf' : i === 9 ? 'highshelf' : 'peaking',
          q: i === 0 || i === 9 ? 0.7 : 1.4,
        }),
      )
      useEqualizerStore.getState().apply({
        ...cur,
        enabled: true,
        preGain: Number.isFinite(decoded.preamp) ? decoded.preamp : cur.preGain,
        bands: nextBands,
      })
      setReverbEnabled(decoded.reverb)
      showToastMessage(`已应用音效：${item.name}`)
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : '应用音效失败')
    } finally {
      setApplyingId(null)
    }
  }

  const handleLoadPresets = async () => {
    if (loadingPresets) return
    setLoadingPresets(true)
    try {
      const list = await getOfficialSoundEffects()
      setPresets(list.slice(0, 12))
      if (list.length === 0) showToastMessage('未获取到可用官方音效')
    } catch {
      showToastMessage('获取官方音效失败')
    } finally {
      setLoadingPresets(false)
    }
  }

  const handleApplyMaster = async () => {
    if (!currentSongId || currentSongId <= 0) {
      showToastMessage('请先播放一首在线歌曲')
      return
    }
    setApplyingId(-1)
    try {
      const master = await getMasterSoundEffect(currentSongId)
      if (!master) {
        showToastMessage('当前歌曲暂无 AI 调音大师预设')
        return
      }
      await applyEffect(master)
    } finally {
      setApplyingId(null)
    }
  }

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
            <Switch
              checked={reverbEnabled}
              label="混响 Reverb"
              onToggle={() => {
                const next = !reverbEnabled
                setReverbEnabled(next)
                showToastMessage(next ? '已开启混响' : '已关闭混响')
              }}
            />
          </div>

          {window.electronAPI?.decodeSoundEffect && (
            <div className="px-4 py-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[13px] font-medium text-[var(--am-text-primary)]">
                    官方网易云音效
                  </div>
                  <div className="text-xs text-[var(--am-text-muted)] mt-0.5">
                    解析官方 NCAE 参数并同步至均衡器
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={applyingId !== null}
                    onClick={() => void handleApplyMaster()}
                    className="h-7 px-3 rounded-md bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-primary)] cursor-pointer disabled:opacity-50"
                  >
                    {applyingId === -1 ? '分析中…' : 'AI 调音大师'}
                  </button>
                  <button
                    type="button"
                    disabled={loadingPresets}
                    onClick={() => void handleLoadPresets()}
                    className="h-7 px-3 rounded-md bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-secondary)] cursor-pointer disabled:opacity-50"
                  >
                    {loadingPresets ? '加载中…' : presets.length > 0 ? '刷新列表' : '加载预设'}
                  </button>
                </div>
              </div>
              {presets.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {presets.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={applyingId !== null || !item.link}
                      onClick={() => void applyEffect(item)}
                      className="h-7 px-3 rounded-full text-xs border border-[var(--am-border-subtle)] bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] text-[var(--am-text-secondary)] hover:text-[var(--am-text-primary)] cursor-pointer disabled:opacity-50"
                    >
                      {applyingId === item.id ? '应用中…' : item.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

