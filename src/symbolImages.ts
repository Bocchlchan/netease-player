import { invoke, isTauri } from '@tauri-apps/api/core'

export async function loadSymbolImages(names: string[]): Promise<Record<string, string>> {
  if (typeof window === 'undefined' || !isTauri() || !/Mac/.test(navigator.platform)) return {}
  return invoke<Record<string, string>>('desktop_symbols', { names }).catch(() => ({}))
}
