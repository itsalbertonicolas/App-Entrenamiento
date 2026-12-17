import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, type Profile } from './supabase'

type Ctx = { session: Session | null; profile: Profile | null; loading: boolean; refresh: () => Promise<void> }
const SessionCtx = createContext<Ctx>({ session: null, profile: null, loading: true, refresh: async () => {} })

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async (s: Session | null) => {
    setSession(s)
    if (!s) { setProfile(null); setLoading(false); return }
    const { data, error } = await supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle()
    // Sin conexión: se usa el último perfil guardado en el móvil para poder entrenar igual
    const key = 'doryoku-profile-' + s.user.id
    if (data) localStorage.setItem(key, JSON.stringify(data))
    const cached = error ? localStorage.getItem(key) : null
    setProfile((data ?? (cached ? JSON.parse(cached) : null)) as Profile | null)
    setLoading(false)
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => load(data.session))
    // No se puede consultar Supabase dentro de este aviso (se bloquea): lo dejamos para justo después.
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => {
      // Al cerrar sesión se borran los datos guardados para el modo sin conexión
      if (e === 'SIGNED_OUT') { if (typeof caches !== 'undefined') void caches.delete('supabase-api'); Object.keys(localStorage).filter((k) => k.startsWith('doryoku-w-') || k.startsWith('doryoku-hist-')).forEach((k) => localStorage.removeItem(k)) }
      setTimeout(() => { load(s) }, 0)
    })
    return () => sub.subscription.unsubscribe()
  }, [load])

  const refresh = useCallback(async () => {
    const { data } = await supabase.auth.getSession()
    await load(data.session)
  }, [load])

  return <SessionCtx.Provider value={{ session, profile, loading, refresh }}>{children}</SessionCtx.Provider>
}

export const useSession = () => useContext(SessionCtx)
