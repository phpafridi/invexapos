'use client'
// Guided "show me how" tours. Each screen has a short tour that points at the real buttons, one at a time.
// - Demo accounts see a screen's tour automatically the first time they open it.
// - Anyone can replay it with the "Help" button in the top bar (or the event 'invexa:tour').
// Steps whose element is not on the screen (e.g. a module that is off) are skipped.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { tourFor, type TourStep } from './tours'

// per login on this device, so a new account in the same browser sees the tours again
const SEEN = (key: string, uid = '') => `invexa:tour:${uid}:${key}`
const get = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const put = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch {} }

function find(step: TourStep): HTMLElement | null {
  if (!step.selector) return null
  const list = Array.from(document.querySelectorAll<HTMLElement>(step.selector)).filter(el => el.offsetParent !== null || el.getClientRects().length > 0)
  return list[step.index ?? 0] ?? null
}

export default function TourHost() {
  const pathname = usePathname() || ''
  const { data: session } = useSession()
  const u = session?.user as any
  const features = String(u?.tenant_features || '').split(',')
  const tour = tourFor(pathname, { restaurant: u?.tenant_restaurant === true, serials: features.includes('serials'), demo: u?.tenant_is_demo === true, food: features.includes('food') })
  const [running, setRunning] = useState(false)
  const [i, setI] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const [boxH, setBoxH] = useState(160)

  const steps = tour?.steps ?? []
  const step = steps[i]

  const start = useCallback(() => { if (tour) { setI(0); setRunning(true) } }, [tour])
  const stop = useCallback(() => { if (tour) put(SEEN(tour.key, u?.id), '1'); setRunning(false); setRect(null) }, [tour])

  // auto-start for demo accounts, once per screen
  useEffect(() => {
    setRunning(false)
    const asked = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('tour') === '1'
    if (!tour || (!asked && (u?.tenant_is_demo !== true || get(SEEN(tour.key, u?.id)) || get(`invexa:tour:off:${u?.id}`) === '1' || get('invexa:tour:off') === '1'))) return
    const t = setTimeout(() => { setI(0); setRunning(true) }, 1200)
    return () => clearTimeout(t)
  }, [tour?.key, u?.tenant_is_demo]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const h = () => start()
    window.addEventListener('invexa:tour', h)
    return () => window.removeEventListener('invexa:tour', h)
  }, [start])

  // find the element; skip steps whose element is missing
  useLayoutEffect(() => {
    if (!running || !step) return
    let tries = 0
    const locate = () => {
      const el = find(step)
      if (step.selector && !el) {
        if (tries++ < 6) { setTimeout(locate, 250); return }
        if (i < steps.length - 1) setI(i + 1); else stop()
        return
      }
      if (el) {
        el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' })
        setTimeout(() => setRect(el.getBoundingClientRect()), 350)
      } else setRect(null)
    }
    locate()
  }, [running, i]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!running) return
    const upd = () => { const el = step ? find(step) : null; setRect(el ? el.getBoundingClientRect() : null) }
    window.addEventListener('resize', upd); window.addEventListener('scroll', upd, true)
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') stop(); if (e.key === 'ArrowRight') next(); if (e.key === 'ArrowLeft') setI(x => Math.max(0, x - 1)) }
    window.addEventListener('keydown', k)
    return () => { window.removeEventListener('resize', upd); window.removeEventListener('scroll', upd, true); window.removeEventListener('keydown', k) }
  }) // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => { if (boxRef.current) setBoxH(boxRef.current.offsetHeight) })

  const next = () => { if (i < steps.length - 1) setI(i + 1); else stop() }

  if (!running || !step) return null
  const pad = 6
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  const W = Math.min(340, vw - 24)
  let top = vh / 2 - boxH / 2, left = vw / 2 - W / 2
  if (rect) {
    const below = rect.bottom + 12, above = rect.top - boxH - 12
    top = below + boxH < vh ? below : above > 8 ? above : Math.max(8, Math.min(vh - boxH - 8, rect.top))
    left = Math.max(12, Math.min(vw - W - 12, rect.left + rect.width / 2 - W / 2))
    if (top === Math.max(8, Math.min(vh - boxH - 8, rect.top)) && rect.right + W + 16 < vw) left = rect.right + 12
  }
  return (
    <div data-testid="tour" aria-live="polite" className="no-print">
      {/* dim everything except the highlighted element */}
      {rect ? (
        <div style={{ position: 'fixed', zIndex: 3000, left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2,
          borderRadius: 10, boxShadow: '0 0 0 9999px rgba(15,23,42,.55)', border: '3px solid #fbbf24', pointerEvents: 'none', transition: 'all .25s' }} />
      ) : <div style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(15,23,42,.55)' }} onClick={stop} />}
      <div ref={boxRef} role="dialog" aria-label={step.title}
        style={{ position: 'fixed', zIndex: 3001, top, left, width: W, background: '#fff', color: '#111827', borderRadius: 14, padding: '14px 16px', boxShadow: '0 12px 40px rgba(0,0,0,.3)', fontSize: 14, lineHeight: 1.5 }}>
        <div style={{ fontSize: 11, color: '#6b7280', fontWeight: 700, letterSpacing: .5 }}>{tour!.title.toUpperCase()} · {i + 1} / {steps.length}</div>
        <div style={{ fontWeight: 800, fontSize: 16, margin: '4px 0 6px' }} data-testid="tour-title">{step.title}</div>
        <div style={{ color: '#374151' }} dangerouslySetInnerHTML={{ __html: step.body }} />
        <div style={{ display: 'flex', gap: 6, marginTop: 12, alignItems: 'center' }}>
          <button type="button" onClick={stop} style={{ border: 'none', background: 'transparent', color: '#6b7280', fontSize: 13, padding: '6px 4px', marginRight: 'auto' }} data-testid="tour-skip">Skip tour</button>
          {i === 0 && u?.tenant_is_demo && <button type="button" onClick={() => { put(`invexa:tour:off:${u?.id}`, '1'); stop() }} style={{ border: 'none', background: 'transparent', color: '#9ca3af', fontSize: 12, padding: '6px 4px' }} title="Tours stay available with the Help button">Don’t show tips</button>}
          {i > 0 && <button type="button" onClick={() => setI(i - 1)} style={{ border: '1px solid #d1d5db', background: '#fff', borderRadius: 8, padding: '7px 12px', fontWeight: 600 }}>Back</button>}
          <button type="button" onClick={next} autoFocus style={{ border: 'none', background: '#4f46e5', color: '#fff', borderRadius: 8, padding: '7px 16px', fontWeight: 700 }} data-testid="tour-next">{i < steps.length - 1 ? 'Next' : 'Got it 👍'}</button>
        </div>
      </div>
    </div>
  )
}

/** "Help" button for the top bar: replays this screen's tour (or says there is none). */
export function TourButton() {
  const pathname = usePathname() || ''
  const { data: session } = useSession()
  const u = session?.user as any
  const has = Boolean(tourFor(pathname, { restaurant: u?.tenant_restaurant === true, serials: String(u?.tenant_features || '').includes('serials'), demo: true, food: String(u?.tenant_features || '').split(',').includes('food') }))
  if (!has) return null
  return (
    <li>
      <a href="#" data-testid="tour-help" title="Show me how this screen works" onClick={e => { e.preventDefault(); window.dispatchEvent(new Event('invexa:tour')) }}
        style={{ color: '#fff', fontWeight: 700 }}>
        <i className="fa fa-question-circle" /> <span className="hidden-xs">Help</span>
      </a>
    </li>
  )
}
