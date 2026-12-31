import { useState } from 'react'
import type { LlmModel, PublicSettings, Update } from '../../../shared/types'
import { corrections, saveCorrections } from '../prefs'
import { Actions, Dialog } from '../ui'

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
    <Dialog title="Ajustes" onClose={onClose}>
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
