'use client'
// Warranty / guarantee settings on a product (every business type except restaurants).
import React from 'react'
import { warrantyLabel } from '@/lib/warranty'

type V = { warranty_months: string; warranty_unit: string; warranty_type: string; warranty_terms: string }

export default function WarrantyFields({ form, set, serials, inputClass = 'ap-input' }: { form: V; set: (name: keyof V, value: string) => void; serials: boolean; inputClass?: string }) {
  const on = Number(form.warranty_months) > 0
  const label = warrantyLabel(form.warranty_type, Number(form.warranty_months), form.warranty_unit)
  return (
    <div data-testid="warranty-fields" style={{ background: '#f8fafc', border: '1px solid #e5e7eb', borderRadius: 10, padding: '10px 12px', margin: '6px 0 4px' }}>
      <div style={{ fontWeight: 700, marginBottom: 6 }}><i className="fa fa-shield" /> Warranty / guarantee</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ minWidth: 150 }}>
          <label style={{ fontSize: 12.5 }}>Type</label>
          <select className={inputClass} value={form.warranty_type} onChange={e => set('warranty_type', e.target.value)} data-testid="warranty-type">
            <option value="warranty">Warranty</option>
            <option value="guarantee">Guarantee</option>
          </select>
        </div>
        <div style={{ width: 110 }}>
          <label style={{ fontSize: 12.5 }}>Period</label>
          <input type="number" min={0} className={inputClass} value={form.warranty_months} onChange={e => set('warranty_months', e.target.value)} placeholder="0 = none" data-testid="warranty-months" />
        </div>
        <div style={{ width: 130 }}>
          <label style={{ fontSize: 12.5 }}>&nbsp;</label>
          <select className={inputClass} value={form.warranty_unit} onChange={e => set('warranty_unit', e.target.value)} data-testid="warranty-unit">
            <option value="days">days</option>
            <option value="months">months</option>
            <option value="years">years</option>
          </select>
        </div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <label style={{ fontSize: 12.5 }}>Terms (optional, printed on the invoice)</label>
          <input className={inputClass} maxLength={300} value={form.warranty_terms} onChange={e => set('warranty_terms', e.target.value)} placeholder="e.g. Company warranty. Not for water or physical damage." data-testid="warranty-terms" disabled={!on} />
        </div>
      </div>
      <small style={{ color: '#6b7280', display: 'block', marginTop: 6 }}>
        {on ? <>Every sale prints <b>{label}</b> with the end date{serials ? ' and the IMEI / serial' : ''}. Find it later in <b>Warranty Check</b>.</> : 'Leave 0 if this product has no warranty or guarantee.'}
      </small>
    </div>
  )
}
