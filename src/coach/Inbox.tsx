import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { must, supabase } from '../lib/supabase'
import { euros, shortDate, time } from '../lib/format'
import { Icon } from '../ui/Icon'
import { Loading, Sheet } from '../ui/bits'
import { useToast } from '../ui/Toast'
import type { Inbox as InboxData, InboxForm } from './inbox'

export type InboxCtx = { inbox: InboxData | null; reload: () => Promise<void> }

const when = (s: string) => (new Date(s).toDateString() === new Date().toDateString() ? time(s) : shortDate(s))

/** Bandeja: todo lo que espera una respuesta de Alberto, en un solo sitio. */
export default function Inbox() {
  const { inbox, reload } = useOutletContext<InboxCtx>()
  const [form, setForm] = useState<InboxForm | null>(null)
  if (!inbox) return <Loading />
  return (
    <div className="stack enter" style={{ ['--gap' as string]: '18px' }}>
      <div className="stack" style={{ ['--gap' as string]: '4px' }}>
        <h1 className="display h1">Bandeja</h1>
        <span className="small mute">{inbox.total ? `${inbox.total} ${inbox.total === 1 ? 'cosa espera' : 'cosas esperan'} tu respuesta` : 'Lo tienes todo al día.'}</span>
      </div>
      {inbox.total === 0 && <div className="card empty"><Icon name="check" size={26} /><br />Nada pendiente. Buen trabajo.</div>}

      {inbox.drops.length > 0 && (
        <Group title="Han bajado mucho" note="Cumplían bien y en la última semana o dos han caído de golpe.">
          {inbox.drops.map((d) => (
            <Link key={d.athlete_id} to={`/entrenador/mensajes/${d.athlete_id}`} className="list-row press" style={{ textDecoration: 'none', color: 'inherit' }}>
              <Dot color="var(--warn)" icon="trendDown" />
              <span className="stack grow" style={{ ['--gap' as string]: '2px' }}>
                <strong style={{ fontSize: 14 }}>{d.name}</strong>
                <span className="small mute">Antes {d.before}% · ahora {d.weeks.map((w) => `${w}%`).join(' y ')}</span>
              </span>
              <span className="small" style={{ color: 'var(--blue)', fontWeight: 600 }}>Escribir</span>
            </Link>
          ))}
        </Group>
      )}

      {inbox.msgs.length > 0 && (
        <Group title="Mensajes sin responder">
          {inbox.msgs.map((m) => (
            <Link key={m.athlete_id} to={`/entrenador/mensajes/${m.athlete_id}`} className="list-row press" style={{ textDecoration: 'none', color: 'inherit' }}>
              <Dot color="var(--blue)" icon="chat" />
              <span className="stack grow" style={{ ['--gap' as string]: '2px', minWidth: 0 }}>
                <span className="row between"><strong style={{ fontSize: 14 }}>{m.name}</strong><span className="tiny mute">{when(m.created_at)}</span></span>
                <span className="small mute" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.kind === 'text' ? m.body : m.kind === 'audio' ? 'Audio' : m.kind === 'video' ? 'Vídeo' : 'Foto'}</span>
              </span>
            </Link>
          ))}
        </Group>
      )}

      {inbox.videos.length > 0 && (
        <Group title="Vídeos de técnica sin corregir">
          {inbox.videos.map((v) => (
            <Link key={v.log_id} to={`/entrenador/correcciones?log=${v.log_id}`} className="list-row press" style={{ textDecoration: 'none', color: 'inherit' }}>
              <Dot color="#7C3AED" icon="play" />
              <span className="stack grow" style={{ ['--gap' as string]: '2px' }}>
                <strong style={{ fontSize: 14 }}>{v.name}</strong>
                <span className="small mute">{v.workout} · {shortDate(v.performed_at)}</span>
              </span>
              <span className="small" style={{ color: 'var(--blue)', fontWeight: 600 }}>Corregir</span>
            </Link>
          ))}
        </Group>
      )}

      {inbox.forms.length > 0 && (
        <Group title="Formularios recibidos" note={inbox.reviewable ? undefined : 'Últimos 7 días. Ejecuta el SQL nuevo para poder marcarlos como vistos.'}>
          {inbox.forms.map((f) => (
            <button key={f.id} className="list-row press" style={{ width: '100%', textAlign: 'left' }} onClick={() => setForm(f)}>
              <Dot color="#0F766E" icon="edit" />
              <span className="stack grow" style={{ ['--gap' as string]: '2px' }}>
                <strong style={{ fontSize: 14 }}>{f.name}</strong>
                <span className="small mute">{f.title} · {shortDate(f.date)}</span>
              </span>
              <span className="small" style={{ color: 'var(--blue)', fontWeight: 600 }}>Ver</span>
            </button>
          ))}
        </Group>
      )}
      {inbox.fees.length > 0 && (
        <Group title="Cuotas vencidas" note="Cuando registres el pago en la ficha, desaparece de aquí.">
          {inbox.fees.map((f) => (
            <Link key={f.athlete_id} to={`/entrenador/clientes/${f.athlete_id}?tab=pagos`} className="list-row press" style={{ textDecoration: 'none', color: 'inherit' }}>
              <Dot color="#B45309" icon="euro" />
              <span className="stack grow" style={{ ['--gap' as string]: '2px' }}>
                <strong style={{ fontSize: 14 }}>{f.name}</strong>
                <span className="small mute">{euros(f.amount)} · vencida hace {f.days} {f.days === 1 ? 'día' : 'días'}</span>
              </span>
              <span className="small" style={{ color: 'var(--blue)', fontWeight: 600 }}>Registrar</span>
            </Link>
          ))}
        </Group>
      )}

      {form && <FormAnswers f={form} canReview={inbox.reviewable} onClose={() => setForm(null)} onDone={() => { setForm(null); void reload() }} />}
    </div>
  )
}

function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="stack" style={{ ['--gap' as string]: '8px' }}>
      <div className="stack" style={{ ['--gap' as string]: '2px' }}><h2 className="h2">{title}</h2>{note && <span className="small mute">{note}</span>}</div>
      <div className="card" style={{ padding: '4px 16px' }}>{children}</div>
    </section>
  )
}

function Dot({ color, icon }: { color: string; icon: Parameters<typeof Icon>[0]['name'] }) {
  return <span className="avatar" style={{ width: 38, height: 38, borderRadius: 12, background: `color-mix(in srgb, ${color} 14%, white)`, color, flexShrink: 0 }}><Icon name={icon} size={18} /></span>
}

function FormAnswers({ f, canReview, onClose, onDone }: { f: InboxForm; canReview: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const qs = (f.details ?? '').split('\n').filter(Boolean)
  async function seen() {
    try { await must(supabase.from('calendar_items').update({ reviewed_at: new Date().toISOString() }).eq('id', f.id)); toast('Marcado como visto'); onDone() }
    catch (e) { toast((e as Error).message) }
  }
  return (
    <Sheet title={`${f.title} · ${f.name}`} onClose={onClose}>
      <div className="stack" style={{ ['--gap' as string]: '10px' }}>
        {qs.map((q, n) => (
          <div key={n} className="stack" style={{ ['--gap' as string]: '3px', background: 'var(--bg)', borderRadius: 14, padding: '10px 12px' }}>
            <span className="tiny mute">{q}</span><span className="small" style={{ whiteSpace: 'pre-wrap' }}>{f.response?.[String(n)] || '—'}</span>
          </div>
        ))}
        <div className="row" style={{ ['--gap' as string]: '8px' }}>
          <Link to={`/entrenador/mensajes/${f.athlete_id}`} className="btn ghost grow" style={{ textDecoration: 'none' }}>Responder por chat</Link>
          {canReview && <button className="btn grow" onClick={seen}>Marcar como visto</button>}
        </div>
      </div>
    </Sheet>
  )
}
