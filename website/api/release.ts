export const REPO_URL = 'https://github.com/Bocchlchan/netease-player'
export const RELEASES_URL = `${REPO_URL}/releases`

const FALLBACK_VERSION = '2.0.35'
const FALLBACK_TAG = `v${FALLBACK_VERSION}`
const FALLBACK_WIN_EXE = `cTunes_${FALLBACK_VERSION}_x64-setup.exe`
const FALLBACK_WIN_SIZE = 3_569_931
const FALLBACK_MAC_ARM = `cTunes_${FALLBACK_VERSION}_aarch64.dmg`
const FALLBACK_MAC_X64 = `cTunes_${FALLBACK_VERSION}_x64.dmg`

export interface AssetInfo {
  name: string
  size: number
  url: string
}

export interface LatestRelease {
  tag: string
  version: string
  publishedAt: string
  htmlUrl: string
  downloadUrl: string
  fileName: string
  fileSize: number
  macArmUrl: string | null
  macArmName: string | null
  macX64Url: string | null
  macX64Name: string | null
  repoUrl: string
  releasesUrl: string
  fallback: boolean
}

interface RawAsset {
  name?: unknown
  size?: unknown
  browser_download_url?: unknown
}

interface RawRelease {
  tag_name?: unknown
  published_at?: unknown
  html_url?: unknown
  draft?: unknown
  prerelease?: unknown
  assets?: unknown
}

function buildFallback(): LatestRelease {
  const base = `${RELEASES_URL}/download/${FALLBACK_TAG}`
  return {
    tag: FALLBACK_TAG,
    version: FALLBACK_VERSION,
    publishedAt: '2026-12-22T17:14:33Z',
    htmlUrl: `${RELEASES_URL}/tag/${FALLBACK_TAG}`,
    downloadUrl: `${base}/${FALLBACK_WIN_EXE}`,
    fileName: FALLBACK_WIN_EXE,
    fileSize: FALLBACK_WIN_SIZE,
    macArmUrl: `${base}/${FALLBACK_MAC_ARM}`,
    macArmName: FALLBACK_MAC_ARM,
    macX64Url: `${base}/${FALLBACK_MAC_X64}`,
    macX64Name: FALLBACK_MAC_X64,
    repoUrl: REPO_URL,
    releasesUrl: RELEASES_URL,
    fallback: true,
  }
}

function normalizeAssets(assets: unknown): AssetInfo[] {
  if (!Array.isArray(assets)) return []
  return (assets as RawAsset[])
    .map((a) => ({
      name: typeof a?.name === 'string' ? a.name : '',
      size: typeof a?.size === 'number' && Number.isFinite(a.size) ? a.size : 0,
      url: typeof a?.browser_download_url === 'string' ? a.browser_download_url : '',
    }))
    .filter((a) => a.name && a.url.startsWith('https://'))
}

export async function fetchLatestRelease(fetcher: typeof fetch = fetch): Promise<LatestRelease> {
  const endpoint = 'https://api.github.com/repos/Bocchlchan/netease-player/releases?per_page=8'
  try {
    const init: RequestInit & { cf?: { cacheTtl: number; cacheEverything: boolean } } = {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'cTunes-Site/1.0',
      },
      cf: { cacheTtl: 300, cacheEverything: true },
    }
    const res = await fetcher(endpoint, init)
    if (!res.ok) return buildFallback()
    const list = (await res.json()) as unknown
    if (!Array.isArray(list)) return buildFallback()

    const releases = (list as RawRelease[]).filter(
      (r) => !r?.draft && !r?.prerelease && typeof r?.tag_name === 'string' && r.tag_name.trim(),
    )
    const release = releases[0]
    if (!release) return buildFallback()

    const tag = String(release.tag_name).trim()
    const assets = normalizeAssets(release.assets)
    const winAsset =
      assets.find((a) => /setup\.exe$/i.test(a.name)) ??
      assets.find((a) => /\.exe$/i.test(a.name)) ??
      assets.find((a) => /\.msi$/i.test(a.name)) ??
      null

    let macArm = assets.find((a) => /aarch64\.dmg$/i.test(a.name)) ?? null
    let macX64 = assets.find((a) => /x64\.dmg$/i.test(a.name)) ?? null

    if (!macArm || !macX64) {
      for (const prev of releases.slice(1)) {
        const prevAssets = normalizeAssets(prev.assets)
        if (!macArm) macArm = prevAssets.find((a) => /aarch64\.dmg$/i.test(a.name)) ?? null
        if (!macX64) macX64 = prevAssets.find((a) => /x64\.dmg$/i.test(a.name)) ?? null
        if (macArm && macX64) break
      }
    }

    const htmlUrl =
      typeof release.html_url === 'string' && release.html_url.startsWith('https://')
        ? release.html_url
        : `${RELEASES_URL}/tag/${encodeURIComponent(tag)}`

    return {
      tag,
      version: tag.replace(/^v/i, ''),
      publishedAt: typeof release.published_at === 'string' ? release.published_at : '',
      htmlUrl,
      downloadUrl: winAsset?.url ?? htmlUrl,
      fileName: winAsset?.name ?? FALLBACK_WIN_EXE,
      fileSize: winAsset?.size ?? FALLBACK_WIN_SIZE,
      macArmUrl: macArm?.url ?? null,
      macArmName: macArm?.name ?? null,
      macX64Url: macX64?.url ?? null,
      macX64Name: macX64?.name ?? null,
      repoUrl: REPO_URL,
      releasesUrl: RELEASES_URL,
      fallback: false,
    }
  } catch {
    return buildFallback()
  }
}
