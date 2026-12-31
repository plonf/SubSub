import { useEffect, useState } from 'react'
import type { LlmModel, PublicSettings, Update } from '../../../shared/types'
import { corrections, saveCorrections } from '../prefs'
import { Actions, Dialog, Tabs } from '../ui'

interface Props {
  settings: PublicSettings
  onSaved: (settings: PublicSettings) => void
  onUpdate: (update: Update) => void
}

type Section = 'services' | 'corrections' | 'about'
const SECTIONS: [Section, string][] = [
  ['services', 'Servicios'],
  ['corrections', 'Correcciones'],
  ['about', 'Acerca de']
]

/** El contenido de los ajustes: el mismo en el diálogo de Windows y en la ventana de Mac. */
function Sections({ settings, onSaved, onUpdate }: Props) {
  const [section, setSection] = useState<Section>('services')
  return (
    <>
      <Tabs label="Secciones de ajustes" tabs={SECTIONS} value={section} onChange={setSection} />
      <div className="settings-body" role="tabpanel">
        {section === 'services' && <Services settings={settings} onSaved={onSaved} />}
        {section === 'corrections' && <Corrections />}
        {section === 'about' && <About version={settings.version} onUpdate={onUpdate} />}
      </div>
    </>
  )
}

function Services({ settings, onSaved }: Pick<Props, 'settings' | 'onSaved'>) {
  const [anthropic, setAnthropic] = useState('')
  const [eleven, setEleven] = useState('')
  const [error, setError] = useState('')

  const save = async (update: Parameters<typeof window.api.saveSettings>[0]) => {
    try {
      onSaved(await window.api.saveSettings(update))
      setError('')
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    }
  }

  const keyField = (
    label: string,
    help: string,
    value: string,
    set: (v: string) => void,
    saved: boolean,
    field: 'anthropicKey' | 'elevenLabsKey'
  ) => {
    const keep = () => void (value && save({ [field]: value }).then((ok) => ok && set('')))
    return (
      <div className="column">
        <label htmlFor={field}>{label}</label>
        <div className="with-button">
          <input
            id={field}
            type="password"
            value={value}
            onChange={(e) => set(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && keep()}
            placeholder={saved ? 'Guardada. Escribe otra para cambiarla.' : 'Pega aquí la clave'}
          />
          {saved && !value ? (
            <button onClick={() => void save({ [field]: '' })}>Borrar</button>
          ) : (
            <button disabled={!value} onClick={keep}>
              Guardar
            </button>
          )}
        </div>
        <small>{help}</small>
      </div>
    )
  }

  return (
    <>
      <p className="muted">La transcripción en tu computadora no necesita ninguna clave.</p>
      {keyField(
        'Clave de Anthropic (Claude)',
        'Para corregir y traducir. Se crea en console.anthropic.com y se paga por uso; la suscripción de claude.ai no la incluye.',
        anthropic,
        setAnthropic,
        settings.hasAnthropicKey,
        'anthropicKey'
      )}
      <label className="column">
        Modelo para corregir y traducir
        <select value={settings.llmModel} onChange={(e) => void save({ llmModel: e.target.value as LlmModel })}>
          <option value="claude-opus-5-6">Opus 5.6 · mejor calidad</option>
          <option value="claude-sonnet-5-6">Sonnet 5.6 · equilibrado</option>
          <option value="claude-haiku-5-5">Haiku 5.5 · económico</option>
        </select>
        <small>Precio por millón de tokens: Opus US$4 / 20, Sonnet US$2 / 10, Haiku US$0,10 / 0,50.</small>
      </label>
      {keyField(
        'Clave de ElevenLabs (opcional)',
        'Transcripción externa, alternativa a la local. Se crea en elevenlabs.io.',
        eleven,
        setEleven,
        settings.hasElevenLabsKey,
        'elevenLabsKey'
      )}
      {error && <p className="error">{error}</p>}
    </>
  )
}

function Corrections() {
  const [learned, setLearned] = useState(corrections)
  if (!learned.length) {
    return <p className="muted">Todavía no hay ninguna. Cuando corrijas una palabra, SubSub te ofrecerá recordarla.</p>
  }
  return (
    <>
      <p className="muted">Se aplican solas en los próximos videos.</p>
      {learned.map((c) => (
        <div key={c.from} className="learned-row">
          <span>
            «{c.from}» → «{c.to}»
          </span>
          <button
            onClick={() => {
              const next = learned.filter((x) => x !== c)
              setLearned(next)
              saveCorrections(next)
            }}
          >
            Olvidar
          </button>
        </div>
      ))}
    </>
  )
}

function About({ version, onUpdate }: { version: string; onUpdate: (update: Update) => void }) {
  const [status, setStatus] = useState('')
  const check = async () => {
    setStatus('Buscando…')
    try {
      const update = await window.api.checkUpdate()
      if (!update) return setStatus('Tienes la última versión.')
      setStatus(`Hay una versión nueva (${update.version}). Se instala desde Inicio.`)
      onUpdate(update)
    } catch (e) {
      setStatus((e as Error).message)
    }
  }
  return (
    <>
      <p>
        <strong>SubSub</strong> <span className="muted">versión {version}</span>
      </p>
      <p className="muted">Subtítulos hechos en tu computadora. El video original no se toca.</p>
      <div className="version">
        <button onClick={() => void check()}>Buscar actualizaciones</button>
        {status && <small role="status">{status}</small>}
      </div>
    </>
  )
}

export function SettingsDialog({ onClose, onUpdate, ...props }: Props & { onClose: () => void }) {
  return (
    <Dialog title="Ajustes" onClose={onClose} className="settings">
      <Sections
        {...props}
        onUpdate={(update) => {
          onUpdate(update)
          onClose()
        }}
      />
      <Actions
        main={
          <button className="primary" onClick={onClose}>
            Listo
          </button>
        }
      />
    </Dialog>
  )
}

/** En Mac, los ajustes son una ventana aparte. */
export function SettingsWindow() {
  const [settings, setSettings] = useState<PublicSettings | null>(null)
  useEffect(() => {
    document.title = 'Ajustes'
    void window.api.getSettings().then(setSettings)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && window.close()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  if (!settings) return null
  return (
    <main className="settings settings-window">
      <Sections settings={settings} onSaved={setSettings} onUpdate={() => {}} />
    </main>
  )
}
