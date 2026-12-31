import { createHash } from 'node:crypto'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DEFAULT_STYLE } from '../shared/styles'
import type { Project, ProjectSummary } from '../shared/types'
import { cacheDir, projectsDir } from './paths'

const hash = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 16)

const fileFor = (id: string, suffix = '.json') => {
  if (!/^[0-9a-f]{16}$/.test(id)) throw new Error('Identificador de proyecto no válido.')
  return join(projectsDir(), `${id}${suffix}`)
}

let queue: Promise<unknown> = Promise.resolve()

/** Escribe en un archivo temporal y renombra, para no dejar un proyecto a medias. */
function writeSafely(path: string, content: string): Promise<void> {
  const next = queue.then(async () => {
    await mkdir(projectsDir(), { recursive: true })
    await writeFile(`${path}.tmp`, content, 'utf8')
    await rename(`${path}.tmp`, path)
  })
  queue = next.catch(() => {})
  return next
}

export const saveProject = (project: Project) =>
  writeSafely(fileFor(project.id), JSON.stringify({ ...project, updatedAt: Date.now() }))

/** Para el cierre de la ventana, cuando ya no se puede esperar a una escritura asíncrona. */
export function saveProjectNow(project: Project): void {
  mkdirSync(projectsDir(), { recursive: true })
  const path = fileFor(project.id)
  writeFileSync(`${path}.cierre`, JSON.stringify({ ...project, updatedAt: Date.now() }), 'utf8')
  renameSync(`${path}.cierre`, path)
}

export const savePeaks = (id: string, peaks: number[]) => writeSafely(fileFor(id, '.peaks'), JSON.stringify(peaks))

export async function loadProject(id: string): Promise<{ project: Project; peaks: number[] }> {
  const project = JSON.parse(await readFile(fileFor(id), 'utf8')) as Project
  const peaks = await readFile(fileFor(id, '.peaks'), 'utf8').then(JSON.parse, () => [])
  // Proyectos hechos con una versión anterior no tienen las opciones nuevas.
  project.style = { ...DEFAULT_STYLE, ...project.style }
  return { project, peaks }
}

async function readProjects(): Promise<Project[]> {
  const names = await readdir(projectsDir()).catch(() => [] as string[])
  const projects = await Promise.all(
    names
      .filter((n) => n.endsWith('.json'))
      .map((n) =>
        readFile(join(projectsDir(), n), 'utf8')
          .then((t) => JSON.parse(t) as Project)
          .catch(() => null)
      )
  )
  return projects.filter((p): p is Project => !!p).sort((a, b) => b.updatedAt - a.updatedAt)
}

export const thumbnailFile = (id: string) => fileFor(id, '.jpg')

export async function listProjects(): Promise<ProjectSummary[]> {
  return Promise.all(
    (await readProjects()).map(async (p) => {
      const image = await readFile(thumbnailFile(p.id)).catch(() => null)
      return {
        id: p.id,
        name: p.name,
        videoPath: p.videoPath,
        updatedAt: p.updatedAt,
        duration: p.media.duration,
        lines: p.cues.length,
        pending: p.cues.filter((c) => c.doubts.length && !c.confirmed).length,
        thumbnail: image ? `data:image/jpeg;base64,${image.toString('base64')}` : undefined,
        missing: !(await stat(p.videoPath).catch(() => null))
      }
    })
  )
}

/**
 * Identificador del proyecto de un video: el que ya tenga, o uno nuevo que no pise
 * el de otro video que antes estuvo en esa misma ruta y luego se movió.
 */
export async function idFor(videoPath: string): Promise<string> {
  const projects = await readProjects()
  const own = projects.find((p) => p.videoPath === videoPath)
  if (own) return own.id
  let id = hash(videoPath)
  for (let n = 2; projects.some((p) => p.id === id); n++) id = hash(`${videoPath}#${n}`)
  return id
}

export async function deleteProject(id: string): Promise<void> {
  await rm(fileFor(id), { force: true })
  await rm(fileFor(id, '.peaks'), { force: true })
  await rm(thumbnailFile(id), { force: true })
  const copies = await readdir(cacheDir()).catch(() => [] as string[])
  await Promise.all(copies.filter((n) => n.startsWith(`${id}-`)).map((n) => rm(join(cacheDir(), n), { force: true })))
}

const CACHE_LIMIT = 5 * 1024 ** 3

/** Borra copias a medias y, si la vista previa ocupa demasiado, las más antiguas. */
export async function trimCache(limit = CACHE_LIMIT): Promise<void> {
  const names = await readdir(cacheDir()).catch(() => [] as string[])
  const files = await Promise.all(
    names.map(async (name) => {
      const path = join(cacheDir(), name)
      const info = await stat(path)
      return { path, size: info.size, time: info.mtimeMs, partial: name.endsWith('.parcial.mp4') }
    })
  )
  let total = 0
  for (const file of files.sort((a, b) => b.time - a.time)) {
    if (!file.partial) total += file.size
    if (file.partial || total > limit) await rm(file.path, { force: true })
  }
}
