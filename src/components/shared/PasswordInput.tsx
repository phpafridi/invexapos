'use client'
import { useState } from 'react'

/** 0–4 rough strength for the meter (the server applies the real rule). */
export function strength(pw: string): { score: number; label: string; color: string } {
  let s = 0
  if (pw.length >= 8) s++
  if (pw.length >= 12) s++
  if (/[a-z]/i.test(pw) && /\d/.test(pw)) s++
  if (/[^a-z0-9]/i.test(pw) || (/[A-Z]/.test(pw) && /[a-z]/.test(pw))) s++
  if (/^(.)\1+$/.test(pw) || /^(1234|qwer|pass|abcd)/i.test(pw)) s = Math.min(s, 1)
  const labels = ['Too weak', 'Weak', 'OK', 'Good', 'Strong']
  const colors = ['#dc2626', '#f97316', '#eab308', '#16a34a', '#15803d']
  return { score: s, label: labels[s], color: colors[s] }
}

/** Password box with show/hide, Caps Lock warning and an optional strength meter. */
export default function PasswordInput({ id, value, onChange, showMeter = false, name, placeholder, className = 'sx-input', autoComplete = 'new-password' }: {
  id?: string; value?: string; onChange?: (v: string) => void; showMeter?: boolean; name?: string; placeholder?: string; className?: string; autoComplete?: string
}) {
  const [show, setShow] = useState(false)
  const [caps, setCaps] = useState(false)
  const [own, setOwn] = useState('')
  const v = value ?? own
  const st = strength(v)
  return (
    <div>
      <div style={{ position: 'relative' }}>
        <input id={id} name={name} type={show ? 'text' : 'password'} className={className} value={v} placeholder={placeholder} autoComplete={autoComplete} required
          onChange={e => { onChange ? onChange(e.target.value) : setOwn(e.target.value) }}
          onKeyUp={e => setCaps(e.getModifierState?.('CapsLock') ?? false)} style={{ paddingRight: 64 }} />
        <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}
          style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'transparent', color: '#4f46e5', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
          {show ? 'Hide' : 'Show'}
        </button>
      </div>
      {caps && <div style={{ color: '#b45309', fontSize: 12, marginTop: 4 }}>⚠ Caps Lock is on</div>}
      {showMeter && v && (
        <div style={{ marginTop: 6 }} aria-live="polite">
          <div style={{ height: 6, background: '#e5e7eb', borderRadius: 4 }}><div style={{ height: 6, width: `${(st.score / 4) * 100}%`, background: st.color, borderRadius: 4, transition: 'width .2s' }} /></div>
          <div style={{ fontSize: 12, color: st.color, marginTop: 2 }}>{st.label}{st.score < 3 ? ' — use 10+ characters with letters and numbers' : ''}</div>
        </div>
      )}
    </div>
  )
}
