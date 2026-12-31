import type { Turn } from './speakers'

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
  /** Sitio propio de esta línea, si se movió solo ella. */
  pos?: Point
  /** Persona que la dice: posición en `Project.speakers`. */
  speaker?: number
  /** Centro del encuadre vertical mientras dura la línea; sin definir, automático. */
  focus?: number
  /** Emoji elegido a mano; vacío si se quitó. Sin definir, decide la app. */
  emoji?: string
}

export type Position = 'bottom' | 'middle' | 'top'
export type Transition = 'none' | 'fade' | 'pop' | 'slide'

/** Cómo se animan las palabras mientras se dicen. */
export type Animation = 'none' | 'highlight' | 'karaoke' | 'reveal' | 'bounce'

/** Centro del subtítulo, en fracciones del ancho y del alto del video. */
export interface Point {
  x: number
  y: number
}

export interface SubtitleStyle {
  /** Sitio elegido arrastrando; manda sobre `position` y `margin`. */
  pos?: Point
  animation: Animation
  /** Color de la palabra que suena y de las palabras clave. */
  highlightColor: string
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
  /** Cuadros por segundo, como fracción ("30000/1001"). */
  frameRate?: string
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
  /** Palabras que siempre se resaltan, separadas por comas. */
  keywords?: string
  cuts?: CutSettings
  /** Textos para publicar ya escritos: se pagan una sola vez. */
  publish?: PublishTexts
  /** Para qué red o formato es el video. */
  destination?: Destination
  /** Un color por persona, si se separaron las voces. */
  speakers?: Speaker[]
  /** Poner un emoji a las palabras conocidas. */
  emojis?: boolean
  logo?: LogoPlace
  /** Recorte vertical de un video horizontal. */
  reframe?: Reframe
}

export interface Reframe {
  /** Recorrido de la cámara: [segundo, centro como fracción del ancho]. */
  keys: [number, number][]
  /** Sitios donde suele haber alguien, de izquierda a derecha. */
  people: number[]
}

export interface Speaker {
  name: string
  color: string
}

export interface LogoPlace {
  corner: 'tl' | 'tr' | 'bl' | 'br'
  /** Ancho, en porcentaje del video. */
  size: number
  /** 0 = invisible, 1 = opaco. */
  opacity: number
}

export interface CoverOptions {
  /** Momento del video que se usa de fondo. */
  time: number
  title: string
  style: SubtitleStyle
}

export type Destination = 'redes' | 'youtube' | 'curso'

/** Qué se quita del video al exportar. */
export interface CutSettings {
  silences: boolean
  fillers: boolean
  /** Pausa mínima, en segundos, para recortarla. */
  minSilence: number
}

/** Tramo del video, en segundos. */
export interface Span {
  start: number
  end: number
}

/** Una corrección que la persona pidió recordar. */
export interface Correction {
  from: string
  to: string
}

export type Engine = 'local' | 'elevenlabs'

export interface TranscribeOptions {
  engine: Engine
  language: SpokenLanguage
  review: boolean
  translateTo: Language | null
  /** Estilo inicial: decide también el largo de las líneas. */
  style: SubtitleStyle
  /** Nombres propios y términos que deben escribirse así. */
  glossary: string
  corrections?: Correction[]
}

export type LlmModel = 'claude-opus-5-6' | 'claude-sonnet-5-6' | 'claude-haiku-5-5'

export interface PublicSettings {
  hasElevenLabsKey: boolean
  hasAnthropicKey: boolean
  llmModel: LlmModel
  /** Idiomas cuyos modelos de voz ya están descargados. */
  readyLanguages: SpokenLanguage[]
  version: string
  /** Logo del canal, como data URL. */
  logo?: string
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
  /** Un cuadro del video, como data URL. */
  thumbnail?: string
}

export interface ProjectSummary {
  id: string
  name: string
  videoPath: string
  updatedAt: number
  duration: number
  lines: number
  /** Líneas con dudas sin confirmar. */
  pending: number
  /** Miniatura como data URL. */
  thumbnail?: string
  /** El video ya no está donde estaba. */
  missing: boolean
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
  kinds: ExportKind[]
  /** Versiones de idioma a exportar. */
  versions: Display[]
  resolution: Resolution
  /** Aplicar los recortes configurados en el proyecto. */
  cut: boolean
  project: Project
  /** Guardar en la carpeta de la última vez, sin preguntar. */
  repeat?: boolean
}

export interface Clip extends Span {
  title: string
  reason?: string
}

export interface PublishTexts {
  titles: string[]
  description: string
  hashtags: string[]
  chapters: { time: string; title: string }[]
}

export interface Update {
  version: string
}

export const PEAK_SECONDS = 0.02

export type Tool = 'replace' | 'cuts' | 'script' | 'clips' | 'publish' | 'vertical' | 'speakers' | 'logo' | 'cover'

/** Lo que se puede pedir desde el menú del sistema o el teclado. */
export type Command =
  | 'open'
  | 'import'
  | 'toggle-lines'
  | 'toggle-style'
  | `recent:${string}`
  | 'home'
  | 'export'
  | 'quick-export'
  | 'settings'
  | 'help'
  | 'update'
  | 'undo'
  | 'redo'
  | 'find'
  | 'confirm'
  | 'listen'
  | 'previous'
  | 'next'
  | 'start-here'
  | 'end-here'
  | 'split'
  | 'merge'
  | 'delete'
  | `tool:${Exclude<Tool, 'replace'>}`
  | `translate:${Language}`

export interface Api {
  getSettings(): Promise<PublicSettings>
  saveSettings(update: SettingsUpdate): Promise<PublicSettings>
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
  /** Pide un SRT o VTT y devuelve sus líneas, para reemplazar las del video abierto. */
  readSubtitles(project: Project): Promise<Cue[] | null>
  /** En Mac los ajustes van en su propia ventana. */
  openSettingsWindow(): Promise<void>
  onSettingsChanged(listener: () => void): () => void
  export(request: ExportRequest): Promise<string | null>
  exportClips(project: Project, clips: Clip[], resolution: Resolution, cut: boolean): Promise<string | null>
  /** Crea un proyecto a partir de un SRT o VTT ya hecho. */
  importSubtitles(video: OpenedVideo, style: SubtitleStyle): Promise<ProcessResult | null>
  publishTexts(project: Project): Promise<PublishTexts>
  suggestClips(project: Project): Promise<Clip[]>
  chooseVideos(): Promise<OpenedVideo[]>
  checkUpdate(): Promise<Update | null>
  installUpdate(): Promise<void>
  cancel(): Promise<void>
  showInFolder(path: string): Promise<void>
  chooseLogo(): Promise<PublicSettings | null>
  findFraming(project: Project): Promise<Reframe>
  removeLogo(): Promise<PublicSettings>
  /** Separa las voces; `people` es cuántas hay, o null si no se sabe. */
  findSpeakers(project: Project, people: number | null): Promise<Turn[]>
  /** Imagen de la portada como data URL. */
  previewCover(project: Project, cover: CoverOptions): Promise<string>
  saveCover(project: Project, cover: CoverOptions): Promise<string | null>
  onProgress(listener: (progress: Progress) => void): () => void
  /** La exportación avanza aparte: mientras tanto se puede seguir usando la app. */
  onExportProgress(listener: (progress: Progress) => void): () => void
  cancelExport(): Promise<void>
  onCommand(listener: (command: Command) => void): () => void
  /** El menú del sistema solo activa lo que se puede hacer en la pantalla actual. */
  setEditing(editing: boolean): void
}
