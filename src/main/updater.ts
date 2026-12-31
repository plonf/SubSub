// La app se actualiza sola desde la última versión publicada en GitHub.
import { app, net } from 'electron'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { access, constants, mkdir, rm, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const FEED = 'https://github.com/plonf/SubSub/releases/download/ultima-version/'
const PLATFORM = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : null

/** Solo las pruebas automáticas cambian el origen, y únicamente a un servidor de la propia máquina. */
const feed = () => {
  const test = process.env.SUBSUB_UPDATE_URL
  return test?.startsWith('http://127.0.0.1:') ? test : FEED
}

export interface Manifest {
  version: string
  file: string
  size: number
  sha256: string
}

export function isNewer(candidate: string, current: string): boolean {
  const a = candidate.split('.').map(Number)
  const b = current.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0)
  return false
}

export function parseManifest(data: any): Manifest {
  const { version, file, size, sha256 } = data ?? {}
  if (!/^\d+\.\d+\.\d+$/.test(version) || !/^[\w.-]+$/.test(file) || !(size > 0) || !/^[0-9a-f]{64}$/.test(sha256)) {
    throw new Error('La información de la actualización no es válida.')
  }
  return { version, file, size, sha256 }
}

/** La versión nueva disponible, o null si ya es la última. */
export async function checkForUpdate(): Promise<Manifest | null> {
  if (!app.isPackaged || !PLATFORM) return null
  const response = await net.fetch(`${feed()}update-${PLATFORM}.json`, { cache: 'no-store' })
  if (!response.ok) throw new Error(`No se pudo consultar si hay una versión nueva (${response.status}).`)
  const manifest = parseManifest(await response.json())
  return isNewer(manifest.version, app.getVersion()) ? manifest : null
}

const folder = () => join(app.getPath('userData'), 'update')

async function digest(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

export async function downloadUpdate(manifest: Manifest, signal?: AbortSignal, onProgress?: (value: number) => void): Promise<string> {
  await rm(folder(), { recursive: true, force: true })
  await mkdir(folder(), { recursive: true })
  const path = join(folder(), manifest.file)
  const response = await net.fetch(feed() + manifest.file, { signal, cache: 'no-store' })
  if (!response.ok || !response.body) throw new Error(`No se pudo descargar la versión nueva (${response.status}).`)
  let received = 0
  async function* chunks() {
    for await (const chunk of response.body as any as AsyncIterable<Uint8Array>) {
      received += chunk.length
      onProgress?.(Math.min(1, received / manifest.size))
      yield chunk
    }
  }
  await pipeline(Readable.from(chunks(), { objectMode: false }), createWriteStream(path), { signal })
  if ((await digest(path)) !== manifest.sha256) {
    await rm(path, { force: true })
    throw new Error('La descarga llegó incompleta. Inténtalo de nuevo.')
  }
  return path
}

// Espera a que la app se cierre, cambia una por otra y la vuelve a abrir.
const SWAP = `
while kill -0 "$1" 2>/dev/null; do sleep 0.3; done
rm -rf "$3.anterior"
if mv "$3" "$3.anterior"; then mv "$2" "$3" || mv "$3.anterior" "$3"; fi
rm -rf "$3.anterior"
xattr -dr com.apple.quarantine "$3" 2>/dev/null
open "$3"
`

/** Instala lo descargado y cierra la app; el instalador la vuelve a abrir. */
export async function installUpdate(path: string): Promise<void> {
  if (process.platform === 'win32') {
    await stat(path)
    // Las mismas opciones que usa el actualizador de electron-builder.
    spawn(path, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref()
  } else {
    const bundle = resolve(app.getPath('exe'), '../../..')
    const movable = bundle.endsWith('.app') && !bundle.includes('/AppTranslocation/') && !bundle.startsWith('/Volumes/')
    const writable = movable && (await access(dirname(bundle), constants.W_OK).then(() => true, () => false))
    if (!writable) {
      throw new Error('Para actualizar, arrastra SubSub a la carpeta Aplicaciones, ábrela desde ahí e inténtalo de nuevo.')
    }
    const staging = join(folder(), 'nueva')
    const unpacked = spawnSync('/usr/bin/ditto', ['-x', '-k', path, staging])
    const fresh = join(staging, 'SubSub.app')
    if (unpacked.status !== 0 || !(await stat(fresh).catch(() => null))) throw new Error('No se pudo abrir la versión descargada.')
    spawn('/bin/sh', ['-c', SWAP, 'sh', String(process.pid), fresh, bundle], { detached: true, stdio: 'ignore' }).unref()
  }
  app.quit()
}
