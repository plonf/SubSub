// Archivos de verdad: FFmpeg (descargado con `npm run ffmpeg`) y proyectos en una carpeta temporal.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { DEFAULT_STYLE } from '../src/shared/styles'
import type { Project } from '../src/shared/types'

const dir = mkdtempSync(join(tmpdir(), 'subsub-test-'))
const exe = process.platform === 'win32' ? '.exe' : ''
const tool = (name: string) => resolve('resources/bin', `${process.platform}-${process.arch}`, name + exe)

vi.mock('../src/main/paths', () => ({
  binary: (name: string) => tool(name),
  fontsDir: () => resolve('resources/fonts'),
  projectsDir: () => join(dir, 'proyectos'),
  cacheDir: () => join(dir, 'cache')
}))

const { burn, encodeFlac, probe, thumbnail } = await import('../src/main/ffmpeg')
const store = await import('../src/main/store')

afterAll(() => rmSync(dir, { recursive: true, force: true }))

const ffmpeg = (...args: string[]) => execFileSync(tool('ffmpeg'), ['-v', 'error', '-y', ...args])

const video = join(dir, 'video.mp4')
ffmpeg('-f', 'lavfi', '-i', 'color=s=640x360:r=25:d=20', '-f', 'lavfi', '-i', 'sine=d=20', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', video)

const project = async (path: string, id: string): Promise<Project> => ({
  version: 1,
  id,
  videoPath: path,
  name: 'video.mp4',
  updatedAt: 0,
  media: await probe(path),
  cues: [{ id: 'a', start: 0, end: 2, text: 'Hola', words: [], doubts: [] }],
  style: DEFAULT_STYLE,
  display: 'original',
  translationLanguage: null
})

describe('FFmpeg', () => {
  it('cancelar una exportación no destruye la anterior ni deja restos', async () => {
    const out = join(dir, 'salida.mp4')
    writeFileSync(out, 'la exportación anterior')
    const abort = new AbortController()
    const job = burn(await project(video, 'a'.repeat(16)), out, 'original', { signal: abort.signal, onProgress: () => abort.abort(new Error('cancelado')) })
    await expect(job).rejects.toThrow('cancelado')
    expect(readFileSync(out, 'utf8')).toBe('la exportación anterior')
    expect(readdirSync(dir).filter((n) => n.includes('parcial'))).toEqual([])
  }, 60000)

  it('al terminar reemplaza el archivo elegido', async () => {
    const out = join(dir, 'salida.mp4')
    await burn(await project(video, 'a'.repeat(16)), out, 'original')
    expect((await probe(out)).duration).toBeGreaterThan(19)
  }, 60000)

  it('el audio para ElevenLabs respeta el retraso respecto del video', async () => {
    const late = join(dir, 'tarde.mp4')
    ffmpeg('-f', 'lavfi', '-i', 'color=s=320x240:d=6', '-itsoffset', '2', '-f', 'lavfi', '-i', 'sine=d=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', late)
    const flac = join(dir, 'audio.flac')
    await encodeFlac(late, flac)
    const seconds = Number(execFileSync(tool('ffprobe'), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', flac]))
    expect(seconds).toBeGreaterThan(5.8)
  })

  it('explica un archivo que no es un video', async () => {
    const broken = join(dir, 'roto.mp4')
    writeFileSync(broken, 'no soy un video')
    await expect(probe(broken)).rejects.toThrow('dañado')
  })
})

/** Duración de cada pista, en segundos. */
const lengths = (path: string) =>
  ['v', 'a'].map((kind) =>
    Number(execFileSync(tool('ffprobe'), ['-v', 'error', '-select_streams', kind, '-show_entries', 'stream=duration', '-of', 'csv=p=0', path]))
  )

describe('recortes en la exportación', () => {
  it('quita lo pedido y deja audio y video igual de largos', async () => {
    const out = join(dir, 'recortado.mp4')
    await burn(await project(video, 'a'.repeat(16)), out, 'original', { cuts: [{ start: 2, end: 5 }, { start: 10, end: 12 }] })
    const [v, a] = lengths(out)
    expect(v).toBeCloseTo(15, 1)
    expect(Math.abs(v - a)).toBeLessThan(0.1)
  }, 60000)

  it('aguanta cientos de recortes sin que se separen', async () => {
    const out = join(dir, 'muchos.mp4')
    const cuts = Array.from({ length: 400 }, (_, i) => ({ start: i * 0.05 + 0.011, end: i * 0.05 + 0.033 }))
    await burn(await project(video, 'a'.repeat(16)), out, 'original', { cuts })
    const [v, a] = lengths(out)
    expect(v).toBeLessThan(16)
    expect(v).toBeGreaterThan(8)
    expect(Math.abs(v - a)).toBeLessThan(0.15)
  }, 90000)

  it('exporta un clip con sus propios recortes', async () => {
    const out = join(dir, 'clip.mp4')
    const whole = await project(video, 'a'.repeat(16))
    const clip = { ...whole, media: { ...whole.media, duration: 6 } }
    await burn(clip, out, 'original', { start: 8, cuts: [{ start: 1, end: 2 }] })
    const [v, a] = lengths(out)
    expect(v).toBeCloseTo(5, 1)
    expect(Math.abs(v - a)).toBeLessThan(0.1)
  }, 60000)

  it('saca la miniatura', async () => {
    const out = join(dir, 'mini.jpg')
    await thumbnail(video, out, 20)
    expect(statSync(out).size).toBeGreaterThan(300)
  })
})

describe('proyectos', () => {
  it('un video movido conserva su proyecto y otro en la ruta vieja no lo pisa', async () => {
    const first = await store.idFor('/videos/a.mp4')
    await store.saveProject(await project(video, first).then((p) => ({ ...p, videoPath: '/videos/a.mp4' })))
    expect(await store.idFor('/videos/a.mp4')).toBe(first)

    const { project: saved } = await store.loadProject(first)
    await store.saveProject({ ...saved, videoPath: '/otra/a.mp4' })
    expect(await store.idFor('/otra/a.mp4')).toBe(first)
    expect(await store.idFor('/videos/a.mp4')).not.toBe(first)

    await store.deleteProject(first)
    expect(await store.listProjects()).toEqual([])
  })

  it('el guardado al cerrar queda escrito al momento', async () => {
    store.saveProjectNow(await project(video, 'b'.repeat(16)))
    expect(statSync(join(dir, 'proyectos', `${'b'.repeat(16)}.json`)).size).toBeGreaterThan(0)
  })
})
