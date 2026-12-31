import { app, BrowserWindow, dialog, ipcMain, nativeImage, nativeTheme, Notification, powerSaveBlocker, shell } from 'electron'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { toAss } from '../shared/ass'
import { findCuts, retimed, slice, stripFillers } from '../shared/cuts'
import { view } from '../shared/reframe'
import { parseSubtitles, toPlainText, toSrt, toTimedText, toVtt } from '../shared/srt'
import type { Clip, Command, CoverOptions, ExportRequest, Language, OpenedVideo, Progress, Project, Resolution, SubtitleStyle, TranscribeOptions } from '../shared/types'
import { findFraming } from './faces'
import { burn, cover, playable, probe, thumbnail } from './ffmpeg'
import { publishTexts, suggestClips, type LlmContext } from './llm'
import { addThumbnail, findSpeakers, importProject, processVideo, translate } from './pipeline'
import { setMenu } from './menu'
import { logoFile } from './paths'
import { handleProtocol, ORIGIN, registerMedia, registerScheme } from './protocol'
import { selfTest } from './selftest'
import { publicSettings, saveSettings, secrets, exportFolder, rememberFolder } from './settings'
import * as store from './store'
import * as updater from './updater'

const here = dirname(fileURLToPath(import.meta.url))
const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'mts', 'm2ts', 'wmv', 'flv', 'mpg', 'mpeg']

registerScheme()

let window: BrowserWindow | null = null

/** Hay dos carriles: la exportación avanza sola y no impide seguir trabajando en lo demás. */
type Lane = 'main' | 'export'
const jobs: Record<Lane, AbortController | null> = { main: null, export: null }
const busy = () => !!(jobs.main || jobs.export)
const cancelAll = () => Object.values(jobs).forEach((job) => job?.abort())

const report = (progress: Progress, channel = 'progress') => {
  window?.webContents.send(channel, progress)
  // Avance en la barra de tareas; 2 significa "en curso, sin porcentaje".
  window?.setProgressBar(progress.value ?? 2)
}
const reportExport = (progress: Progress) => report(progress, 'export-progress')

/** Si la persona está en otra ventana, avisa de que el trabajo terminó. */
function announce(body: string): void {
  if (!window || window.isFocused() || !Notification.isSupported()) return
  const notification = new Notification({ title: 'SubSub', body })
  notification.on('click', () => window?.focus())
  notification.show()
}

/** Un solo trabajo largo por carril, y siempre cancelable. */
async function exclusive<T>(work: (signal: AbortSignal) => Promise<T>, lane: Lane = 'main'): Promise<T> {
  if (jobs[lane]) throw new Error('Ya hay un trabajo en curso.')
  const job = (jobs[lane] = new AbortController())
  const { signal } = job
  // Que el equipo no se duerma a mitad de un trabajo largo.
  const awake = powerSaveBlocker.start('prevent-app-suspension')
  try {
    return await work(signal)
  } catch (error) {
    if (signal.aborted) throw new Error('CANCELADO')
    throw error
  } finally {
    jobs[lane] = null
    powerSaveBlocker.stop(awake)
    if (!busy()) window?.setProgressBar(-1)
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
  return { videoPath: path, name: basename(path), media, existingProjectId: existing, thumbnail: await frameOf(path, media.duration) }
}

async function frameOf(path: string, duration: number): Promise<string | undefined> {
  const folder = await mkdtemp(join(tmpdir(), 'subsub-'))
  try {
    const out = join(folder, 'cuadro.jpg')
    await thumbnail(path, out, duration)
    return `data:image/jpeg;base64,${(await readFile(out)).toString('base64')}`
  } catch {
    return undefined
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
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

const VERSION_NAME = { original: 'original', translation: 'traducción', bilingual: 'bilingüe' }

/** Un nombre que no pise ningún archivo que ya esté en la carpeta. */
async function free(dir: string, name: string): Promise<string> {
  const extension = extname(name)
  const stem = name.slice(0, -extension.length)
  let path = join(dir, name)
  for (let n = 2; await stat(path).catch(() => null); n++) path = join(dir, `${stem} (${n})${extension}`)
  return path
}

async function chooseFolder(near: string): Promise<string | null> {
  const chosen = await dialog.showOpenDialog(window!, {
    title: 'Carpeta donde guardar',
    buttonLabel: 'Guardar aquí',
    defaultPath: dirname(near),
    properties: ['openDirectory', 'createDirectory']
  })
  return chosen.canceled ? null : chosen.filePaths[0]
}

async function cutsFor(project: Project, cut: boolean) {
  return cut ? findCuts(project, (await store.loadProject(project.id)).peaks) : []
}

/** Guarda una copia del logo del canal para usarla en cualquier video. */
async function chooseLogo() {
  const chosen = await dialog.showOpenDialog(window!, {
    title: 'Elige la imagen del logo',
    properties: ['openFile'],
    filters: [{ name: 'Imágenes', extensions: ['png', 'jpg', 'jpeg'] }]
  })
  if (chosen.canceled) return null
  let image = nativeImage.createFromPath(chosen.filePaths[0])
  if (image.isEmpty()) throw new Error('No se pudo leer esa imagen. Usa un PNG o un JPG.')
  if (image.getSize().width > 800) image = image.resize({ width: 800, quality: 'best' })
  await writeFile(logoFile(), image.toPNG())
  return publicSettings()
}

async function previewCover(project: Project, options: CoverOptions): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'subsub-'))
  try {
    const out = join(folder, 'portada.jpg')
    await cover(project, options, out, 720)
    return `data:image/jpeg;base64,${(await readFile(out)).toString('base64')}`
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

async function saveCover(project: Project, options: CoverOptions): Promise<string | null> {
  const stem = basename(project.videoPath, extname(project.videoPath))
  const chosen = await dialog.showSaveDialog(window!, {
    defaultPath: join(dirname(project.videoPath), `${stem} (portada).jpg`),
    filters: [{ name: 'JPG', extensions: ['jpg'] }]
  })
  if (chosen.canceled || !chosen.filePath) return null
  if (await sameFile(chosen.filePath, project.videoPath)) throw new Error('Elige otro nombre para no sobrescribir el video original.')
  await cover(project, options, chosen.filePath)
  return chosen.filePath
}

/** Devuelve el archivo creado o, si son varios, el primero. */
async function exportProject({ kinds, versions, resolution, cut, project, repeat }: ExportRequest): Promise<string | null> {
  const stem = basename(project.videoPath, extname(project.videoPath))
  const outputs = versions.flatMap((display) =>
    kinds.map((kind) => {
      const extension = kind === 'video' ? 'mp4' : kind === 'plain' ? 'txt' : kind
      const tags = [
        versions.length > 1 ? VERSION_NAME[display] : '',
        kind === 'video' ? 'subtitulado' : '',
        kind === 'plain' && kinds.includes('txt') ? 'solo texto' : ''
      ]
      const name = `${stem}${tags.filter(Boolean).map((t) => ` (${t})`).join('')}.${extension}`
      return { kind, extension, name, project: { ...project, display } }
    })
  )
  if (!outputs.length) return null

  // Exportar de un clic usa la carpeta de la última vez, sin pisar nada.
  const last = repeat ? await exportFolder() : undefined
  const reuse = last && (await stat(last).then((s) => s.isDirectory(), () => false)) ? last : null

  let paths: string[]
  if (reuse) {
    paths = []
    for (const output of outputs) paths.push(await free(reuse, output.name))
  } else if (outputs.length === 1) {
    const [only] = outputs
    const chosen = await dialog.showSaveDialog(window!, {
      defaultPath: join(dirname(project.videoPath), only.name),
      filters: [{ name: only.extension.toUpperCase(), extensions: [only.extension] }]
    })
    if (chosen.canceled || !chosen.filePath) return null
    if (await sameFile(chosen.filePath, project.videoPath)) throw new Error('Elige otro nombre para no sobrescribir el video original.')
    paths = [chosen.filePath]
  } else {
    const dir = await chooseFolder(project.videoPath)
    if (!dir) return null
    paths = []
    for (const output of outputs) paths.push(await free(dir, output.name))
  }

  const cuts = await cutsFor(project, cut)
  const videos = outputs.filter((o) => o.kind === 'video').length
  await exclusive(async (signal) => {
    let video = 0
    for (const [i, output] of outputs.entries()) {
      const { kind } = output
      const source = cut ? stripFillers(output.project) : output.project
      if (kind === 'video') {
        const stage = videos > 1 ? `Exportando video ${++video} de ${videos}` : 'Exportando el video'
        reportExport({ stage, value: 0 })
        await burn(source, paths[i], resolution, { cuts, signal, onProgress: (value) => reportExport({ stage, value }) })
      } else {
        const write = { srt: toSrt, vtt: toVtt, ass: (p: Project) => toAss(view(p)), txt: toTimedText, plain: toPlainText }[kind]
        await writeFile(paths[i], write(cuts.length ? retimed(source, cuts) : source), 'utf8')
      }
    }
  }, 'export')
  await rememberFolder(dirname(paths[0]))
  if (videos) announce(videos > 1 ? 'Los videos subtitulados ya están listos.' : 'El video subtitulado ya está listo.')
  return paths[0]
}

async function exportClips(project: Project, clips: Clip[], resolution: Resolution, cut: boolean): Promise<string | null> {
  const dir = await chooseFolder(project.videoPath)
  if (!dir || !clips.length) return null
  const stem = basename(project.videoPath, extname(project.videoPath))
  const cuts = await cutsFor(project, cut)
  let first = ''
  await exclusive(async (signal) => {
    for (const [i, clip] of clips.entries()) {
      const title = clip.title.replace(/[\\/:*?"<>|\n]+/g, ' ').trim().slice(0, 60) || `clip ${i + 1}`
      const path = await free(dir, `${stem} - ${title}.mp4`)
      const stage = `Exportando clip ${i + 1} de ${clips.length}`
      reportExport({ stage, value: 0 })
      const part = slice(cut ? stripFillers(project) : project, clip)
      // Los recortes del video completo, contados desde el comienzo del clip.
      const inside = cuts
        .filter((c) => c.end > clip.start && c.start < clip.end)
        .map((c) => ({ start: Math.max(0, c.start - clip.start), end: Math.min(clip.end, c.end) - clip.start }))
      await burn(part, path, resolution, { start: clip.start, cuts: inside, signal, onProgress: (value) => reportExport({ stage, value }) })
      first ||= path
    }
  }, 'export')
  announce('Los clips ya están listos.')
  return first
}

/** Consultas a Claude que no cambian el proyecto. */
function askClaude<T>(stage: string, project: Project, work: (context: LlmContext) => Promise<T>): Promise<T> {
  return exclusive(async (signal) => {
    const settings = await secrets()
    if (!settings.anthropicKey) throw new Error('Para esto agrega tu clave de Anthropic en Ajustes.')
    report({ stage, value: null })
    return work({ key: settings.anthropicKey, model: settings.llmModel, glossary: '', language: project.language, signal })
  })
}

async function importSubtitles(video: OpenedVideo, style: SubtitleStyle) {
  const cues = await chooseSubtitles(video.videoPath)
  if (!cues) return null
  return exclusive((signal) => importProject(video, cues, style, signal, report))
}

async function chooseSubtitles(videoPath: string) {
  const chosen = await dialog.showOpenDialog(window!, {
    title: 'Elige el archivo de subtítulos',
    defaultPath: dirname(videoPath),
    properties: ['openFile'],
    filters: [{ name: 'Subtítulos', extensions: ['srt', 'vtt'] }]
  })
  if (chosen.canceled) return null
  const bytes = await readFile(chosen.filePaths[0])
  // Muchos SRT antiguos no vienen en UTF-8.
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes)
  }
  return parseSubtitles(text)
}

async function chooseVideos(): Promise<OpenedVideo[]> {
  const chosen = await dialog.showOpenDialog(window!, {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Videos', extensions: VIDEO_EXTENSIONS }]
  })
  if (chosen.canceled) return []
  const results = await Promise.allSettled(chosen.filePaths.map(openVideo))
  const opened = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
  const failed = results.find((r) => r.status === 'rejected')
  if (!opened.length && failed) throw failed.reason
  return opened
}

/** Los proyectos de versiones anteriores no tenían miniatura. */
async function listProjects() {
  const projects = await store.listProjects()
  const bare = projects.filter((p) => !p.thumbnail && !p.missing).slice(0, 12)
  if (!bare.length) return projects
  for (const { id } of bare) await addThumbnail((await store.loadProject(id)).project)
  return store.listProjects()
}

async function installUpdate(): Promise<void> {
  if (busy()) throw new Error('Espera a que termine el trabajo en curso.')
  await exclusive(async (signal) => {
    const manifest = await updater.checkForUpdate()
    if (!manifest) return
    const stage = `Descargando la versión ${manifest.version}`
    const file = await updater.downloadUpdate(manifest, signal, (value) => report({ stage, value }))
    report({ stage: 'Instalando', value: null })
    // Se instala cuando el trabajo ya terminó, para que cerrar no pregunte nada.
    setImmediate(() => void updater.installUpdate(file).catch((e) => dialog.showErrorBox('No se pudo actualizar', e.message)))
  })
}

function registerIpc(): void {
  ipcMain.handle('settings:get', () => publicSettings())
  ipcMain.handle('settings:save', async (e, update) => {
    const settings = await saveSettings(update)
    if (e.sender !== window?.webContents) window?.webContents.send('settings-changed')
    return settings
  })
  ipcMain.handle('video:choose', () => chooseVideos())
  ipcMain.handle('video:import', (_e, video: OpenedVideo, style: SubtitleStyle) => importSubtitles(video, style))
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
  ipcMain.handle('project:list', async () => {
    const projects = await listProjects()
    await refreshMenu()
    return projects
  })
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
  ipcMain.handle('project:delete', async (_e, id: string) => {
    await store.deleteProject(id)
    await refreshMenu()
  })
  ipcMain.handle('subtitles:read', async (_e, project: Project) => {
    const cues = await chooseSubtitles(project.videoPath)
    if (!cues) return null
    const inside = cues.filter((c) => c.start < project.media.duration)
    if (!inside.length) throw new Error('El archivo no tiene subtítulos que caigan dentro del video.')
    return inside
  })
  ipcMain.handle('settings:window', () => openSettingsWindow())
  ipcMain.handle('project:export', (_e, request: ExportRequest) => exportProject(request))
  ipcMain.handle('project:export-clips', (_e, project: Project, clips: Clip[], resolution: Resolution, cut: boolean) =>
    exportClips(project, clips, resolution, cut)
  )
  ipcMain.handle('project:publish', (_e, project: Project) =>
    askClaude('Escribiendo los textos', project, (context) => publishTexts(project.cues, context))
  )
  ipcMain.handle('project:clips', (_e, project: Project) =>
    askClaude('Buscando los mejores momentos', project, (context) => suggestClips(project.cues, context))
  )
  ipcMain.handle('logo:choose', () => chooseLogo())
  ipcMain.handle('logo:remove', async () => {
    await rm(logoFile(), { force: true })
    return publicSettings()
  })
  ipcMain.handle('faces:find', (_e, project: Project) =>
    exclusive((signal) => {
      const stage = 'Buscando a quien habla'
      report({ stage, value: 0 })
      return findFraming(project, signal, (value) => report({ stage, value }))
    })
  )
  ipcMain.handle('speakers:find', (_e, project: Project, people: number | null) =>
    exclusive((signal) => findSpeakers(project, people, signal, report))
  )
  ipcMain.handle('cover:preview', (_e, project: Project, options: CoverOptions) => previewCover(project, options))
  ipcMain.handle('cover:save', (_e, project: Project, options: CoverOptions) => saveCover(project, options))
  ipcMain.handle('update:check', async (e) => {
    const manifest = await updater.checkForUpdate()
    // Se buscó desde Ajustes: que la ventana principal también lo sepa.
    if (manifest && e.sender !== window?.webContents) sendCommand('update')
    return manifest && { version: manifest.version }
  })
  ipcMain.handle('update:install', () => installUpdate())
  ipcMain.handle('job:cancel', () => jobs.main?.abort())
  ipcMain.handle('export:cancel', () => jobs.export?.abort())
  ipcMain.handle('shell:show', (_e, path: string) => shell.showItemInFolder(path))
}

let settingsWindow: BrowserWindow | null = null

function sendCommand(command: Command): void {
  // Con la ventana de Ajustes delante, deshacer es de sus campos, no del video.
  if (settingsWindow?.isFocused() && (command === 'undo' || command === 'redo')) return settingsWindow.webContents[command]()
  // En Mac la app sigue abierta sin ventana.
  if (!window) return createWindow()
  window.webContents.send('command', command)
}

let editing = false
/** El menú lista los últimos videos y apaga lo que solo sirve con uno abierto. */
async function refreshMenu(): Promise<void> {
  const recents = (await store.listProjects())
    .filter((p) => !p.missing)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 8)
  setMenu(editing, sendCommand, recents)
}

const background = () => (nativeTheme.shouldUseDarkColors ? '#17181c' : '#f5f5f7')

/** Las páginas nunca navegan fuera de la app ni abren ventanas. */
function contain(target: BrowserWindow): void {
  target.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  target.webContents.on('will-navigate', (event) => event.preventDefault())
}

const page = (query = '') => (process.env.ELECTRON_RENDERER_URL ?? `${ORIGIN}/index.html`) + query

/** Ventana de Ajustes, como la usan las apps de Mac. */
function openSettingsWindow(): void {
  if (settingsWindow) return settingsWindow.focus()
  settingsWindow = new BrowserWindow({
    width: 540,
    height: 620,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    backgroundColor: background(),
    title: 'Ajustes',
    webPreferences: { preload: join(here, '../preload/index.cjs'), sandbox: true, contextIsolation: true }
  })
  contain(settingsWindow)
  settingsWindow.on('closed', () => (settingsWindow = null))
  void settingsWindow.loadURL(page('?ajustes'))
}

/** Colores de los botones de la ventana en Windows, iguales a la barra de la app. */
const overlay = () => ({
  color: nativeTheme.shouldUseDarkColors ? '#1f2126' : '#ffffff',
  symbolColor: nativeTheme.shouldUseDarkColors ? '#f2f3f5' : '#1b1c1f',
  // Deja ver la línea que separa la barra.
  height: 47
})

function createWindow(): void {
  window = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1040,
    minHeight: 680,
    backgroundColor: background(),
    title: 'SubSub',
    // La barra de la app hace de barra de título; los botones de la ventana siguen siendo los del sistema.
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 17 } }
      : { titleBarStyle: 'hidden' as const, titleBarOverlay: overlay() }),
    webPreferences: { preload: join(here, '../preload/index.cjs'), sandbox: true, contextIsolation: true }
  })
  contain(window)
  window.on('close', (event) => {
    if (!busy()) return
    const answer = dialog.showMessageBoxSync(window!, {
      type: 'warning',
      message: 'Hay un trabajo en curso',
      detail: 'Si cierras ahora se cancela.',
      buttons: ['Seguir trabajando', 'Cancelar y salir'],
      defaultId: 0,
      cancelId: 0
    })
    if (answer === 0) event.preventDefault()
    else cancelAll()
  })
  window.on('closed', () => {
    window = null
    settingsWindow?.close()
  })
  void window.loadURL(page())
}

const argument = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const selfTestArg = argument('self-test')
// Las compilaciones automáticas comprueban con esto que la app se actualiza.
const updateLog = argument('self-update')

async function selfUpdate(log: string): Promise<void> {
  try {
    const manifest = await updater.checkForUpdate()
    if (!manifest) throw new Error(`No hay versión posterior a ${app.getVersion()}.`)
    const file = await updater.downloadUpdate(manifest)
    await writeFile(log, `Actualizando de ${app.getVersion()} a ${manifest.version}`)
    await updater.installUpdate(file)
  } catch (error) {
    await writeFile(log, `ACTUALIZACIÓN FALLIDA: ${error instanceof Error ? error.stack : error}`)
    app.exit(1)
  }
}

// Una sola copia abierta: dos a la vez se pisarían los proyectos y las descargas.
const automated = selfTestArg || updateLog
if (!automated && !app.requestSingleInstanceLock()) app.exit(0)
app.on('second-instance', () => {
  if (window?.isMinimized()) window.restore()
  window?.focus()
})

app.whenReady().then(async () => {
  app.setAppUserModelId('com.plonf.subsub')
  if (selfTestArg) return selfTest(resolve(selfTestArg))
  if (updateLog) return selfUpdate(resolve(updateLog))
  void store.trimCache().catch(() => {})
  handleProtocol(join(here, '../renderer'))
  registerIpc()
  void refreshMenu()
  ipcMain.on('menu:editing', (_e, on: boolean) => {
    editing = on
    void refreshMenu()
  })
  nativeTheme.on('updated', () => {
    if (process.platform !== 'darwin') window?.setTitleBarOverlay(overlay())
    for (const open of BrowserWindow.getAllWindows()) open.setBackgroundColor(background())
  })
  createWindow()
  app.on('activate', () => !window && createWindow())
})

app.on('window-all-closed', () => {
  cancelAll()
  if (process.platform !== 'darwin') app.quit()
})
