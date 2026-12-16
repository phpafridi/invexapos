// Kitchen display + delivery dispatch rules (pure functions, unit-tested).

export type KotStage = 'new' | 'cooking' | 'ready' | 'served'
export type DeliveryStage = 'unsent' | 'kitchen' | 'ready' | 'out' | 'delivered' | 'returned'
export type TimerLevel = 'ok' | 'warn' | 'late'

/** Where a kitchen ticket (KOT) is: waiting → cooking → ready → served/handed over. */
export function kotStage(k: { started_at?: Date | string | null; ready_at?: Date | string | null; served_at?: Date | string | null }): KotStage {
  if (k.served_at) return 'served'
  if (k.ready_at) return 'ready'
  if (k.started_at) return 'cooking'
  return 'new'
}

/** Colour of a ticket timer: green until `warn` minutes, amber until `late`, then red. */
export function timerLevel(minutes: number, warn = 10, late = 20): TimerLevel {
  if (minutes >= late) return 'late'
  if (minutes >= warn) return 'warn'
  return 'ok'
}

/** Where a delivery order is, from its delivery status and its kitchen tickets. */
export function deliveryStage(t: { delivery_status: string; status?: string; kots: { ready_at?: Date | string | null }[] }): DeliveryStage {
  if (t.delivery_status === 'returned') return 'returned'
  if (t.delivery_status === 'delivered') return 'delivered'
  if (t.delivery_status === 'out') return 'out'
  // paid without a kitchen ticket (e.g. only drinks / ready items): nothing to cook
  if (!t.kots.length) return t.status === 'billed' ? 'ready' : 'unsent'
  return t.kots.every(k => k.ready_at) ? 'ready' : 'kitchen'
}

/** Rider took `given` cash for a bill of `due`: change to give back, or how much is short. */
export function changeDue(due: number, given: number): { change: number; short: number; collected: number } {
  const r = (n: number) => Math.round(n * 100) / 100
  const g = Math.max(0, Number(given) || 0), d = Math.max(0, Number(due) || 0)
  return { change: r(Math.max(0, g - d)), short: r(Math.max(0, d - g)), collected: r(Math.min(g, d)) }
}

/** Note buttons a rider can tap for "customer gave": exact, then the next round notes above the bill. */
export function quickNotes(due: number): number[] {
  const out = new Set<number>([Math.ceil(due)])
  for (const step of [500, 1000, 5000]) { let v = Math.ceil(due / step) * step; if (v <= due) v += step; out.add(v) }
  return Array.from(out).sort((a, b) => a - b).slice(0, 4)
}

/** "All day" counts: how many of each dish are still to cook across the open tickets. */
export function allDay(items: { name: string; qty: number; void?: boolean; done?: boolean }[]): { name: string; qty: number }[] {
  const m = new Map<string, number>()
  for (const i of items) if (!i.void && !i.done) m.set(i.name, (m.get(i.name) || 0) + i.qty)
  return Array.from(m, ([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name))
}

/** Minutes between two times (or until now). */
export function minutesSince(from: Date | string, to: Date | string | number = Date.now()): number {
  return Math.max(0, Math.floor((new Date(to).getTime() - new Date(from).getTime()) / 60000))
}
