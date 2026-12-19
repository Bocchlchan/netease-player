import { createServer } from 'node:http'
import sirv from 'sirv'
import handleNetease from './netease.ts'
import { handleDownload, handleLyricScrape, handleTranslate } from './tools.ts'

if (process.env.RENDER && (process.env.CTUNES_SESSION_KEY?.length ?? 0) < 32) {
  throw new Error('CTUNES_SESSION_KEY must be configured on the service')
}

const files = sirv('dist', { etag: true, maxAge: 0 })
const server = createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; script-src 'self'; worker-src 'self' blob:")
  if (req.url === '/healthz') return res.end('ok')
  const pathname = new URL(req.url ?? '/', 'http://localhost').pathname
  if (
    pathname === '/api/netease' ||
    pathname === '/api/translate' ||
    pathname === '/api/lyrics' ||
    pathname === '/api/download'
  ) {
    const handler =
      pathname === '/api/netease'
        ? handleNetease
        : pathname === '/api/translate'
          ? handleTranslate
          : pathname === '/api/lyrics'
            ? handleLyricScrape
            : handleDownload
    void handler(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500)
      res.end()
    })
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405)
    return res.end()
  }
  files(req, res)
})
server.listen(Number(process.env.PORT ?? 3000), process.env.RENDER ? '0.0.0.0' : '127.0.0.1')
