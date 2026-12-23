import { fetchLatestRelease } from './release.ts'

export interface WorkerEnv {
  ASSETS: { fetch: (input: Request) => Promise<Response> }
}

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; script-src 'self'",
}

function withHeaders(res: Response): Response {
  const headers = new Headers(res.headers)
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v)
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  })
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/healthz') {
      return withHeaders(
        new Response('ok', {
          status: 200,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }),
      )
    }

    if (url.pathname === '/api/release') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return withHeaders(new Response(null, { status: 405 }))
      }
      const data = await fetchLatestRelease()
      return withHeaders(
        new Response(JSON.stringify(data), {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
          },
        }),
      )
    }

    if (
      url.pathname === '/download/latest' ||
      url.pathname === '/download/windows' ||
      url.pathname === '/download/macos-arm64' ||
      url.pathname === '/download/macos-x64'
    ) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return withHeaders(new Response(null, { status: 405 }))
      }
      const data = await fetchLatestRelease()
      const target =
        url.pathname === '/download/macos-arm64'
          ? (data.macArmUrl ?? data.releasesUrl)
          : url.pathname === '/download/macos-x64'
            ? (data.macX64Url ?? data.releasesUrl)
            : data.downloadUrl
      return withHeaders(
        new Response(null, {
          status: 302,
          headers: {
            Location: target,
            'Cache-Control': 'no-store',
          },
        }),
      )
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return withHeaders(new Response(null, { status: 405 }))
    }

    return withHeaders(await env.ASSETS.fetch(request))
  },
}
