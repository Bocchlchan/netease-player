import { handleNeteaseRequest } from './netease.ts'
import { handleDownloadRequest, handleLyricScrapeRequest, handleTranslateRequest } from './tools.ts'

export interface WorkerEnv {
  ASSETS: { fetch: (input: Request) => Promise<Response> }
  CTUNES_SESSION_KEY?: string
}

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; script-src 'self'; worker-src 'self' blob:",
}

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers)
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v)
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/healthz') {
      return withSecurityHeaders(
        new Response('ok', {
          status: 200,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }),
      )
    }
    if (
      url.pathname === '/api/netease' ||
      url.pathname === '/api/translate' ||
      url.pathname === '/api/lyrics' ||
      url.pathname === '/api/download'
    ) {
      try {
        const res =
          url.pathname === '/api/netease'
            ? await handleNeteaseRequest(request, {
                sessionKey: env.CTUNES_SESSION_KEY,
                allowDevKey: false,
              })
            : url.pathname === '/api/translate'
              ? await handleTranslateRequest(request, false)
              : url.pathname === '/api/lyrics'
                ? await handleLyricScrapeRequest(request, false)
                : await handleDownloadRequest(request)
        return withSecurityHeaders(res)
      } catch {
        return withSecurityHeaders(
          new Response(JSON.stringify({ error: '服务暂时不可用' }), {
            status: 500,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'private, no-store',
            },
          }),
        )
      }
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return withSecurityHeaders(new Response(null, { status: 405 }))
    }
    return withSecurityHeaders(await env.ASSETS.fetch(request))
  },
}
