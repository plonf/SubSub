import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Api, Command, Progress } from '../shared/types'

const call = async (channel: string, ...args: unknown[]): Promise<any> => {
  try {
    return await ipcRenderer.invoke(channel, ...args)
  } catch (error) {
    // Electron antepone texto técnico al mensaje original.
    throw new Error(String((error as Error).message).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, ''))
  }
}

const api: Api = {
  getSettings: () => call('settings:get'),
  saveSettings: (update) => call('settings:save', update),
  chooseVideos: () => call('video:choose'),
  importSubtitles: (video, style) => call('video:import', video, style),
  openVideo: (path) => call('video:open', path),
  pathForFile: (file) => webUtils.getPathForFile(file),
  process: (video, options) => call('video:process', video, options),
  translate: (project, to, glossary) => call('project:translate', project, to, glossary),
  listProjects: () => call('project:list'),
  loadProject: (id) => call('project:load', id),
  saveProject: (project) => call('project:save', project),
  saveProjectNow: (project) => void ipcRenderer.sendSync('project:save-now', project),
  deleteProject: (id) => call('project:delete', id),
  readSubtitles: (project) => call('subtitles:read', project),
  openSettingsWindow: () => call('settings:window'),
  onSettingsChanged: (listener) => {
    const handler = () => listener()
    ipcRenderer.on('settings-changed', handler)
    return () => ipcRenderer.removeListener('settings-changed', handler)
  },
  export: (request) => call('project:export', request),
  exportClips: (project, clips, resolution, cut) => call('project:export-clips', project, clips, resolution, cut),
  publishTexts: (project) => call('project:publish', project),
  suggestClips: (project) => call('project:clips', project),
  checkUpdate: () => call('update:check'),
  installUpdate: () => call('update:install'),
  cancel: () => call('job:cancel'),
  showInFolder: (path) => call('shell:show', path),
  chooseLogo: () => call('logo:choose'),
  findFraming: (project) => call('faces:find', project),
  removeLogo: () => call('logo:remove'),
  findSpeakers: (project, people) => call('speakers:find', project, people),
  previewCover: (project, cover) => call('cover:preview', project, cover),
  saveCover: (project, cover) => call('cover:save', project, cover),
  onProgress: (listener) => {
    const handler = (_e: unknown, progress: Progress) => listener(progress)
    ipcRenderer.on('progress', handler)
    return () => ipcRenderer.removeListener('progress', handler)
  },
  onExportProgress: (listener) => {
    const handler = (_e: unknown, progress: Progress) => listener(progress)
    ipcRenderer.on('export-progress', handler)
    return () => ipcRenderer.removeListener('export-progress', handler)
  },
  cancelExport: () => call('export:cancel'),
  onCommand: (listener) => {
    const handler = (_e: unknown, command: Command) => listener(command)
    ipcRenderer.on('command', handler)
    return () => ipcRenderer.removeListener('command', handler)
  },
  setEditing: (editing) => ipcRenderer.send('menu:editing', editing)
}

contextBridge.exposeInMainWorld('api', api)
