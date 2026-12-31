// Esquema app:// que sirve la interfaz, las fuentes y los videos abiertos desde un mismo origen.
import { protocol } from 'electron'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { Readable } from 'node:stream'
import { emojiDir, fontsDir } from './paths'

export const ORIGIN = 'app://subsub'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/mp4',
  '.webm': 'video/webm'
}

const media = new Map<string, string>()

export function registerMedia(id: string, path: string): string {
  media.set(id, path)
  return `${ORIGIN}/media/${id}?v=${Date.now()}`
}

export const registerScheme = () =>
  protocol.registerSchemesAsPrivileged([
    { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }
  ])

const headers = (extra: Record<string, string>) => ({
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'Access-Control-Allow-Origin': '*',
  ...extra
})

async function serve(path: string, range: string | null): Promise<Response> {
  const info = await stat(path).catch(() => null)
  if (!info?.isFile()) return new Response('No encontrado', { status: 404 })
  const type = TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'
  const match = range?.match(/bytes=(\d*)-(\d*)/)
  let start = 0
  let end = info.size - 1
  if (match && (match[1] || match[2])) {
    if (match[1]) {
      start = Number(match[1])
      if (match[2]) end = Math.min(end, Number(match[2]))
    } else start = Math.max(0, info.size - Number(match[2]))
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${info.size}` } })
  }
  const body = info.size ? (Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream) : null
  return new Response(body, {
    status: match ? 206 : 200,
    headers: headers({
      'Content-Type': type,
      'Content-Length': String(info.size ? end - start + 1 : 0),
      'Accept-Ranges': 'bytes',
      ...(match ? { 'Content-Range': `bytes ${start}-${end}/${info.size}` } : {})
    })
  })
}

export function handleProtocol(rendererDir: string): void {
  protocol.handle('app', (request) => {
    const url = new URL(request.url)
    const range = request.headers.get('range')
    const [, area, ...rest] = decodeURIComponent(url.pathname).split('/')
    if (area === 'media') {
      const path = media.get(rest[0])
      return path ? serve(path, range) : new Response('No encontrado', { status: 404 })
    }
    const shared = area === 'fonts' ? fontsDir() : area === 'emoji' ? emojiDir() : null
    const root = shared ?? rendererDir
    const relative = shared ? rest.join('/') : [area, ...rest].join('/') || 'index.html'
    const path = normalize(join(root, relative))
    if (path !== root && !path.startsWith(root + sep)) return new Response('Prohibido', { status: 403 })
    return serve(path, range)
  })
}
