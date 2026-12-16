import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeAccess, planDailyAction, addMonths, nextPeriod, reminderKey, DAY_MS } from '../src/lib/billing/access'

const d = (s: string) => new Date(s + 'T12:00:00Z')
const base = { status: 'active', trial_ends_at: null, current_period_end: d('2026-11-30'), grace_days: 3, auto_block: true }

test('active tenant inside paid period is allowed', () => {
  const a = computeAccess(base, d('2026-11-10'))
  assert.equal(a.allowed, true); assert.equal(a.state, 'active'); assert.equal(a.daysLeft, 20)
})
test('just after period end -> grace (still allowed)', () => {
  const a = computeAccess(base, d('2026-12-02'))
  assert.equal(a.allowed, true); assert.equal(a.state, 'grace')
})
test('past grace -> blocked', () => {
  const a = computeAccess(base, d('2026-12-04'))
  assert.equal(a.allowed, false); assert.equal(a.state, 'expired')
})
test('exact boundary: end of grace is still allowed, one second later is not', () => {
  const hard = new Date(base.current_period_end.getTime() + 3 * DAY_MS)
  assert.equal(computeAccess(base, hard).allowed, true)
  assert.equal(computeAccess(base, new Date(hard.getTime() + 1000)).allowed, false)
})
test('trial running / trial expired', () => {
  const t = { ...base, status: 'trial', trial_ends_at: d('2026-11-14'), current_period_end: null }
  assert.equal(computeAccess(t, d('2026-11-10')).allowed, true)
  const x = computeAccess(t, d('2026-11-15'))
  assert.equal(x.allowed, false); assert.equal(x.state, 'trial_expired')
})
test('manual suspend blocks even for auto_block=false accounts', () => {
  assert.equal(computeAccess({ ...base, status: 'suspended', auto_block: false }, d('2026-11-10')).allowed, false)
})
test('auto_block=false never expires on dates', () => {
  assert.equal(computeAccess({ ...base, auto_block: false }, d('2030-01-01')).allowed, true)
})
test('active with no period end (legacy/migrated) is allowed', () => {
  assert.equal(computeAccess({ ...base, current_period_end: null }, d('2030-01-01')).allowed, true)
})
test('cancelled is blocked', () => {
  assert.equal(computeAccess({ ...base, status: 'cancelled' }, d('2026-11-10')).allowed, false)
})

test('daily job: in grace -> mark past_due; past grace -> suspend; paid -> none; idempotent', () => {
  assert.deepEqual(planDailyAction(base, d('2026-11-10')), { action: 'none' })
  assert.equal(planDailyAction(base, d('2026-12-01')).action, 'mark_past_due')
  assert.equal(planDailyAction({ ...base, status: 'past_due' }, d('2026-12-01')).action, 'none') // already marked
  assert.equal(planDailyAction({ ...base, status: 'past_due' }, d('2026-12-10')).action, 'suspend')
  assert.equal(planDailyAction({ ...base, status: 'suspended' }, d('2026-12-10')).action, 'none')
  assert.equal(planDailyAction({ ...base, auto_block: false }, d('2030-12-10')).action, 'none')
  const trial = { ...base, status: 'trial', trial_ends_at: d('2026-11-14'), current_period_end: null }
  assert.equal(planDailyAction(trial, d('2026-11-20')).action, 'suspend')
})

test('addMonths clamps month ends and crosses years', () => {
  assert.equal(addMonths(d('2026-01-31'), 1).toISOString().slice(0, 10), '2026-02-28')
  assert.equal(addMonths(d('2028-01-31'), 1).toISOString().slice(0, 10), '2028-02-29')
  assert.equal(addMonths(d('2026-11-15'), 6).toISOString().slice(0, 10), '2027-05-15')
  assert.equal(addMonths(d('2026-11-15'), 12).toISOString().slice(0, 10), '2027-11-15')
})

test('renewal stacks on unused time; late renewal starts from now', () => {
  const early = nextPeriod({ status: 'active', current_period_end: d('2026-11-30') }, 1, d('2026-11-20'))
  assert.equal(early.start.toISOString().slice(0, 10), '2026-11-30'); assert.equal(early.end.toISOString().slice(0, 10), '2026-12-30')
  const late = nextPeriod({ status: 'suspended', current_period_end: d('2026-09-30') }, 1, d('2026-11-20'))
  assert.equal(late.start.toISOString().slice(0, 10), '2026-11-20'); assert.equal(late.end.toISOString().slice(0, 10), '2026-12-20')
  const sus = nextPeriod({ status: 'suspended', current_period_end: d('2027-01-01') }, 1, d('2026-11-20'))
  assert.equal(sus.start.toISOString().slice(0, 10), '2026-11-20') // suspended never banks old time
})

test('reminders fire only on 7/3/1 days before and when overdue', () => {
  assert.equal(reminderKey(base, d('2026-11-23')), 'd7:2026-11-30')
  assert.equal(reminderKey(base, d('2026-11-27')), 'd3:2026-11-30')
  assert.equal(reminderKey(base, d('2026-11-29')), 'd1:2026-11-30')
  assert.equal(reminderKey(base, d('2026-11-25')), null)
  assert.match(reminderKey(base, d('2026-12-02'))!, /^overdue:/)
  assert.equal(reminderKey({ ...base, auto_block: false }, d('2026-11-29')), null)
})
