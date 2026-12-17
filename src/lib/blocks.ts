// Bloques y superseries/circuitos de los entrenamientos.

export const BLOCKS = ['Calentamiento', 'Activación', 'Parte principal', 'Accesorios', 'Core', 'Cardio', 'Vuelta a la calma']
export const GROUPS = ['A', 'B', 'C', 'D', 'E', 'F']
export const GROUP_COLORS: Record<string, string> = { A: '#2563EB', B: '#7C3AED', C: '#0F766E', D: '#EA580C', E: '#DB2777', F: '#CA8A04' }
/** Superserie si son 2 ejercicios seguidos con la misma letra, circuito si son 3 o más. */
export function groupName(label: string, size: number) { return `${size >= 3 ? 'Circuito' : 'Superserie'} ${label}` }

/** Para cada ejercicio, la vuelta a la que pertenece: posición dentro del grupo y tamaño del grupo. */
export function groupInfo<T extends { group_label?: string | null }>(list: T[], i: number) {
  const g = list[i]?.group_label
  if (!g) return { label: null, first: true, last: true, size: 1 }
  let a = i, b = i
  while (a > 0 && list[a - 1]!.group_label === g) a--
  while (b < list.length - 1 && list[b + 1]!.group_label === g) b++
  return { label: b > a ? g : null, first: i === a, last: i === b, size: b - a + 1 }
}
