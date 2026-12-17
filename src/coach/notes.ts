import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useSession } from '../lib/session'

export type ClientNote = { athlete_id: string; notes: string; tags: string[]; updated_at: string }

/** Notas privadas y etiquetas de los clientes. Solo las ve el entrenador. `missing` indica que falta ejecutar el SQL. */
export function useClientNotes() {
  const { profile } = useSession()
  const [notes, setNotes] = useState<Record<string, ClientNote>>({})
  const [missing, setMissing] = useState(false)
  const load = useCallback(async () => {
    if (!profile) return
    const { data, error } = await supabase.from('client_notes').select('athlete_id, notes, tags, updated_at').eq('coach_id', profile.id)
    setMissing(!!error)
    setNotes(Object.fromEntries(((data ?? []) as ClientNote[]).map((n) => [n.athlete_id, n])))
  }, [profile])
  useEffect(() => { void load() }, [load])
  const save = useCallback(async (athleteId: string, patch: Partial<Pick<ClientNote, 'notes' | 'tags'>>) => {
    if (!profile) return
    const cur = notes[athleteId]
    const row = { athlete_id: athleteId, coach_id: profile.id, notes: patch.notes ?? cur?.notes ?? '', tags: patch.tags ?? cur?.tags ?? [], updated_at: new Date().toISOString() }
    const { error } = await supabase.from('client_notes').upsert(row)
    if (error) throw new Error(error.message.includes('client_notes') ? 'Falta actualizar la base de datos (SQL de la bandeja y notas).' : error.message)
    setNotes((n) => ({ ...n, [athleteId]: row }))
  }, [profile, notes])
  const allTags = [...new Set(Object.values(notes).flatMap((n) => n.tags))].sort((a, b) => a.localeCompare(b, 'es'))
  return { notes, allTags, save, missing, reload: load }
}
