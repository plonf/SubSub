import { useEffect, useState } from 'react'
import type { LoadedProject, Progress, PublicSettings } from '../../shared/types'
import { Editor } from './components/Editor'
import { Home } from './components/Home'
import { SettingsDialog } from './components/SettingsDialog'

export type Run = <T>(work: () => Promise<T>) => Promise<T | undefined>

export function App() {
  const [settings, setSettings] = useState<PublicSettings | null>(null)
  const [loaded, setLoaded] = useState<LoadedProject | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [messages, setMessages] = useState<string[]>([])
  const [showSettings, setShowSettings] = useState(false)

  useEffect(() => {
    void window.api.getSettings().then(setSettings)
    return window.api.onProgress(setProgress)
  }, [])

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

  const open = async (id: string, warnings: string[] = []) => {
    const project = await run(() => window.api.loadProject(id))
    if (project) setLoaded(project)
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
        />
      ) : (
        <Home settings={settings} run={run} open={open} onSettings={() => setShowSettings(true)} />
      )}

      {showSettings && <SettingsDialog settings={settings} onSaved={setSettings} onClose={() => setShowSettings(false)} />}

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
            {progress?.value != null && <span>{Math.round(progress.value * 100)} %</span>}
            <button onClick={() => void window.api.cancel()}>Cancelar</button>
          </div>
        </div>
      )}
    </>
  )
}
