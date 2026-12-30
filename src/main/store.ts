import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Project, ProjectSummary } from '../shared/types'
import { projectsDir } from './paths'

export const projectId = (videoPath: string) => createHash('sha1').update(videoPath).digest('hex').slice(0, 16)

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

export const savePeaks = (id: string, peaks: number[]) => writeSafely(fileFor(id, '.peaks'), JSON.stringify(peaks))

export async function loadProject(id: string): Promise<{ project: Project; peaks: number[] }> {
  const project = JSON.parse(await readFile(fileFor(id), 'utf8')) as Project
  const peaks = await readFile(fileFor(id, '.peaks'), 'utf8').then(JSON.parse, () => [])
  return { project, peaks }
}

export async function listProjects(): Promise<ProjectSummary[]> {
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
  return projects
    .filter((p): p is Project => !!p)
    .map(({ id, name, videoPath, updatedAt }) => ({ id, name, videoPath, updatedAt }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}
