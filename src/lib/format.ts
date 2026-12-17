export const DAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
export const DAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']

export function iso(d: Date) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
  return z.toISOString().slice(0, 10)
}
export function startOfWeek(d = new Date()) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const wd = (x.getDay() + 6) % 7
  x.setDate(x.getDate() - wd)
  return x
}
export function addDays(d: Date, n: number) {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}
export const num = (v: number | null | undefined, digits = 1) =>
  v == null ? '—' : v.toLocaleString('es-ES', { maximumFractionDigits: digits })
export const longDate = (s: string | Date) =>
  new Date(s).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
export const shortDate = (s: string | Date) =>
  new Date(s).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
export const time = (s: string) => new Date(s).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?'
export const euros = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
export const youtubeId = (url: string | null) => {
  if (!url) return null
  const m = url.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/)
  return m ? m[1] : null
}
/** Primera letra en mayúscula ("jueves, 17 de diciembre" → "Jueves, 17 de diciembre"). */
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
