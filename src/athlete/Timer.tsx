import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Icon } from '../ui/Icon'

export type TimerHandle = { startRest: (secs?: number) => void }
type Mode = 'rest' | 'tabata'

function beep() {
  try {
    const ctx = new AudioContext(), o = ctx.createOscillator(), g = ctx.createGain()
    o.frequency.value = 880; o.connect(g); g.connect(ctx.destination); g.gain.value = 0.15
    o.start(); o.stop(ctx.currentTime + 0.25)
    navigator.vibrate?.(200)
  } catch { /* sin audio */ }
}

export const Timer = forwardRef<TimerHandle>(function Timer(_, ref) {
  const [mode, setMode] = useState<Mode>('rest')
  const [rest, setRest] = useState(90)
  const [tab, setTab] = useState({ work: 20, off: 10, rounds: 8 })
  const [left, setLeft] = useState(90)
  const [running, setRunning] = useState(false)
  const [phase, setPhase] = useState<{ work: boolean; round: number }>({ work: true, round: 1 })
  const endAt = useRef(0)

  useImperativeHandle(ref, () => ({
    startRest: (secs) => { const s = secs ?? rest; setMode('rest'); setLeft(s); endAt.current = Date.now() + s * 1000; setRunning(true) },
  }), [rest])

  useEffect(() => {
    if (!running) return
    const id = setInterval(() => {
      const l = Math.max(0, Math.round((endAt.current - Date.now()) / 1000))
      setLeft(l)
      if (l > 0) return
      beep()
      if (mode === 'rest') { setRunning(false); return }
      setPhase((p) => {
        if (!p.work && p.round >= tab.rounds) { setRunning(false); return p }
        const next = p.work ? { work: false, round: p.round } : { work: true, round: p.round + 1 }
        const s = next.work ? tab.work : tab.off
        endAt.current = Date.now() + s * 1000; setLeft(s)
        return next
      })
    }, 250)
    return () => clearInterval(id)
  }, [running, mode, tab])

  function toggle() {
    if (running) { setRunning(false); return }
    const s = left || (mode === 'rest' ? rest : tab.work)
    endAt.current = Date.now() + s * 1000; setLeft(s); setRunning(true)
  }
  function reset() {
    setRunning(false)
    if (mode === 'rest') setLeft(rest)
    else { setPhase({ work: true, round: 1 }); setLeft(tab.work) }
  }
  function switchMode(m: Mode) { setMode(m); setRunning(false); setPhase({ work: true, round: 1 }); setLeft(m === 'rest' ? rest : tab.work) }

  const mm = Math.floor(left / 60), ss = String(left % 60).padStart(2, '0')
  const total = mode === 'rest' ? rest : phase.work ? tab.work : tab.off
  return (
    <section className="card dark stack" style={{ ['--gap' as string]: '12px', borderRadius: 24, position: 'relative', overflow: 'hidden' }} aria-label="Temporizador">
      <div style={{ position: 'absolute', left: 0, bottom: 0, height: 3, background: 'var(--blue-2)', width: `${total ? (left / total) * 100 : 0}%`, transition: 'width .25s linear' }} />
      <div className="row">
        <div className="seg" style={{ background: 'var(--ink-3)' }}>
          <button aria-pressed={mode === 'rest'} onClick={() => switchMode('rest')} style={mode === 'rest' ? {} : { color: '#A9AFBF' }}>Descanso</button>
          <button aria-pressed={mode === 'tabata'} onClick={() => switchMode('tabata')} style={mode === 'tabata' ? {} : { color: '#A9AFBF' }}>Tabata</button>
        </div>
        <span className="grow" />
        <span className="small" style={{ color: '#A9AFBF' }}>{mode === 'rest' ? 'Se inicia al marcar una serie' : `${phase.work ? 'Trabajo' : 'Descanso'} · ${phase.round}/${tab.rounds}`}</span>
      </div>
      <div className="row between">
        <span className="display" style={{ fontSize: 48, letterSpacing: -1, fontVariantNumeric: 'tabular-nums' }} aria-live="off">{mm}:{ss}</span>
        <div className="row" style={{ ['--gap' as string]: '8px' }}>
          <button className="avatar press" style={{ width: 46, height: 46, background: 'var(--ink-3)' }} onClick={reset} aria-label="Reiniciar"><Icon name="reset" size={18} /></button>
          <button className="avatar press" style={{ width: 46, height: 46, background: 'var(--blue-2)' }} onClick={toggle} aria-label={running ? 'Pausar' : 'Iniciar'}><Icon name={running ? 'pause' : 'play'} fill size={18} /></button>
        </div>
      </div>
      {mode === 'rest' ? (
        <div className="row" style={{ ['--gap' as string]: '6px' }}>
          {[60, 90, 120, 180].map((v) => (
            <button key={v} className="press grow" style={{ padding: '8px 0', borderRadius: 12, fontSize: 12, fontWeight: 600, background: rest === v ? 'var(--blue-2)' : 'var(--ink-3)' }}
              onClick={() => { setRest(v); setLeft(v); setRunning(false) }}>{v < 120 ? `${v} s` : `${v / 60} min`}</button>
          ))}
        </div>
      ) : (
        <div className="grid" style={{ ['--cols' as string]: 3, gap: 6 }}>
          {([['work', 'Trabajo (s)'], ['off', 'Descanso (s)'], ['rounds', 'Rondas']] as const).map(([k, l]) => (
            <label key={k} className="stack tiny" style={{ ['--gap' as string]: '4px', color: '#A9AFBF' }}>{l}
              <input className="input" inputMode="numeric" value={tab[k]} style={{ height: 38, background: 'var(--ink-3)', border: 0, color: '#fff', textAlign: 'center' }}
                onChange={(e) => { const v = Math.max(1, Number(e.target.value) || 1); setTab({ ...tab, [k]: v }); if (!running && k === 'work') setLeft(v) }} />
            </label>
          ))}
        </div>
      )}
    </section>
  )
})
