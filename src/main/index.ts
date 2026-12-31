import { app, BrowserWindow, dialog, ipcMain, Notification, powerSaveBlocker, shell } from 'electron'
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
  // Que el equipo no se duerma a mitad de un trabajo largo.
  const awake = powerSaveBlocker.start('prevent-app-suspension')
  try {
    return await work(signal)
  } catch (error) {
    if (signal.aborted) throw new Error('CANCELADO')
    throw error
  } finally {
    job = null
    powerSaveBlocker.stop(awake)
    window?.setProgressBar(-1)
  }
}

async function chooseVideoPath(title?: string): Promise<string | null> {
  const chosen = await dialog.showOpenDialog(window!, {
    title,
    properties: ['openFile'],
    filters: [{ name: 'Videos', extensions: VIDEO_EXTENSIONS }]
  })
  return chosen.canceled ? null : chosen.filePaths[0]
}

async function openVideo(path: string): Promise<OpenedVideo> {
  const media = await probe(path)
  const id = await store.idFor(path)
  // Otro video guardado con el mismo nombre no hereda los subtítulos del anterior.
  const existing = await store.loadProject(id).then(
    ({ project }) => (Math.abs(project.media.duration - media.duration) < 0.5 ? id : null),
    () => null
  )
  return { videoPath: path, name: basename(path), media, existingProjectId: existing }
}

/** Si el video se movió o cambió de nombre, pide buscarlo y lo anota en el proyecto. */
async function findVideo(project: Project): Promise<void> {
  if (await stat(project.videoPath).catch(() => null)) return
  const { response } = await dialog.showMessageBox(window!, {
    type: 'question',
    message: 'No se encuentra el video',
    detail: `${project.videoPath}\n\nSi lo moviste o le cambiaste el nombre, búscalo. Los subtítulos se conservan.`,
    buttons: ['Buscar el video…', 'Cancelar'],
    cancelId: 1
  })
  const path = response === 0 ? await chooseVideoPath('Busca el video') : null
  if (!path) throw new Error('CANCELADO')
  const media = await probe(path)
  if (Math.abs(media.duration - project.media.duration) > 0.5) {
    throw new Error('Ese archivo dura distinto: no parece ser el mismo video.')
  }
  project.videoPath = path
  project.name = basename(path)
  project.media = media
  await store.saveProject(project)
}

/** Verdadero si las dos rutas llevan al mismo archivo, aunque se escriban distinto. */
async function sameFile(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([a, b].map((path) => stat(path, { bigint: true }).catch(() => null)))
  if (x && y && x.ino) return x.dev === y.dev && x.ino === y.ino
  // Windows y macOS no distinguen mayúsculas en los nombres.
  const fold = (path: string) => (process.platform === 'linux' ? resolve(path) : resolve(path).toLowerCase())
  return fold(a) === fold(b)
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
  if (await sameFile(out, project.videoPath)) throw new Error('Elige otro nombre para no sobrescribir el video original.')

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
    const path = await chooseVideoPath()
    return path ? openVideo(path) : null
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
      const warning = await translate(project, to, {
        key: settings.anthropicKey,
        model: settings.llmModel,
        glossary,
        signal,
        onProgress: (value) => report({ stage: 'Traduciendo', value })
      })
      await store.saveProject(project)
      return { project, warnings: warning ? [warning] : [] }
    })
  )
  ipcMain.handle('project:list', () => store.listProjects())
  ipcMain.handle('project:load', (_e, id: string) =>
    exclusive(async (signal) => {
      const { project, peaks } = await store.loadProject(id)
      await findVideo(project)
      const stage = 'Preparando la vista previa'
      const path = await playable(project.videoPath, project.media, id, signal, (value) => report({ stage, value }))
      return { project, peaks, videoUrl: registerMedia(id, path) }
    })
  )
  ipcMain.handle('project:save', (_e, project: Project) => store.saveProject(project))
  ipcMain.on('project:save-now', (event, project: Project) => {
    try {
      store.saveProjectNow(project)
    } finally {
      event.returnValue = null
    }
  })
  ipcMain.handle('project:delete', (_e, id: string) => store.deleteProject(id))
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
  window.on('close', (event) => {
    if (!job) return
    const answer = dialog.showMessageBoxSync(window!, {
      type: 'warning',
      message: 'Hay un trabajo en curso',
      detail: 'Si cierras ahora se cancela.',
      buttons: ['Seguir trabajando', 'Cancelar y salir'],
      defaultId: 0,
      cancelId: 0
    })
    if (answer === 0) event.preventDefault()
    else job.abort()
  })
  window.on('closed', () => (window = null))
  const dev = process.env.ELECTRON_RENDERER_URL
  void window.loadURL(dev ?? `${ORIGIN}/index.html`)
}

const selfTestArg = process.argv.find((a) => a.startsWith('--self-test='))

// Una sola copia abierta: dos a la vez se pisarían los proyectos y las descargas.
if (!selfTestArg && !app.requestSingleInstanceLock()) app.exit(0)
app.on('second-instance', () => {
  if (window?.isMinimized()) window.restore()
  window?.focus()
})

app.whenReady().then(async () => {
  app.setAppUserModelId('com.plonf.subsub')
  if (selfTestArg) return selfTest(resolve(selfTestArg.slice('--self-test='.length)))
  void store.trimCache().catch(() => {})
  handleProtocol(join(here, '../renderer'))
  registerIpc()
  createWindow()
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow())
})

app.on('window-all-closed', () => {
  job?.abort()
  if (process.platform !== 'darwin') app.quit()
})
