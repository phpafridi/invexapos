'use client'
// Settings → Shop Details: Business Profile · Payment Settings (accounts customers pay into) · Weighing Scale.
// ?tab=payment / ?tab=scale opens that tab directly.
import React, { useEffect, useState } from 'react'
import BusinessProfile from './BusinessProfile'
import PayAccounts from './PayAccounts'
import ScaleSettingsTab from './ScaleSettings'

type Tab = 'profile' | 'payment' | 'scale'

export default function ShopDetailsTabs() {
  const [tab, setTab] = useState<Tab>('profile')
  useEffect(() => { try { const t = new URLSearchParams(window.location.search).get('tab'); if (t === 'payment' || t === 'scale') setTab(t) } catch {} }, [])
  const pick = (t: Tab) => {
    setTab(t)
    try { const u = new URL(window.location.href); if (t === 'profile') u.searchParams.delete('tab'); else u.searchParams.set('tab', t); window.history.replaceState(null, '', u.toString()) } catch {}
  }
  const tabStyle = (on: boolean): React.CSSProperties => ({
    border: 0, background: 'transparent', padding: '12px 18px', fontSize: 14, fontWeight: on ? 700 : 600,
    color: on ? '#4F46E5' : '#4B5563', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8,
    marginBottom: -2, borderBottom: `2px solid ${on ? '#4F46E5' : 'transparent'}`,
  })
  return (
    <div className="right-side" suppressHydrationWarning style={{ minHeight: 945 }}>
      <div style={{ padding: '15px 15px 0' }}>
        <div role="tablist" aria-label="Shop Details" style={{ display: 'flex', gap: 4, borderBottom: '2px solid #E5E7EB', flexWrap: 'wrap', marginBottom: 16 }}>
          <button type="button" role="tab" aria-selected={tab === 'profile'} onClick={() => pick('profile')} style={tabStyle(tab === 'profile')} data-testid="tab-profile">
            <i className="fa fa-building-o" /> Business Profile
          </button>
          <button type="button" role="tab" aria-selected={tab === 'payment'} onClick={() => pick('payment')} style={tabStyle(tab === 'payment')} data-testid="tab-payment">
            <i className="fa fa-credit-card" /> Payment Settings
          </button>
          <button type="button" role="tab" aria-selected={tab === 'scale'} onClick={() => pick('scale')} style={tabStyle(tab === 'scale')} data-testid="tab-scale">
            <i className="fa fa-balance-scale" /> Weighing Scale
          </button>
        </div>
      </div>
      {tab === 'profile' ? <BusinessProfile embedded /> : tab === 'payment' ? <PayAccounts /> : <ScaleSettingsTab />}
    </div>
  )
}
