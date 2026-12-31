// Emojis para palabras clave. Las imágenes (Noto Emoji) van con la app porque
// ni la vista previa ni FFmpeg pueden dibujar letras de colores.
import { subtitleBox } from './ass'
import type { Cue, Project } from './types'

/** Código de la imagen, el emoji y las palabras (en español e inglés) que lo llaman. */
const TABLE: [string, string, string][] = [
  ['1f525', '🔥', 'fuego increíble brutal fire hot'],
  ['1f4b0', '💰', 'dinero plata money'],
  ['1f911', '🤑', 'ganancia ganancias ingresos profit'],
  ['1f4b8', '💸', 'gasto gastar precio costo caro price'],
  ['1f381', '🎁', 'gratis regalo free gift'],
  ['1f92b', '🤫', 'secreto secretos secret'],
  ['26a0', '⚠️', 'cuidado atención alerta warning'],
  ['2757', '❗', 'importante urgente important'],
  ['2753', '❓', 'pregunta preguntas question'],
  ['2705', '✅', 'correcto listo hecho done'],
  ['274c', '❌', 'nunca error errores prohibido never wrong'],
  ['1f44d', '👍', 'genial excelente great good'],
  ['1f44c', '👌', 'perfecto perfect'],
  ['1f44f', '👏', 'bravo felicidades congratulations'],
  ['1f389', '🎉', 'fiesta celebrar celebración party'],
  ['1f3c6', '🏆', 'ganador victoria campeón winner'],
  ['1f947', '🥇', 'mejor primero best'],
  ['1f680', '🚀', 'lanzamiento despegar rápido launch'],
  ['1f4c8', '📈', 'crecer crecimiento ventas growth'],
  ['1f4c9', '📉', 'caída pérdida pérdidas'],
  ['1f4a1', '💡', 'idea ideas truco consejo tip'],
  ['1f9e0', '🧠', 'cerebro mente brain mind'],
  ['2764', '❤️', 'amor amo corazón love'],
  ['1f60d', '😍', 'encanta encantan'],
  ['1f602', '😂', 'risa jaja gracioso funny'],
  ['1f62e', '😮', 'sorpresa sorprendente wow'],
  ['1f631', '😱', 'miedo terrible scary'],
  ['1f622', '😢', 'triste llorar sad'],
  ['1f621', '😡', 'enojo odio angry hate'],
  ['1f914', '🤔', 'duda quizás pensar maybe think'],
  ['1f60e', '😎', 'fácil cool easy'],
  ['1f4aa', '💪', 'fuerza fuerte entrenar gym gimnasio strong'],
  ['1f440', '👀', 'mira miren atentos look watch'],
  ['1f442', '👂', 'escucha escuchen listen'],
  ['1f44b', '👋', 'hola adiós hello bye'],
  ['1f64f', '🙏', 'gracias thanks'],
  ['1f91d', '🤝', 'acuerdo socio equipo team deal'],
  ['1f465', '👥', 'gente personas people'],
  ['1f3e0', '🏠', 'casa hogar home house'],
  ['1f3e2', '🏢', 'empresa negocio business company'],
  ['1f4bc', '💼', 'trabajo empleo work job'],
  ['1f393', '🎓', 'curso universidad clase course'],
  ['1f4da', '📚', 'libro libros aprender estudiar learn book'],
  ['270f', '✏️', 'escribir write'],
  ['1f4f1', '📱', 'teléfono celular app phone'],
  ['1f4bb', '💻', 'computadora ordenador computer'],
  ['1f916', '🤖', 'robot ia ai'],
  ['1f4f7', '📷', 'foto fotos photo'],
  ['1f3ac', '🎬', 'película video videos movie'],
  ['1f3a5', '🎥', 'grabar cámara camera'],
  ['1f3b5', '🎵', 'música canción music song'],
  ['1f3a4', '🎤', 'micrófono podcast entrevista interview'],
  ['1f4e3', '📣', 'anuncio anunciar noticia news'],
  ['1f514', '🔔', 'suscríbete suscríbanse subscribe'],
  ['1f4ac', '💬', 'comenta comentario comentarios comment'],
  ['1f517', '🔗', 'link enlace'],
  ['23f0', '⏰', 'tiempo hora horas time'],
  ['23f3', '⏳', 'esperar espera paciencia wait'],
  ['1f4c5', '📅', 'fecha semana mes año week year'],
  ['1f30d', '🌍', 'mundo país world country'],
  ['2708', '✈️', 'viaje viajar travel'],
  ['1f697', '🚗', 'auto coche carro car'],
  ['1f355', '🍕', 'comida comer food'],
  ['2615', '☕', 'café coffee'],
  ['1f3af', '🎯', 'objetivo meta goal'],
  ['1f511', '🔑', 'clave claves key'],
  ['1f50d', '🔍', 'buscar encontrar search'],
  ['2b50', '⭐', 'estrella favorito star'],
  ['26a1', '⚡', 'energía electricidad'],
  ['1f4a5', '💥', 'explosión boom'],
  ['2728', '✨', 'nuevo nueva magia new magic']
]

export const EMOJIS = TABLE.map(([code, char]) => ({ code, char }))

const plain = (word: string) =>
  word
    .toLowerCase()
    // La ñ distingue palabras; las tildes, al comparar, no.
    .replace(/ñ/g, '#')
    .normalize('NFD')
    .replace(/[^\p{L}#]/gu, '')

const BY_WORD = new Map(TABLE.flatMap(([code, , words]) => words.split(' ').map((w) => [plain(w), code] as const)))

/** El de la línea: el elegido a mano o, si están activados, el de su primera palabra conocida. */
export function emojiFor(cue: Cue, project: Project): string | null {
  if (cue.emoji !== undefined) return cue.emoji || null
  if (!project.emojis) return null
  for (const word of cue.text.split(/\s+/)) {
    const code = BY_WORD.get(plain(word))
    if (code) return code
  }
  return null
}

/** Encima del texto (debajo si está pegado arriba). Centro y tamaño en fracciones del video. */
export function emojiPlace(cue: Cue, project: Project): { x: number; y: number; width: number; height: number } {
  const { width, height } = project.media
  const size = (project.style.fontSize * Math.min(width, height) * 1.5) / 1080
  const box = subtitleBox(cue, project)
  const gap = (size * 0.6) / height
  const above = box.y - box.height / 2 - gap
  const y = above >= size / 2 / height ? above : box.y + box.height / 2 + gap
  return { x: box.x, y, width: size / width, height: size / height }
}
