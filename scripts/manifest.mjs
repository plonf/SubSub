// Describe el instalador publicado para que la app sepa si hay algo nuevo.
// node scripts/manifest.mjs <carpeta> <versión>
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [dir, version] = process.argv.slice(2)
const [platform, file] = process.platform === 'win32' ? ['windows', 'SubSub-Windows.exe'] : ['mac', 'SubSub-Mac.zip']
const data = readFileSync(join(dir, file))
const manifest = { version, file, size: data.length, sha256: createHash('sha256').update(data).digest('hex') }
writeFileSync(join(dir, `update-${platform}.json`), JSON.stringify(manifest, null, 2))
console.log(manifest)
