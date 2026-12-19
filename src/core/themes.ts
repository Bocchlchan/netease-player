export type ConcreteThemeMode = 'light' | 'dark' | 'christmas'

export type ThemeMode = 'system' | ConcreteThemeMode
export type ResolvedTheme = 'light' | 'dark'

export interface ThemePreset {
  id: ThemeMode
  label: string
  base: ResolvedTheme | 'system'
  preview: {
    bg: string
    topbar: string
    card: string
    accent: string
    text: string
  }
}

export const THEME_PRESETS: readonly ThemePreset[] = [
  {
    id: 'system',
    label: '跟随系统',
    base: 'system',
    preview: { bg: '#262629', topbar: '#f5f5f7', card: '#1c1c1e', accent: '#fa2d48', text: '#f5f5f7' },
  },
  {
    id: 'light',
    label: '浅色',
    base: 'light',
    preview: { bg: '#f5f5f7', topbar: '#ffffff', card: '#e7e7ec', accent: '#d61e3c', text: '#1d1d1f' },
  },
  {
    id: 'dark',
    label: '深色',
    base: 'dark',
    preview: { bg: '#161618', topbar: '#1e1e21', card: '#242426', accent: '#fa2d48', text: '#f5f5f7' },
  },
  {
    id: 'christmas',
    label: '圣诞夜',
    base: 'dark',
    preview: { bg: '#0c1311', topbar: '#131d19', card: '#1a2823', accent: '#c9384a', text: '#f5efe6' },
  },
] as const

const VALID_MODES = new Set<string>(THEME_PRESETS.map((t) => t.id))

export function normalizeThemeMode(raw: unknown): ThemeMode {
  return typeof raw === 'string' && VALID_MODES.has(raw) ? (raw as ThemeMode) : 'system'
}

export function getThemeLabel(mode: ThemeMode): string {
  return THEME_PRESETS.find((t) => t.id === mode)?.label ?? '跟随系统'
}

export function resolveThemeAttr(mode: ThemeMode, systemLight: boolean): ConcreteThemeMode {
  if (mode !== 'system') return mode
  return systemLight ? 'light' : 'dark'
}

export function resolveThemePolarity(mode: ThemeMode, systemLight: boolean): ResolvedTheme {
  const attr = resolveThemeAttr(mode, systemLight)
  const preset = THEME_PRESETS.find((t) => t.id === attr)
  return preset?.base === 'light' ? 'light' : 'dark'
}
