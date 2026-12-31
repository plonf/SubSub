import { useEffect, useRef, useState } from 'react'
import type { LoadedProject, Progress, PublicSettings } from '../../shared/types'
import { Editor } from './components/Editor'
import { Help } from './components/Help'
import { Home } from './components/Home'
import { SettingsDialog } from './components/SettingsDialog'
import { Success } from './components/Success'

export type Run = <T>(work: () => Promise<T>) => Promise<T | undefined>

export function App() {
  const [settings, setSettings] = useState<PublicSettings | null>(null)
  const [loaded, setLoaded] = useState<LoadedProject | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [messages, setMessages] = useState<string[]>([])
  const [showSettings, setShowSettings] = useState(false)
  const [help, setHelp] = useState<'first' | 'asked' | null>(() => (localStorage.getItem('tutorialSeen') ? null : 'first'))
  const [ready, setReady] = useState('')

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
    return window.api.onProgress(setProgress)
  }, [])

  // Tiempo restante, calculado con el ritmo de la etapa actual.
  const stage = useRef({ name: '', since: 0, from: 0 })
  let remaining = ''
  if (progress?.value != null) {
    if (stage.current.name !== progress.stage) stage.current = { name: progress.stage, since: Date.now(), from: progress.value }
    const { since, from } = stage.current
    const elapsed = (Date.now() - since) / 1000
    if (elapsed > 3 && progress.value > from) {
      const left = (elapsed / (progress.value - from)) * (1 - progress.value)
      remaining = left > 90 ? `faltan unos ${Math.round(left / 60)} min` : `faltan unos ${Math.max(1, Math.round(left))} s`
    }
  }

  /** Ejecuta un trabajo largo mostrando el avance y los errores. */
  const run: Run = async (work) => {
    setBusy(true)
    setProgress(null)
    setMessages([])
    try {
      return await work()
    } catch (error) {
      const message = (error as Error).message
      if (message !== 'CANCELADO') setMessages([message])
      return undefined
    } finally {
      setBusy(false)
      void window.api.getSettings().then(setSettings)
    }
  }

  const open = async (id: string, warnings: string[] = [], fresh = false) => {
    const project = await run(() => window.api.loadProject(id))
    if (project) setLoaded(project)
    if (project && fresh) setReady(`¡Subtítulos listos! ${project.project.cues.length} líneas.`)
    if (warnings.length) setMessages(warnings)
  }

  if (!settings) return null
  return (
    <>
      {loaded ? (
        <Editor
          key={loaded.project.id}
          loaded={loaded}
          settings={settings}
          run={run}
          onClose={() => setLoaded(null)}
          onSettings={() => setShowSettings(true)}
          onHelp={() => setHelp('asked')}
          notify={setMessages}
        />
      ) : (
        <Home settings={settings} run={run} open={open} onSettings={() => setShowSettings(true)} onHelp={() => setHelp('asked')} />
      )}

      {showSettings && <SettingsDialog settings={settings} onSaved={setSettings} onClose={() => setShowSettings(false)} />}

      {help && <Help firstTime={help === 'first'} onClose={closeHelp} />}

      {ready && !busy && (
        <div className="ready" role="status" onClick={() => setReady('')}>
          <Success />
          <strong>{ready}</strong>
        </div>
      )}

      {messages.length > 0 && !busy && (
        <div className="toast" role="alert">
          <div>
            {messages.map((m) => (
              <p key={m}>{m}</p>
            ))}
          </div>
          <button onClick={() => setMessages([])}>Cerrar</button>
        </div>
      )}

      {busy && (
        <div className="overlay">
          <div className="dialog progress">
            <p>{progress?.stage ?? 'Un momento…'}</p>
            <progress value={progress?.value ?? undefined} max={1} />
            {progress?.value != null && (
              <span>
                {Math.round(progress.value * 100)} %{remaining && ` · ${remaining}`}
              </span>
            )}
            <button onClick={() => void window.api.cancel()}>Cancelar</button>
          </div>
        </div>
      )}
    </>
  )
}
