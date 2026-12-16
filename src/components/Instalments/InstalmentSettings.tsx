'use client'
import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { FetchInstalmentSettings, SaveInstalmentSettings, TestSms } from './actions'
import { Page } from './ui'

export default function InstalmentSettings() {
  const [s, setS] = useState<any>(null)
  const [smsUrl, setSmsUrl] = useState('')
  const [testPhone, setTestPhone] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { FetchInstalmentSettings().then((r) => (r.success ? setS(r.data) : setErr(r.message))) }, [])
  if (!s) return <Page title="Instalment reminders">{err ? <div className="ins-err">{err}</div> : <div className="ins-muted">Loading…</div>}</Page>
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setS({ ...s, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value })
  const save = async () => {
    setBusy(true); setErr('')
    const r = await SaveInstalmentSettings({ ...s, sms_url: smsUrl })
    setBusy(false)
    if (r.success) { toast.success('Saved'); setSmsUrl(''); FetchInstalmentSettings().then((x) => x.success && setS(x.data)) } else setErr(r.message)
  }
  return (
    <Page title="Instalment reminders & defaults" crumb="Sales → Instalments" actions={<Link className="ins-btn" href="/dashboard/instalments">← Recovery</Link>}>
      {err && <div className="ins-err" role="alert">{err}</div>}
      <div className="ins-card">
        <h3>When to remind the buyer (automatic, once a day)</h3>
        <div className="ins-grid">
          <div className="ins-f"><label>Days before the due date (0 = no)</label><input type="number" min={0} max={30} value={s.remind_days_before} onChange={set('remind_days_before')} /></div>
          <div className="ins-f"><label>On the due date</label><select value={s.remind_on_due_day ? '1' : '0'} onChange={(e) => setS({ ...s, remind_on_due_day: e.target.value === '1' })}><option value="1">Yes</option><option value="0">No</option></select></div>
          <div className="ins-f"><label>When late: repeat every … days (0 = only once)</label><input type="number" min={0} max={60} value={s.overdue_every_days} onChange={set('overdue_every_days')} /></div>
          <div className="ins-f"><label>Maximum late reminders</label><input type="number" min={1} max={30} value={s.overdue_max} onChange={set('overdue_max')} /></div>
        </div>
        <p className="ins-muted" style={{ marginTop: 8 }}>The <b>WhatsApp “Remind”</b> button on every due instalment works any time, without any setup.</p>
      </div>
      <div className="ins-card">
        <h3>Email</h3>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={s.email_enabled} onChange={set('email_enabled')} /> Email reminders to buyers who gave an email address</label>
        <p className="ins-muted">Sent from your shop's email (Settings → More options → Notifications) or, if that is not set up, from the system email.</p>
      </div>
      <div className="ins-card">
        <h3>SMS</h3>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}><input type="checkbox" checked={s.sms_enabled} onChange={set('sms_enabled')} /> Send SMS reminders</label>
        <div className="ins-f" style={{ marginBottom: 8 }}><label>SMS gateway address {s.has_sms_url && <span className="ins-muted">— saved: {s.sms_url_hint}</span>}</label>
          <input value={smsUrl} onChange={(e) => setSmsUrl(e.target.value)} placeholder={s.has_sms_url ? 'Leave empty to keep the saved address' : 'https://your-sms-provider.pk/api/send?key=YOUR_KEY&to={phone}&msg={message}'} /></div>
        <div className="ins-grid">
          <div className="ins-f"><label>Method</label><select value={s.sms_method} onChange={set('sms_method')}><option value="GET">GET (most Pakistani SMS providers)</option><option value="POST">POST (JSON body)</option></select></div>
          {s.sms_method === 'POST' && <div className="ins-f"><label>POST body</label><input value={s.sms_body} onChange={set('sms_body')} placeholder='{"to":"{phone}","message":"{message}"}' /></div>}
        </div>
        <p className="ins-muted">Copy the "send SMS" link from your SMS provider's API page and put <b>{'{phone}'}</b> where the number goes and <b>{'{message}'}</b> where the text goes. Numbers are sent as 923001234567. The address (with your API key) is stored encrypted.</p>
        {s.has_sms_url && <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', marginTop: 8 }}>
          <div className="ins-f" style={{ width: 200 }}><label>Send a test SMS to</label><input value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="0300 1234567" /></div>
          <button className="ins-btn" onClick={async () => { const r = await TestSms(testPhone); r.success ? toast.success('Test SMS sent') : toast.error(r.message) }}>Send test</button>
        </div>}
      </div>
      <div className="ins-card">
        <h3>Message text</h3>
        <p className="ins-muted">You can use {'{name} {seq} {amount} {due} {plan} {shop}'}.</p>
        <div className="ins-f" style={{ marginBottom: 10 }}><label>Before / on the due date</label><textarea rows={3} value={s.message_due} onChange={set('message_due')} /></div>
        <div className="ins-f"><label>When late</label><textarea rows={3} value={s.message_overdue} onChange={set('message_overdue')} /></div>
      </div>
      <div className="ins-card">
        <h3>Defaults for new plans</h3>
        <div className="ins-grid">
          <div className="ins-f"><label>Markup % (on the balance after down payment)</label><input type="number" min={0} value={s.default_markup} onChange={set('default_markup')} /></div>
          <div className="ins-f"><label>Late fee (PKR)</label><input type="number" min={0} value={s.default_late_fee} onChange={set('default_late_fee')} /></div>
        </div>
      </div>
      <button className="ins-btn primary" style={{ padding: '9px 18px' }} disabled={busy} onClick={save} data-testid="ins-settings-save">{busy ? 'Saving…' : 'Save settings'}</button>
    </Page>
  )
}
