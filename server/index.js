import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { attachRooms } from './rooms.js'

const dev = process.argv.includes('--dev')
const port = Number(process.env.PORT || 5173)
const host = process.env.HOST || '0.0.0.0'
const base = fileURLToPath(new URL('../dist/', import.meta.url))
const types = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.webp':'image/webp', '.svg':'image/svg+xml',
  '.woff2':'font/woff2', '.wasm':'application/wasm',
}
const compress = promisify(gzip)
const compressed = new Map()

async function serve(req, res) {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    const file = resolve(base, pathname === '/' ? 'index.html' : '.' + pathname)
    const ext = extname(file)
    if (!file.startsWith(resolve(base) + sep) || !types[ext] || !['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(404).end()
      return
    }
    const info = await stat(file)
    if (!info.isFile()) throw Error('Missing file')
    const etag = '"' + info.size + '-' + info.mtimeMs + '"'
    res.setHeader('Content-Type', types[ext])
    res.setHeader('ETag', etag)
    res.setHeader('Vary', 'Accept-Encoding')
    res.setHeader('Cache-Control', pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304).end()
      return
    }
    if (['.js','.html','.css','.svg'].includes(ext) && /\bgzip\b/.test(req.headers['accept-encoding'])) {
      if (compressed.get(file)?.etag !== etag) {
        compressed.set(file, { etag, data: readFile(file).then(data => compress(data)) })
      }
      const body = await compressed.get(file).data
      res.setHeader('Content-Encoding','gzip')
      res.setHeader('Content-Length', body.length)
      res.end(body)
    } else {
      res.setHeader('Content-Length', info.size)
      if (req.method === 'HEAD') res.end()
      else createReadStream(file).on('error', () => res.destroy()).pipe(res)
    }
  } catch {
    res.writeHead(404).end('Not found')
  }
}

const server = createServer()
if (dev) {
  const { createServer: createVite } = await import('vite')
  const vite = await createVite({ server: { middlewareMode: true, hmr: false } })
  server.on('request', vite.middlewares)
} else {
  await stat(resolve(base, 'index.html')).catch(() => {
    throw new Error('Build the game with npm run build before starting the production server.')
  })
  server.on('request', serve)
}
attachRooms(server, { publicOrigin: process.env.PUBLIC_ORIGIN })
server.listen(port, host, () => console.log('RIFT is listening on http://' + host + ':' + port))
