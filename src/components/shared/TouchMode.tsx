'use client'
// Touch screen mode for New Sale / New Purchase / restaurant screens:
// category tabs + big product tiles + on-screen number pad. Switched per device (remembered in this browser).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSession } from 'next-auth/react'

// Remembered per login on this device: another account opened in the same browser starts with its own setting (off).
const keyFor = (userId: string | undefined) => `invexa:touch-mode:${userId || 'anon'}`

export function useTouchMode(): [boolean, (v: boolean) => void] {
  const { data: session } = useSession()
  const KEY = keyFor((session?.user as { id?: string } | undefined)?.id)
  const [on, setOn] = useState(false)
  useEffect(() => {
    const read = () => { try { setOn(localStorage.getItem(KEY) === '1') } catch { setOn(false) } }
    read()
    try { localStorage.removeItem('invexa:touch-mode') } catch {} // old shared setting
    window.addEventListener('invexa:touch-mode', read)
    return () => window.removeEventListener('invexa:touch-mode', read)
  }, [KEY])
  const set = (v: boolean) => {
    setOn(v)
    try { localStorage.setItem(KEY, v ? '1' : '0') } catch {}
    window.dispatchEvent(new Event('invexa:touch-mode'))
  }
  return [on, set]
}

export function TouchToggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" data-testid="touch-toggle" onClick={() => onChange(!on)}
      className={`btn btn-sm ${on ? 'btn-primary' : 'btn-default'}`} title="Touch screen mode: big product buttons and a number pad">
      <i className="fa fa-hand-o-up" /> Touch {on ? 'ON' : 'OFF'}
    </button>
  )
}

export type TileItem = { id: number; name: string; price: number; category?: string | null; stock?: number | null; code?: string; image?: string | null }

const PALETTE = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6', '#ec4899', '#84cc16', '#f97316']

export function TileGrid({ items, onPick, currency = 'Rs', showStock = true, height }: {
  items: TileItem[]; onPick: (id: number) => void; currency?: string; showStock?: boolean; height?: string | number
}) {
  const cats = useMemo(() => Array.from(new Set(items.map(i => i.category || 'Other'))).sort(), [items])
  const [cat, setCat] = useState<string>('All')
  const [q, setQ] = useState('')
  const color = (c: string) => PALETTE[Math.max(0, cats.indexOf(c)) % PALETTE.length]
  const shown = items.filter(i => (cat === 'All' || (i.category || 'Other') === cat) &&
    (!q || i.name.toLowerCase().includes(q.toLowerCase()) || (i.code || '').toLowerCase().includes(q.toLowerCase())))
  return (
    <div className="tm-wrap" style={{ height }}>
      <style>{`
        .tm-wrap{display:flex;flex-direction:column;min-height:0;background:#f8fafc}
        .tm-cats{display:flex;gap:6px;overflow-x:auto;padding:8px;flex-shrink:0;border-bottom:1px solid #e5e7eb;background:#fff}
        .tm-cat{flex:0 0 auto;border:none;border-radius:10px;padding:12px 18px;font-size:15px;font-weight:600;background:#eef2ff;color:#374151;min-height:48px}
        .tm-cat.on{background:#4f46e5;color:#fff}
        .tm-search{margin:8px;font-size:16px;height:44px;border-radius:10px;border:1px solid #d1d5db;padding:0 12px;flex-shrink:0}
        .tm-grid{flex:1;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;padding:8px 8px 16px;align-content:start}
        .tm-tile{border:none;border-radius:14px;min-height:96px;padding:10px;color:#fff;text-align:left;display:flex;flex-direction:column;justify-content:space-between;box-shadow:0 2px 6px rgba(0,0,0,.12);touch-action:manipulation}
        .tm-tile:active{transform:scale(.96)}
        .tm-tile .n{font-size:15px;font-weight:700;line-height:1.2;word-break:break-word}
        .tm-tile .p{font-size:16px;font-weight:800}
        .tm-tile .s{font-size:11px;opacity:.85}
        .tm-tile.out{opacity:.45}
        .tm-tile.ph{min-height:128px;background-size:cover!important;background-position:center!important;text-shadow:0 1px 3px rgba(0,0,0,.6)}
      `}</style>
      <div className="tm-cats">
        {['All', ...cats].map(c => (
          <button key={c} type="button" className={`tm-cat ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{c}</button>
        ))}
      </div>
      <input className="tm-search" placeholder="Search…" value={q} onChange={e => setQ(e.target.value)} />
      <div className="tm-grid" data-testid="touch-grid">
        {shown.map(i => (
          <button key={i.id} type="button" data-testid="touch-tile" className={`tm-tile ${i.image ? 'ph' : ''} ${showStock && i.stock != null && i.stock <= 0 ? 'out' : ''}`}
            style={i.image ? { background: `linear-gradient(180deg,rgba(0,0,0,.05) 30%,rgba(0,0,0,.72)), url(${JSON.stringify(i.image)}) center/cover, ${color(i.category || 'Other')}` } : { background: color(i.category || 'Other') }} onClick={() => onPick(i.id)}>
            <span className="n">{i.name}</span>
            <span>
              <span className="p">{currency} {Number(i.price).toLocaleString()}</span>
              {showStock && i.stock != null && <span className="s"><br />Stock: {i.stock}</span>}
            </span>
          </button>
        ))}
        {shown.length === 0 && <div style={{ gridColumn: '1/-1', textAlign: 'center', color: '#9ca3af', padding: 30 }}>No items</div>}
      </div>
    </div>
  )
}

/** On-screen number pad that edits a numeric string. */
export function NumPad({ value, onChange, quick = [] }: { value: string; onChange: (v: string) => void; quick?: number[] }) {
  const press = (k: string) => {
    if (k === 'C') return onChange('')
    if (k === '⌫') return onChange(value.slice(0, -1))
    if (k === '.' && value.includes('.')) return
    onChange((value === '0' && k !== '.') ? k : value + k)
  }
  const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', '⌫']
  return (
    <div data-testid="numpad">
      <style>{`.np{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.np button,.npq button{height:52px;font-size:20px;font-weight:700;border-radius:10px;border:1px solid #d1d5db;background:#fff;touch-action:manipulation}.np button:active,.npq button:active{background:#e0e7ff}.npq{display:flex;gap:6px;margin-bottom:6px;flex-wrap:wrap}.npq button{flex:1;font-size:15px;height:44px;background:#ecfdf5;border-color:#a7f3d0}`}</style>
      {quick.length > 0 && <div className="npq">{quick.map(q => <button type="button" key={q} onClick={() => onChange(String(q))}>{q.toLocaleString()}</button>)}<button type="button" onClick={() => press('C')} style={{ background: '#fef2f2', borderColor: '#fecaca' }}>Clear</button></div>}
      <div className="np">{keys.map(k => <button type="button" key={k} onClick={() => press(k)}>{k}</button>)}</div>
    </div>
  )
}

/** Quick cash amounts for a bill: exact, then the next round notes. */
export function quickCash(total: number): number[] {
  const t = Math.ceil(total)
  const set = new Set<number>([t])
  for (const step of [100, 500, 1000, 5000]) set.add(Math.ceil(t / step) * step)
  return Array.from(set).filter(v => v > 0).sort((a, b) => a - b).slice(0, 4)
}

/**
 * Touch screens: a keypad that pops up when the amount box is tapped (not one that sits on the screen all the time).
 * Opens in the middle of the screen. Backdrop / Done / Esc / Enter close it.
 * A physical keyboard still works while it is open.
 */
export function KeypadPopup({ open, title, value, onChange, onClose, total, currency, quick = [] }: {
  open: boolean
  title: string
  value: string
  onChange: (v: string) => void
  onClose: () => void
  total?: number
  currency?: string
  quick?: number[]
  /** kept for callers; the keypad always opens in the middle of the screen */
  anchor?: React.RefObject<HTMLElement | null>
}) {
  const W = 390
  const valRef = useRef(value); valRef.current = value
  const press = useCallback((k: string) => {
    const v = valRef.current
    if (k === 'C') return onChange('')
    if (k === '⌫') return onChange(v.slice(0, -1))
    if (k === '.' && v.includes('.')) return
    const next = (v === '0' && k !== '.' && k !== '00') ? k : v + k
    if (next.replace('.', '').length > 9) return
    onChange(next === '00' ? '0' : next)
  }, [onChange])

  useEffect(() => {
    if (!open) return
    // keys go to the keypad while it is open (and not to the sale screen's shortcuts)
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) press(e.key)
      else if (e.key === '.') press('.')
      else if (e.key === 'Backspace') press('⌫')
      else if (e.key === 'Delete') press('C')
      else if (e.key === 'Enter' || e.key === 'Escape') onClose()
      else return
      e.preventDefault(); e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => { window.removeEventListener('keydown', onKey, true) }
  }, [open, press, onClose])

  if (!open) return null
  const num = Number(value || 0)
  const fmt = (x: number) => x.toLocaleString(undefined, { maximumFractionDigits: 2 })
  const cur = currency ? `${currency} ` : ''
  return (
    <div>
      <style>{`.kp-k{height:60px;border:1px solid #d1d5db;background:#fff;border-radius:12px;font-size:24px;font-weight:700;color:#111827;cursor:pointer;touch-action:manipulation}.kp-k:active{background:#e0e7ff}.kp-q{height:44px;border:1px solid #c7d2fe;background:#eef2ff;color:#3730a3;border-radius:10px;font-size:14px;font-weight:700;cursor:pointer;touch-action:manipulation}.kp-q:active{background:#c7d2fe}`}</style>
      <button type="button" aria-label="Close keypad" onClick={onClose} data-testid="keypad-backdrop"
        style={{ position: 'fixed', inset: 0, border: 0, padding: 0, background: 'rgba(17,24,39,.45)', zIndex: 3000, cursor: 'default' }} />
      <div role="dialog" aria-label={`${title} keypad`} data-testid="keypad-popup" style={{ position: 'fixed', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: W, maxWidth: 'calc(100vw - 16px)', maxHeight: 'calc(100vh - 16px)', overflowY: 'auto', background: '#fff', borderRadius: 18, boxShadow: '0 24px 60px rgba(0,0,0,.35)', padding: 18, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 12, zIndex: 3001 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>{title}</div>
            {total != null && <div style={{ fontSize: 13, color: '#4b5563' }}>Grand total {cur}{fmt(total)}</div>}
          </div>
          <button type="button" aria-label="Close" onClick={onClose} style={{ width: 44, height: 44, border: '1px solid #e5e7eb', background: '#fff', borderRadius: 10, cursor: 'pointer', fontSize: 18 }}><i className="fa fa-times" aria-hidden="true" /></button>
        </div>
        <div style={{ background: '#f3f4f6', borderRadius: 12, padding: '10px 14px', textAlign: 'right' }}>
          <div style={{ fontSize: 36, fontWeight: 800, letterSpacing: 0.5 }} data-testid="keypad-display">{value ? (value.endsWith('.') ? value : fmt(num)) : '0'}</div>
          {total != null && <div style={{ fontSize: 13, fontWeight: 600, color: num >= total ? '#047857' : '#b45309' }} data-testid="keypad-change">{num >= total ? `Change ${cur}${fmt(Math.round((num - total) * 100) / 100)}` : `Remaining ${cur}${fmt(Math.round((total - num) * 100) / 100)}`}</div>}
        </div>
        {quick.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(4, quick.length)}, minmax(0,1fr))`, gap: 6 }}>
            {quick.slice(0, 4).map((q, i) => <button type="button" key={q} className="kp-q" onClick={() => onChange(String(q))} data-testid="keypad-quick">{i === 0 && total != null && q === Math.ceil(total) ? 'Exact' : fmt(q)}</button>)}
          </div>
        )}
        {/* POS layout: digits on the left; backspace, clear and a tall Done on the right */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gridTemplateRows: 'repeat(4, 60px)', gap: 8 }}>
          {['7', '8', '9'].map(k => <button type="button" key={k} className="kp-k" onClick={() => press(k)} data-testid={`key-${k}`}>{k}</button>)}
          <button type="button" className="kp-k" onClick={() => press('⌫')} aria-label="Backspace" data-testid="key-back" style={{ fontSize: 20 }}><i className="fa fa-long-arrow-left" aria-hidden="true" /></button>
          {['4', '5', '6'].map(k => <button type="button" key={k} className="kp-k" onClick={() => press(k)} data-testid={`key-${k}`}>{k}</button>)}
          <button type="button" className="kp-k" onClick={() => press('C')} data-testid="keypad-clear" style={{ fontSize: 16, color: '#b91c1c', background: '#fef2f2', borderColor: '#fca5a5' }}>Clear</button>
          {['1', '2', '3'].map(k => <button type="button" key={k} className="kp-k" onClick={() => press(k)} data-testid={`key-${k}`}>{k}</button>)}
          <button type="button" onClick={onClose} data-testid="keypad-done" style={{ gridRow: 'span 2', border: 0, background: '#4f46e5', color: '#fff', borderRadius: 12, fontSize: 18, fontWeight: 800, cursor: 'pointer' }}>Done</button>
          {['00', '0', '.'].map(k => <button type="button" key={k} className="kp-k" onClick={() => press(k)} data-testid={`key-${k === '.' ? 'dot' : k}`}>{k}</button>)}
        </div>
      </div>
    </div>
  )
}
