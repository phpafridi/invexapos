'use client'
// Look of the app, chosen by each login on this device: colour theme + menu style (dock / auto-hide dock / sidebar).
// Header → "Look" opens the picker. Applied as CSS variables (--ix-a, --ix-b, --ix-c) used by the header and the dock.
import { useCallback, useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'

export const THEMES = {
  aurora: { name: 'Aurora', a: '#7C3AED', b: '#DB2777', c: '#22D3EE' },
  ocean: { name: 'Ocean', a: '#2563EB', b: '#0891B2', c: '#34D399' },
  sunset: { name: 'Sunset', a: '#EA580C', b: '#E11D48', c: '#FBBF24' },
  emerald: { name: 'Emerald', a: '#059669', b: '#0E7490', c: '#A3E635' },
  royal: { name: 'Royal', a: '#4338CA', b: '#A21CAF', c: '#F472B6' },
  graphite: { name: 'Graphite', a: '#334155', b: '#0F172A', c: '#94A3B8' },
} as const
export type ThemeKey = keyof typeof THEMES
export type NavStyle = 'dock' | 'autohide' | 'sidebar'
export type Look = { theme: ThemeKey; nav: NavStyle }

export const DEFAULT_LOOK: Look = { theme: 'aurora', nav: 'dock' }
const EVENT = 'invexa:look'

export function parseLook(raw: string | null | undefined): Look {
  try {
    const v = JSON.parse(raw || '{}') as Partial<Look>
    return {
      theme: v.theme && v.theme in THEMES ? v.theme : DEFAULT_LOOK.theme,
      nav: v.nav === 'sidebar' || v.nav === 'autohide' || v.nav === 'dock' ? v.nav : DEFAULT_LOOK.nav,
    }
  } catch { return { ...DEFAULT_LOOK } }
}

/** Per login on this device; a device-wide `invexa:look` (e.g. set by a test or the shop) is the fallback. */
const keyFor = (uid: string) => `invexa:look:${uid}`
function read(uid: string): Look {
  try { return parseLook(localStorage.getItem(keyFor(uid)) ?? localStorage.getItem('invexa:look')) } catch { return { ...DEFAULT_LOOK } }
}

export function applyTheme(theme: ThemeKey) {
  const t = THEMES[theme] || THEMES.aurora
  const r = document.documentElement.style
  r.setProperty('--ix-a', t.a); r.setProperty('--ix-b', t.b); r.setProperty('--ix-c', t.c)
  r.setProperty('--ix-glow', t.b + '66'); r.setProperty('--ix-soft', t.a + '1F')
  // the older parts of the app (dock prototype variables)
  r.setProperty('--dock-a', t.a); r.setProperty('--dock-b', t.b)
}

export function useLook() {
  const { data: session } = useSession()
  const uid = String((session?.user as { id?: string } | undefined)?.id || '')
  const [look, setLookState] = useState<Look>(DEFAULT_LOOK)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const l = read(uid); setLookState(l); applyTheme(l.theme); setReady(true)
    const h = (e: Event) => { const d = (e as CustomEvent<Look>).detail; if (d) { setLookState(d); applyTheme(d.theme) } }
    window.addEventListener(EVENT, h)
    return () => window.removeEventListener(EVENT, h)
  }, [uid])
  const setLook = useCallback((patch: Partial<Look>) => {
    const next = { ...read(uid), ...patch }
    try { localStorage.setItem(keyFor(uid), JSON.stringify(next)) } catch { /* storage blocked: this visit only */ }
    applyTheme(next.theme)
    window.dispatchEvent(new CustomEvent(EVENT, { detail: next }))
  }, [uid])
  return { look, setLook, ready }
}
