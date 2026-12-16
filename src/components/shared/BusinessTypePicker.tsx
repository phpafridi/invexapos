'use client'
import { BUSINESS_TYPES, type BusinessType } from '@/lib/businessTypes'

/** Cards to choose the kind of business (signup, new branch, billing, shop settings). */
export default function BusinessTypePicker({ value, onChange, compact = false }: { value: string; onChange: (v: BusinessType) => void; compact?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Type of business" data-testid="business-type-picker"
      style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${compact ? 150 : 190}px, 1fr))`, gap: 8 }}>
      {BUSINESS_TYPES.map(b => {
        const on = value === b.key
        return (
          <button key={b.key} type="button" role="radio" aria-checked={on} data-testid={`bt-${b.key}`} onClick={() => onChange(b.key)}
            style={{ textAlign: 'left', borderRadius: 12, padding: compact ? '8px 10px' : '12px 14px', cursor: 'pointer', minHeight: compact ? 0 : 92,
              border: `2px solid ${on ? '#4f46e5' : '#e5e7eb'}`, background: on ? '#eef2ff' : '#fff', color: '#111827' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: compact ? 13 : 14 }}>
              <span aria-hidden="true" style={{ fontSize: compact ? 16 : 22, width: 26, textAlign: 'center' }}>{b.emoji}</span> {b.label}
            </div>
            {!compact && <div style={{ fontSize: 12, color: '#6b7280', marginTop: 4, lineHeight: 1.35 }}>{b.blurb}</div>}
          </button>
        )
      })}
    </div>
  )
}
