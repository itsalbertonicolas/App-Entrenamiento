import { shortDate } from '../lib/format'

/** Gráfica de evolución con zona sombreada, valores mínimo/máximo y fechas. */
export function TrendChart({ points, unit, fmt }: { points: { date: string; v: number }[]; unit: string; fmt: (v: number) => string }) {
  const w = 320, h = 160, l = 6, r = 6, t = 26, b = 22
  if (points.length < 2) return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} aria-hidden>
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x1="0" x2={w} y1={h * f} y2={h * f} stroke="#EEF1F6" />)}
        <path d={`M${l} ${h - 40} C 90 ${h - 70}, 150 ${h - 30}, 210 ${h - 70} S ${w - r} ${h - 90}, ${w - r} ${h - 95}`} fill="none" stroke="#D5DFF8" strokeWidth="3" strokeDasharray="6 6" />
      </svg>
      <span className="small mute" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 20 }}>
        {points.length === 1 ? 'Registra otro día para ver tu evolución' : 'Registra tu primer dato para empezar la gráfica'}
      </span>
    </div>
  )
  const vs = points.map((p) => p.v), mn = Math.min(...vs), mx = Math.max(...vs), span = mx - mn || 1
  const t0 = new Date(points[0]!.date).getTime(), t1 = new Date(points.at(-1)!.date).getTime(), ts = t1 - t0 || 1
  const xy = points.map((p) => [l + ((new Date(p.date).getTime() - t0) / ts) * (w - l - r), t + (1 - (p.v - mn) / span) * (h - t - b)] as const)
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  const area = `${line} L${xy.at(-1)![0]} ${h - b} L${xy[0]![0]} ${h - b} Z`
  const last = xy.at(-1)!
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} role="img" aria-label={`Gráfica: de ${fmt(points[0]!.v)} a ${fmt(points.at(-1)!.v)} ${unit}`} className="enter">
      <defs><linearGradient id="tc-g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#2563EB" stopOpacity=".22" /><stop offset="1" stopColor="#2563EB" stopOpacity="0" /></linearGradient></defs>
      {[0, 0.5, 1].map((f) => <line key={f} x1="0" x2={w} y1={t + f * (h - t - b)} y2={t + f * (h - t - b)} stroke="#EEF1F6" />)}
      <path d={area} fill="url(#tc-g)" />
      <path d={line} fill="none" stroke="#2563EB" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {xy.length <= 31 && xy.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="2.5" fill="#2563EB" />)}
      <circle cx={last[0]} cy={last[1]} r="6" fill="#2563EB" stroke="#fff" strokeWidth="3" />
      <text x={w - r} y={12} textAnchor="end" fontSize="10" fill="#8A90A0">mín {fmt(mn)} · máx {fmt(mx)}</text>
      <text x={l} y={h - 6} fontSize="10" fill="#8A90A0">{shortDate(points[0]!.date)}</text>
      <text x={w - r} y={h - 6} textAnchor="end" fontSize="10" fill="#8A90A0">{shortDate(points.at(-1)!.date)}</text>
    </svg>
  )
}

