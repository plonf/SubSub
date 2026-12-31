/** 75.5 -> "1:15.50" */
export function formatTime(seconds: number): string {
  const cs = Math.max(0, Math.round(seconds * 100))
  const h = Math.floor(cs / 360000)
  const m = Math.floor(cs / 6000) % 60
  const rest = `${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`
  return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`
}

/** Acepta "75.5", "1:15.5" o "1:01:15". Devuelve null si no se entiende. */
export function parseTime(text: string): number | null {
  const parts = text.trim().replace(',', '.').split(':')
  if (!parts.length || parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null
  return parts.reduce((total, part) => total * 60 + Number(part), 0)
}

/** «Hoy», «Ayer» o el día y el mes. */
export function formatDate(value: string | number): string {
  const date = new Date(value)
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const ago = Math.round((day(new Date()) - day(date)) / 86_400_000)
  if (ago === 0) return 'Hoy'
  if (ago === 1) return 'Ayer'
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'
  return date.toLocaleDateString('es', { day: 'numeric', month: 'short', year })
}
