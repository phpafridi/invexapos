'use client'
import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useSession } from 'next-auth/react'
import { toast } from 'sonner'

type Step = { key: string; title: string; help: string; href: string; done: boolean }
type Data = { steps: Step[]; hasSample: boolean; canReset: boolean; endsAt: string | null; isDemo: boolean }

/**
 * "Getting started" guide for a new account (owner/admin only). Steps tick themselves from the data.
 * Shown during the demo / trial; can be hidden for this browser.
 */
export default function DemoGuide() {
  const { data: session } = useSession()
  const u = session?.user as any
  const isAdmin = Boolean(u?.tenant_id) && (u?.is_super_admin || u?.flag === '1')
  const inTrial = u?.tenant_state === 'trial'
  const [d, setD] = useState<Data | null>(null)
  const [hidden, setHidden] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => { try { setHidden(localStorage.getItem('invexa:guide-hidden') === '1') } catch { /* storage blocked */ } }, [])
  const load = () => fetch('/api/account/demo').then((r) => r.json()).then((j) => j.success && setD(j.data)).catch(() => {})
  useEffect(() => { if (isAdmin && inTrial) load() }, [isAdmin, inTrial])

  if (!isAdmin || !inTrial || !d || hidden) return null
  const doneCount = d.steps.filter((s) => s.done).length
  const next = d.steps.find((s) => !s.done)
  const ends = d.endsAt ? new Date(d.endsAt) : null
  const hoursLeft = ends ? Math.max(0, Math.ceil((ends.getTime() - Date.now()) / 3600_000)) : null

  const startFresh = async () => {
    const typed = window.prompt('This deletes the sample products, sample customers and every test sale and purchase. Your own products and settings stay.\n\nType START FRESH to continue:')
    if (typed !== 'START FRESH') return
    setBusy(true)
    try {
      const r = await fetch('/api/account/demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'START FRESH' }) })
      const j = await r.json()
      if (j.success) { toast.success('Done — sample and test data removed. Your shop is ready for real use.'); load() } else toast.error(j.error || 'Could not start fresh')
    } finally { setBusy(false) }
  }

  return (
    <div data-testid="demo-guide" style={{ background: '#fff', border: '1px solid #e0e7ff', borderLeft: '5px solid #4f46e5', borderRadius: 8, padding: '16px 18px', margin: '0 15px 18px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 700 }}>
            {d.isDemo ? '👋 Welcome to your demo shop' : '👋 Getting started'} <span style={{ fontSize: 13, color: '#6b7280', fontWeight: 500 }}>— {doneCount} of {d.steps.length} done</span>
          </div>
          <div style={{ fontSize: 13, color: '#6b7280', marginTop: 2 }}>
            {d.isDemo && hoursLeft !== null ? <>Your demo ends in <b>{hoursLeft} hour{hoursLeft === 1 ? '' : 's'}</b>. Choose a plan any time to keep everything you enter. </> : null}
            {d.hasSample ? 'Products marked “(sample)” are there so you can practise.' : ''}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {next && <Link href={`${next.href}${next.href.includes('?') ? '&' : '?'}tour=1`} className="btn btn-primary btn-flat btn-sm" data-testid="demo-next">Next: {next.title} → <small>(we show you how)</small></Link>}
          <button className="btn btn-default btn-flat btn-sm" onClick={() => { setHidden(true); try { localStorage.setItem('invexa:guide-hidden', '1') } catch { /* ignore */ } }}>Hide</button>
        </div>
      </div>
      <div style={{ height: 6, background: '#eef2ff', borderRadius: 3, margin: '12px 0' }}><div style={{ width: `${(doneCount / d.steps.length) * 100}%`, height: '100%', background: '#4f46e5', borderRadius: 3 }} /></div>
      <ol style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {d.steps.map((s, i) => (
          <li key={s.key} data-step={s.key} data-done={s.done ? '1' : '0'} style={{ padding: '7px 0', borderTop: i ? '1px solid #f3f4f6' : undefined }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }} onClick={() => setOpen(open === s.key ? null : s.key)}>
              <span style={{ width: 22, height: 22, borderRadius: 11, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, background: s.done ? '#10b981' : '#e5e7eb', color: s.done ? '#fff' : '#374151' }}>{s.done ? '✓' : i + 1}</span>
              <span style={{ flex: 1, fontWeight: 600, textDecoration: s.done ? 'line-through' : undefined, color: s.done ? '#9ca3af' : '#111827' }}>{s.title}</span>
              {!s.done && <Link href={`${s.href}${s.href.includes('?') ? '&' : '?'}tour=1`} className="btn btn-default btn-flat btn-xs" onClick={(e) => e.stopPropagation()}>Show me</Link>}
            </div>
            {(open === s.key || (!s.done && s.key === next?.key)) && <div style={{ fontSize: 13, color: '#4b5563', margin: '6px 0 2px 32px' }}>{s.help}</div>}
          </li>
        ))}
      </ol>
      {d.canReset && (
        <div style={{ marginTop: 12, fontSize: 12, color: '#6b7280' }}>
          Finished practising? <button className="btn btn-link btn-xs" style={{ padding: 0 }} onClick={startFresh} disabled={busy} data-testid="start-fresh">{busy ? 'Working…' : 'Start fresh — remove sample and test data'}</button>
        </div>
      )}
    </div>
  )
}
