export interface Word {
  text: string
  start: number
  end: number
  /** Confianza del reconocimiento, de 0 a 1. */
  conf: number
  /** Palabra puesta por el motor de español; guarda lo que había antes (o '' si sigue a otra). */
  replaced?: string
  /** Otra forma de entenderlo, según el segundo motor. */
  alternative?: string
}

export interface Cue {
  id: string
  start: number
  end: number
  text: string
  translation?: string
  words: Word[]
  /** Motivos por los que conviene que una persona revise esta línea. */
  doubts: string[]
  /** La persona ya la revisó y la dio por buena. */
  confirmed?: boolean
}

export type Position = 'bottom' | 'middle' | 'top'
export type Transition = 'none' | 'fade' | 'pop' | 'slide'

export interface SubtitleStyle {
  fontFamily: string
  /** Tamaño en píxeles sobre un video cuyo lado corto mide 1080. */
  fontSize: number
  color: string
  outlineColor: string
  outlineWidth: number
  shadow: number
  bold: boolean
  uppercase: boolean
  box: boolean
  boxColor: string
  /** 0 = transparente, 1 = opaco. */
  boxOpacity: number
  position: Position
  /** Distancia al borde, en porcentaje de la altura. */
  margin: number
  transition: Transition
  /** Color de la segunda línea en modo bilingüe. */
  secondaryColor: string
  /** Tamaño de la segunda línea respecto de la principal. */
  secondaryScale: number
}

export type Display = 'original' | 'translation' | 'bilingual'
export type Language = 'es' | 'en'
/** Idioma hablado en el video; 'mixed' si se mezclan español e inglés. */
export type SpokenLanguage = Language | 'mixed'

export interface MediaInfo {
  duration: number
  /** Dimensiones tal como se ven, con la rotación ya aplicada. */
  width: number
  height: number
  videoCodec: string
  audioCodec: string | null
}

export interface Project {
  version: 1
  id: string
  videoPath: string
  name: string
  updatedAt: number
  media: MediaInfo
  cues: Cue[]
  style: SubtitleStyle
  display: Display
  translationLanguage: Language | null
  /** Idioma hablado que se indicó al transcribir. */
  language?: SpokenLanguage
}

export type Engine = 'local' | 'elevenlabs'

export interface TranscribeOptions {
  engine: Engine
  language: SpokenLanguage
  review: boolean
  translateTo: Language | null
  /** Nombre del estilo inicial: decide también el largo de las líneas. */
  style: string
  /** Nombres propios y términos que deben escribirse así. */
  glossary: string
}

export type LlmModel = 'claude-opus-5-6' | 'claude-sonnet-5-6' | 'claude-haiku-5-5'

export interface PublicSettings {
  hasElevenLabsKey: boolean
  hasAnthropicKey: boolean
  llmModel: LlmModel
  /** Idiomas cuyos modelos de voz ya están descargados. */
  readyLanguages: SpokenLanguage[]
}

export interface SettingsUpdate {
  elevenLabsKey?: string
  anthropicKey?: string
  llmModel?: LlmModel
}

export interface Progress {
  stage: string
  /** De 0 a 1, o null si no se puede medir. */
  value: number | null
}

export interface ProcessResult {
  project: Project
  /** Avisos sobre pasos que no se pudieron completar. */
  warnings: string[]
}

export interface OpenedVideo {
  videoPath: string
  name: string
  media: MediaInfo
  /** Si este video ya se había subtitulado antes. */
  existingProjectId: string | null
}

export interface ProjectSummary {
  id: string
  name: string
  videoPath: string
  updatedAt: number
}

export interface LoadedProject {
  project: Project
  videoUrl: string
  /** Amplitud máxima por tramo de PEAK_SECONDS, de 0 a 1. */
  peaks: number[]
}

/** txt: texto con tiempos; plain: solo el texto. */
export type ExportKind = 'video' | 'srt' | 'vtt' | 'ass' | 'txt' | 'plain'
export type Resolution = 'original' | '1080' | '720'

export interface ExportRequest {
  kind: ExportKind
  resolution: Resolution
  project: Project
}

export const PEAK_SECONDS = 0.02

export interface Api {
  getSettings(): Promise<PublicSettings>
  saveSettings(update: SettingsUpdate): Promise<PublicSettings>
  chooseVideo(): Promise<OpenedVideo | null>
  openVideo(path: string): Promise<OpenedVideo>
  pathForFile(file: File): string
  process(video: OpenedVideo, options: TranscribeOptions): Promise<ProcessResult>
  translate(project: Project, to: Language, glossary: string): Promise<ProcessResult>
  listProjects(): Promise<ProjectSummary[]>
  loadProject(id: string): Promise<LoadedProject>
  saveProject(project: Project): Promise<void>
  /** Guarda antes de que la ventana se cierre. */
  saveProjectNow(project: Project): void
  deleteProject(id: string): Promise<void>
  export(request: ExportRequest): Promise<string | null>
  cancel(): Promise<void>
  showInFolder(path: string): Promise<void>
  onProgress(listener: (progress: Progress) => void): () => void
}
