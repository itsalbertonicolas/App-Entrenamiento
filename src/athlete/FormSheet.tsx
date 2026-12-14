import { useState } from 'react'
import { createPortal } from 'react-dom'
import { must, supabase, type CalendarItem } from '../lib/supabase'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/Toast'

/** El cliente responde un formulario que le ha puesto su entrenador. */
export default function FormSheet({ item, onClose, onDone }: { item: CalendarItem; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const qs = (item.details ?? '').split('\n').filter(Boolean)
  const [ans, setAns] = useState<Record<string, string>>(item.response ?? {})
  const [busy, setBusy] = useState(false)
  const readOnly = !!item.done_at

  async function send() {
    if (qs.some((_, i) => !(ans[String(i)] ?? '').trim())) return toast('Responde todas las preguntas')
    setBusy(true)
    try {
      await must(supabase.from('calendar_items').update({ response: ans, done_at: new Date().toISOString() }).eq('id', item.id))
      toast('Formulario enviado a tu entrenador'); onDone()
    } catch (e) { toast((e as Error).message) } finally { setBusy(false) }
  }

  return createPortal(
    <div className="modal-back" onClick={onClose}>
      <div className="modal sheet stack" role="dialog" aria-label={item.title ?? 'Formulario'} onClick={(e) => e.stopPropagation()} style={{ ['--gap' as string]: '16px' }}>
        <div className="row between">
          <h2 className="display" style={{ fontSize: 22 }}>{item.title ?? 'Formulario'}</h2>
          <button className="avatar press" style={{ width: 36, height: 36, background: 'var(--line-2)', color: 'var(--ink)' }} onClick={onClose} aria-label="Cerrar"><Icon name="x" size={18} /></button>
        </div>
        {qs.map((q, i) => (
          <div key={i} className="field">
            <label htmlFor={`fq-${i}`}>{q}</label>
            {readOnly
              ? <span className="small" style={{ background: 'var(--bg)', borderRadius: 12, padding: '10px 12px' }}>{ans[String(i)] || '—'}</span>
              : <textarea id={`fq-${i}`} className="input" rows={2} value={ans[String(i)] ?? ''} onChange={(e) => setAns({ ...ans, [String(i)]: e.target.value })} />}
          </div>
        ))}
        {!readOnly && <button className="btn block" style={{ height: 54, fontSize: 16 }} onClick={send} disabled={busy}>{busy ? 'Enviando…' : 'Enviar respuestas'}</button>}
      </div>
    </div>,
    document.body,
  )
}
