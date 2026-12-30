import { spawn } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { toAss } from '../shared/ass'
import { PEAK_SECONDS, type MediaInfo, type Project, type Resolution } from '../shared/types'
import { binary, cacheDir, fontsDir } from './paths'

export const SAMPLE_RATE = 16000

interface RunOptions {
  cwd?: string
  signal?: AbortSignal
  onSeconds?: (seconds: number) => void
}

function run(tool: 'ffmpeg' | 'ffprobe', args: string[], options: RunOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary(tool), args, { cwd: options.cwd, signal: options.signal, windowsHide: true })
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
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve(out)
      else reject(new Error(`${tool} falló (${code}): ${errors.trim().split('\n').slice(-4).join('\n')}`))
    })
  })
}

export async function probe(path: string): Promise<MediaInfo> {
  const json = JSON.parse(
    await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path])
  )
  const streams: any[] = json.streams ?? []
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  if (!video) throw new Error('El archivo no tiene video.')
  const audio = streams.find((s) => s.codec_type === 'audio')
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
    audioCodec: audio?.codec_name ?? null
  }
}

/** Audio mono a 16 kHz en bruto (float32), el formato que pide el reconocedor. */
export async function extractAudio(video: string, out: string, signal?: AbortSignal): Promise<void> {
  await run(
    'ffmpeg',
    ['-v', 'error', '-y', '-i', video, '-vn', '-map', '0:a:0', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 'f32le', out],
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
  await run('ffmpeg', ['-v', 'error', '-y', '-i', video, '-vn', '-map', '0:a:0', '-ac', '1', '-ar', String(SAMPLE_RATE), out], { signal })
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
  await run(
    'ffmpeg',
    ['-v', 'error', '-y', '-i', path, '-vf', "scale='trunc(iw*min(1,720/min(iw,ih))/2)*2':-2", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-progress', 'pipe:1', partial],
    { signal, onSeconds: (s) => onProgress?.(Math.min(1, s / media.duration)) }
  )
  await rename(partial, proxy)
  return proxy
}

/** Graba los subtítulos sobre el video. */
export async function burn(
  project: Project,
  out: string,
  resolution: Resolution,
  signal?: AbortSignal,
  onProgress?: (value: number) => void
): Promise<void> {
  const { media } = project
  // Se trabaja en una carpeta temporal para no tener que escapar rutas dentro del filtro.
  const work = await mkdtemp(join(tmpdir(), 'subsub-'))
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
    const filters = [`scale=${even(media.width)}:${even(media.height)}`, 'setsar=1', 'ass=subs.ass:fontsdir=fonts', 'format=yuv420p']
    const copyAudio = media.audioCodec === 'aac' || media.audioCodec === 'mp3'

    await run(
      'ffmpeg',
      ['-v', 'error', '-y', '-i', project.videoPath, '-map', '0:v:0', '-map', '0:a:0?', '-vf', filters.join(','), '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', ...(copyAudio ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k']), '-movflags', '+faststart', '-progress', 'pipe:1', out],
      { cwd: work, signal, onSeconds: (s) => onProgress?.(Math.min(1, s / media.duration)) }
    )
  } catch (error) {
    await rm(out, { force: true })
    throw error
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}
