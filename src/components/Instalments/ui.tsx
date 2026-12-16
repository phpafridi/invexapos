'use client'
import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

/** Small shared pieces for the instalment screens. */
export const pkr = (n: number) => `PKR ${Number(n || 0).toLocaleString('en-PK', { maximumFractionDigits: 2 })}`
export const dmy = (ymd: string | null | undefined) => (ymd ? new Date(ymd.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—')
export const FREQ: Record<string, string> = { monthly: 'Monthly', biweekly: 'Every 2 weeks', weekly: 'Weekly' }

export function Page({ title, crumb, children, actions }: { title: string; crumb?: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="right-side" suppressHydrationWarning style={{ minHeight: '945px' }}>
      <style>{`
        .ins-wrap { padding: 18px 22px 40px; }
        .ins-head { display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:16px }
        .ins-head h2 { margin:0; font-size:22px; font-weight:700; color:#111827 }
        .ins-card { background:#fff; border:1px solid #e5e7eb; border-radius:10px; padding:16px 18px; margin-bottom:16px; box-shadow:0 1px 2px rgba(0,0,0,.03) }
        .ins-card h3 { font-size:15px; font-weight:700; margin:0 0 12px; color:#111827 }
        .ins-stats { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:12px; margin-bottom:16px }
        .ins-stat { background:#fff; border:1px solid #e5e7eb; border-radius:10px; padding:14px 16px }
        .ins-stat .l { font-size:12px; color:#6b7280 } .ins-stat .n { font-size:21px; font-weight:700; margin-top:2px }
        .ins-tabs { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:12px }
        .ins-tab { border:1px solid #d1d5db; background:#fff; border-radius:18px; padding:5px 14px; font-size:13px; cursor:pointer }
        .ins-tab.on { background:#4f46e5; border-color:#4f46e5; color:#fff }
        .ins-table { width:100%; border-collapse:collapse; font-size:13px }
        .ins-table th { text-align:left !important; font-size:11px; letter-spacing:.5px; text-transform:uppercase; color:#6b7280; padding:8px; border-bottom:1px solid #e5e7eb; background:#f9fafb }
        .ins-table td { text-align:left !important; padding:9px 8px; border-bottom:1px solid #f1f5f9; vertical-align:middle }
        .ins-badge { display:inline-block; border-radius:10px; padding:1px 9px; font-size:11px; font-weight:600 }
        .b-red{background:#fee2e2;color:#b91c1c} .b-amber{background:#fef3c7;color:#92400e} .b-green{background:#dcfce7;color:#166534} .b-gray{background:#f3f4f6;color:#374151} .b-blue{background:#e0e7ff;color:#3730a3}
        .ins-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:10px 14px }
        .ins-f label { display:block; font-size:12px; font-weight:600; color:#374151; margin-bottom:3px }
        .ins-f input, .ins-f select, .ins-f textarea { width:100%; border:1px solid #d1d5db; border-radius:6px; padding:7px 9px; font-size:14px; background:#fff }
        .ins-btn { border:1px solid #d1d5db; background:#fff; border-radius:6px; padding:6px 12px; font-size:13px; cursor:pointer; color:#111827; text-decoration:none; display:inline-flex; align-items:center; gap:6px }
        .ins-btn.primary { background:#4f46e5; border-color:#4f46e5; color:#fff } .ins-btn.green { background:#16a34a; border-color:#16a34a; color:#fff } .ins-btn.wa { background:#25d366; border-color:#25d366; color:#fff }
        .ins-btn.danger { color:#b91c1c; border-color:#fecaca } .ins-btn:disabled { opacity:.5; cursor:not-allowed }
        .ins-btn.sm { padding:3px 9px; font-size:12px }
        .ins-muted { color:#6b7280; font-size:12px }
        .ins-err { background:#fee2e2; color:#991b1b; border-radius:6px; padding:8px 12px; margin-bottom:10px; font-size:13px }
        #print-root { display:none; color:#111; font-family: Arial, sans-serif }
        #print-root table { border-collapse: collapse }
        #print-root td, #print-root th { text-align:left !important; border:1px solid #9ca3af; padding:4px 6px }
        #print-root table.plain td, #print-root table.plain th { border:none; padding:2px 6px 2px 0 }
        #print-root ol { list-style: decimal !important; padding-left: 18px }
        #print-root ol li { display: list-item !important }
        @media print {
          body > *:not(#print-root) { display:none !important }
          #print-root { display:block !important }
          @page { margin: 12mm }
        }
      `}</style>
      <div className="ins-wrap">
        <div className="ins-head no-print">
          <div>{crumb && <div className="ins-muted">{crumb}</div>}<h2>{title}</h2></div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{actions}</div>
        </div>
        {children}
      </div>
    </div>
  )
}

export function StatusBadge({ s }: { s: string }) {
  const m: Record<string, [string, string]> = { active: ['Active', 'b-blue'], completed: ['Completed', 'b-green'], defaulted: ['Defaulted', 'b-red'], cancelled: ['Cancelled', 'b-gray'], paid: ['Paid', 'b-green'], partial: ['Part paid', 'b-amber'], due: ['Due', 'b-gray'] }
  const [l, c] = m[s] || [s, 'b-gray']
  return <span className={`ins-badge ${c}`}>{l}</span>
}

/**
 * What gets printed. Rendered straight under <body> (outside the app layout, which clips its content when printing);
 * on screen it is hidden, in print only it is shown.
 */
export function PrintRoot({ children }: { children: React.ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const d = document.createElement('div'); d.id = 'print-root'; document.body.appendChild(d); setEl(d)
    return () => { d.remove() }
  }, [])
  return el ? createPortal(children, el) : null
}
