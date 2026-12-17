import { iso } from '../lib/format'

export type Fee = { athlete_id: string; amount: number; due_day: number; active: boolean }

/** Último vencimiento (hoy incluido) de una cuota que vence el día `day` de cada mes. */
export function lastDue(day: number, today = new Date()) {
  const d = new Date(today.getFullYear(), today.getMonth(), day)
  if (d > today) d.setMonth(d.getMonth() - 1)
  return d
}

/**
 * Estado de la cuota: pagada si hay algún pago desde 10 días antes del último vencimiento
 * (así cuenta pagar unos días antes); vencida si ya ha pasado el día y no hay pago.
 */
export function feeStatus(fee: Fee, payments: { athlete_id: string; paid_on: string }[], today = new Date()) {
  const due = lastDue(fee.due_day, today)
  const from = new Date(due); from.setDate(from.getDate() - 10)
  const paid = payments.some((p) => p.athlete_id === fee.athlete_id && p.paid_on >= iso(from))
  const days = Math.floor((new Date(iso(today)).getTime() - new Date(iso(due)).getTime()) / 864e5)
  const next = new Date(due); next.setMonth(next.getMonth() + 1)
  return { paid, overdue: !paid && days >= 1, days, due, next }
}
