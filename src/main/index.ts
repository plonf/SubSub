import { app, BrowserWindow, dialog, ipcMain, Notification, shell } from 'electron'
import { stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { toAss } from '../shared/ass'
import { toPlainText, toSrt, toTimedText, toVtt } from '../shared/srt'
import type { ExportRequest, Language, OpenedVideo, Progress, Project, TranscribeOptions } from '../shared/types'
import { burn, playable, probe } from './ffmpeg'
import { processVideo, translate } from './pipeline'
import { handleProtocol, ORIGIN, registerMedia, registerScheme } from './protocol'
import { selfTest } from './selftest'
import { publicSettings, saveSettings, secrets } from './settings'
import * as store from './store'

const here = dirname(fileURLToPath(import.meta.url))
const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'mts', 'm2ts', 'wmv', 'flv', 'mpg', 'mpeg']

registerScheme()

let window: BrowserWindow | null = null
let job: AbortController | null = null

const report = (progress: Progress) => {
  window?.webContents.send('progress', progress)
  // Avance en la barra de tareas; 2 significa "en curso, sin porcentaje".
  window?.setProgressBar(progress.value ?? 2)
}

/** Si la persona está en otra ventana, avisa de que el trabajo terminó. */
function announce(body: string): void {
  if (!window || window.isFocused() || !Notification.isSupported()) return
  const notification = new Notification({ title: 'SubSub', body })
  notification.on('click', () => window?.focus())
  notification.show()
}

/** Solo un trabajo largo a la vez, y siempre cancelable. */
async function exclusive<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  if (job) throw new Error('Ya hay un trabajo en curso.')
  job = new AbortController()
  const { signal } = job
  try {
    return await work(signal)
  } catch (error) {
    if (signal.aborted) throw new Error('CANCELADO')
    throw error
  } finally {
    job = null
    window?.setProgressBar(-1)
  }
}

async function openVideo(path: string): Promise<OpenedVideo> {
  const media = await probe(path)
  const id = store.projectId(path)
  const existing = await store.loadProject(id).then(() => id, () => null)
  return { videoPath: path, name: basename(path), media, existingProjectId: existing }
}

async function exportProject({ kind, resolution, project }: ExportRequest): Promise<string | null> {
  const stem = basename(project.videoPath, extname(project.videoPath))
  const extension = kind === 'video' ? 'mp4' : kind === 'plain' ? 'txt' : kind
  const suffix = kind === 'video' ? ' (subtitulado)' : ''
  const chosen = await dialog.showSaveDialog(window!, {
    defaultPath: join(dirname(project.videoPath), `${stem}${suffix}.${extension}`),
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }]
  })
  if (chosen.canceled || !chosen.filePath) return null
  const out = chosen.filePath
  if (resolve(out) === resolve(project.videoPath)) throw new Error('Elige otro nombre para no sobrescribir el video original.')

  if (kind === 'video') {
    await exclusive(async (signal) => {
      report({ stage: 'Exportando el video', value: 0 })
      await burn(project, out, resolution, signal, (value) => report({ stage: 'Exportando el video', value }))
    })
    announce('El video subtitulado ya está listo.')
  } else {
    const text = { srt: toSrt, vtt: toVtt, ass: toAss, txt: toTimedText, plain: toPlainText }[kind](project)
    await writeFile(out, text, 'utf8')
  }
  return out
}

function registerIpc(): void {
  ipcMain.handle('settings:get', () => publicSettings())
  ipcMain.handle('settings:save', (_e, update) => saveSettings(update))
  ipcMain.handle('video:choose', async () => {
    const chosen = await dialog.showOpenDialog(window!, {
      properties: ['openFile'],
      filters: [{ name: 'Videos', extensions: VIDEO_EXTENSIONS }]
    })
    return chosen.canceled ? null : openVideo(chosen.filePaths[0])
  })
  ipcMain.handle('video:open', (_e, path: string) => openVideo(path))
  ipcMain.handle('video:process', async (_e, video: OpenedVideo, options: TranscribeOptions) => {
    const result = await exclusive((signal) => processVideo(video, options, signal, report))
    announce('Los subtítulos ya están listos para revisar.')
    return result
  })
  ipcMain.handle('project:translate', (_e, project: Project, to: Language, glossary: string) =>
    exclusive(async (signal) => {
      const settings = await secrets()
      if (!settings.anthropicKey) throw new Error('Para traducir agrega tu clave de Anthropic en Ajustes.')
      report({ stage: 'Traduciendo', value: null })
      await translate(project, to, {
        key: settings.anthropicKey,
        model: settings.llmModel,
        glossary,
        signal,
        onProgress: (value) => report({ stage: 'Traduciendo', value })
      })
      await store.saveProject(project)
      return project
    })
  )
  ipcMain.handle('project:list', () => store.listProjects())
  ipcMain.handle('project:load', (_e, id: string) =>
    exclusive(async (signal) => {
      const { project, peaks } = await store.loadProject(id)
      if (!(await stat(project.videoPath).catch(() => null))) {
        throw new Error(`No se encuentra el video original:\n${project.videoPath}`)
      }
      const stage = 'Preparando la vista previa'
      const path = await playable(project.videoPath, project.media, id, signal, (value) => report({ stage, value }))
      return { project, peaks, videoUrl: registerMedia(id, path) }
    })
  )
  ipcMain.handle('project:save', (_e, project: Project) => store.saveProject(project))
  ipcMain.handle('project:export', (_e, request: ExportRequest) => exportProject(request))
  ipcMain.handle('job:cancel', () => job?.abort())
  ipcMain.handle('shell:show', (_e, path: string) => shell.showItemInFolder(path))
}

function createWindow(): void {
  window = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1040,
    minHeight: 680,
    backgroundColor: '#14161a',
    autoHideMenuBar: true,
    title: 'SubSub',
    webPreferences: { preload: join(here, '../preload/index.cjs'), sandbox: true, contextIsolation: true }
  })
  // La app nunca navega fuera de sí misma ni abre ventanas.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.on('closed', () => (window = null))
  const dev = process.env.ELECTRON_RENDERER_URL
  void window.loadURL(dev ?? `${ORIGIN}/index.html`)
}

const selfTestArg = process.argv.find((a) => a.startsWith('--self-test='))

app.whenReady().then(async () => {
  app.setAppUserModelId('com.plonf.subsub')
  if (selfTestArg) return selfTest(resolve(selfTestArg.slice('--self-test='.length)))
  handleProtocol(join(here, '../renderer'))
  registerIpc()
  createWindow()
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow())
})

app.on('window-all-closed', () => {
  job?.abort()
  if (process.platform !== 'darwin') app.quit()
})
