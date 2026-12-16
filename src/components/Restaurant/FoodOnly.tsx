'use client'
// Restaurant-only accounts take orders on Tables & Orders, not the shop "New Sale" screen.
// Shows the screen anyway with ?counter=1 (e.g. selling a few packed items at the counter).
import { useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSession } from 'next-auth/react'

export default function FoodOnly({ to = '/dashboard/restaurant', children }: { to?: string; children: React.ReactNode }) {
  const { data: session } = useSession()
  const router = useRouter()
  const params = useSearchParams()
  const u = session?.user as any
  const food = u?.tenant_restaurant === true && String(u?.tenant_features || '').split(',').includes('food')
  const away = food && params.get('counter') !== '1'
  useEffect(() => { if (away) router.replace(to) }, [away, to, router])
  if (away) return <div style={{ padding: 30, color: '#64748b' }}>Opening Tables &amp; Orders…</div>
  return <>{children}</>
}
