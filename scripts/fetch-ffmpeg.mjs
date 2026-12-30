// Descarga FFmpeg y FFprobe (compilaciones GPL con libass) y comprueba su huella.
import { createHash } from 'node:crypto'
import { chmod, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1'
const SHA256 = {
  'ffmpeg-darwin-arm64': 'a90e3db6a3fd35f6074b013f948b1aa45b31c6375489d39e572bea3f18336584',
  'ffprobe-darwin-arm64': 'bb2db6f5d8cef919da12fbf592119a987202a8c060a886f3cab091f9cab90b64',
  'ffmpeg-win32-x64': '04e1307997530f9cf2fe35cba2ca7e8875ca91da02f89d6c7243df819c94ad00',
  'ffprobe-win32-x64': '3a7e2dc003dc2cd1472827e4c7c4f056ae1ae0ae7c5bbc580c99b49827351ba4',
  'ffmpeg-linux-x64': 'e7e7fb30477f717e6f55f9180a70386c62677ef8a4d4d1a5d948f4098aa3eb99',
  'ffprobe-linux-x64': '4f231a1960d83e403d08f7971e271707bec278a9ae18e21b8b5b03186668450d'
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const target = process.argv[2] ?? `${process.platform}-${process.arch}`
const folder = join(root, 'resources', 'bin', target)
await mkdir(folder, { recursive: true })

for (const tool of ['ffmpeg', 'ffprobe']) {
  const asset = `${tool}-${target}`
  if (!SHA256[asset]) throw new Error(`Plataforma no soportada: ${target}`)
  const response = await fetch(`${BASE}/${asset}`)
  if (!response.ok) throw new Error(`${asset}: HTTP ${response.status}`)
  const data = Buffer.from(await response.arrayBuffer())
  const hash = createHash('sha256').update(data).digest('hex')
  if (hash !== SHA256[asset]) throw new Error(`${asset}: huella inesperada ${hash}`)
  const file = join(folder, target.startsWith('win32') ? `${tool}.exe` : tool)
  await writeFile(file, data)
  await chmod(file, 0o755)
  console.log(`${asset} -> ${file}`)
}
