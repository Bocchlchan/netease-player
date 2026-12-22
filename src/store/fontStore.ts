import { isMac } from '../core/platform'
import { createStore } from 'zustand/vanilla'

export type FontTarget = 'ui' | 'lyrics'
type FontChoice = 'auto' | 'inherit' | 'file' | `local:${string}`
type FontSettings = Record<FontTarget, FontChoice>
type FontFiles = Partial<Record<FontTarget, { name: string; id: string }>>
const defaults: FontSettings = { ui: 'auto', lyrics: 'inherit' }
const storageKey = 'netease_player_fonts'
const fallback = '-apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif'
const cloudFamily = 'cTunes PingFang SC'
const imported = new Map<FontTarget, FontFace>()

function preferences() {
  const choices = { ...defaults }
  const files: FontFiles = {}
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '{}')
    for (const target of ['ui', 'lyrics'] as const) {
      const choice = saved?.[target]
      const file = saved?.files?.[target]
      if (typeof file?.name === 'string' && typeof file.id === 'string') files[target] = file
      if (typeof choice === 'string' && (choice === 'auto' ||
          (target === 'lyrics' && choice === 'inherit') ||
          (choice === 'file' && files[target]) || /^local:.+$/.test(choice))) {
        choices[target] = choice as FontChoice
      }
    }
  } catch {
    // Invalid or disabled storage should not prevent startup.
  }
  return { choices, files }
}

export const fontStore = createStore<{
  choices: FontSettings
  files: FontFiles
  cloud: 'loading' | 'ready' | 'error' | 'unavailable'
  missing: Partial<Record<FontTarget, boolean>>
}>(() => ({
  choices: defaults,
  files: {},
  cloud: isMac ? 'ready' : window.electronAPI?.prepareFonts ? 'loading' : 'unavailable',
  missing: {},
}))

function fontStack(target: FontTarget) {
  const { choices, cloud } = fontStore.getState()
  const choice = choices[target]
  if (choice === 'inherit') return 'var(--am-font-ui)'
  if (choice === 'auto') return !isMac && cloud === 'ready' ? `"${cloudFamily}", ${fallback}` : fallback
  if (choice === 'file') {
    const face = imported.get(target)
    return face ? `"${face.family}", ${fallback}` : fallback
  }
  return choice === 'local:Microsoft YaHei' ? fallback : JSON.stringify(choice.slice(6)) + ', ' + fallback
}

function apply() {
  const { style } = document.documentElement
  style.setProperty('--am-font-ui', fontStack('ui'))
  style.setProperty('--am-font-lyrics', fontStack('lyrics'))
  window.dispatchEvent(new Event('ctunes-font-change'))
}

const channel = new BroadcastChannel('ctunes-cloud-fonts')
channel.onmessage = () => {
  if (fontStore.getState().cloud === 'error') void loadCloudFonts()
}
let loading = false
export async function loadCloudFonts() {
  const prepare = window.electronAPI?.prepareFonts
  if (!prepare || loading || fontStore.getState().cloud === 'ready') return
  loading = true
  fontStore.setState({ cloud: 'loading' })
  try {
    const sources = await prepare()
    if (!sources?.length) throw new Error('Missing fonts')
    const faces = await Promise.all(sources.map(({ weight, ...source }) => {
      const data = 'url' in source ? `url("${source.url}")` : new Uint8Array(source.bytes)
      return new FontFace(cloudFamily, data, { weight }).load()
    }))
    for (const face of faces) document.fonts.add(face)
    fontStore.setState({ cloud: 'ready' })
    apply()
    channel.postMessage('ready')
  } catch {
    fontStore.setState({ cloud: 'error' })
  } finally {
    loading = false
  }
}

// Keep one imported file per slot locally. No filesystem paths or font data leave the device.
async function fontFile(target: FontTarget, bytes?: ArrayBuffer | null) {
  if (typeof indexedDB === 'undefined') return undefined
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('ctunes-fonts', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('files')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'))
  })
  try {
    return await new Promise<ArrayBuffer | undefined>((resolve, reject) => {
      const transaction = db.transaction('files', bytes === undefined ? 'readonly' : 'readwrite')
      const files = transaction.objectStore('files')
      const request =
        bytes === null ? files.delete(target) : bytes ? files.put(bytes, target) : files.get(target)
      const fail = () => reject(transaction.error ?? request.error ?? new Error('IndexedDB failed'))
      transaction.oncomplete = () => resolve(bytes instanceof ArrayBuffer ? bytes : request.result)
      transaction.onabort = fail
      transaction.onerror = fail
    })
  } finally {
    db.close()
  }
}

function replaceFace(target: FontTarget, face?: FontFace) {
  const previous = imported.get(target)
  if (previous) document.fonts.delete(previous)
  imported.delete(target)
  if (face) {
    document.fonts.add(face)
    imported.set(target, face)
  }
}

function save(choices: FontSettings, files = fontStore.getState().files) {
  localStorage.setItem(storageKey, JSON.stringify({ ...choices, files }))
  fontStore.setState({ choices, files })
  apply()
}

export function chooseFont(target: FontTarget, choice: string) {
  const { choices, files } = fontStore.getState()
  if (choice !== 'auto' && !(target === 'lyrics' && choice === 'inherit') &&
      !(choice === 'file' && files[target]) && !/^local:.+$/.test(choice)) return
  save({ ...choices, [target]: choice })
  if (choice === 'file' && !imported.has(target)) void restoreFile(target)
}

export function resetFonts() {
  replaceFace('ui')
  replaceFace('lyrics')
  fontStore.setState({ missing: {} })
  save(defaults, {})
  void fontFile('ui', null).catch(() => {})
  void fontFile('lyrics', null).catch(() => {})
}

export async function importFont(target: FontTarget, file: File) {
  if (!/\.(woff2?|otf|ttf)$/i.test(file.name) || file.size > 32 * 1024 * 1024) {
    throw new Error('请选择不超过 32 MB 的 TTF、OTF、WOFF 或 WOFF2 字体')
  }
  const bytes = await file.arrayBuffer()
  const face = await new FontFace('cTunes-' + target, bytes).load()
  await fontFile(target, bytes)
  replaceFace(target, face)
  const { choices, missing, files } = fontStore.getState()
  fontStore.setState({ missing: { ...missing, [target]: false } })
  save({ ...choices, [target]: 'file' }, {
    ...files, [target]: { name: file.name, id: crypto.randomUUID() },
  })
}

async function restoreFile(target: FontTarget) {
  const { choices, files } = fontStore.getState()
  if (choices[target] !== 'file') return
  try {
    const bytes = await fontFile(target)
    if (!bytes) throw new Error('Missing font')
    const face = await new FontFace('cTunes-' + target, bytes).load()
    const state = fontStore.getState()
    if (state.choices[target] !== 'file' || state.files[target]?.id !== files[target]?.id) return
    replaceFace(target, face)
    apply()
  } catch {
    const state = fontStore.getState()
    if (state.choices[target] !== 'file' || state.files[target]?.id !== files[target]?.id) return
    fontStore.setState(({ missing }) => ({ missing: { ...missing, [target]: true } }))
  }
}

function restore() {
  const { choices, files } = preferences()
  const previous = fontStore.getState().files
  fontStore.setState({ choices, files, missing: {} })
  for (const target of ['ui', 'lyrics'] as const) {
    if (files[target]?.id !== previous[target]?.id) replaceFace(target)
    if (!imported.has(target)) void restoreFile(target)
  }
  apply()
}

window.addEventListener('storage', (event) => {
  if (event.key === storageKey) restore()
})
window.addEventListener('online', () => {
  if (fontStore.getState().cloud === 'error') void loadCloudFonts()
})
restore()
void loadCloudFonts()
