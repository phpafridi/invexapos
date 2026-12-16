/**
 * Instalment (qist) maths — pure functions, no database. Unit-tested in tests/instalments.test.ts.
 * Money is handled in whole paisa (integers) internally so totals never drift by a rupee.
 */

export type Frequency = 'monthly' | 'biweekly' | 'weekly'
export type MarkupType = 'percent' | 'fixed'

const toP = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100)
const fromP = (p: number) => p / 100

/** YYYY-MM-DD for a Date, in Pakistan time. */
export function pkDay(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}
/** A calendar day (no time) as a UTC-midnight Date — how DATE columns are stored. */
export function dayDate(ymd: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) throw new Error('Date must be YYYY-MM-DD')
  return new Date(ymd + 'T00:00:00Z')
}
export function addDays(ymd: string, n: number): string {
  const d = dayDate(ymd); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10)
}
/** Same day next month(s), clamped (31 Jan + 1 month = 28/29 Feb). Always counted from the FIRST due date so dates don't drift. */
export function addMonthsYmd(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const target = new Date(Date.UTC(y, m - 1 + n, 1))
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(d, last))
  return target.toISOString().slice(0, 10)
}
export function daysBetween(fromYmd: string, toYmd: string): number {
  return Math.round((dayDate(toYmd).getTime() - dayDate(fromYmd).getTime()) / 86_400_000)
}

export type PlanInput = {
  cashPrice: number; downPayment: number; markupType: MarkupType; markupValue: number
  count: number; frequency: Frequency; firstDue: string
}
export type PlanResult = {
  markupAmount: number; financed: number; totalPayable: number; perInstalment: number
  schedule: { seq: number; due: string; amount: number }[]
}

/** Markup is charged on the amount that is financed (price − down payment). The last instalment absorbs rounding. */
export function buildPlan(inp: PlanInput): PlanResult {
  const price = toP(inp.cashPrice), down = toP(inp.downPayment)
  if (!(price > 0)) throw new Error('The sale price must be more than zero.')
  if (down < 0) throw new Error('Down payment cannot be negative.')
  if (down >= price) throw new Error('Down payment must be less than the price (otherwise it is a cash sale).')
  if (!Number.isInteger(inp.count) || inp.count < 1 || inp.count > 120) throw new Error('Number of instalments must be 1 to 120.')
  if (!['monthly', 'biweekly', 'weekly'].includes(inp.frequency)) throw new Error('Choose monthly, every 2 weeks or weekly.')
  if (!(Number(inp.markupValue) >= 0)) throw new Error('Markup cannot be negative.')
  if (inp.markupType === 'percent' && inp.markupValue > 200) throw new Error('Markup above 200% looks like a typing mistake.')
  const financedBase = price - down
  const markup = inp.markupType === 'percent' ? Math.round((financedBase * Number(inp.markupValue)) / 100) : toP(inp.markupValue)
  // round instalments to whole rupees; the last one takes the difference
  const financed = financedBase + markup
  const per = Math.floor(financed / inp.count / 100) * 100
  const schedule: PlanResult['schedule'] = []
  for (let i = 0; i < inp.count; i++) {
    const due = inp.frequency === 'monthly' ? addMonthsYmd(inp.firstDue, i) : addDays(inp.firstDue, i * (inp.frequency === 'weekly' ? 7 : 14))
    const amount = i === inp.count - 1 ? financed - per * (inp.count - 1) : per
    schedule.push({ seq: i + 1, due, amount: fromP(amount) })
  }
  return { markupAmount: fromP(markup), financed: fromP(financed), totalPayable: fromP(down + financed), perInstalment: fromP(per), schedule }
}

export type Inst = { id: number; seq: number; due: string; amount: number; lateFee: number; paid: number }
/** How much is still owed on one instalment (amount + any late fee − paid). */
export const balanceOf = (i: Inst) => fromP(toP(i.amount) + toP(i.lateFee) - toP(i.paid))

/**
 * Spreads a payment over the instalments, oldest first (late fee and instalment of the oldest first).
 * Refuses to take more than is owed in total.
 */
export function allocate(insts: Inst[], amount: number): { id: number; add: number; newPaid: number; full: boolean }[] {
  let left = toP(amount)
  if (!(left > 0)) throw new Error('Enter an amount more than zero.')
  const owed = insts.reduce((a, i) => a + Math.max(0, toP(balanceOf(i))), 0)
  if (left > owed) throw new Error(`That is more than the remaining balance (PKR ${fromP(owed).toLocaleString('en-PK')}).`)
  const out: { id: number; add: number; newPaid: number; full: boolean }[] = []
  for (const i of [...insts].sort((a, b) => a.seq - b.seq)) {
    if (left <= 0) break
    const bal = toP(balanceOf(i)); if (bal <= 0) continue
    const take = Math.min(bal, left); left -= take
    const newPaid = toP(i.paid) + take
    out.push({ id: i.id, add: fromP(take), newPaid: fromP(newPaid), full: newPaid >= toP(i.amount) + toP(i.lateFee) })
  }
  return out
}

/** Instalments that should get the late fee today: overdue more than `afterDays`, not paid, fee not yet added. */
export function lateFeeTargets(insts: Inst[], today: string, fee: number, afterDays: number): number[] {
  if (!(fee > 0)) return []
  return insts.filter((i) => i.lateFee === 0 && balanceOf(i) > 0 && daysBetween(i.due, today) > afterDays).map((i) => i.id)
}

export type ReminderRules = { daysBefore: number; onDueDay: boolean; overdueEvery: number; overdueMax: number }
/**
 * Which automatic reminder (if any) is due today for one instalment. Returns a key that is stored on the instalment,
 * so the same reminder is never sent twice even if the daily job runs more than once.
 *   before-2  → 2 days before the due date
 *   due       → on the due date
 *   overdue-N → late: the first one as soon as it is late (also catches up if the job did not run for a few days),
 *               then again every `overdueEvery` days after the previous one, at most `overdueMax` in total
 */
export function reminderKeyFor(due: string, today: string, owed: number, last: string | null, r: ReminderRules, lastAt: string | null = null): string | null {
  if (!(owed > 0)) return null
  const d = daysBetween(today, due) // days until due (negative = overdue)
  if (d > 0) { const k = r.daysBefore > 0 && d === r.daysBefore ? `before-${r.daysBefore}` : null; return k && k !== last ? k : null }
  if (d === 0) return r.onDueDay && last !== 'due' ? 'due' : null
  const sentLate = last?.startsWith('overdue-') ? Number(last.split('-')[1]) || 0 : 0
  if (sentLate === 0) return 'overdue-1'
  if (r.overdueEvery <= 0 || sentLate >= Math.max(1, r.overdueMax)) return null
  if (!lastAt || daysBetween(lastAt, today) < r.overdueEvery) return null
  return `overdue-${sentLate + 1}`
}

/** 03001234567 / +92 300 1234567 / 923001234567 → 923001234567 (for SMS gateways and wa.me). null if not a Pakistani mobile. */
export function normalizePkMobile(raw: string | null | undefined): string | null {
  const d = String(raw || '').replace(/\D/g, '')
  const n = d.startsWith('92') ? d : d.startsWith('0') ? '92' + d.slice(1) : d.length === 10 && d.startsWith('3') ? '92' + d : d
  return /^923\d{9}$/.test(n) ? n : null
}

export const DEFAULT_DUE_MESSAGE = 'Assalam o Alaikum {name}, your instalment #{seq} of PKR {amount} for {plan} at {shop} is due on {due}. Thank you. / {shop}: qist #{seq} PKR {amount} ki aakhri tareekh {due} hai.'
export const DEFAULT_OVERDUE_MESSAGE = 'Assalam o Alaikum {name}, your instalment #{seq} of PKR {amount} for {plan} at {shop} was due on {due} and is still unpaid. Please pay soon to avoid late fees. / {shop}: qist #{seq} PKR {amount} ({due}) abhi tak ada nahi hui, baraye meherbani jald ada karein.'

export function fillMessage(tpl: string, v: { name: string; seq: number; amount: number; due: string; plan: string; shop: string; balance?: number }): string {
  const dueText = dayDate(v.due).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  return tpl
    .replace(/\{name\}/g, v.name).replace(/\{seq\}/g, String(v.seq))
    .replace(/\{amount\}/g, Number(v.amount).toLocaleString('en-PK')).replace(/\{due\}/g, dueText)
    .replace(/\{plan\}/g, v.plan).replace(/\{shop\}/g, v.shop)
    .replace(/\{balance\}/g, Number(v.balance ?? 0).toLocaleString('en-PK'))
}

/** WhatsApp "click to chat" link with the message typed in. */
export function whatsappLink(phone: string, message: string): string | null {
  const n = normalizePkMobile(phone)
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(message)}` : null
}
