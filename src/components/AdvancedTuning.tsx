import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Check, ChevronRight, Download, Eye, EyeOff, Folder, FolderOpen, Info, Minus, Plus, Redo2, RotateCcw, Save, Search, Sparkles, Undo2, Upload, X } from 'lucide-react'
import { automaticPreGain, autoEqualize, autoEqDefaults, clamp, eqResponse, exportConfig, fetchCurveLibrary, fetchHuiCurves, fetchHuiProducts, fetchRemoteCurve, fetchSharedConfig, type HuiItem, FILTER_TYPES, flatBands, flatConfig, frequencies, interpolate, MAX_BANDS, normalizeBand, outputGain, parseConfig, parseResponse, type EqBand, type EqConfig, type ResponsePoint } from '../core/equalizer'
import { useEqualizerStore } from '../store/equalizerStore'
import { showToastMessage } from '../store/toastStore'
import { useAnimatedPresence } from '../hooks/useAnimatedPresence'
import { MarqueeText } from './MarqueeText'
import { CustomSelect } from './CustomSelect'
import { SegmentedTabs } from './SegmentedTabs'

const button = 'tuning-button am-press'
const primaryButton = button + ' tuning-primary'
const input = 'tuning-input'
const flatResponse: ResponsePoint[] = [[20, 0], [20000, 0]]
type Curve = { name: string; points: ResponsePoint[] }
let workspace = {
  original: { name: 'Flat', points: flatResponse } as Curve,
  target: null as Curve | null,
  anchor: 500,
  level: 60,
  visible: [true, true, true],
  showLegend: true,
  includeGain: false,
  selected: '',
}
let curveLibrary: Awaited<ReturnType<typeof fetchCurveLibrary>> | null = null

function Switch({ checked, onToggle, label }: { checked: boolean; onToggle: () => void; label: string }) {
  return <button type="button" role="switch" aria-label={label} aria-checked={checked} onClick={onToggle} className={`w-9 h-5 rounded-full p-[2px] transition-colors duration-200 cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--am-accent-rgb),0.55)] ${checked ? 'bg-[var(--am-accent)]' : 'bg-[var(--am-switch-off)]'}`}>
    <span className={`block w-4 h-4 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.22)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${checked ? 'translate-x-4' : 'translate-x-0'}`} />
  </button>
}

function Numeric({ value, onChange, min, max, step, label, disabled = false }: { value: number; onChange: (n: number) => void; min: number; max: number; step: number; label: string; disabled?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null)
  return <input type="number" aria-label={label} min={min} max={max} step={step} disabled={disabled} className={`${input} w-full disabled:opacity-40`} value={draft ?? value} onFocus={() => setDraft(String(value))} onChange={e => setDraft(e.target.value)} onBlur={() => {
    if (draft !== null && draft.trim() && Number.isFinite(Number(draft))) onChange(clamp(Number(draft), min, max))
    setDraft(null)
  }} onKeyDown={e => {
    if (e.key === 'Enter') e.currentTarget.blur()
    if (e.key === 'Escape') setDraft(null)
  }} />
}

export function AdvancedTuning({ onClose }: { onClose: () => void }) {
  const { config, apply, past, future, undo, redo } = useEqualizerStore()
  const { bands, enabled, globalGain, preGain } = config
  const [library, setLibrary] = useState(curveLibrary)
  const [libraryError, setLibraryError] = useState(false)
  const [librarySection, setLibrarySection] = useState<'brand' | 'hui' | 'featured' | null>(null)
  const [profileOpen, setProfileOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [libraryType, setLibraryType] = useState<'original' | 'target'>('original')
  const [query, setQuery] = useState('')
  const [huiBrand, setHuiBrand] = useState('')
  const [huiProducts, setHuiProducts] = useState<HuiItem[]>([])
  const [huiProduct, setHuiProduct] = useState('')
  const [huiCurves, setHuiCurves] = useState<Curve[]>([])
  const [original, setOriginal] = useState(workspace.original)
  const [target, setTarget] = useState(workspace.target)
  const [anchor, setAnchor] = useState(workspace.anchor)
  const [level, setLevel] = useState(workspace.level)
  const [visible, setVisible] = useState(workspace.visible)
  const [showLegend, setShowLegend] = useState(workspace.showLegend)
  const [includeGain, setIncludeGain] = useState(workspace.includeGain)
  const [autoOpen, setAutoOpen] = useState(false)
  const [options, setOptions] = useState(autoEqDefaults)
  const [saved, setSaved] = useState<Record<string, EqConfig>>(() => {
    try { return JSON.parse(localStorage.getItem('netease_player_eq_profiles') || '{}') } catch { return {} }
  })
  const [temporary, setTemporary] = useState<EqConfig | null>(() => {
    try { const raw = localStorage.getItem('netease_player_eq_temporary'); return raw ? parseConfig(raw) : null } catch { return null }
  })
  const [shareUrl, setShareUrl] = useState('')
  const [name, setName] = useState('')
  const [selected, setSelected] = useState(workspace.selected)
  const root = useRef<HTMLElement>(null)
  const chart = useRef<HTMLCanvasElement>(null)
  const chartFrame = useRef<{ samples: { f: number; raw: number; adjusted: number; desired: number | null }[]; opacity: number[]; lo: number; hi: number } | null>(null)
  const importFile = useRef<HTMLInputElement>(null)
  const originalFile = useRef<HTMLInputElement>(null)
  const targetFile = useRef<HTMLInputElement>(null)
  const autoGain = useMemo(() => automaticPreGain(bands), [bands])
  const samples = useMemo(() => {
    const gain = includeGain ? outputGain(config) : 0
    return frequencies(360).map(f => {
      const raw = interpolate(original.points, f) - interpolate(original.points, anchor) + level
      const adjusted = raw + (enabled ? eqResponse(bands, f) + gain : 0)
      const desired = target ? interpolate(target.points, f) - interpolate(target.points, anchor) + level : null
      return { f, raw, adjusted, desired }
    })
  }, [original, target, anchor, level, config, bands, enabled, includeGain])
  const update = (next: Partial<EqConfig>) => apply({ ...config, ...next })
  const edit = (i: number, change: Partial<EqBand>) => update({ enabled: true, bands: bands.map((band, index) => i === index ? normalizeBand({ ...band, ...change }) : band) })

  useEffect(() => {
    const canvas = chart.current!
    const opacity = visible.map((value, i) => value && (i !== 2 || target) ? 1 : 0)
    const values = samples.flatMap(p => [visible[0] ? p.raw : level, visible[1] ? p.adjusted : level, opacity[2] && p.desired !== null ? p.desired : level])
    const end = {
      samples,
      opacity,
      lo: Math.max(level - 100, Math.floor(Math.min(level - 15, ...values) / 5) * 5),
      hi: Math.ceil(Math.max(level + 15, ...values) / 5) * 5,
    }
    const start = chartFrame.current ?? end
    const started = performance.now()
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180
    let frame = 0
    const draw = (now = performance.now()) => {
      const t = duration ? clamp((now - started) / duration, 0, 1) : 1
      const eased = 1 - (1 - t) ** 3
      const mix = (a: number, b: number) => a + (b - a) * eased
      const current = {
        samples: samples.map((point, i) => {
          const old = start.samples[i] ?? point
          return { f: point.f, raw: mix(old.raw, point.raw), adjusted: mix(old.adjusted, point.adjusted), desired: point.desired === null && old.desired === null ? null : mix(old.desired ?? point.desired ?? level, point.desired ?? old.desired ?? level) }
        }),
        opacity: end.opacity.map((value, i) => mix(start.opacity[i], value)),
        lo: mix(start.lo, end.lo),
        hi: mix(start.hi, end.hi),
      }
      chartFrame.current = current
      const { lo, hi } = current
      const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.max(1, window.devicePixelRatio || 1)
      const width = Math.round(w * dpr), height = Math.round(h * dpr)
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
      const ctx = canvas.getContext('2d')!
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const css = getComputedStyle(canvas)
      const accent = css.getPropertyValue('--am-accent').trim()
      const muted = css.getPropertyValue('--am-text-muted').trim()
      const secondary = css.getPropertyValue('--am-text-secondary').trim()
      const left = 56, right = w - 22, top = 23, bottom = h - 29
      const step = hi - lo > 60 ? 10 : 5
      const x = (f: number) => left + Math.log10(f / 20) / 3 * (right - left)
      const y = (v: number) => top + (hi - v) / (hi - lo) * (bottom - top)
      ctx.font = '12px system-ui'
      ctx.lineWidth = 1
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle'
      for (let db = Math.ceil(lo / step) * step; db <= hi; db += step) {
        ctx.strokeStyle = muted; ctx.globalAlpha = db === level ? 0.38 : 0.18
        ctx.setLineDash(db === level ? [] : [4, 4]); ctx.beginPath(); ctx.moveTo(left, y(db)); ctx.lineTo(right, y(db)); ctx.stroke(); ctx.setLineDash([])
        ctx.globalAlpha = 1; ctx.fillStyle = muted; ctx.fillText((db > 0 ? '+' : '') + String(db) + 'dB', left - 6, y(db))
      }
      ctx.textAlign = 'center'; ctx.textBaseline = 'top'
      ctx.strokeStyle = muted; ctx.globalAlpha = 0.12; ctx.setLineDash([4, 4])
      for (const decade of [10, 100, 1000, 10000]) {
        for (const multiple of [3, 4, 6, 7, 8, 9]) {
          const f = decade * multiple
          if (f <= 20 || f >= 20000) continue
          ctx.beginPath(); ctx.moveTo(x(f), top); ctx.lineTo(x(f), bottom); ctx.stroke()
        }
      }
      ctx.globalAlpha = 1; ctx.setLineDash([])
      for (const f of [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) {
        ctx.strokeStyle = muted; ctx.globalAlpha = 0.16
        ctx.beginPath(); ctx.moveTo(x(f), top); ctx.lineTo(x(f), bottom); ctx.stroke()
        ctx.globalAlpha = 1; ctx.fillStyle = muted; ctx.fillText(f >= 1000 ? f / 1000 + 'kHz' : f + 'Hz', x(f), bottom + 7)
      }
      ctx.save(); ctx.beginPath(); ctx.rect(left, top, right-left, bottom-top); ctx.clip()
      for (const [i, key, color] of [[0, 'raw', muted], [2, 'desired', secondary], [1, 'adjusted', accent]] as const) {
        if (current.opacity[i] < 0.002) continue
        ctx.globalAlpha = current.opacity[i]
        ctx.strokeStyle = color; ctx.lineWidth = i === 1 ? 2.2 : 1.5
        ctx.setLineDash(i === 2 ? [5, 4] : [])
        ctx.beginPath()
        current.samples.forEach((p, j) => {
          const v = p[key]
          if (v === null) return
          if (j === 0) ctx.moveTo(x(p.f), y(v))
          else ctx.lineTo(x(p.f), y(v))
        })
        ctx.stroke()
      }
      ctx.restore()
      if (t < 1) frame = requestAnimationFrame(draw)
    }
    const redraw = () => { cancelAnimationFrame(frame); draw() }
    const resize = new ResizeObserver(redraw)
    resize.observe(canvas)
    const theme = new MutationObserver(redraw)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] })
    draw()
    return () => { cancelAnimationFrame(frame); resize.disconnect(); theme.disconnect() }
  }, [samples, visible, target, level])

  useEffect(() => {
    const scrollers = Array.from(root.current!.querySelectorAll<HTMLElement>('[data-fade-axis]'))
    const updateEdges = (element: HTMLElement) => {
      const horizontal = element.dataset.fadeAxis === 'x'
      const offset = horizontal ? element.scrollLeft : element.scrollTop
      const remaining = horizontal ? element.scrollWidth - element.clientWidth - offset : element.scrollHeight - element.clientHeight - offset
      const startWidth = horizontal ? Math.min(76, element.clientWidth * 0.2) : 14
      const endWidth = horizontal ? Math.min(112, element.clientWidth * 0.27) : 20
      element.style.setProperty('--fade-start', `${clamp(offset, 0, startWidth)}px`)
      element.style.setProperty('--fade-end', `${clamp(remaining, 0, endWidth)}px`)
    }
    const cleanups = scrollers.map(element => {
      const update = () => updateEdges(element)
      const resize = new ResizeObserver(update)
      const observeChildren = () => {
        resize.disconnect()
        resize.observe(element)
        for (const child of element.children) resize.observe(child)
        update()
      }
      const mutations = new MutationObserver(observeChildren)
      mutations.observe(element, { childList: true, subtree: true })
      observeChildren()
      element.addEventListener('scroll', update, { passive: true })
      return () => { resize.disconnect(); mutations.disconnect(); element.removeEventListener('scroll', update) }
    })
    return () => cleanups.forEach(cleanup => cleanup())
  }, [])

  useEffect(() => {
    if (!curveLibrary) void fetchCurveLibrary().then(data => { curveLibrary = data; setLibrary(data) }).catch(() => setLibraryError(true))
  }, [])

  useEffect(() => {
    workspace = { original, target, anchor, level, visible, showLegend, includeGain, selected }
  }, [original, target, anchor, level, visible, showLegend, includeGain, selected])

  async function readCurve(file: File, type: 'original' | 'target') {
    try {
      const curve = { name: file.name.replace(/\.[^.]+$/, ''), points: parseResponse(await file.text()) }
      if (type === 'original') setOriginal(curve)
      else setTarget(curve)
    } catch (error) { showToastMessage(String(error)) }
  }

  function saveProfile() {
    const key = name.trim() || selected
    if (!key) { showToastMessage('请输入配置名称'); return }
    const next = { ...saved, [key]: config }
    localStorage.setItem('netease_player_eq_profiles', JSON.stringify(next))
    setSaved(next); setSelected(key); setName('')
    showToastMessage('已保存调音配置')
  }

  function download(format: 'txt' | 'json') {
    const blob = new Blob([format === 'txt' ? exportConfig(config) : JSON.stringify(config, null, 2)], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url; link.download = `${selected || 'EQ'}.${format}`; link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const selectCurve = async (curve: NonNullable<typeof library>['original'][number]) => {
    try {
      const data = await fetchRemoteCurve(curve)
      if (libraryType === 'original') setOriginal(data)
      else setTarget(data)
    } catch (error) { showToastMessage(String(error)) }
  }
  const matches = (label: string) => label.toLowerCase().includes(query.toLowerCase())
  const remoteCurves = library?.[libraryType] ?? []
  const brandCurves = remoteCurves.filter(c => libraryType === 'original' || !c.tags.includes('standard'))
  const otherCurves = remoteCurves.filter(c => libraryType === 'target' ? c.tags.includes('standard') : c.tags.length === 0)
  const activeCurves = [original.name, original.name + '（均衡化）', target?.name]
  const curveColors = ['var(--am-text-muted)', 'var(--am-accent)', 'var(--am-text-secondary)']
  const addBand = () => update({ bands: [...bands, { ...flatBands(1)[0], frequency: 1000 }] })

  return <section ref={root} className="tuning-workspace">
    <header className="tuning-header">
      <div className="flex items-center gap-3">
        <span className="font-semibold text-[13px]">高级调音台</span>
        <button className="tuning-quiet" onClick={onClose}><ArrowLeft size={14} /> 返回播放器</button>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs text-[var(--am-text-muted)]">本机音频输出</span>
        <Switch checked={enabled} onToggle={() => update({ enabled: !enabled })} label="启用高级调音台" />
      </div>
    </header>

    <aside className="tuning-sidebar">
      <div className="tuning-library">
        <div className="tuning-search"><Search size={15} /><input placeholder="搜索频响数据..." aria-label="搜索频响数据" value={query} onChange={e => setQuery(e.target.value)} /></div>
        <SegmentedTabs
          items={[{ value: 'original', label: '原始频响' }, { value: 'target', label: '目标频响' }] as const}
          value={libraryType}
          onChange={type => { setLibraryType(type); setLibrarySection(null) }}
          ariaLabel="频响类别"
          size="sm"
          className="w-full [&>button]:flex-1"
        />
        <div className="tuning-tree" data-fade-axis="y">
          {libraryError && <button className="tuning-button w-full" onClick={async () => {
            try { curveLibrary = await fetchCurveLibrary(); setLibrary(curveLibrary); setLibraryError(false) } catch (error) { showToastMessage(String(error)) }
          }}>重新加载频响数据</button>}
          {(['brand', 'hui', 'featured'] as const).map(section => {
            const label = section === 'brand' ? '品牌' : section === 'hui' ? 'HuiHiFi' : libraryType === 'original' ? '精选频响' : '标准频响'
            const curves = section === 'brand' ? brandCurves : otherCurves
            const count = section === 'hui' ? library?.hui.length : curves.filter(c => matches(c.name)).length
            return <div key={section} className="tuning-folder">
              <button className="tuning-folder-heading" aria-expanded={librarySection === section} onClick={() => setLibrarySection(librarySection === section ? null : section)}>
                <ChevronRight size={14} className={librarySection === section ? 'rotate-90' : ''} /><span className="flex-1 text-left">{label}</span><span className="font-normal text-[var(--am-text-muted)]">{count || ''}</span>{librarySection === section ? <FolderOpen size={14} className="text-[var(--am-text-muted)]" /> : <Folder size={14} className="text-[var(--am-text-muted)]" />}
              </button>
              <Disclosure open={librarySection === section}>{section === 'hui' ? <div className="tuning-folder-items">
                {library?.hui.filter(c => matches(c.title) || c.uuid === huiBrand).map(brand => <div key={brand.uuid}>
                  <button className="tuning-item" onClick={async () => {
                    const id = brand.uuid === huiBrand ? '' : brand.uuid
                    setHuiBrand(id); setHuiProducts([]); setHuiProduct(''); setHuiCurves([])
                    if (id) try { setHuiProducts(await fetchHuiProducts(id)) } catch (error) { showToastMessage(String(error)) }
                  }}><ChevronRight size={12} className={huiBrand === brand.uuid ? 'rotate-90' : ''} />{brand.title}</button>
                  <Disclosure open={huiBrand === brand.uuid}><div className="pl-3">
                    {huiProducts.map(product => <div key={product.uuid}>
                      <button className="tuning-item" onClick={async () => {
                        const id = product.uuid === huiProduct ? '' : product.uuid
                        setHuiProduct(id); setHuiCurves([])
                        if (id) try { setHuiCurves(await fetchHuiCurves(id)) } catch (error) { showToastMessage(String(error)) }
                      }}><ChevronRight size={12} className={huiProduct === product.uuid ? 'rotate-90' : ''} />{product.title}</button>
                      <Disclosure open={huiProduct === product.uuid}><div className="pl-3">{huiCurves.map((curve, i) => <button className="tuning-item" key={i} onClick={() => libraryType === 'original' ? setOriginal(curve) : setTarget(curve)}>{curve.name}</button>)}</div></Disclosure>
                    </div>)}
                  </div></Disclosure>
                </div>)}
              </div> : <div className="tuning-folder-items">
                {curves.filter(c => matches(c.name)).map(curve => <button className="tuning-item" key={curve.uuid} onClick={() => void selectCurve(curve)}>{curve.name}</button>)}
                {!curves.length && <button className="tuning-item" onClick={() => libraryType === 'original' ? setOriginal({ name: 'Flat', points: flatResponse }) : setTarget({ name: 'Flat Target', points: flatResponse })}>Flat</button>}
              </div>}</Disclosure>
            </div>
          })}
        </div>
        <button className={`${button} w-full`} onClick={() => (libraryType === 'original' ? originalFile : targetFile).current?.click()}><Upload size={13} /> 上传{libraryType === 'original' ? '原始' : '目标'}频响</button>
        <input ref={originalFile} type="file" accept=".txt,.csv,.frd" hidden onChange={e => { if (e.target.files?.[0]) void readCurve(e.target.files[0], 'original'); e.target.value = '' }} />
        <input ref={targetFile} type="file" accept=".txt,.csv,.frd" hidden onChange={e => { if (e.target.files?.[0]) void readCurve(e.target.files[0], 'target'); e.target.value = '' }} />
      </div>
      <div className="tuning-curves" data-fade-axis="y">
        <div className="flex items-center justify-between px-3 py-2">
          <span className="font-semibold text-[11px] text-[var(--am-text-muted)]">频响曲线</span>
          <button className="tuning-icon" title="添加平坦频响" aria-label="添加平坦频响" onClick={() => libraryType === 'original' ? setOriginal({ name: 'Flat', points: flatResponse }) : setTarget({ name: 'Flat Target', points: flatResponse })}><Plus size={15} /></button>
        </div>
        <div className="px-2 pb-2 space-y-0.5">
          {activeCurves.map((label, i) => <Disclosure open={!!label} key={i}>{label && <div className="tuning-curve" data-visible={visible[i]}>
            <span className="tuning-curve-dot" style={{ background: curveColors[i] }} />
            <div className="min-w-0 flex-1" title={label}><MarqueeText watchKey={label} fadePx={12}>{label}</MarqueeText></div>
            <button className="tuning-icon" aria-label={`${visible[i] ? '隐藏' : '显示'} ${label}`} onClick={() => setVisible(v => v.map((item, index) => i === index ? !item : item))}>{visible[i] ? <Eye size={14} /> : <EyeOff size={14} />}</button>
            <button className="tuning-icon" aria-label={`移除 ${label}`} disabled={i === 1 || (i === 0 && original.name === 'Flat')} onClick={() => i === 0 ? setOriginal({ name: 'Flat', points: flatResponse }) : setTarget(null)}><X size={13} /></button>
          </div>}</Disclosure>)}
        </div>
      </div>
    </aside>

    <div className="tuning-main" data-fade-axis="y">
      <div className="tuning-chart-area">
        <div className="tuning-chart-toolbar">
          <div className="flex items-center gap-2 text-xs whitespace-nowrap"><span>标准化</span>
            <div className="tuning-unit"><Numeric value={level} onChange={setLevel} min={0} max={120} step={1} label="标准化声压" /><span>dB</span></div>
            <div className="tuning-unit"><Numeric value={anchor} onChange={setAnchor} min={20} max={20000} step={1} label="标准化频率" /><span>Hz</span></div>
            <button className="tuning-icon" aria-label="恢复默认（60 dB / 500 Hz）" disabled={anchor === 500 && level === 60} onClick={() => { setAnchor(500); setLevel(60) }}><RotateCcw size={14} /></button>
          </div>
          <div className="flex items-center gap-2 text-xs whitespace-nowrap">
            <span>预增益</span>
            <div className="tuning-unit"><Numeric label="预增益" value={preGain ?? autoGain} min={-128} max={0} step={0.1} disabled={preGain === null} onChange={preGain => update({ preGain })} /><span>dB</span></div>
            <button className="tuning-icon" title="显示预增益" aria-label="显示预增益" aria-pressed={includeGain} onClick={() => setIncludeGain(!includeGain)}>{includeGain ? <EyeOff size={14} /> : <Eye size={14} />}</button>
            <label className="flex items-center gap-1"><input type="checkbox" checked={preGain === null} onChange={e => update({ preGain: e.target.checked ? null : autoGain })} />自动</label>
          </div>
          <button className="tuning-quiet" onClick={() => setHelpOpen(true)}><Info size={14} /> 参数说明</button>
          <div className="flex-1" />
          <button className="tuning-icon" disabled={!past.length} onClick={undo} aria-label="撤销" title="撤销"><Undo2 size={18} /></button>
          <button className="tuning-icon" disabled={!future.length} onClick={redo} aria-label="重做" title="重做"><Redo2 size={18} /></button>
        </div>
        <div className="tuning-chart">
          <canvas ref={chart} aria-label="频响曲线" />
          <div className="tuning-legend">
            <button className="flex items-center gap-6 justify-between w-full" onClick={() => setShowLegend(!showLegend)}>图例<ChevronRight size={13} className={showLegend ? 'rotate-90' : ''} /></button>
            <Disclosure open={showLegend}><div className="space-y-2 pt-2">
              {activeCurves.map((label, i) => label && <button key={i} className={`flex items-center gap-2 text-left ${visible[i] ? '' : 'opacity-40'}`} onClick={() => setVisible(v => v.map((item, index) => i === index ? !item : item))}><span className="w-1 h-3 rounded-full" style={{ background: curveColors[i] }} />{label}</button>)}
            </div></Disclosure>
          </div>
        </div>
      </div>

      <div className="tuning-frequency-bar">
        {['超低频', '低频', '中低频', '中频', '中高频', '高频', '超高频'].map(label => <span key={label}>{label}</span>)}
        <CustomSelect
          ariaLabel="已保存配置"
          value={selected}
          options={[{ value: '', label: '默认' }, ...Object.keys(saved).map(key => ({ value: key, label: key }))]}
          onChange={value => { setSelected(value); if (saved[value]) apply(saved[value]) }}
          className="w-28"
          align="right"
        />
      </div>

      <div className="tuning-mixer">
        <div className="tuning-row-labels">
          <span>滤波器</span><span>增益</span><span>频率</span><span>Q 值</span>
        </div>
        <div className="tuning-bands" data-fade-axis="x">
          {bands.map((band, i) => <div className="tuning-band" data-enabled={band.enabled} key={i}>
            <CustomSelect
              ariaLabel={`滤波器 ${i + 1} 类型`}
              className="w-full"
              value={band.type}
              options={FILTER_TYPES.map(type => ({ value: type.value, label: ({ peaking: '峰值滤波器', lowpass: '低通滤波器', highpass: '高通滤波器', lowshelf: '低频搁架滤波器', highshelf: '高频搁架滤波器' })[type.value] }))}
              onChange={type => edit(i, { type })}
            />
            <div className="tuning-gain">
              <div className="flex justify-end items-center gap-1"><button className="tuning-icon" disabled={bands.length <= 1} aria-label={`删除滤波器 ${i + 1}`} onClick={() => update({ bands: bands.filter((_, index) => i !== index) })}><X size={13} /></button><Switch checked={band.enabled} onToggle={() => edit(i, { enabled: !band.enabled })} label={`滤波器 ${i + 1} 启用`} /></div>
              <div className="tuning-slider-wrap">
                <input type="range" className="am-volume-slider tuning-slider" aria-label={`滤波器 ${i + 1} 增益滑块`} min={-18} max={12} step={0.1} value={band.gain} disabled={!band.enabled || band.type === 'lowpass' || band.type === 'highpass'} onChange={e => edit(i, { gain: Number(e.target.value) })} style={{ background: `linear-gradient(to right, var(--am-accent) ${(band.gain + 18) / 30 * 100}%, var(--am-slider-track) 0)` }} />
              </div>
              <Stepper label={`滤波器 ${i + 1} 增益`} value={band.gain} min={-18} max={12} step={0.1} disabled={band.type === 'lowpass' || band.type === 'highpass'} onChange={gain => edit(i, { gain })} unit="dB" />
            </div>
            <Stepper label={`滤波器 ${i + 1} 频率`} value={band.frequency} min={20} max={20000} step={1} onChange={frequency => edit(i, { frequency })} />
            <Stepper label={`滤波器 ${i + 1} Q 值`} value={band.q} min={0.1} max={10} step={0.01} onChange={q => edit(i, { q })} />
          </div>)}
          <button className="tuning-add-band" disabled={bands.length >= MAX_BANDS} onClick={addBand}><Plus size={17} /> 添加滤波器</button>
        </div>
        <div className="tuning-global">
          <span>全局增益</span>
          <div className="tuning-slider-wrap">
            <input type="range" aria-label="全局增益滑块" className="am-volume-slider tuning-slider" min={-18} max={0} step={0.1} value={globalGain} disabled={config.globalGainEnabled === false} onChange={e => update({ globalGain: Number(e.target.value) })} style={{ background: `linear-gradient(to right, var(--am-accent) ${(globalGain + 18) / 18 * 100}%, var(--am-slider-track) 0)` }} />
          </div>
          <div className="tuning-unit"><Numeric label="全局增益" value={globalGain} min={-18} max={0} step={0.1} disabled={config.globalGainEnabled === false} onChange={globalGain => update({ globalGain })} /><span>dB</span></div>
          <span>启用</span><Switch checked={config.globalGainEnabled !== false} label="启用全局增益" onToggle={() => update({ globalGainEnabled: config.globalGainEnabled === false })} />
        </div>
        <div className="tuning-actions">
          <button className={button} onClick={() => apply(flatConfig())}><RotateCcw size={13} /> 重置</button>
          <button className={button} onClick={() => { localStorage.setItem('netease_player_eq_temporary', JSON.stringify(config)); setTemporary(config); showToastMessage('已暂存 EQ') }}><Save size={13} /> 暂存 EQ</button>
          <button className={button} disabled={!temporary} onClick={() => { if (temporary) apply(temporary) }}><Undo2 size={13} /> 恢复暂存</button>
          <button className={button} onClick={() => { if (!target) { showToastMessage('请先添加目标频响'); return } setAutoOpen(true) }}><Sparkles size={13} /> 自动 EQ</button>
          <button className={button} onClick={() => setProfileOpen(true)}><Save size={13} /> 保存配置</button>
          <button className={button} onClick={() => setImportOpen(true)}><Upload size={13} /> 导入配置</button>
          <button className={button} onClick={() => setExportOpen(true)}><Download size={13} /> 导出配置</button>
          <button className={primaryButton} onClick={() => { update({ enabled: true }); showToastMessage('已应用调音配置') }}><Check size={13} /> 应用配置</button>
          <input ref={importFile} type="file" accept=".txt,.json" hidden onChange={async e => {
            const file = e.target.files?.[0]; e.target.value = ''
            if (!file) return
            try { apply(parseConfig(await file.text())); setImportOpen(false); showToastMessage('已导入调音配置') } catch (error) { showToastMessage(String(error)) }
          }} />
        </div>
      </div>
    </div>

    <TuningDialog open={autoOpen && !!target} title="自动 EQ" onClose={() => setAutoOpen(false)}>
      <div className="grid grid-cols-2 gap-3 text-xs text-[var(--am-text-muted)]">
        {([
          ['filterCount', '滤波器数量', 1, MAX_BANDS, 1], ['minFreq', '最低频率', 20, 20000, 1], ['maxFreq', '最高频率', 20, 20000, 1],
          ['minQ', '最小 Q', 0.1, 10, 0.01], ['maxQ', '最大 Q', 0.1, 10, 0.01],
          ['minGain', '最小增益', -18, 12, 0.1], ['maxGain', '最大增益', -18, 12, 0.1], ['smoothN', '倍频程平滑', 0, 48, 1], ['precision', '精度', 1, 3, 1],
        ] as const).map(([key, label, min, max, step]) => <label key={key} className="space-y-1"><span>{label}</span><Numeric value={options[key]} min={min} max={max} step={step} label={label} onChange={value => setOptions(o => ({ ...o, [key]: value }))} /></label>)}
      </div>
      <div className="flex justify-between items-center gap-3 text-xs"><label className="flex items-center gap-1"><input type="checkbox" checked={options.fillValley} onChange={e => setOptions(o => ({ ...o, fillValley: e.target.checked }))} />填补谷值</label><button className={primaryButton} onClick={() => {
        if (options.minFreq >= options.maxFreq || options.minGain > options.maxGain || options.minQ > options.maxQ) { showToastMessage('请检查自动 EQ 参数范围'); return }
        update({ bands: autoEqualize(original.points, target!.points, anchor, options), enabled: true, globalGain: 0, preGain: null })
        setAutoOpen(false)
      }}>计算并应用</button></div>
    </TuningDialog>
    <TuningDialog open={profileOpen} title="保存配置" onClose={() => setProfileOpen(false)}>
      <input className={`${input} w-full`} placeholder="配置名称" aria-label="配置名称" value={name} onChange={e => setName(e.target.value)} />
      <div className="flex justify-end gap-2">
        <button className={button} disabled={!selected} onClick={() => { const next = { ...saved }; delete next[selected]; localStorage.setItem('netease_player_eq_profiles', JSON.stringify(next)); setSaved(next); setSelected('') }}>删除选中配置</button>
        <button className={primaryButton} onClick={() => { if (!name.trim() && !selected) { showToastMessage('请输入配置名称'); return } saveProfile(); setProfileOpen(false) }}>保存</button>
      </div>
    </TuningDialog>
    <TuningDialog open={importOpen} title="导入配置" onClose={() => setImportOpen(false)}>
      <button className={button} onClick={() => importFile.current?.click()}><Upload size={15} /> 从文件导入</button>
      <input className={`${input} w-full`} placeholder="moondrop:// 配置分享链接" aria-label="配置分享链接" value={shareUrl} onChange={e => setShareUrl(e.target.value)} />
      <button className={primaryButton} disabled={!shareUrl.trim()} onClick={async () => {
        try { apply(await fetchSharedConfig(shareUrl)); setShareUrl(''); setImportOpen(false); showToastMessage('已导入分享配置') } catch (error) { showToastMessage(String(error)) }
      }}>从链接导入</button>
    </TuningDialog>
    <TuningDialog open={exportOpen} title="导出配置" onClose={() => setExportOpen(false)}>
      <button className={button} onClick={() => { download('txt'); setExportOpen(false) }}><Download size={14} /> 导出 TXT</button>
      <button className={button} onClick={() => { download('json'); setExportOpen(false) }}><Download size={14} /> 导出 JSON</button>
    </TuningDialog>
    <TuningDialog open={helpOpen} title="参数说明" onClose={() => setHelpOpen(false)}>
      <dl className="space-y-3 text-xs leading-relaxed">
        <div><dt className="font-semibold">标准化</dt><dd className="text-[var(--am-text-muted)]">将频响曲线在指定频率处对齐到相同声压。</dd></div>
        <div><dt className="font-semibold">预增益</dt><dd className="text-[var(--am-text-muted)]">自动补偿均衡器的峰值增益，保留输出余量。</dd></div>
        <div><dt className="font-semibold">频率 / 增益 / Q 值</dt><dd className="text-[var(--am-text-muted)]">设置滤波器中心或截止频率、提升或衰减幅度、滤波器带宽。</dd></div>
        <div><dt className="font-semibold">全局增益</dt><dd className="text-[var(--am-text-muted)]">对均衡后的全部频率进行统一音量调整。</dd></div>
      </dl>
    </TuningDialog>
  </section>
}

function Disclosure({ open, children }: { open: boolean; children: ReactNode }) {
  const { rendered } = useAnimatedPresence(open, 230)
  const [content, setContent] = useState(children)
  if (open && content !== children) setContent(children)
  return <div className="tuning-disclosure" data-open={open} inert={!open}>
    <div className="tuning-disclosure-inner">{rendered && (open ? children : content)}</div>
  </div>
}

function TuningDialog({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const { rendered, closing } = useAnimatedPresence(open)
  useEffect(() => {
    if (!open) return
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose() }
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [open, onClose])
  if (!rendered) return null
  return <div className={`tuning-dialog-backdrop ${closing ? 'am-modal-backdrop-exit' : 'am-modal-backdrop'}`} onClick={onClose} inert={closing}>
    <div className={`tuning-dialog ${closing ? 'am-modal-card-exit' : 'am-modal-card'}`} role="dialog" aria-modal="true" aria-label={title} onClick={event => event.stopPropagation()}>
      <div className="tuning-dialog-heading">{title}<button className="tuning-icon am-press" onClick={onClose} aria-label="关闭"><X size={16} /></button></div>
      {children}
    </div>
  </div>
}

function Stepper({ value, label, min, max, step, onChange, disabled = false, unit }: { value: number; label: string; min: number; max: number; step: number; onChange: (value: number) => void; disabled?: boolean; unit?: string }) {
  return <div className="tuning-stepper">
    <button aria-label={`减少${label}`} disabled={disabled || value <= min} onClick={() => onChange(clamp(Number((value - step).toFixed(2)), min, max))}><Minus size={13} /></button>
    <Numeric value={value} label={label} min={min} max={max} step={step} onChange={onChange} disabled={disabled} />
    {unit && <span>{unit}</span>}
    <button aria-label={`增加${label}`} disabled={disabled || value >= max} onClick={() => onChange(clamp(Number((value + step).toFixed(2)), min, max))}><Plus size={13} /></button>
  </div>
}
