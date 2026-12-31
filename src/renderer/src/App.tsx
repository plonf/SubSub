import { CircleCheck, Info, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { dispatch, useCommands } from './commands'
import type { LoadedProject, Progress, PublicSettings, Update } from '../../shared/types'
import { Editor } from './components/Editor'
import { ExportStatus, type ExportState } from './components/ExportStatus'
import { Help } from './components/Help'
import { Home } from './components/Home'
import { Preparing, type Step } from './components/Preparing'
import { SettingsDialog } from './components/SettingsDialog'
import { Success } from './components/Success'
import { Actions, Asker, Dialog, MAC, plural } from './ui'

/** `label` añade al aviso de progreso de qué video se trata; con los pasos, ocupa la pantalla. */
export type Label = (text: string, picture?: string, steps?: Step[]) => void
export type Run = <T>(work: (label: Label) => Promise<T>) => Promise<T | undefined>

/**
 * Exporta sin bloquear la app. Devuelve el archivo creado y si el avance se mostró aparte;
 * null si no se guardó nada. `done` es lo que se anuncia al terminar.
 */
export type Export = (work: () => Promise<string | null>, done: string) => Promise<{ path: string; background: boolean } | null>

/** Calcula cuánto falta con el ritmo de la etapa actual. */
function useRemaining(progress: Progress | null | undefined): string {
  const stage = useRef({ name: '', since: 0, from: 0 })
  if (progress?.value == null) return ''
  if (stage.current.name !== progress.stage) stage.current = { name: progress.stage, since: Date.now(), from: progress.value }
  const { since, from } = stage.current
  const elapsed = (Date.now() - since) / 1000
  if (elapsed <= 3 || progress.value <= from) return ''
  const left = (elapsed / (progress.value - from)) * (1 - progress.value)
  return left > 90 ? `faltan unos ${Math.round(left / 60)} min` : `faltan unos ${Math.max(1, Math.round(left))} s`
}

interface Notice {
  kind: 'error' | 'success' | 'info'
  lines: string[]
  /** Había una ventana abierta: un aviso detrás de ella no se podría ver. */
  modal: boolean
  /** Archivo que se puede mostrar en su carpeta. */
  path?: string
}

const notice = (lines: string[], kind: Notice['kind'], path?: string): Notice | null =>
  lines.length ? { kind, lines, path, modal: !!document.querySelector('dialog[open]:not(.progress)') } : null

export function App() {
  const [settings, setSettings] = useState<PublicSettings | null>(null)
  const [loaded, setLoaded] = useState<LoadedProject | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [message, setMessage] = useState<Notice | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [help, setHelp] = useState<'first' | 'asked' | null>(() => (localStorage.getItem('tutorialSeen') ? null : 'first'))
  const [ready, setReady] = useState('')
  const [label, setLabel] = useState<{ text: string; picture?: string; steps?: Step[] }>({ text: '' })
  const [exported, setExported] = useState<{ progress: Progress } | { path: string; done: string } | null>(null)
  /** La exportación en curso; `started` cuando ya muestra su avance. */
  const exporting = useRef<{ started: boolean } | null>(null)
  const [update, setUpdate] = useState<Update | null>(null)
  const [incoming, setIncoming] = useState<File[]>([])
  /** Se pidió abrir un video desde otra pantalla. */
  const [wantsOpen, setWantsOpen] = useState(false)

  const closeHelp = () => {
    localStorage.setItem('tutorialSeen', '1')
    setHelp(null)
  }
  useEffect(() => {
    if (!ready) return
    const timer = setTimeout(() => setReady(''), 3500)
    return () => clearTimeout(timer)
  }, [ready])

  useEffect(() => {
    void window.api.getSettings().then(setSettings)
    // Sin conexión no pasa nada: se vuelve a mirar la próxima vez.
    void window.api.checkUpdate().then(setUpdate, () => {})
    return window.api.onProgress(setProgress)
  }, [])
  // Lo que se guarda en la ventana de Ajustes se ve aquí al momento.
  useEffect(() => window.api.onSettingsChanged(() => void window.api.getSettings().then(setSettings)), [])

  useEffect(
    () =>
      window.api.onExportProgress((progress) => {
        if (!exporting.current) return
        exporting.current.started = true
        setExported({ progress })
      }),
    []
  )
  const remaining = useRemaining(progress)
  const exportRemaining = useRemaining(exported && 'progress' in exported ? exported.progress : null)

  /** Ejecuta un trabajo largo mostrando el avance y los errores. */
  const run: Run = async (work) => {
    setBusy(true)
    setProgress(null)
    setMessage(null)
    setLabel({ text: '' })
    try {
      return await work((text, picture, steps) => {
        setProgress(null)
        setLabel({ text, picture, steps })
      })
    } catch (error) {
      const text = (error as Error).message
      if (text !== 'CANCELADO') setMessage(notice([text], 'error'))
      return undefined
    } finally {
      setBusy(false)
      void window.api.getSettings().then(setSettings)
    }
  }

  const runExport: Export = async (work, done) => {
    if (exporting.current) {
      setMessage(notice(['Ya se está exportando. Espera a que termine o cancélalo.'], 'info'))
      return null
    }
    const job = (exporting.current = { started: false })
    setMessage(null)
    try {
      const path = await work()
      if (job.started) setExported(path ? { path, done } : null)
      return path ? { path, background: job.started } : null
    } catch (error) {
      setExported(null)
      const text = (error as Error).message
      if (text !== 'CANCELADO') setMessage(notice([text], 'error'))
      return null
    } finally {
      exporting.current = null
    }
  }

  const notify = (lines: string[], kind: Notice['kind'] = 'info', path?: string) => setMessage(notice(lines, kind, path))

  const open = async (id: string, warnings: string[] = [], fresh = false) => {
    const project = await run(() => window.api.loadProject(id))
    if (project) setLoaded(project)
    if (project && fresh) setReady(`¡Subtítulos listos! ${plural(project.project.cues.length, 'línea', 'líneas')}.`)
    if (warnings.length) notify(warnings)
  }

  useEffect(() => window.api.onCommand((command) => dispatch(command, 'menu')), [])
  useEffect(() => window.api.setEditing(!!loaded), [!!loaded])
  useCommands((command) => {
    if (command === 'open') {
      setLoaded(null)
      setWantsOpen(true)
    } else if (command === 'settings') openSettings()
    else if (command.startsWith('recent:')) {
      const id = command.slice(7)
      // El que ya está abierto no se relee: podría perder cambios sin guardar.
      if (!busy && id !== loaded?.project.id) void open(id)
    }
    else if (command === 'help') setHelp('asked')
    else if (command === 'update') void checkUpdate()
    else return false
    return true
  })

  function openSettings() {
    if (MAC) void window.api.openSettingsWindow()
    else setShowSettings(true)
  }

  async function checkUpdate() {
    try {
      const found = await window.api.checkUpdate()
      setUpdate(found)
      if (!found) notify(['Tienes la última versión.'], 'success')
      else if (loaded) notify([`Hay una versión nueva (${found.version}). Vuelve a Inicio para instalarla.`])
    } catch (error) {
      setMessage(notice([(error as Error).message], 'error'))
    }
  }

  // Los mismos atajos sirven en cualquier pantalla.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return
      const command = e.key.toLowerCase() === 'o' ? 'open' : e.key === ',' ? 'settings' : null
      if (!command) return
      e.preventDefault()
      dispatch(command, 'key')
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  if (!settings) return null
  return (
    <>
      {loaded ? (
        <Editor
          key={loaded.project.id}
          loaded={loaded}
          settings={settings}
          run={run}
          onExport={runExport}
          exporting={!!exported && 'progress' in exported}
          onClose={() => setLoaded(null)}
          onSettings={openSettings}
          onHelp={() => setHelp('asked')}
          notify={notify}
          onSettingsSaved={setSettings}
          onOpenFiles={(files) => {
            setLoaded(null)
            setIncoming(files)
          }}
        />
      ) : (
        <Home
          settings={settings}
          run={run}
          open={open}
          onSettings={openSettings}
          onHelp={() => setHelp('asked')}
          notify={notify}
          incoming={incoming}
          onIncoming={() => setIncoming([])}
          wantsOpen={wantsOpen}
          onOpened={() => setWantsOpen(false)}
        />
      )}

      {showSettings && (
        <SettingsDialog
          settings={settings}
          onSaved={setSettings}
          onUpdate={(found) => {
            setUpdate(found)
            if (loaded) notify([`Hay una versión nueva (${found.version}). Vuelve a Inicio para instalarla.`])
          }}
          onClose={() => setShowSettings(false)}
        />
      )}

      {update && !busy && !loaded && (
        <div className="update" role="status">
          <span>Hay una versión nueva de SubSub ({update.version}).</span>
          <button className="primary" onClick={() => void run(() => window.api.installUpdate())}>
            Actualizar ahora
          </button>
          <button onClick={() => setUpdate(null)}>Después</button>
        </div>
      )}

      {exported && (
        <ExportStatus
          state={'progress' in exported ? { ...exported, remaining: exportRemaining } : exported}
          onClose={() => setExported(null)}
        />
      )}

      {help && <Help firstTime={help === 'first'} onClose={closeHelp} />}

      {ready && !busy && (
        <div className="ready" role="status" onClick={() => setReady('')}>
          <Success />
          <strong>{ready}</strong>
        </div>
      )}

      {message &&
        !busy &&
        (message.modal ? (
          <Dialog title={message.kind === 'error' ? 'No se pudo completar' : 'Aviso'} onClose={() => setMessage(null)}>
            {message.lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
            <Actions
              main={
                <button className="primary" autoFocus onClick={() => setMessage(null)}>
                  Entendido
                </button>
              }
            />
          </Dialog>
        ) : (
          <div className={`toast ${message.kind}`} role={message.kind === 'error' ? 'alert' : 'status'}>
            {message.kind === 'error' ? <TriangleAlert /> : message.kind === 'success' ? <CircleCheck /> : <Info />}
            <div>
              {message.lines.map((line) => (
                <p key={line}>{line}</p>
              ))}
              {message.path && (
                <button className="link" onClick={() => void window.api.showInFolder(message.path!)}>
                  Mostrar en la carpeta
                </button>
              )}
            </div>
            <button className="icon ghost" aria-label="Cerrar" onClick={() => setMessage(null)}>
              <X />
            </button>
          </div>
        ))}

      <Asker />

      {busy && (
        <Dialog title="Trabajando" onClose={() => {}} className={`progress ${label.steps ? 'full' : ''}`} locked hideTitle>
          {label.steps ? (
            <>
              <div className="drag" />
              <Preparing
                key={label.text}
                name={label.text}
                picture={label.picture}
                steps={label.steps}
                progress={progress}
                remaining={remaining}
                onCancel={() => void window.api.cancel()}
              />
            </>
          ) : (
            <>
              {label.picture && <img src={label.picture} alt="" />}
              {label.text && <strong>{label.text}</strong>}
              <p role="status">{progress?.stage ?? 'Un momento…'}</p>
              <progress value={progress?.value ?? undefined} max={1} />
              {progress?.value != null && (
                <span className="muted">
                  {Math.round(progress.value * 100)} %{remaining && ` · ${remaining}`}
                </span>
              )}
              <button onClick={() => void window.api.cancel()}>Cancelar</button>
            </>
          )}
        </Dialog>
      )}
    </>
  )
}
