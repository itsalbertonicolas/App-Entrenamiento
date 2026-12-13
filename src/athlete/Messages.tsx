import { useEffect, useState } from 'react'
import { useSession } from '../lib/session'
import { supabase } from '../lib/supabase'
import Chat from '../shared/Chat'
import { Avatar } from '../ui/bits'

export default function Messages() {
  const { profile } = useSession()
  const [coach, setCoach] = useState<{ full_name: string; avatar_path: string | null } | null>(null)
  useEffect(() => {
    if (profile?.coach_id) supabase.from('profiles').select('full_name, avatar_path').eq('id', profile.coach_id).single().then(({ data }) => setCoach(data))
  }, [profile])
  if (!profile) return null
  if (!profile.coach_id) return <main className="page empty">Cuando tengas entrenador, aquí podréis hablar.</main>
  return (
    <main className="page stack">
      <div className="row card" style={{ padding: 14 }}>
        <Avatar name={coach?.full_name ?? 'Entrenador'} path={coach?.avatar_path} />
        <span className="stack" style={{ ['--gap' as string]: '0px' }}><strong>{coach?.full_name ?? 'Tu entrenador'}</strong><span className="small mute">Entrenador</span></span>
      </div>
      <Chat athleteId={profile.id} meId={profile.id} />
    </main>
  )
}
