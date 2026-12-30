import { createServer, type IncomingMessage } from 'node:http'
import sirv from 'sirv'
import { api } from './rooms.ts'

const port = Number(process.env.PORT || 5173)
const host = '127.0.0.1'
const production = process.argv.includes('--production')
const http = createServer()
const serve = production
  ? sirv('dist', { single: true, etag: true })
  : (
      await (
        await import('vite')
      ).createServer({
        server: { middlewareMode: true, hmr: { server: http } },
        appType: 'spa',
      })
    ).middlewares
async function read(req: IncomingMessage) {
  let data = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    data += chunk
    if (data.length > 65536) throw Error('Request too large.')
  }
  const value = JSON.parse(data)
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected a JSON object.')
  return value
}
http.on('request', async (req, res) => {
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  if (![host + ':' + port, 'localhost:' + port].includes(req.headers.host ?? '')) {
    res.writeHead(403).end('Local access only')
    return
  }
  if (!req.url?.startsWith('/api/')) {
    if (production)
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; connect-src 'self' https://friendbot.stellar.org https://horizon-testnet.stellar.org https://soroban-testnet.stellar.org; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'",
      )
    serve(req, res)
    return
  }
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  if (
    req.method !== 'POST' ||
    req.headers['content-type'] !== 'application/json' ||
    (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)
  ) {
    res.writeHead(403).end(JSON.stringify({ error: 'Use a same-origin JSON request.' }))
    return
  }
  try {
    res.end(JSON.stringify(await api(req.url, await read(req))))
  } catch (error) {
    res
      .writeHead(400)
      .end(JSON.stringify({ error: error instanceof Error ? error.message : 'Request failed.' }))
  }
})
http.listen(port, host, () => console.log('Looplane · Stellar Testnet · http://' + host + ':' + port))
