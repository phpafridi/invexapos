import { setting, ensureSettings } from '../platformSettings'
import nodemailer from 'nodemailer'

/** Platform-level mail (billing reminders, welcome). Uses PLATFORM_SMTP_* — separate from each customer's own SMTP settings. */
export function platformMailConfigured(): boolean {
  return Boolean(setting('PLATFORM_SMTP_HOST') && setting('PLATFORM_SMTP_USER') && setting('PLATFORM_SMTP_PASSWORD'))
}

export async function sendPlatformEmail(to: string, subject: string, text: string) {
  await ensureSettings()
  if (!platformMailConfigured()) throw new Error('PLATFORM_SMTP_* is not configured')
  const t = nodemailer.createTransport({
    host: setting('PLATFORM_SMTP_HOST'),
    port: Number(setting('PLATFORM_SMTP_PORT') || 587),
    secure: setting('PLATFORM_SMTP_SECURE') === 'true',
    auth: { user: setting('PLATFORM_SMTP_USER'), pass: setting('PLATFORM_SMTP_PASSWORD') },
  })
  await t.sendMail({ from: setting('PLATFORM_SMTP_FROM') || setting('PLATFORM_SMTP_USER'), to, subject, text })
}

export function reminderMessage(t: { business_name: string; owner_name: string | null }, key: string, daysLeft: number | null, appUrl: string) {
  const name = t.owner_name || t.business_name
  const overdue = key.startsWith('overdue')
  const subject = overdue ? `Action needed: ${t.business_name} subscription has expired` : `Your subscription ends in ${daysLeft ?? 'a few'} day(s)`
  const text = overdue
    ? `Assalam o Alaikum ${name},\n\nYour subscription has expired. Your account will be blocked if it is not renewed.\n\nRenew here: ${appUrl}/account/billing\n`
    : `Assalam o Alaikum ${name},\n\nYour subscription ends in ${daysLeft ?? 'a few'} day(s). Renew early so your shop is never interrupted.\n\nRenew here: ${appUrl}/account/billing\n`
  return { subject, text }
}

export function suspendedMessage(t: { business_name: string; owner_name: string | null }, appUrl: string) {
  return {
    subject: `${t.business_name}: your account has been blocked`,
    text: `Assalam o Alaikum ${t.owner_name || t.business_name},\n\nYour subscription expired, so your account is blocked. Your data is safe and nothing was deleted.\nPay and it is unblocked automatically: ${appUrl}/account/billing\n`,
  }
}

/** Tell the platform owner something needs attention (failed gateway callback, etc.). Never throws. */
export async function alertPlatform(subject: string, text: string) {
  await ensureSettings()
  const to = setting('PLATFORM_ALERT_EMAIL')
  if (!to || !platformMailConfigured()) return
  try { await sendPlatformEmail(to, `[${setting('APP_NAME') || 'Invexa'} alert] ${subject}`, text) } catch (e) { console.error('alertPlatform failed', e) }
}

/** Sends a customer email if mail is set up; never throws (a failed email must not undo a confirmed payment). */
export async function emailCustomer(to: string | null | undefined, m: { subject: string; text: string }) {
  await ensureSettings()
  if (!to || !platformMailConfigured()) return false
  try { await sendPlatformEmail(to, m.subject, m.text); return true } catch (e) { console.error('customer email failed', e); return false }
}

const pkr = (n: number) => `PKR ${Number(n).toLocaleString('en-PK')}`
const pkDate = (d: Date | null | undefined) => (d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Karachi' }) : '')

export function paymentConfirmedMessage(t: { business_name: string; owner_name: string | null }, p: { reference: string; amount: number; plan?: string | null; cycle: string; periodEnd?: Date | null }, appUrl: string) {
  return {
    subject: `Payment received — ${t.business_name} is active`,
    text: `Assalam o Alaikum ${t.owner_name || t.business_name},\n\nWe have received your payment of ${pkr(p.amount)}${p.plan ? ` for the ${p.plan} plan` : ''} (${p.cycle}). Thank you!\n\nReference: ${p.reference}\n${p.periodEnd ? `Your subscription is active until ${pkDate(p.periodEnd)}.\n` : ''}\nReceipt: ${appUrl}/account/billing/receipt/${p.reference}\nOpen your shop: ${appUrl}/dashboard\n`,
  }
}

export function paymentRejectedMessage(t: { business_name: string; owner_name: string | null }, p: { reference: string; amount: number }, reason: string, appUrl: string) {
  return {
    subject: `We could not confirm your payment (${p.reference})`,
    text: `Assalam o Alaikum ${t.owner_name || t.business_name},\n\nWe could not confirm your transfer of ${pkr(p.amount)} (reference ${p.reference}).\n\nReason: ${reason}\n\nIf you did pay, please reply to this email with a clear screenshot, or start a new payment and upload the correct screenshot: ${appUrl}/account/billing\n`,
  }
}

export function proofReceivedMessage(t: { business_name: string; owner_phone?: string | null; owner_email: string }, p: { reference: string; amount: number; account?: string | null; note?: string | null }, appUrl: string) {
  return {
    subject: `Payment screenshot to check: ${t.business_name} — ${pkr(p.amount)}`,
    text: `${t.business_name} (${t.owner_email}${t.owner_phone ? `, ${t.owner_phone}` : ''}) says they paid ${pkr(p.amount)}${p.account ? ` into ${p.account}` : ''}.\nReference: ${p.reference}${p.note ? `\nTransaction ID: ${p.note}` : ''}\n\nCheck the screenshot and confirm or reject: ${appUrl}/platform (Payments tab)\n`,
  }
}
