// Comprueba de verdad que la app se actualiza sola: instala la compilación actual,
// le ofrece una posterior desde un servidor local y espera a que se sustituya y reabra.
// node scripts/test-update.mjs <carpeta actual> <carpeta nueva> <versión nueva>
import { extractFile, uncache } from '@electron/asar'
import { execFileSync, spawn } from 'node:child_process'
import { createReadStream, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const [current, next, version] = [resolve(process.argv[2]), resolve(process.argv[3]), process.argv[4]]
const windows = process.platform === 'win32'
// En macOS la carpeta temporal es un enlace, y la lista de procesos muestra la ruta real.
const work = realpathSync(mkdtempSync(join(tmpdir(), 'actualizar-')))

let exe, asar
if (windows) {
  execFileSync(join(current, 'SubSub-Windows.exe'), ['/S'])
  const programs = join(process.env.LOCALAPPDATA, 'Programs')
  const dir = readdirSync(programs).map((n) => join(programs, n)).find((d) => existsSync(join(d, 'SubSub.exe')))
  if (!dir) throw new Error('El instalador no dejó la app en su sitio.')
  exe = join(dir, 'SubSub.exe')
  asar = join(dir, 'resources', 'app.asar')
} else {
  execFileSync('ditto', ['-x', '-k', join(current, 'SubSub-Mac.zip'), work])
  const contents = join(work, 'SubSub.app', 'Contents')
  exe = join(contents, 'MacOS', 'SubSub')
  asar = join(contents, 'Resources', 'app.asar')
}

const installed = () => {
  try {
    uncache(asar)
    return JSON.parse(extractFile(asar, 'package.json')).version
  } catch {
    return null // a medio reemplazar
  }
}

const processes = () =>
  (windows ? execFileSync('tasklist', { encoding: 'utf8' }) : execFileSync('ps', ['-axo', 'command'], { encoding: 'utf8' }))
    .split('\n')
    .filter((line) => line.includes('SubSub'))
const running = () => processes().some((line) => (windows ? line.startsWith('SubSub.exe') : line.startsWith(exe)))

const server = createServer((request, response) => {
  const file = join(next, basename(request.url.split('?')[0]))
  if (!existsSync(file)) return response.writeHead(404).end()
  response.writeHead(200, { 'Content-Length': statSync(file).size })
  createReadStream(file).pipe(response)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))

let failed = null
try {
  const before = installed()
  if (!before || before === version) throw new Error(`Versión instalada inesperada: ${before}`)
  const log = join(work, 'registro.txt')
  const app = spawn(exe, [`--self-update=${log}`], {
    env: { ...process.env, SUBSUB_UPDATE_URL: `http://127.0.0.1:${server.address().port}/` },
    stdio: 'inherit'
  })
  const code = await Promise.race([new Promise((done) => app.on('exit', done)), sleep(240000, 'sin respuesta')])
  console.log(existsSync(log) ? readFileSync(log, 'utf8') : 'Sin registro')
  if (code !== 0) throw new Error(`La app terminó con ${code}`)

  for (let i = 0; i < 90 && !(installed() === version && running()); i++) await sleep(2000)
  if (installed() !== version) throw new Error(`Sigue en la versión ${installed()}`)
  if (!running()) throw new Error(`Se actualizó, pero no volvió a abrirse. Procesos: ${JSON.stringify(processes())}`)
  console.log(`ACTUALIZACIÓN CORRECTA: ${before} → ${version}`)
} catch (error) {
  failed = error
} finally {
  server.close()
  try {
    if (windows) execFileSync('taskkill', ['/F', '/IM', 'SubSub.exe'])
    else execFileSync('pkill', ['-f', exe])
  } catch {
    // Ya no estaba abierta.
  }
}
if (failed) {
  console.error(failed.message)
  process.exit(1)
}
process.exit(0)
