'use client'

import React, { useEffect, useState } from 'react'
import { REFUND_METHOD_LABEL } from '@/lib/refunds'
import { printElementAs } from '@/lib/print/thermal'
import PhotoGallery from '../shared/PhotoGallery'
import { FetchEntityPhotos } from '@/lib/entityPhotos'

type ReturnItemDisplay = {
  product_name: string
  product_code: string
  qty: number
  unit_price: number
  sub_total: number
  item_type: 'returned' | 'exchange'
  attributes?: { attribute_name: string; attribute_value: string }[]
}

type ReturnData = {
  return_id: number
  return_no: number
  return_type: 'payment' | 'exchange'
  refund_method?: string | null
  refund_amount?: number
  /** Exchange only: discount given on the replacement goods. */
  exchange_discount?: number
  /** Refund only: amount kept back from the refund. */
  refund_deduction?: number
  /** Exchange only: difference settled in money (+ customer paid extra, − given back); method in refund_method. */
  exchange_balance?: number
  return_date: string
  order_no: number | string
  customer_name: string
  customer_phone: string
  processed_by: string
  note?: string
  items: ReturnItemDisplay[]
  companyName?: string
}

type Props = {
  returnData: ReturnData
  onClose?: () => void
}

export default function ReturnInvoice({ returnData, onClose }: Props) {
  const [photos, setPhotos] = useState<any[]>([])
  useEffect(() => {
    FetchEntityPhotos('return', returnData.return_id).then(setPhotos).catch(() => {})
  }, [returnData.return_id])

  const returnedItems = returnData.items.filter((i) => i.item_type === 'returned')
  const exchangedItems = returnData.items.filter((i) => i.item_type === 'exchange')
  const returnTotal = returnedItems.reduce((s, i) => s + i.sub_total, 0)
  const exchangeTotal = exchangedItems.reduce((s, i) => s + i.sub_total, 0)
  // Refund breakdown: list value − sale discount share − deduction = refunded.
  const isRefund = returnData.return_type === 'payment'
  const refDeduction = isRefund ? Number(returnData.refund_deduction || 0) : 0
  const refunded = isRefund ? (returnData.refund_amount != null && (Number(returnData.refund_amount) > 0 || refDeduction > 0) ? Number(returnData.refund_amount) : returnTotal) : 0
  const refSaleDisc = isRefund ? Math.max(0, Math.round((returnTotal - refunded - refDeduction) * 100) / 100) : 0
  const exDiscount = returnData.return_type === 'exchange' ? Number(returnData.exchange_discount || 0) : 0
  const netExchange = exchangeTotal - exDiscount

  // printer for "Return / refund slip" in Settings → Printer (thermal by default)
  const handlePrint = () => { void printElementAs('return', 'return-invoice-print', `Return RET-${returnData.return_no}`) }

  return (
    <div>
      <div style={{ marginBottom: 12 }}>
        <button className="btn btn-default btn-sm" onClick={handlePrint}>
          <i className="fa fa-print" /> Print Return Invoice
        </button>
        {onClose && (
          <button className="btn btn-default btn-sm" style={{ marginLeft: 8 }} onClick={onClose}>
            Close
          </button>
        )}
      </div>

      <div id="return-invoice-print" style={{ maxWidth: 700, margin: '0 auto', fontFamily: 'Arial, sans-serif' }}>
        {/* Header */}
        <div style={{ textAlign: 'center', borderBottom: '2px solid #333', paddingBottom: 12, marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>{returnData.companyName || 'Company'}</h2>
          <div style={{ fontSize: 13, color: '#555' }}>
            {returnData.return_type === 'payment' ? (
              <span style={{ background: '#d9534f', color: '#fff', padding: '2px 10px', borderRadius: 4 }}>
                PAYMENT RETURN / REFUND
              </span>
            ) : (
              <span style={{ background: '#337ab7', color: '#fff', padding: '2px 10px', borderRadius: 4 }}>
                PRODUCT EXCHANGE
              </span>
            )}
            {returnData.return_type === 'payment' && returnData.refund_method && (
              <span style={{ marginLeft: 8, color: '#555' }}>
                via {returnData.refund_method.replace('_', ' ')}
              </span>
            )}
          </div>
        </div>

        {/* Info Row */}
        <table style={{ border: 'none', marginBottom: 8 }}>
          <tbody>
            <tr>
              <td style={{ border: 'none', padding: '2px 8px', width: '50%' }}>
                <strong>Return No:</strong> RET-{returnData.return_no}
              </td>
              <td style={{ border: 'none', padding: '2px 8px' }}>
                <strong>Date:</strong> {new Date(returnData.return_date).toLocaleString()}
              </td>
            </tr>
            <tr>
              <td style={{ border: 'none', padding: '2px 8px' }}>
                <strong>Original Order:</strong> {/^\d+$/.test(String(returnData.order_no)) ? `ORD-${returnData.order_no}` : returnData.order_no}
              </td>
              <td style={{ border: 'none', padding: '2px 8px' }}>
                <strong>Processed By:</strong> {returnData.processed_by}
              </td>
            </tr>
            <tr>
              <td style={{ border: 'none', padding: '2px 8px' }}>
                <strong>Customer:</strong> {returnData.customer_name}
              </td>
              <td style={{ border: 'none', padding: '2px 8px' }}>
                <strong>Phone:</strong> {returnData.customer_phone}
              </td>
            </tr>
          </tbody>
        </table>

        {returnData.note && (
          <div style={{ background: '#fffbe6', border: '1px solid #ffe58f', padding: '6px 10px', borderRadius: 4, marginBottom: 8, fontSize: 13 }}>
            <strong>Note:</strong> {returnData.note}
          </div>
        )}

        {/* Returned Items */}
        <div style={{ fontWeight: 'bold', borderBottom: '1px solid #aaa', margin: '10px 0 4px', paddingBottom: 4 }}>
          Returned Items (Stock Restored)
        </div>
        <table>
          <thead>
            <tr style={{ background: '#f5f5f5' }}>
              <th>#</th>
              <th style={{ textAlign: 'left' }}>Product</th>
              <th style={{ textAlign: 'left' }}>Code</th>
              <th style={{ textAlign: 'right' }}>Unit Price</th>
              <th style={{ textAlign: 'right' }}>Qty</th>
              <th style={{ textAlign: 'right' }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {returnedItems.map((item, idx) => (
              <tr key={idx}>
                <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                <td>
                  {item.product_name}
                  {item.attributes && item.attributes.length > 0 && (
                    <div style={{ fontSize: 10, color: '#6b7280' }}>
                      {item.attributes.map((a, ai) => (
                        <span key={ai} style={{ marginRight: 6 }}>{a.attribute_name}: {a.attribute_value}</span>
                      ))}
                    </div>
                  )}
                </td>
                <td>{item.product_code}</td>
                <td style={{ textAlign: 'right' }}>{item.unit_price.toFixed(2)}</td>
                <td style={{ textAlign: 'right' }}>{item.qty}</td>
                <td style={{ textAlign: 'right' }}>{item.sub_total.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={5} style={{ textAlign: 'right', fontWeight: 'bold' }}>
                Total Returned Value:
              </td>
              <td style={{ textAlign: 'right', fontWeight: 'bold' }}>
                {returnTotal.toFixed(2)}
              </td>
            </tr>
            {isRefund && refSaleDisc > 0.009 && (
              <tr>
                <td colSpan={5} style={{ textAlign: 'right', fontWeight: 'bold' }}>Less Sale Discount:</td>
                <td style={{ textAlign: 'right', fontWeight: 'bold' }} data-testid="ri-sale-disc">-{refSaleDisc.toFixed(2)}</td>
              </tr>
            )}
            {isRefund && refDeduction > 0 && (
              <tr>
                <td colSpan={5} style={{ textAlign: 'right', fontWeight: 'bold' }}>Less Deduction:</td>
                <td style={{ textAlign: 'right', fontWeight: 'bold' }} data-testid="ri-deduction">-{refDeduction.toFixed(2)}</td>
              </tr>
            )}
            {isRefund && Math.abs(refunded - returnTotal) > 0.009 && (
              <tr>
                <td colSpan={5} style={{ textAlign: 'right', fontWeight: 'bold' }}>Amount Refunded:</td>
                <td style={{ textAlign: 'right', fontWeight: 'bold', color: '#d9403a' }} data-testid="ri-refunded">{refunded.toFixed(2)}</td>
              </tr>
            )}
          </tfoot>
        </table>

        {/* Exchange Items (only for exchange type) */}
        {returnData.return_type === 'exchange' && exchangedItems.length > 0 && (
          <>
            <div style={{ fontWeight: 'bold', borderBottom: '1px solid #aaa', margin: '14px 0 4px', paddingBottom: 4 }}>
              Exchange Items (Issued to Customer)
            </div>
            <table>
              <thead>
                <tr style={{ background: '#e8f0fe' }}>
                  <th>#</th>
                  <th style={{ textAlign: 'left' }}>Product</th>
                  <th style={{ textAlign: 'left' }}>Code</th>
                  <th style={{ textAlign: 'right' }}>Unit Price</th>
                  <th style={{ textAlign: 'right' }}>Qty</th>
                  <th style={{ textAlign: 'right' }}>Total</th>
                </tr>
              </thead>
              <tbody>
                {exchangedItems.map((item, idx) => (
                  <tr key={idx}>
                    <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                    <td>
                      {item.product_name}
                      {item.attributes && item.attributes.length > 0 && (
                        <div style={{ fontSize: 10, color: '#6b7280' }}>
                          {item.attributes.map((a, ai) => (
                            <span key={ai} style={{ marginRight: 6 }}>{a.attribute_name}: {a.attribute_value}</span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td>{item.product_code}</td>
                    <td style={{ textAlign: 'right' }}>{item.unit_price.toFixed(2)}</td>
                    <td style={{ textAlign: 'right' }}>{item.qty}</td>
                    <td style={{ textAlign: 'right' }}>{item.sub_total.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5} style={{ textAlign: 'right', fontWeight: 'bold' }}>
                    Total Exchange Value:
                  </td>
                  <td style={{ textAlign: 'right', fontWeight: 'bold' }}>
                    {exchangeTotal.toFixed(2)}
                  </td>
                </tr>
                {exDiscount > 0 && (
                  <>
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'right', fontWeight: 'bold' }}>Discount:</td>
                      <td style={{ textAlign: 'right', fontWeight: 'bold' }} data-testid="ri-discount">-{exDiscount.toFixed(2)}</td>
                    </tr>
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'right', fontWeight: 'bold' }}>Net Exchange Value:</td>
                      <td style={{ textAlign: 'right', fontWeight: 'bold' }} data-testid="ri-net">{netExchange.toFixed(2)}</td>
                    </tr>
                  </>
                )}
              </tfoot>
            </table>
          </>
        )}

        {/* Summary */}
        <div style={{ marginTop: 16, background: '#f9f9f9', border: '1px solid #ddd', borderRadius: 4, padding: '10px 16px' }}>
          {returnData.return_type === 'payment' ? (
            <>
              <div style={{ fontWeight: 'bold', color: '#d9534f', marginBottom: 4 }}>
                ✓ REFUND SUMMARY
              </div>
              <div>Returned Items Value: <strong>{returnTotal.toFixed(2)}</strong></div>
              {refSaleDisc > 0.009 && <div>Sale Discount: <strong>-{refSaleDisc.toFixed(2)}</strong></div>}
              {refDeduction > 0 && <div>Deduction: <strong>-{refDeduction.toFixed(2)}</strong></div>}
              <div>Amount Refunded to Customer: <strong>{refunded.toFixed(2)}</strong></div>
              <div style={{ color: '#777', fontSize: 12, marginTop: 4 }}>
                * Stock has been restored. Original payment entry has been voided.
              </div>
            </>
          ) : (
            <>
              <div style={{ fontWeight: 'bold', color: '#337ab7', marginBottom: 4 }}>
                ✓ EXCHANGE SUMMARY
              </div>
              <div>Returned Value: <strong>{returnTotal.toFixed(2)}</strong></div>
              <div>Exchange Value: <strong>{exchangeTotal.toFixed(2)}</strong></div>
              {exDiscount > 0 && <div>Discount: <strong>-{exDiscount.toFixed(2)}</strong></div>}
              {exDiscount > 0 && <div>Net Exchange Value: <strong>{netExchange.toFixed(2)}</strong></div>}
              {(() => {
                const stored = Number(returnData.exchange_balance || 0)
                const bal = Math.abs(stored) >= 0.01 ? stored : netExchange - returnTotal
                if (Math.abs(bal) < 0.01) return <div data-testid="ri-balance">Balance: <strong>Even</strong></div>
                const how = returnData.refund_method ? ` (${(REFUND_METHOD_LABEL as any)[returnData.refund_method] || returnData.refund_method})` : ''
                return bal > 0
                  ? <div data-testid="ri-balance">Customer Paid{how}: <strong>{bal.toFixed(2)}</strong></div>
                  : <div data-testid="ri-balance">Given Back to Customer{how}: <strong>{(-bal).toFixed(2)}</strong></div>
              })()}
              <div style={{ color: '#777', fontSize: 12, marginTop: 4 }}>
                * Returned items restocked. Exchange items deducted from inventory.
              </div>
            </>
          )}
        </div>

        <div style={{ textAlign: 'center', marginTop: 20, fontSize: 12, color: '#999', borderTop: '1px solid #ddd', paddingTop: 10 }}>
          Thank you — {returnData.companyName || 'Our Store'}
        </div>
      </div>

      <div style={{ maxWidth: 700, margin: '12px auto 0' }}>
        <label style={{ fontWeight: 700, fontSize: 13 }}>Photos</label>
        <div style={{ marginTop: 6 }}>
          <PhotoGallery photos={photos} />
        </div>
      </div>
    </div>
  )
}
