import { useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'

// Cuestionario de bienvenida: una pregunta por pantalla, PAR-Q y (si viene de una invitación) crear la cuenta.
// Las respuestas se guardan en el móvil mientras se rellena, para no perderlas si se confirma la cuenta por correo.

export type Answers = Record<string, string>
const KEY = 'doryoku-intake'

export function loadIntake(): { answers: Answers; done: boolean } | null {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null') } catch { return null }
}
function saveIntake(answers: Answers, done = false) {
  try { localStorage.setItem(KEY, JSON.stringify({ answers, done })) } catch { /* sin almacenamiento */ }
}
export function clearIntake() {
  try { localStorage.removeItem(KEY) } catch { /* nada */ }
}

const ICONS: Record<string, ReactNode> = {
  hola: <path d="M7 11V6.5a1.5 1.5 0 0 1 3 0V11M10 10V4.5a1.5 1.5 0 0 1 3 0V10M13 10V5.5a1.5 1.5 0 0 1 3 0V12M16 9.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-2.7L3.3 14.6a1.6 1.6 0 0 1 2.5-2L7 14" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  cake: <><path d="M4 21h16v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2z" /><path d="M4 16c2 1.3 4 1.3 6 0s4-1.3 6 0 4 1.3 4 0M12 11V7M12 4.5v.01" /></>,
  ruler: <><path d="M3 17L17 3l4 4L7 21z" /><path d="M7 13l2 2M10 10l2 2M13 7l2 2" /></>,
  scale: <><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M8 9a5 5 0 0 1 8 0M12 9l1.5-2" /></>,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  cal: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M8 3v4M16 3v4M3 10h18" /></>,
  place: <><path d="M12 21s-7-6.1-7-11a7 7 0 0 1 14 0c0 4.9-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></>,
  level: <path d="M4 20V14M10 20V9M16 20V4M2 20h20" />,
  band: <><rect x="2.5" y="8" width="19" height="8" rx="4" transform="rotate(-45 12 12)" /><path d="M10 10h.01M14 14h.01M12 12h.01" /></>,
  heart: <><path d="M20.8 8.6a5.5 5.5 0 0 0-9.3-3.9L12 5.2l-.5-.5a5.5 5.5 0 0 0-7.8 7.8L12 21l8.3-8.5a5.5 5.5 0 0 0 .5-3.9z" /><path d="M3.5 12h4l2-3 3 6 2-3h6" /></>,
  lock: <><rect x="4" y="10" width="16" height="11" rx="3" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
}
const Ic = ({ n, size = 120 }: { n: string; size?: number }) => (
  <div className="onb-ic" style={{ width: size, height: size }}>
    <svg width={size * .45} height={size * .45} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[n]}</svg>
  </div>
)

type Q =
  | { id: string; ic: string; q: string; sub?: string; kind: 'text'; ph: string; type?: string; optional?: boolean; auto?: string }
  | { id: string; ic: string; q: string; sub?: string; kind: 'num'; unit: string; min: number; max: number; start: number; step?: number }
  | { id: string; ic: string; q: string; sub?: string; kind: 'opts' | 'circles'; opts: string[] }

const QS: Q[] = [
  { id: 'nombre', ic: 'user', q: '¿Cómo te llamas?', kind: 'text', ph: 'Nombre y apellidos', auto: 'name' },
  { id: 'nacimiento', ic: 'cake', q: '¿Cuándo naciste?', kind: 'text', ph: '', type: 'date' },
  { id: 'altura', ic: 'ruler', q: '¿Cuánto mides?', kind: 'num', unit: 'cm', min: 120, max: 230, start: 170 },
  { id: 'peso', ic: 'scale', q: '¿Cuánto pesas ahora?', sub: 'Solo lo veréis tú y Alberto.', kind: 'num', unit: 'kg', min: 30, max: 250, start: 70, step: 0.5 },
  { id: 'objetivo', ic: 'target', q: '¿Qué quieres conseguir?', kind: 'opts', opts: ['Perder grasa', 'Ganar músculo', 'Estar más sano', 'Rendir mejor en mi deporte'] },
  { id: 'dias', ic: 'cal', q: '¿Cuántos días a la semana puedes entrenar?', kind: 'circles', opts: ['2', '3', '4', '5', '6'] },
  { id: 'lugar', ic: 'place', q: '¿Dónde vas a entrenar?', kind: 'opts', opts: ['En el gimnasio', 'En casa', 'En los dos sitios'] },
  { id: 'experiencia', ic: 'level', q: '¿Cuánta experiencia tienes entrenando?', kind: 'opts', opts: ['Estoy empezando', 'Menos de 2 años', 'Más de 2 años'] },
  { id: 'lesiones', ic: 'band', q: '¿Tienes alguna lesión o molestia?', sub: 'Si no, puedes seguir sin escribir nada.', kind: 'text', ph: 'Opcional', optional: true },
]

export const PARQ = [
  '¿Algún médico te ha dicho que tienes un problema de corazón o de tensión arterial?',
  '¿Notas dolor en el pecho en reposo, en tu día a día o al hacer ejercicio?',
  '¿Has perdido el equilibrio por mareos o el conocimiento en el último año?',
  '¿Te han diagnosticado alguna otra enfermedad crónica (diabetes, asma…)?',
  '¿Tomas medicación para alguna enfermedad crónica?',
  '¿Tienes alguna lesión de huesos o articulaciones que pueda empeorar con el ejercicio?',
  '¿Algún médico te ha dicho que hagas ejercicio solo con supervisión médica?',
]

export default function Intake({ inviteToken, onComplete }: { inviteToken?: string; onComplete?: (a: Answers) => void }) {
  const saved = loadIntake()
  const [a, setA] = useState<Answers>(saved?.answers ?? {})
  const [step, setStep] = useState(() => (saved?.answers && Object.keys(saved.answers).length ? 1 : 0))
  const [dir, setDir] = useState<1 | -1>(1)
  const [parq, setParq] = useState<(boolean | null)[]>(() => {
    const s = saved?.answers?.parq?.split('|')
    return PARQ.map((_, i) => (s?.[i] === 'Sí' ? true : s?.[i] === 'No' ? false : null))
  })
  const [checks, setChecks] = useState([false, false])
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const total = QS.length + 1 + (inviteToken ? 1 : 0) // preguntas + PAR-Q + cuenta
  const qIndex = step - 1
  const isParq = step === QS.length + 1
  const isAccount = step === QS.length + 2

  useEffect(() => { saveIntake(a) }, [a])

  const set = (k: string, v: string) => setA((p) => ({ ...p, [k]: v }))
  const go = (n: number) => { setDir(n > step ? 1 : -1); setStep(n); setMsg('') }

  function parqAnswers(): Answers {
    const yes = PARQ.map((q, i) => (parq[i] ? q : null)).filter(Boolean)
    return {
      parq: parq.map((v) => (v ? 'Sí' : 'No')).join('|'),
      parq_resultado: yes.length ? `Necesita el visto bueno de su médico. Ha respondido Sí a: ${yes.join(' / ')}` : 'Todo No: apto para empezar',
    }
  }

  function afterParq() {
    const all = { ...a, ...parqAnswers(), salud_declarada: 'Sí' }
    setA(all)
    if (inviteToken) go(step + 1)
    else { saveIntake(all, true); onComplete?.(all) }
  }

  async function createAccount(e: React.FormEvent) {
    e.preventDefault()
    if (!checks.every(Boolean)) return setMsg('Marca las dos casillas para continuar.')
    setBusy(true); setMsg('')
    saveIntake(a, true)
    const res = await supabase.auth.signUp({ email, password: pass, options: { data: { full_name: a.nombre || '' }, emailRedirectTo: location.href } })
    setBusy(false)
    if (res.error) return setMsg(traducir(res.error.message))
    if (!res.data.session) setMsg('Te hemos enviado un correo para confirmar tu cuenta. Ábrelo desde este móvil y seguirás donde lo dejaste.')
  }

  const q = qIndex >= 0 && qIndex < QS.length ? QS[qIndex] : null
  const val = q ? a[q.id] ?? '' : ''
  const canNext = !q || q.kind === 'text' && q.optional || (q.kind === 'num' ? true : val.trim() !== '')
  const next = () => {
    if (q?.kind === 'num' && !a[q.id]) set(q.id, String(q.start))
    go(step + 1)
  }

  return (
    <div className="onb">
      {step > 0 && (
        <div className="onb-top">
          <button className="onb-back" aria-label="Atrás" onClick={() => go(step - 1)}>‹</button>
          <div className="onb-prog"><i style={{ width: `${(step / total) * 100}%` }} /></div>
          <span>{step} / {total}</span>
        </div>
      )}

      <div className={'onb-body ' + (dir > 0 ? 'onb-in-r' : 'onb-in-l')} key={step}>
        {step === 0 && (
          <div className="onb-mid">
            <img src="/icon-512.png" alt="Doryoku" width={112} height={112} style={{ borderRadius: 28 }} />
            <h1 className="onb-q" style={{ fontSize: 30 }}>Hola, te doy la bienvenida al equipo</h1>
            <p className="onb-sub">Antes de empezar, cuéntame un poco sobre ti. Son dos minutos y así preparo tu plan a tu medida.</p>
            <p className="onb-sub" style={{ fontSize: 14 }}>Alberto</p>
          </div>
        )}

        {q && (
          <div className="onb-mid">
            <Ic n={q.ic} />
            <h2 className="onb-q">{q.q}</h2>
            {q.sub && <p className="onb-sub">{q.sub}</p>}
            {q.kind === 'text' && (
              <input className="onb-input" aria-label={q.q} autoFocus={q.type !== 'date'} type={q.type ?? 'text'} placeholder={q.ph} autoComplete={q.auto}
                value={val} onChange={(e) => set(q.id, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && canNext) next() }} />
            )}
            {q.kind === 'num' && (() => {
              const v = Number(val || q.start), st = q.step ?? 1
              const put = (n: number) => set(q.id, String(Math.min(q.max, Math.max(q.min, Math.round(n / st) * st))))
              return (
                <div className="onb-num">
                  <button aria-label="Menos" onClick={() => put(v - st)}>−</button>
                  <label className="onb-num-v">
                    <input aria-label={q.q} inputMode="decimal" value={val || String(q.start)} onChange={(e) => set(q.id, e.target.value.replace(',', '.'))} />
                    <small>{q.unit}</small>
                  </label>
                  <button aria-label="Más" onClick={() => put(v + st)}>+</button>
                </div>
              )
            })()}
            {q.kind === 'opts' && (
              <div className="onb-opts">
                {q.opts.map((o) => <button key={o} className={val === o ? 'sel' : ''} onClick={() => { set(q.id, o); setTimeout(() => go(step + 1), 220) }}>{o}</button>)}
              </div>
            )}
            {q.kind === 'circles' && (
              <div className="onb-circles">
                {q.opts.map((o) => <button key={o} className={val === o ? 'sel' : ''} onClick={() => { set(q.id, o); setTimeout(() => go(step + 1), 220) }}>{o}</button>)}
              </div>
            )}
          </div>
        )}

        {isParq && (
          <div className="stack" style={{ ['--gap' as string]: '10px' }}>
            <div className="onb-mid" style={{ flex: 'none', gap: 12, paddingTop: 4 }}>
              <Ic n="heart" size={80} />
              <h2 className="onb-q" style={{ fontSize: 23 }}>Unas preguntas sobre tu salud</h2>
              <p className="onb-sub" style={{ fontSize: 13.5, marginTop: -4 }}>Cuestionario PAR-Q. Si contestas "Sí" a alguna, te pediré el visto bueno de tu médico antes de empezar.</p>
            </div>
            {PARQ.map((text, i) => (
              <div key={i} className="onb-pq">
                <span>{text}</span>
                <div>
                  <button className={parq[i] === true ? 'sel' : ''} onClick={() => setParq(parq.map((v, j) => (j === i ? true : v)))}>Sí</button>
                  <button className={parq[i] === false ? 'sel' : ''} onClick={() => setParq(parq.map((v, j) => (j === i ? false : v)))}>No</button>
                </div>
              </div>
            ))}
            {parq.some((v) => v) && <p className="onb-note">Gracias por contarlo. Podrás crear tu cuenta, pero antes de tu primer entreno necesito el visto bueno de tu médico. Alberto lo verá en tu ficha.</p>}
          </div>
        )}

        {isAccount && (
          <form className="stack" style={{ ['--gap' as string]: '16px' }} onSubmit={createAccount}>
            <div className="onb-mid" style={{ flex: 'none', gap: 12, paddingTop: 4 }}>
              <Ic n="lock" size={80} />
              <h2 className="onb-q" style={{ fontSize: 23 }}>Por último, crea tu cuenta</h2>
            </div>
            <div className="onb-field"><label htmlFor="oe">Correo</label><input id="oe" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <div className="onb-field"><label htmlFor="op">Contraseña</label><input id="op" type="password" required minLength={8} autoComplete="new-password" placeholder="Mínimo 8 caracteres" value={pass} onChange={(e) => setPass(e.target.value)} /></div>
            {['Doy mi consentimiento para que se traten mis datos de salud y fotos de progreso para el seguimiento del entrenamiento.', 'Declaro que la información de salud que he dado es cierta y avisaré a Alberto si cambia.'].map((t, i) => (
              <button type="button" key={i} className="onb-ck" onClick={() => setChecks(checks.map((c, j) => (j === i ? !c : c)))} aria-pressed={checks[i]}>
                <i className={checks[i] ? 'sel' : ''}>✓</i><span>{t}</span>
              </button>
            ))}
            {msg && <p className="onb-note" style={{ background: 'var(--soft-onb)' }}>{msg}</p>}
            <button className="onb-cta" disabled={busy}>{busy ? 'Un momento…' : 'Crear cuenta'}</button>
            <a className="onb-sub" style={{ textAlign: 'center', fontSize: 14 }} href={`/invitacion/${inviteToken}?entrar=1`}>¿Ya tienes cuenta? Entra</a>
          </form>
        )}
      </div>

      {!isAccount && !(q && (q.kind === 'opts' || q.kind === 'circles')) && (
        <button className="onb-cta" disabled={isParq ? parq.some((v) => v === null) : !canNext} onClick={step === 0 ? () => go(1) : isParq ? afterParq : next}>
          {step === 0 ? 'Empezar' : isParq && !inviteToken ? 'Terminar' : 'Continuar'}
        </button>
      )}
    </div>
  )
}

function traducir(m: string) {
  if (/already registered/i.test(m)) return 'Ya existe una cuenta con ese correo. Entra con tu contraseña.'
  if (/Password should/i.test(m)) return 'La contraseña debe tener al menos 8 caracteres.'
  return m
}
