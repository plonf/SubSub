import { spawn } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { toAss } from '../shared/ass'
import { PEAK_SECONDS, type MediaInfo, type Project, type Resolution, type Span } from '../shared/types'
import { binary, cacheDir, fontsDir } from './paths'

export const SAMPLE_RATE = 16000

interface RunOptions {
  cwd?: string
  signal?: AbortSignal
  onSeconds?: (seconds: number) => void
}

function run(tool: 'ffmpeg' | 'ffprobe', args: string[], options: RunOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const { signal } = options
    if (signal?.aborted) return reject(signal.reason)
    const child = spawn(binary(tool), args, { cwd: options.cwd, windowsHide: true })
    let out = ''
    let errors = ''
    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString()
      if (options.onSeconds) {
        const match = [...text.matchAll(/out_time_us=(\d+)/g)].pop()
        if (match) options.onSeconds(Number(match[1]) / 1e6)
      } else out += text
    })
    child.stderr.on('data', (chunk: Buffer) => (errors = (errors + chunk.toString()).slice(-4000)))
    // Al cancelar se espera a que el proceso termine: en Windows no se puede borrar un archivo en uso.
    const abort = () => child.kill('SIGKILL')
    signal?.addEventListener('abort', abort)
    child.on('error', reject)
    child.on('close', (code) => {
      signal?.removeEventListener('abort', abort)
      if (signal?.aborted) reject(signal.reason)
      else if (code === 0) resolve(out)
      else reject(new Error(`${tool} falló (${code}): ${errors.trim().split('\n').slice(-4).join('\n')}`))
    })
  })
}

/** Borra un archivo o carpeta temporal, insistiendo si Windows aún lo tiene ocupado. */
export const discard = (path: string) => rm(path, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })

const DAMAGED = 'No se pudo leer el archivo: está dañado o no es un video.'

/** "30000/1001" → 29.97 */
function rateOf(fraction = ''): number {
  const [num, den = 1] = fraction.split('/').map(Number)
  return num / den || 0
}

export async function probe(path: string): Promise<MediaInfo> {
  const json = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path]).then(
    JSON.parse,
    (error: NodeJS.ErrnoException) => {
      // Si no arrancó ffprobe, el problema no es el archivo.
      if (error.code) throw error
      throw new Error(DAMAGED)
    }
  )
  const streams: any[] = json.streams ?? []
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  if (!video) throw new Error('El archivo no tiene video.')
  const audio = streams.find((s) => s.codec_type === 'audio')
  const frameRate = [video.avg_frame_rate, video.r_frame_rate].find((r) => rateOf(r) > 1 && rateOf(r) <= 240)
  const rotation = Number(video.side_data_list?.find((d: any) => d.rotation != null)?.rotation ?? video.tags?.rotate ?? 0)
  const turned = Math.abs(rotation % 180) === 90
  // Los píxeles no cuadrados cambian el ancho con el que se ve el video.
  const [num, den] = String(video.sample_aspect_ratio ?? '1:1').split(':').map(Number)
  const width = num > 0 && den > 0 ? Math.round((video.width * num) / den) : video.width
  return {
    duration: Number(json.format?.duration ?? video.duration ?? 0),
    width: turned ? video.height : width,
    height: turned ? width : video.height,
    videoCodec: video.codec_name,
    audioCodec: audio?.codec_name ?? null,
    frameRate: frameRate ?? '30'
  }
}

/** Rellena los huecos del audio para que sus tiempos coincidan con los del video. */
const SYNC = 'aresample=async=1:first_pts=0'

/** Audio mono a 16 kHz en bruto (float32), el formato que pide el reconocedor. */
export async function extractAudio(video: string, out: string, signal?: AbortSignal): Promise<void> {
  await run(
    'ffmpeg',
    ['-v', 'error', '-y', '-i', video, '-vn', '-map', '0:a:0', '-af', SYNC, '-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 'f32le', out],
    { signal }
  )
}

export async function peaks(rawFile: string): Promise<number[]> {
  const data = await readFile(rawFile)
  const samples = new Float32Array(data.buffer, data.byteOffset, Math.floor(data.byteLength / 4))
  const size = Math.round(SAMPLE_RATE * PEAK_SECONDS)
  const out: number[] = []
  for (let i = 0; i < samples.length; i += size) {
    let max = 0
    for (let j = i; j < Math.min(i + size, samples.length); j++) max = Math.max(max, Math.abs(samples[j]))
    out.push(Math.round(Math.min(1, max) * 100) / 100)
  }
  return out
}

export async function encodeFlac(video: string, out: string, signal?: AbortSignal): Promise<void> {
  await run('ffmpeg', ['-v', 'error', '-y', '-i', video, '-vn', '-map', '0:a:0', '-af', SYNC, '-ac', '1', '-ar', String(SAMPLE_RATE), out], { signal })
}

const playsDirectly = (path: string, media: MediaInfo) =>
  ['.mp4', '.m4v', '.mov', '.webm'].includes(extname(path).toLowerCase()) &&
  ['h264', 'vp8', 'vp9', 'av1'].includes(media.videoCodec) &&
  (!media.audioCodec || ['aac', 'mp3', 'opus', 'vorbis'].includes(media.audioCodec))

/** Devuelve un archivo que la vista previa puede reproducir, convirtiendo una copia si hace falta. */
export async function playable(
  path: string,
  media: MediaInfo,
  id: string,
  signal?: AbortSignal,
  onProgress?: (value: number) => void
): Promise<string> {
  if (playsDirectly(path, media)) return path
  await mkdir(cacheDir(), { recursive: true })
  const info = await stat(path)
  const proxy = join(cacheDir(), `${id}-${Math.round(info.mtimeMs)}.mp4`)
  if (await stat(proxy).catch(() => null)) return proxy
  const partial = `${proxy}.parcial.mp4`
  try {
    await run(
    'ffmpeg',
    ['-v', 'error', '-y', '-i', path, '-vf', "scale='trunc(iw*min(1,720/min(iw,ih))/2)*2':-2", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-progress', 'pipe:1', partial],
    { signal, onSeconds: (s) => onProgress?.(Math.min(1, s / media.duration)) }
    )
    await rename(partial, proxy)
  } catch (error) {
    await discard(partial)
    throw error
  }
  return proxy
}

/** Un cuadro del comienzo, para la lista de recientes. */
export async function thumbnail(video: string, out: string, duration: number): Promise<void> {
  await run('ffmpeg', ['-v', 'error', '-y', '-ss', String(Math.min(1, duration / 2)), '-i', video, '-frames:v', '1', '-vf', 'scale=-2:96', '-q:v', '5', out])
}

/** Suma de condiciones agrupada en árbol, para que FFmpeg no se ahogue con cientos de recortes. */
function either(terms: string[]): string {
  if (terms.length === 1) return terms[0]
  const half = Math.ceil(terms.length / 2)
  return `(${either(terms.slice(0, half))}+${either(terms.slice(half))})`
}

/** Los tramos que quedan, ajustados a cuadros enteros para que audio y video no se separen. */
export function keptSpans(cuts: Span[], duration: number, fps: number): Span[] {
  const frame = (t: number) => Math.round(t * fps) / fps
  const kept: Span[] = []
  let from = 0
  for (const cut of cuts) {
    if (frame(cut.start) > from) kept.push({ start: from, end: frame(cut.start) })
    from = Math.max(from, frame(cut.end))
  }
  if (duration - from > 1 / fps) kept.push({ start: from, end: duration })
  return kept
}

export interface BurnOptions {
  /** Tramos que se quitan, en segundos desde `start`. */
  cuts?: Span[]
  /** Dónde empieza en el video original, para exportar un clip; la duración es la del proyecto. */
  start?: number
  signal?: AbortSignal
  onProgress?: (value: number) => void
}

/** Graba los subtítulos sobre el video. */
export async function burn(project: Project, out: string, resolution: Resolution, options: BurnOptions = {}): Promise<void> {
  const { media } = project
  const { cuts = [], start, signal, onProgress } = options
  // Se trabaja en una carpeta temporal para no tener que escapar rutas dentro del filtro.
  const work = await mkdtemp(join(tmpdir(), 'subsub-'))
  // Se escribe aparte y se renombra al final: cancelar no destruye una exportación anterior.
  const partial = `${out}.parcial.mp4`
  try {
    await mkdir(join(work, 'fonts'))
    for (const file of await readdir(fontsDir())) {
      if (file.endsWith('.ttf')) await copyFile(join(fontsDir(), file), join(work, 'fonts', file))
    }
    await writeFile(join(work, 'subs.ass'), toAss(project), 'utf8')

    const short = Math.min(media.width, media.height)
    const target = resolution === 'original' ? short : Math.min(short, Number(resolution))
    const scale = target / short
    const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2)
    // Los subtítulos se graban antes de recortar, así que conservan su sitio.
    const video = [`scale=${even(media.width)}:${even(media.height)}`, 'setsar=1', 'ass=subs.ass:fontsdir=fonts']
    const clip = start === undefined ? [] : ['-ss', String(start), '-t', String(media.duration)]
    const encodeAudio = ['-c:a', 'aac', '-b:a', '192k']
    let filters: string[]
    let length = media.duration

    if (cuts.length) {
      const rate = media.frameRate ?? '30'
      const fps = rateOf(rate)
      const kept = keptSpans(cuts, media.duration, fps)
      if (!kept.length) throw new Error('Los recortes quitarían el video entero.')
      length = kept.reduce((n, s) => n + s.end - s.start, 0)
      const half = 0.5 / fps
      const wanted = either(kept.map((s) => `gte(t,${(s.start - half).toFixed(5)})*lt(t,${(s.end - half).toFixed(5)})`))
      const graph = [`[0:v:0]${[...video, `fps=${rate}`, `select='${wanted}'`, `setpts=N/(${rate})/TB`, 'format=yuv420p'].join(',')}[v]`]
      if (media.audioCodec) {
        graph.push(`[0:a:0]${SYNC},asplit=${kept.length}${kept.map((_, i) => `[s${i}]`).join('')}`)
        kept.forEach((s, i) => graph.push(`[s${i}]atrim=start=${s.start.toFixed(5)}:end=${s.end.toFixed(5)},asetpts=PTS-STARTPTS[t${i}]`))
        graph.push(`${kept.map((_, i) => `[t${i}]`).join('')}concat=n=${kept.length}:v=0:a=1[a]`)
      }
      await writeFile(join(work, 'filtros.txt'), graph.join(';\n'), 'utf8')
      filters = ['-filter_complex_script', 'filtros.txt', '-map', '[v]', ...(media.audioCodec ? ['-map', '[a]', ...encodeAudio] : [])]
    } else {
      const copy = start === undefined && (media.audioCodec === 'aac' || media.audioCodec === 'mp3')
      filters = ['-map', '0:v:0', '-map', '0:a:0?', '-vf', [...video, 'format=yuv420p'].join(','), ...(copy ? ['-c:a', 'copy'] : encodeAudio)]
    }

    await run(
      'ffmpeg',
      ['-v', 'error', '-y', ...clip, '-i', project.videoPath, ...filters, '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-movflags', '+faststart', '-progress', 'pipe:1', partial],
      { cwd: work, signal, onSeconds: (s) => onProgress?.(Math.min(1, s / length)) }
    )
    await rename(partial, out)
  } catch (error) {
    await discard(partial)
    throw error
  } finally {
    await discard(work)
  }
}
