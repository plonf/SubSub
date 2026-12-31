import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'subsub-update-'))
const installer = 'contenido del instalador'
const good = {
  version: '0.2.7',
  file: 'SubSub-Windows.exe',
  size: installer.length,
  sha256: createHash('sha256').update(installer).digest('hex')
}

vi.mock('electron', () => ({
  app: { getPath: () => dir },
  net: { fetch: async () => new Response(installer) }
}))
const { downloadUpdate, isNewer, parseManifest } = await import('../src/main/updater')

afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('actualizaciones', () => {
  it('compara versiones por números, no por texto', () => {
    expect(isNewer('0.2.10', '0.2.9')).toBe(true)
    expect(isNewer('0.2.9', '0.2.9')).toBe(false)
    expect(isNewer('0.1.0', '0.2.0')).toBe(false)
  })

  it('rechaza una descripción que apunte fuera de la carpeta o sin huella', () => {
    expect(parseManifest(good)).toEqual(good)
    expect(() => parseManifest({ ...good, file: '../otro.exe' })).toThrow()
    expect(() => parseManifest({ ...good, sha256: 'x' })).toThrow()
  })

  it('guarda la descarga solo si coincide con la huella publicada', async () => {
    expect(readFileSync(await downloadUpdate(good), 'utf8')).toBe(installer)
    await expect(downloadUpdate({ ...good, sha256: 'b'.repeat(64) })).rejects.toThrow('incompleta')
  })
})
