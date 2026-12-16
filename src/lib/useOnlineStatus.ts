'use client'

import { useEffect, useRef, useState } from 'react'
import { useLiveConnected } from '@/lib/realtime/useRestaurantLive'

/**
 * Can this computer reach the app server? Decided by a small request to /api/ping — never by the live-update
 * connection alone, because that service can be stopped (or not started on a local install) while the internet
 * works fine, and then everyone would wrongly see "No internet connection".
 *
 * When it is checked (no polling while online):
 *  • on page load, when the browser says the network came back, and when you return to the tab;
 *  • when the live-update connection drops (after a 4 s grace) or comes back;
 *  • when the live connection reconnects (it retries by itself), or the browser reports the network is back.
 */
export function useOnlineStatus(_pollMs?: number): boolean {
  const [net, setNet] = useState(true) // true on first render → no hydration mismatch
  const live = useLiveConnected()
  const checkRef = useRef<() => void>(() => {})

  useEffect(() => {
    let cancelled = false
    let busy = false
    const check = async () => {
      if (busy) return
      if (typeof navigator !== 'undefined' && navigator.onLine === false) { if (!cancelled) setNet(false); return }
      busy = true
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 6000)
      try { const res = await fetch('/api/ping', { cache: 'no-store', signal: ctrl.signal }); if (!cancelled) setNet(res.ok || res.status < 500) }
      catch { if (!cancelled) setNet(false) }
      finally { clearTimeout(timer); busy = false }
    }
    checkRef.current = check
    const goOffline = () => setNet(false)
    const onFocus = () => { if (!document.hidden) check() }
    window.addEventListener('offline', goOffline)
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', onFocus)
    check()
    return () => { cancelled = true; window.removeEventListener('offline', goOffline); window.removeEventListener('online', check); document.removeEventListener('visibilitychange', onFocus) }
  }, [])

  // the live connection is only a hint: back → we are online; dropped → ask the server before saying "offline"
  useEffect(() => {
    if (live === true) { setNet(true); return }
    if (live === false) { const t = setTimeout(() => checkRef.current(), 4000); return () => clearTimeout(t) }
  }, [live])


  return net
}
