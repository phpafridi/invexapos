'use client'
// Header → "Look": pick the colour theme and how the menu shows (dock, auto-hide dock or the classic sidebar).
// Saved for this login on this device; applies at once.
import React, { useEffect, useRef, useState } from 'react'
import { THEMES, useLook, type NavStyle, type ThemeKey } from '@/lib/appearance'

const NAVS: { k: NavStyle; title: string; hint: string }[] = [
  { k: 'dock', title: 'Dock', hint: 'Menu floats at the bottom' },
  { k: 'autohide', title: 'Auto-hide', hint: 'Shows when you move to the bottom' },
  { k: 'sidebar', title: 'Sidebar', hint: 'Classic menu on the left' },
]

function NavPreview({ k, a, b }: { k: NavStyle; a: string; b: string }) {
  return (
    <span aria-hidden="true" style={{ display: 'block', height: 54, borderRadius: 10, background: '#EEF1F7', position: 'relative', overflow: 'hidden', border: '1px solid #E2E6EF' }}>
      <span style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 9, background: '#fff', borderBottom: '1px solid #E2E6EF' }} />
      {k === 'sidebar' && <span style={{ position: 'absolute', left: 0, top: 9, bottom: 0, width: 16, background: '#1F2937' }} />}
      {k !== 'sidebar' && <span style={{ position: 'absolute', left: '50%', bottom: k === 'autohide' ? -6 : 5, transform: 'translateX(-50%)', width: 44, height: 11, borderRadius: 6, background: '#0F1428', opacity: k === 'autohide' ? 0.45 : 1 }}>
        <span style={{ position: 'absolute', left: 3, top: 2, width: 9, height: 7, borderRadius: 3, background: `linear-gradient(135deg, ${a}, ${b})` }} />
      </span>}
    </span>
  )
}

export function LookButton() {
  const { look, setLook } = useLook()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (!open) return
    const c = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', c); window.addEventListener('keydown', k)
    return () => { document.removeEventListener('mousedown', c); window.removeEventListener('keydown', k) }
  }, [open])
  const t = THEMES[look.theme]
  return (
    <li ref={ref} style={{ position: 'relative' }}>
      <a href="#" className="ix-pill" data-testid="look-button" aria-expanded={open} aria-haspopup="dialog" title="Colours and menu style"
        onClick={(e) => { e.preventDefault(); setOpen(!open) }}>
        <span aria-hidden="true" style={{ width: 16, height: 16, borderRadius: '50%', background: `conic-gradient(${t.a}, ${t.b}, ${t.c}, ${t.a})`, display: 'inline-block', boxShadow: '0 0 0 2px #fff' }} />
        <span className="hidden-xs">Look</span>
      </a>
      {open && (
        <div role="dialog" aria-label="Colours and menu style" className="ix-look" data-testid="look-panel">
          <div className="ix-look-h">Colour</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
            {(Object.keys(THEMES) as ThemeKey[]).map((k) => {
              const th = THEMES[k]
              const sel = look.theme === k
              return (
                <button key={k} type="button" className={`ix-swatch ${sel ? 'on' : ''}`} aria-pressed={sel} data-testid={`look-theme-${k}`} onClick={() => setLook({ theme: k })}>
                  <span aria-hidden="true" style={{ display: 'block', height: 30, borderRadius: 9, background: `linear-gradient(135deg, ${th.a}, ${th.b})`, position: 'relative' }}>
                    <span style={{ position: 'absolute', right: 6, top: 6, width: 10, height: 10, borderRadius: '50%', background: th.c }} />
                  </span>
                  {th.name}
                </button>
              )
            })}
          </div>
          <div className="ix-look-h" style={{ marginTop: 14 }}>Menu</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
            {NAVS.map((n) => (
              <button key={n.k} type="button" className={`ix-swatch ${look.nav === n.k ? 'on' : ''}`} aria-pressed={look.nav === n.k} data-testid={`look-nav-${n.k}`} onClick={() => setLook({ nav: n.k })} title={n.hint}>
                <NavPreview k={n.k} a={t.a} b={t.b} />
                {n.title}
              </button>
            ))}
          </div>
          <p style={{ margin: '12px 2px 0', fontSize: 12, color: '#6B7280' }}>Saved for your login on this device.</p>
        </div>
      )}
    </li>
  )
}

/** Small "who is logged in" chip for the header (the sidebar's profile is hidden when the dock is used). */
export function UserChip({ name, shop, image }: { name: string; shop: string; image?: string | null }) {
  const ini = (name || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
  return (
    <li className="ix-user hidden-xs" title={`${name}${shop ? ' · ' + shop : ''}`}>
      {image
        ? <img className="ix-avatar" src={image} alt="" style={{ objectFit: 'cover', padding: 0 }} />
        : <span className="ix-avatar">{ini}</span>}
      <span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.15, minWidth: 0 }}>
        <b style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 140 }}>{name}</b>
        {shop && <span style={{ fontSize: 11.5, color: '#6B7280', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 140 }}>{shop}</span>}
      </span>
    </li>
  )
}

/** The modern header's look (kept as CSS over the existing header markup, so every button and alert keeps working). */
export const HEADER_CSS = `
.ix-header{position:sticky !important;top:0;z-index:1030;min-height:58px;display:flex;align-items:center;gap:8px;
  background:rgba(255,255,255,.86) !important;backdrop-filter:blur(16px) saturate(1.3);-webkit-backdrop-filter:blur(16px) saturate(1.3);
  border-bottom:1px solid #E7E9F2;box-shadow:0 6px 24px rgba(15,23,42,.05);font-family:inherit}
.ix-header .logo{float:none !important;width:auto !important;max-width:300px;height:42px !important;line-height:42px !important;margin:0 4px 0 12px;padding:0 16px 0 8px !important;border-radius:14px;
  background:linear-gradient(135deg,var(--ix-a,#7C3AED),var(--ix-b,#DB2777)) !important;color:#fff !important;font-weight:700 !important;font-size:16px !important;
  box-shadow:0 8px 20px var(--ix-glow,rgba(219,39,119,.3));justify-content:flex-start !important}
.ix-logo-ini{width:28px;height:28px;border-radius:9px;background:rgba(255,255,255,.24);flex:none;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;line-height:1}
.ix-header .logo img{background:#fff;border-radius:8px;padding:2px}
body:not(.nav-dock) .ix-header .logo{min-width:206px}
.ix-header .navbar{flex:1;margin-left:0 !important;background:transparent !important;min-height:58px;display:flex;align-items:center;justify-content:flex-end;border:none !important}
.ix-header .navbar-custom-menu{float:none !important}
.ix-header .navbar-nav{display:flex;align-items:center;gap:6px;margin:0 10px 0 0;flex-wrap:wrap;justify-content:flex-end;float:none !important}
.ix-header .navbar-nav>li{float:none}
.ix-header .navbar-nav>li>a,.ix-header .ix-pill{color:#1F2937 !important;background:#F3F4F8;border:1px solid #E7E9F2;border-radius:12px;height:40px;padding:0 12px !important;
  display:inline-flex !important;align-items:center;gap:7px;font-weight:600;font-size:13.5px;line-height:1 !important;transition:background .15s,border-color .15s}
.ix-header .navbar-nav>li>a:hover,.ix-header .ix-pill:hover{background:#fff !important;border-color:var(--ix-a,#7C3AED)}
.ix-header .navbar-nav>li>a .label{position:static;margin-left:2px}
.ix-header .navbar-nav>li.ix-user{display:flex;align-items:center;gap:8px;padding:0 6px 0 4px;height:40px;border-radius:12px}
.ix-avatar{width:34px;height:34px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:13px;color:#fff;
  background:linear-gradient(135deg,var(--ix-a,#7C3AED),var(--ix-b,#DB2777));box-shadow:0 0 0 2px #fff,0 0 0 4px var(--ix-soft,rgba(124,58,237,.15))}
.ix-header .ix-burger{color:#1F2937 !important;width:40px;height:40px;border-radius:12px;background:#F3F4F8 !important;border:1px solid #E7E9F2 !important;margin-left:10px !important}
body.nav-dock .ix-header .ix-burger{display:none}
.ix-look{position:absolute;right:0;top:48px;z-index:1050;width:340px;max-width:calc(100vw - 24px);background:#fff;border:1px solid #E7E9F2;border-radius:18px;padding:14px;box-shadow:0 24px 60px rgba(15,23,42,.18);color:#111827}
.ix-look-h{font-size:11.5px;font-weight:800;letter-spacing:.6px;text-transform:uppercase;color:#6B7280;margin:0 2px 8px}
.ix-swatch{border:1.5px solid #E5E7EB;background:#fff;border-radius:12px;padding:6px 6px 7px;font:inherit;font-size:12.5px;font-weight:700;color:#1F2937;display:flex;flex-direction:column;gap:6px;cursor:pointer;text-align:center}
.ix-swatch.on{border-color:var(--ix-a,#7C3AED);box-shadow:0 0 0 3px var(--ix-soft,rgba(124,58,237,.15))}
.ix-swatch:focus-visible{outline:3px solid var(--ix-a,#7C3AED);outline-offset:2px}
@media (max-width:767px){
  .ix-header{flex-wrap:wrap;gap:0}
  .ix-header .logo{max-width:calc(100vw - 24px);height:40px !important;line-height:40px !important;margin:8px 12px 0 !important;font-size:14px !important;min-width:0 !important}
  .ix-header .navbar{min-height:auto;width:100%;justify-content:flex-start}
  .ix-header .navbar-custom-menu{width:100%}
  .ix-header .navbar-nav{margin:8px 12px 8px !important;justify-content:flex-start;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;max-width:calc(100vw - 24px)}
  .ix-header .navbar-nav::-webkit-scrollbar{display:none}
  .ix-header .navbar-nav>li{flex:none}
  .ix-header .navbar-nav>li>a,.ix-header .ix-pill{height:38px;font-size:12.5px;padding:0 11px !important}
  .ix-header .navbar-nav>li.ix-user{display:none}
  .ix-look{position:fixed;left:12px;right:12px;top:110px;width:auto}
}
@media print{.ix-header{display:none !important}}
`
