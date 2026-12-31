import { app } from 'electron'
import { join } from 'node:path'

export const resourcesDir = () => (app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources'))

export function binary(name: 'ffmpeg' | 'ffprobe'): string {
  const file = process.platform === 'win32' ? `${name}.exe` : name
  return app.isPackaged
    ? join(process.resourcesPath, 'bin', file)
    : join(resourcesDir(), 'bin', `${process.platform}-${process.arch}`, file)
}

export const fontsDir = () => join(resourcesDir(), 'fonts')
export const modelsDir = () => process.env.SUBSUB_MODELS_DIR || join(app.getPath('userData'), 'models')
export const projectsDir = () => join(app.getPath('userData'), 'projects')
export const cacheDir = () => join(app.getPath('userData'), 'cache')
export const emojiDir = () => join(resourcesDir(), 'emoji')
export const logoFile = () => join(app.getPath('userData'), 'logo.png')
