'use client'
// Live updates for every screen over one Socket.IO connection per browser tab. Nothing polls: a screen reloads
// when the live-update service says its part changed, when the connection comes back, or when you return to the tab.
import { useEffect, useRef, useState } from 'react'
import { useSession } from 'next-auth/react'
import type { Socket } from 'socket.io-client'
import type { Topic } from './notify'

type Msg = { topics: Topic[]; ticket_id: number | null; at: number }
type Listener = (m: Msg | null) => void // null = (re)connected: reload to catch up

let socket: Socket | null = null
let starting: Promise<void> | null = null
let connected = false
let enabled: boolean | null = null // null = not asked yet; false = live updates switched off on this server
const listeners = new Set<Listener>()
const stateListeners = new Set<(c: boolean) => void>()
const setConnected = (c: boolean) => { connected = c; stateListeners.forEach(f => f(c)) }

async function pass(): Promise<{ enabled: boolean; token?: string; url?: string; path?: string }> {
  try { const r = await fetch('/api/realtime/token', { cache: 'no-store' }); return r.ok ? r.json() : { enabled: false } } catch { return { enabled: false } }
}

function start() {
  if (socket || starting) return starting
  starting = (async () => {
    const first = await pass()
    enabled = Boolean(first.enabled)
    stateListeners.forEach(f => f(connected))
    if (!first.enabled) { starting = null; return }
    const { io } = await import('socket.io-client')
    socket = io(first.url || undefined, {
      path: first.path || '/socket.io', transports: ['websocket', 'polling'], reconnectionDelay: 1000, reconnectionDelayMax: 15000,
      // a fresh pass every (re)connect — passes last 10 minutes
      auth: (cb) => { pass().then(p => cb({ token: p.token || '' })) },
    })
    let wasConnected = false
    socket.on('connect', () => { setConnected(true); if (wasConnected) listeners.forEach(f => f(null)); wasConnected = true })
    socket.on('disconnect', () => setConnected(false))
    socket.on('connect_error', () => setConnected(false))
    socket.on('live', (m: Msg) => listeners.forEach(f => f(m)))
  })()
  return starting
}

/**
 * Signed in — and stays true while the session is only being refreshed (status "loading" during update()), so a
 * refresh never tears down the listeners or drops a pending reload.
 */
function useSignedIn(): boolean {
  const { status } = useSession()
  const [on, setOn] = useState(status === 'authenticated')
  useEffect(() => { if (status === 'authenticated') setOn(true); else if (status === 'unauthenticated') setOn(false) }, [status])
  return on || status === 'authenticated'
}

/** Connection state for anything that wants it (e.g. the online/offline badge). `null` = live updates not in use. */
export function useLiveConnected(): boolean | null {
  const signedIn = useSignedIn()
  const [c, setC] = useState<boolean | null>(enabled === false ? null : connected)
  useEffect(() => {
    if (!signedIn) return
    start()
    const s = () => setC(enabled === false ? null : connected)
    stateListeners.add(s); s()
    return () => { stateListeners.delete(s) }
  }, [signedIn])
  return c
}

/**
 * Calls `reload` when something for these topics changes (debounced), when the live connection comes back, and when
 * you come back to the tab. Returns whether live updates are connected.
 * `ticketId`: also reload when that order changes, whatever the topic.
 */
export function useLive(topics: Topic[], reload: () => void, ticketId?: number | null): boolean {
  const signedIn = useSignedIn()
  const [live, setLive] = useState(connected)
  const fn = useRef(reload); fn.current = reload
  const want = useRef({ topics, ticketId }); want.current = { topics, ticketId }

  useEffect(() => {
    if (!signedIn) return
    start()
    let timer: ReturnType<typeof setTimeout> | null = null
    const fire = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => { if (!document.hidden) fn.current() }, 250) }
    const l: Listener = (m) => {
      if (!m) return fire()
      const w = want.current
      if (m.topics.some(t => w.topics.includes(t)) || (w.ticketId && m.ticket_id === w.ticketId)) fire()
    }
    const s = (c: boolean) => setLive(c)
    listeners.add(l); stateListeners.add(s); setLive(connected)
    return () => { listeners.delete(l); stateListeners.delete(s); if (timer) clearTimeout(timer) }
  }, [signedIn])

  // coming back to the tab: catch up at once
  useEffect(() => {
    const v = () => { if (!document.hidden) fn.current() }
    document.addEventListener('visibilitychange', v)
    return () => document.removeEventListener('visibilitychange', v)
  }, [])

  return live
}

/** Restaurant screens (same as useLive; `_fallbackMs` is kept for older callers and ignored — there is no polling). */
export function useRestaurantLive(topics: Topic[], reload: () => void, _fallbackMs?: number, ticketId?: number | null): boolean {
  return useLive(topics, reload, ticketId)
}

/** Small "● Live" / "○ Offline" badge. */
export function liveLabel(live: boolean): { text: string; color: string; title: string } {
  return live
    ? { text: '● Live', color: '#16a34a', title: 'Updates appear instantly' }
    : { text: '○ Reconnecting…', color: '#94a3b8', title: 'Live updates are reconnecting — the screen catches up as soon as it is back' }
}
