'use client'
// Home page strip for restaurants: tables, kitchen, delivery and riders right now. Each tile opens its screen.
import React, { useCallback, useEffect, useState } from 'react'
import { useRestaurantLive } from '@/lib/realtime/useRestaurantLive'
import Link from 'next/link'
import { getRestaurantLive, type RestaurantLive as Live } from './kitchenActions'

export default function RestaurantLive() {
  const [d, setD] = useState<Live | null>(null)
  const load = useCallback(() => { getRestaurantLive().then(r => { if (r.success) setD(r.data) }) }, [])
  useEffect(() => { load() }, [load])
  useRestaurantLive(['live'], load)
  if (!d) return null
  const tile = (href: string, icon: string, title: string, big: React.ReactNode, sub: React.ReactNode, color: string, alert?: string | false, id?: string) => (
    <Link href={href} className="rl-tile" style={{ borderTopColor: color }} data-testid={id}>
      <div className="rl-title"><span style={{ color }}>{icon}</span> {title}</div>
      <div className="rl-big">{big}</div>
      <div className="rl-sub">{sub}</div>
      {alert && <div className="rl-alert">{alert}</div>}
    </Link>
  )
  return (
    <div className="container-fluid" data-testid="restaurant-live">
      <style>{`.rl-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px;margin:0 0 16px}
.rl-tile{background:#fff;border-radius:12px;border-top:4px solid;padding:12px 14px;box-shadow:0 1px 3px rgba(0,0,0,.07);color:#0f172a !important;text-decoration:none !important;display:block}
.rl-tile:hover{box-shadow:0 4px 14px rgba(0,0,0,.1)}.rl-title{font-weight:700;font-size:13px;color:#475569}.rl-big{font-size:26px;font-weight:800;margin:2px 0}.rl-sub{font-size:12.5px;color:#64748b}
.rl-alert{margin-top:6px;background:#fee2e2;color:#991b1b;font-weight:700;font-size:12px;border-radius:6px;padding:3px 8px;display:inline-block}`}</style>
      <h4 style={{ margin: '0 0 10px', fontWeight: 800 }}>🍽️ Restaurant right now</h4>
      <div className="rl-row">
        {tile('/dashboard/restaurant', '▦', 'Tables', <>{d.tables.busy}<small style={{ fontSize: 15, color: '#94a3b8' }}> / {d.tables.total} busy</small></>, <>{d.takeaway} takeaway open</>, '#2563eb', d.tables.foodReady > 0 && `🔔 food ready for ${d.tables.foodReady} table${d.tables.foodReady > 1 ? 's' : ''}`, 'live-tables')}
        {tile('/dashboard/restaurant/kitchen', '🔥', 'Kitchen', <>{d.kitchen.waiting + d.kitchen.cooking}<small style={{ fontSize: 15, color: '#94a3b8' }}> tickets</small></>, <>{d.kitchen.waiting} new · {d.kitchen.cooking} cooking · {d.kitchen.ready} ready{d.kitchen.oldestMins ? ` · oldest ${d.kitchen.oldestMins} min` : ''}</>, '#f59e0b', d.kitchen.late > 0 && `${d.kitchen.late} late`, 'live-kitchen')}
        {tile('/dashboard/restaurant/delivery', '🛵', 'Delivery', <>{d.delivery.onRoad}<small style={{ fontSize: 15, color: '#94a3b8' }}> on the road</small></>, <>{d.delivery.kitchen} in kitchen · {d.delivery.waitingRider} waiting for rider</>, '#7c3aed', (d.delivery.late > 0 || d.delivery.returned > 0) && [d.delivery.late ? `${d.delivery.late} late` : '', d.delivery.returned ? `${d.delivery.returned} came back` : ''].filter(Boolean).join(' · '), 'live-delivery')}
        {tile('/dashboard/restaurant/delivery', '👤', 'Riders', <>{d.riders.onDuty}<small style={{ fontSize: 15, color: '#94a3b8' }}> / {d.riders.total} on duty</small></>, <>Cash with riders: Rs {d.riders.cash.toLocaleString()}</>, '#0f766e', false, 'live-riders')}
      </div>
    </div>
  )
}
