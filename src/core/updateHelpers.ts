import type { UpdateCheckResult } from '../api/types'

export function normalizeVersionString(raw?: string | null): string {
  return (raw ?? '').trim().replace(/^mac-/i, '').replace(/^[vV]+/, '')
}

export function buildInstallerFileName(version?: string | null): string {
  const clean = normalizeVersionString(version).replace(/[^0-9A-Za-z._-]/g, '_')
  return `cTunes_${clean || 'latest'}.dmg`
}

export function formatBytesMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB'
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function shouldAutoDownloadAndInstall(
  autoInstallEnabled: boolean,
  info: UpdateCheckResult | null,
  dismissedVersion: string | null,
): boolean {
  if (!autoInstallEnabled || !info || !info.ok || !info.hasUpdate || !info.downloadUrl) {
    return false
  }
  if (info.isDev) return false
  const latest = normalizeVersionString(info.latestVersion)
  if (!latest) return false
  if (dismissedVersion && normalizeVersionString(dismissedVersion) === latest) {
    return false
  }
  return true
}
