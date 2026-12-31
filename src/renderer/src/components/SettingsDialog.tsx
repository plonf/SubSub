import { useEscape } from '../useEscape'
import { useState } from 'react'
import type { LlmModel, PublicSettings, Update } from '../../../shared/types'
import { corrections, saveCorrections } from '../prefs'

interface Props {
  settings: PublicSettings
  onSaved: (settings: PublicSettings) => void
  onClose: () => void
  onUpdate: (update: Update) => void
}

export function SettingsDialog({ settings, onSaved, onClose, onUpdate }: Props) {
  const [learned, setLearned] = useState(corrections)
  const [status, setStatus] = useState('')
  const check = async () => {
    setStatus('Buscando…')
    try {
      const update = await window.api.checkUpdate()
      if (!update) return setStatus('Tienes la última versión.')
      onUpdate(update)
      onClose()
    } catch (e) {
      setStatus((e as Error).message)
    }
  }
  const [anthropic, setAnthropic] = useState('')
  const [eleven, setEleven] = useState('')
  const [model, setModel] = useState<LlmModel>(settings.llmModel)
  const [error, setError] = useState('')
  useEscape(onClose)

  const save = async (update: Parameters<typeof window.api.saveSettings>[0], close: boolean) => {
    try {
      onSaved(await window.api.saveSettings(update))
      if (close) onClose()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const keyField = (label: string, help: string, value: string, set: (v: string) => void, saved: boolean, remove: () => void) => (
    <label className="column">
      {label}
      <input type="password" value={value} onChange={(e) => set(e.target.value)} placeholder={saved ? 'Guardada. Escribe otra para cambiarla.' : 'Pega aquí la clave'} />
      <small>
        {help}{' '}
        {saved && (
          <button type="button" className="link" onClick={remove}>
            Borrar clave
          </button>
        )}
      </small>
    </label>
  )

  return (
    <div className="overlay">
      <div className="dialog">
        <h2>Ajustes</h2>
        <p className="muted">La transcripción en tu computadora no necesita ninguna clave.</p>
        {keyField(
          'Clave de Anthropic (Claude)',
          'Para corregir y traducir. Se crea en console.anthropic.com y se paga por uso; la suscripción de claude.ai no la incluye.',
          anthropic,
          setAnthropic,
          settings.hasAnthropicKey,
          () => void save({ anthropicKey: '' }, false)
        )}
        <label className="column">
          Modelo para corregir y traducir
          <select value={model} onChange={(e) => setModel(e.target.value as LlmModel)}>
            <option value="claude-opus-5-6">Claude Opus 5.6 · mejor calidad (US$4 / 20 por millón de tokens)</option>
            <option value="claude-sonnet-5-6">Claude Sonnet 5.6 · equilibrado (US$2 / 10)</option>
            <option value="claude-haiku-5-5">Claude Haiku 5.5 · económico (US$0,10 / 0,50)</option>
          </select>
        </label>
        {keyField(
          'Clave de ElevenLabs (opcional)',
          'Transcripción externa, alternativa a la local. Se crea en elevenlabs.io.',
          eleven,
          setEleven,
          settings.hasElevenLabsKey,
          () => void save({ elevenLabsKey: '' }, false)
        )}
        {learned.length > 0 && (
          <fieldset>
            <legend>Correcciones que recuerdo</legend>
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
          </fieldset>
        )}
        <div className="version">
          <span className="muted">Versión {settings.version}</span>
          <button onClick={() => void check()}>Buscar actualizaciones</button>
          {status && <small role="status">{status}</small>}
        </div>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button onClick={onClose}>Cancelar</button>
          <button
            className="primary"
            onClick={() =>
              void save({ llmModel: model, ...(anthropic ? { anthropicKey: anthropic } : {}), ...(eleven ? { elevenLabsKey: eleven } : {}) }, true)
            }
          >
            Guardar
          </button>
        </div>
      </div>
    </div>
  )
}
