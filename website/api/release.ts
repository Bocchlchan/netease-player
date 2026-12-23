export const REPO_URL = 'https://github.com/Bocchlchan/netease-player'
export const RELEASES_URL = `${REPO_URL}/releases`

const FALLBACK_VERSION = '2.0.35'
const FALLBACK_TAG = `v${FALLBACK_VERSION}`
const FALLBACK_EXE = `cTunes_${FALLBACK_VERSION}_x64-setup.exe`
const FALLBACK_SIZE = 3_569_931

export interface LatestRelease {
  tag: string
  version: string
  publishedAt: string
  htmlUrl: string
  downloadUrl: string
  fileName: string
  fileSize: number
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
  return {
    tag: FALLBACK_TAG,
    version: FALLBACK_VERSION,
    publishedAt: '2026-12-22T17:14:33Z',
    htmlUrl: `${RELEASES_URL}/tag/${FALLBACK_TAG}`,
    downloadUrl: `${RELEASES_URL}/download/${FALLBACK_TAG}/${FALLBACK_EXE}`,
    fileName: FALLBACK_EXE,
    fileSize: FALLBACK_SIZE,
    repoUrl: REPO_URL,
    releasesUrl: RELEASES_URL,
    fallback: true,
  }
}

function pickInstaller(assets: unknown): { name: string; size: number; url: string } | null {
  if (!Array.isArray(assets)) return null
  const list = (assets as RawAsset[])
    .map((a) => ({
      name: typeof a?.name === 'string' ? a.name : '',
      size: typeof a?.size === 'number' && Number.isFinite(a.size) ? a.size : 0,
      url: typeof a?.browser_download_url === 'string' ? a.browser_download_url : '',
    }))
    .filter((a) => a.name && a.url.startsWith('https://'))

  return (
    list.find((a) => /setup\.exe$/i.test(a.name)) ??
    list.find((a) => /\.exe$/i.test(a.name)) ??
    list.find((a) => /\.msi$/i.test(a.name)) ??
    null
  )
}

export async function fetchLatestRelease(fetcher: typeof fetch = fetch): Promise<LatestRelease> {
  const endpoint = 'https://api.github.com/repos/Bocchlchan/netease-player/releases?per_page=5'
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

    const release = (list as RawRelease[]).find(
      (r) => !r?.draft && !r?.prerelease && typeof r?.tag_name === 'string' && r.tag_name.trim(),
    )
    if (!release) return buildFallback()

    const tag = String(release.tag_name).trim()
    const installer = pickInstaller(release.assets)
    const htmlUrl =
      typeof release.html_url === 'string' && release.html_url.startsWith('https://')
        ? release.html_url
        : `${RELEASES_URL}/tag/${encodeURIComponent(tag)}`

    return {
      tag,
      version: tag.replace(/^v/i, ''),
      publishedAt: typeof release.published_at === 'string' ? release.published_at : '',
      htmlUrl,
      downloadUrl: installer?.url ?? htmlUrl,
      fileName: installer?.name ?? FALLBACK_EXE,
      fileSize: installer?.size ?? FALLBACK_SIZE,
      repoUrl: REPO_URL,
      releasesUrl: RELEASES_URL,
      fallback: false,
    }
  } catch {
    return buildFallback()
  }
}
