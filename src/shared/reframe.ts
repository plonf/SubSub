// Vertical automático: de un video horizontal se toma una franja 9:16 que sigue a quien habla.
import type { MediaInfo, Project, Reframe, Span } from './types'

/** Una cara en un instante. `x` y `size` son fracciones del ancho del video. */
export interface Face {
  id: number
  x: number
  size: number
  /** Cuánto se movió la boca respecto del instante anterior. */
  motion: number
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

/** Solo tiene sentido recortar lo que es claramente más ancho que 9:16. */
export const canReframe = (media: MediaInfo) => media.width / media.height > 0.65

/** Qué parte del ancho original ocupa la franja. */
export const cropFraction = (media: MediaInfo) => Math.min(1, even((media.height * 9) / 16) / media.width)

export function outputSize(media: MediaInfo): { width: number; height: number } {
  if (media.height >= 720) return { width: 1080, height: 1920 }
  return { width: even((media.height * 9) / 16), height: even(media.height) }
}

/** El proyecto visto como saldrá: con las medidas verticales si hay reencuadre. */
export function view(project: Project): Project {
  return project.reframe ? { ...project, media: { ...project.media, ...outputSize(project.media) } } : project
}

/** Centro de la cámara en un momento, interpolando entre los puntos guardados. */
export function pathAt(keys: [number, number][], time: number): number {
  let low = 0
  let high = keys.length - 1
  let found = -1
  while (low <= high) {
    const middle = (low + high) >> 1
    if (keys[middle][0] <= time) {
      found = middle
      low = middle + 1
    } else high = middle - 1
  }
  if (found < 0) return keys[0]?.[1] ?? 0.5
  const [t, x] = keys[found]
  const next = keys[found + 1]
  if (!next || next[0] === t) return x
  return x + ((next[1] - x) * (time - t)) / (next[0] - t)
}

const inside = (center: number, crop: number) => Math.max(crop / 2, Math.min(1 - crop / 2, center))

/** Lo que encuadra la cámara: la línea con encuadre propio manda sobre el recorrido. */
export function cameraAt(project: Project, time: number): number {
  const own = project.cues.find((c) => c.focus !== undefined && time >= c.start && time < c.end)?.focus
  return inside(own ?? pathAt(project.reframe?.keys ?? [], time), cropFraction(project.media))
}

/** Recorrido de un tramo, con los tiempos contados desde su comienzo. */
export function sliceKeys(keys: [number, number][], { start, end }: Span): [number, number][] {
  return [
    [0, pathAt(keys, start)],
    ...keys.filter(([t]) => t > start && t < end).map(([t, x]): [number, number] => [t - start, x]),
    [end - start, pathAt(keys, end)]
  ]
}

/** Sitios donde suele haber alguien, de izquierda a derecha. */
function places(samples: Face[][]): number[] {
  const xs = samples.flatMap((faces) => faces.map((f) => f.x)).sort((a, b) => a - b)
  const groups: number[][] = []
  for (const x of xs) {
    const last = groups[groups.length - 1]
    if (last && x - last[last.length - 1] < 0.12) last.push(x)
    else groups.push([x])
  }
  return groups
    .filter((g) => g.length >= Math.max(3, samples.length * 0.05))
    .map((g) => Math.round(g[g.length >> 1] * 1000) / 1000)
}

interface FollowOptions {
  /** Muestras por segundo. */
  fps: number
  /** Parte del ancho que ocupa la franja. */
  crop: number
  /** Momentos en que alguien habla: fuera de ellos no se cambia de persona. */
  speech?: Span[]
}

/** Cambio mínimo de movimiento de boca para creer que habla otra persona. */
const NOISE = 2

/**
 * Decide a quién mirar en cada instante y mueve la cámara: corte al cambiar de
 * persona y desplazamiento suave cuando la misma se mueve. Es una estimación.
 */
export function follow(samples: Face[][], { fps, crop, speech }: FollowOptions): Reframe {
  const window = Math.max(1, Math.round(fps * 0.6))
  const hold = Math.max(1, Math.round(fps * 0.7))
  /** Movimiento de boca de cada persona alrededor de cada instante. */
  const activity = samples.map((faces, i) => {
    const around = samples.slice(Math.max(0, i - window), i + window + 1)
    return new Map(
      faces.map((face) => {
        const seen = around.flatMap((s) => s.filter((f) => f.id === face.id))
        return [face.id, seen.reduce((n, f) => n + f.motion, 0) / seen.length]
      })
    )
  })
  const talking = (i: number) => !speech || speech.some((s) => i / fps >= s.start - 0.2 && i / fps <= s.end + 0.2)
  const loudest = (i: number) =>
    samples[i].reduce((best, f) => (activity[i].get(f.id)! * (1 + f.size) > activity[i].get(best.id)! * (1 + best.size) ? f : best))
  const biggest = (faces: Face[]) => faces.reduce((best, f) => (f.size > best.size ? f : best))

  const keys: [number, number][] = []
  let current: number | null = null
  let camera = 0.5
  let busyUntil = 0

  samples.forEach((faces, i) => {
    if (!faces.length) return
    const time = Math.round((i / fps) * 1000) / 1000
    let target = faces.find((f) => f.id === current)
    let changed = false

    if (current === null) {
      target = biggest(faces)
      changed = true
    } else if (!target) {
      // Se perdió un momento: se espera antes de irse con otra persona.
      if (samples.slice(i, i + window).some((s) => s.some((f) => f.id === current))) return
      target = talking(i) ? loudest(i) : biggest(faces)
      changed = true
    } else if (talking(i)) {
      const other = loudest(i)
      const clearly = (j: number) => {
        const mine = activity[j]?.get(current!) ?? 0
        return (activity[j]?.get(other.id) ?? 0) > mine * 1.4 + NOISE
      }
      const next = Array.from({ length: hold }, (_, n) => i + n).filter((j) => j < samples.length)
      if (other.id !== current && next.filter(clearly).length >= next.length * 0.8) {
        target = other
        changed = true
      }
    }

    current = target.id
    const wanted = inside(target.x, crop)
    if (!keys.length) {
      camera = wanted
      keys.push([0, camera])
      return
    }
    if (time < busyUntil) return
    const distance = Math.abs(wanted - camera)
    if (changed && distance > crop * 0.25) {
      keys.push([time, camera], [time, wanted])
      camera = wanted
    } else if (distance > crop * (changed ? 0.05 : 0.18)) {
      busyUntil = time + 0.7
      keys.push([time, camera], [busyUntil, wanted])
      camera = wanted
    }
  })

  const round = (n: number) => Math.round(n * 10000) / 10000
  return { keys: keys.map(([t, x]) => [t, round(x)]), people: places(samples) }
}

/** Columna izquierda de la franja, en píxeles pares. */
export const cropLeft = (center: number, width: number, cropWidth: number) =>
  Math.max(0, Math.min(width - cropWidth, Math.round((center * width - cropWidth / 2) / 2) * 2))

/** Órdenes para que FFmpeg mueva la franja: una línea cada vez que cambia de sitio. */
export function cropCommands(project: Project, width: number, cropWidth: number, rate = 30): { first: number; commands: string } {
  const at = (t: number) => cropLeft(cameraAt(project, t), width, cropWidth)
  const first = at(0)
  let last = first
  const lines: string[] = []
  for (let n = 1; n <= Math.ceil(project.media.duration * rate); n++) {
    const t = n / rate
    const x = at(t)
    if (x === last) continue
    // Medio cuadro antes, para que el cambio caiga en el cuadro correcto.
    lines.push(`${(t - 0.5 / rate).toFixed(4)} crop x ${x};`)
    last = x
  }
  return { first, commands: lines.join('\n') || '0 crop x ' + first + ';' }
}
