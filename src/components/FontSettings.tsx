import { useEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { ChevronDown, FileUp } from 'lucide-react'
import {
  chooseFont, fontStore, importFont, loadCloudFonts, resetFonts, type FontTarget,
} from '../store/fontStore'
import { showToastMessage } from '../store/toastStore'

const commonFonts = ['Microsoft YaHei', 'SimSun', 'SimHei', 'KaiTi', 'FangSong', 'Segoe UI', 'Arial']
const labels: Record<string, string> = {
  'Microsoft YaHei': '微软雅黑', SimSun: '宋体', SimHei: '黑体', KaiTi: '楷体', FangSong: '仿宋',
}
const buttonClass = 'text-xs font-medium cursor-pointer text-[var(--am-accent)] hover:underline'

function FontRow({ target, families }: { target: FontTarget; families: string[] }) {
  const value = useStore(fontStore, (state) => state.choices[target])
  const missing = useStore(fontStore, (state) => state.missing[target])
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const isUi = target === 'ui'
  const label = isUi ? '界面字体' : '歌词字体'
  const selected = value.startsWith('local:') ? value.slice(6) : ''
  const fileName = useStore(fontStore, (state) => state.files[target]?.name)

  async function handleImport(file?: File) {
    if (!file) return
    setBusy(true)
    try {
      await importFont(target, file)
      showToastMessage(label + '已更换')
    } catch (error) {
      showToastMessage(error instanceof Error && error.message.startsWith('请选择')
        ? error.message : '无法载入字体，请检查文件格式和可用空间')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <label htmlFor={'font-' + target} className="block text-[13px] font-medium">{label}</label>
        <p className="mt-1 text-[13px] text-[var(--am-text-secondary)]"
          style={{ fontFamily: isUi ? 'var(--am-font-ui)' : 'var(--am-font-lyrics)' }}>
          {isUi ? '音乐资料库 · cTunes 123' : '让旋律随风飘向远方'}
        </p>
        {missing && value === 'file' && <p className="text-xs text-[var(--am-accent)]">文件不可用，请重新导入</p>}
      </div>
      <div className="flex items-center gap-2">
        <div className="relative">
          <select
            id={'font-' + target}
            value={value}
            disabled={busy}
            onChange={(e) => chooseFont(target, e.target.value)}
            className="w-48 h-8 appearance-none truncate pl-3 pr-7 rounded-lg bg-[var(--am-bg-surface)] hover:bg-[var(--am-bg-surface-hover)] border border-[var(--am-border)] text-xs font-medium text-[var(--am-text-primary)] cursor-pointer focus-visible:outline-[var(--am-accent)] [&_option]:bg-[var(--am-bg-popover)]"
          >
            {!isUi && <option value="inherit">跟随界面字体</option>}
            <option value="auto">自动（云端苹方）</option>
            {fileName && <option value="file">{fileName}</option>}
            {selected && !families.includes(selected) && <option value={value}>{selected}</option>}
            {families.map((name) => (
              <option key={name} value={'local:' + name}>{labels[name] ?? name}</option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute top-2.5 right-2.5 w-3 h-3 text-[var(--am-text-muted)]" />
        </div>
        <button type="button" onClick={() => input.current?.click()} disabled={busy}
          aria-label={'导入' + label} title="导入 TTF、OTF、WOFF 或 WOFF2 字体，最大 32 MB"
          className="h-8 px-2.5 inline-flex gap-1 items-center rounded-lg border border-[var(--am-border)] text-xs text-[var(--am-text-secondary)] cursor-pointer hover:bg-[var(--am-bg-surface-hover)]">
          <FileUp className="w-3.5 h-3.5" />{busy ? '载入中' : '导入'}
        </button>
        <input type="file" ref={input} hidden accept=".ttf,.otf,.woff,.woff2" onChange={(e) => {
          void handleImport(e.target.files?.[0])
          e.target.value = ''
        }} />
      </div>
    </div>
  )
}

export function FontSettings() {
  const cloud = useStore(fontStore, (state) => state.cloud)
  const [families, setFamilies] = useState(commonFonts)
  useEffect(() => {
    if (!window.queryLocalFonts) return
    void window.queryLocalFonts().then((fonts) => {
      const names = new Set(fonts.map((font) => font.family).filter((name) => name && !name.startsWith('@')))
      if (!names.size) return
      const pinned = commonFonts.filter((name) => names.delete(name))
      setFamilies([...pinned, ...Array.from(names).sort((a, b) => a.localeCompare(b, 'zh-CN'))])
    }).catch(() => {
      // The file picker remains available when font enumeration isn't supported.
    })
  }, [])

  return (
    <>
      <FontRow target="ui" families={families} />
      <FontRow target="lyrics" families={families} />
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="text-[var(--am-text-muted)]" role="status">
          {cloud === 'ready' && '苹方已缓存，可离线使用'}
          {cloud === 'loading' && '正在从 GitHub 载入苹方，自动模式暂用微软雅黑'}
          {cloud === 'unavailable' && '自动模式使用微软雅黑，桌面客户端支持云端苹方'}
          {cloud === 'error' && (
            <>苹方载入失败，自动模式暂用微软雅黑
              <button className={buttonClass + ' ml-2'} onClick={() => void loadCloudFonts()}>重试</button>
            </>
          )}
          <p className="mt-1">歌词页和桌面歌词共用歌词字体</p>
        </div>
        <button className={buttonClass} onClick={resetFonts}>恢复默认字体</button>
      </div>
    </>
  )
}
