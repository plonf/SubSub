import { app, safeStorage } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { LlmModel, PublicSettings, SettingsUpdate } from '../shared/types'
import { readyLanguages } from './models'
import { logoFile } from './paths'

interface Stored {
  elevenLabsKey?: string
  anthropicKey?: string
  llmModel?: LlmModel
  /** Carpeta de la última exportación; solo la escribe el proceso principal. */
  exportFolder?: string
}

const file = () => join(app.getPath('userData'), 'settings.json')

const read = async (): Promise<Stored> => {
  try {
    return JSON.parse(await readFile(file(), 'utf8'))
  } catch {
    return {}
  }
}

// Las claves se guardan cifradas con el llavero del sistema.
function encrypt(value: string): string {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('El sistema no permite guardar la clave cifrada.')
  return safeStorage.encryptString(value).toString('base64')
}

function decrypt(value: string | undefined): string | null {
  if (!value) return null
  try {
    return safeStorage.decryptString(Buffer.from(value, 'base64'))
  } catch {
    return null
  }
}

export async function secrets() {
  const stored = await read()
  return {
    elevenLabsKey: decrypt(stored.elevenLabsKey),
    anthropicKey: decrypt(stored.anthropicKey),
    llmModel: stored.llmModel ?? ('claude-opus-5-6' as LlmModel)
  }
}

export async function publicSettings(): Promise<PublicSettings> {
  const s = await secrets()
  return {
    hasElevenLabsKey: !!s.elevenLabsKey,
    hasAnthropicKey: !!s.anthropicKey,
    llmModel: s.llmModel,
    readyLanguages: await readyLanguages(),
    version: app.getVersion(),
    logo: await readFile(logoFile()).then(
      (bytes) => `data:image/png;base64,${bytes.toString('base64')}`,
      () => undefined
    )
  }
}

/** Una clave vacía borra la guardada; una clave ausente no la toca. */
export async function saveSettings(update: SettingsUpdate): Promise<PublicSettings> {
  const stored = await read()
  for (const key of ['elevenLabsKey', 'anthropicKey'] as const) {
    const value = update[key]?.trim()
    if (update[key] === undefined) continue
    stored[key] = value ? encrypt(value) : undefined
  }
  if (update.llmModel) stored.llmModel = update.llmModel
  await writeFile(file(), JSON.stringify(stored), { mode: 0o600 })
  return publicSettings()
}

export const exportFolder = async () => (await read()).exportFolder

export async function rememberFolder(folder: string): Promise<void> {
  await writeFile(file(), JSON.stringify({ ...(await read()), exportFolder: folder }), { mode: 0o600 })
}
