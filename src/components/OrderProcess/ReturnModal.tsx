'use client'

import React, { useEffect, useState } from 'react'
import { ProcessReturn, ReturnItem, ExchangeItem } from './actions/ProcessReturn'
import PhotoPicker from '../shared/PhotoPicker'
import { UploadEntityPhotos } from '@/lib/entityPhotos'
import { toast } from 'sonner'
import { refundValue } from '@/lib/refunds'

type OrderDetail = {
  product_id: number
  product_name: string
  product_code: string
  product_quantity: number
  selling_price: number
  sub_total: number
  /** e.g. "from exchange RET-1234" when it was handed over in an earlier exchange */
  source?: string
}

type AllProduct = {
  product_id: number
  product_name: string
  product_code: string
  selling_price: number
  inventory: number
}

type Props = {
  orderId: number
  orderNo: number | string
  orderDetails: OrderDetail[]
  allProducts: AllProduct[]
  onClose: () => void
  onSuccess: () => void
  processedBy: string
  /** Used to value the refund at what the customer actually paid (discounts spread across items). */
  orderTotals?: { sub_total: number; grand_total: number; refunded_total: number }
}

export default function ReturnModal({
  orderId,
  orderNo,
  orderDetails,
  allProducts,
  onClose,
  onSuccess,
  processedBy,
  orderTotals,
}: Props) {
  const [returnType, setReturnType] = useState<'payment' | 'exchange'>('payment')
  const [refundMethod, setRefundMethod] = useState<'cash' | 'card' | 'bank_transfer' | 'easypaisa' | 'jazzcash' | 'store_credit'>('cash')
  const [returnQtys, setReturnQtys] = useState<Record<number, number>>({})
  const [exchangeItems, setExchangeItems] = useState<
    { product_id: number; product_name: string; product_code: string; qty: number; unit_price: number }[]
  >([])
  const [exchangeSearch, setExchangeSearch] = useState('')
  // Discount on the replacement goods: typed as money or as a % of the exchange total.
  const [discountMode, setDiscountMode] = useState<'amount' | 'percent'>('amount')
  const [discountInput, setDiscountInput] = useState('')
  const [note, setNote] = useState('')
  const [photoFiles, setPhotoFiles] = useState<File[]>([])
  const [loading, setLoading] = useState(false)

  const filteredExchangeProducts = allProducts.filter(
    (p) =>
      !exchangeItems.find((e) => e.product_id === p.product_id) &&
      (p.product_name.toLowerCase().includes(exchangeSearch.toLowerCase()) ||
        p.product_code.toLowerCase().includes(exchangeSearch.toLowerCase()))
  )

  const returnTotal = orderDetails.reduce((sum, d) => {
    const qty = returnQtys[d.product_id] || 0
    return sum + qty * d.selling_price
  }, 0)

  const refundTotal = orderTotals
    ? refundValue(orderTotals, orderDetails.map(d => ({ qty: returnQtys[d.product_id] || 0, unit_price: d.selling_price })))
    : returnTotal

  // Refund breakdown: list value − the sale's discount share = what they paid; less any deduction typed in.
  const saleDiscShare = Math.max(0, Math.round((returnTotal - refundTotal) * 100) / 100)
  const [dedMode, setDedMode] = useState<'amount' | 'percent'>('amount')
  const [dedInput, setDedInput] = useState('')
  const dedRaw = Math.max(0, parseFloat(dedInput) || 0)
  const refundDeduction = Math.round(Math.min(refundTotal, dedMode === 'percent' ? refundTotal * Math.min(dedRaw, 100) / 100 : dedRaw) * 100) / 100
  const refundNet = Math.max(0, Math.round((refundTotal - refundDeduction) * 100) / 100)

  const exchangeTotal = exchangeItems.reduce((s, i) => s + i.qty * i.unit_price, 0)
  const discountRaw = Math.max(0, parseFloat(discountInput) || 0)
  const exchangeDiscount = Math.round(Math.min(exchangeTotal, discountMode === 'percent' ? exchangeTotal * Math.min(discountRaw, 100) / 100 : discountRaw) * 100) / 100
  const netExchange = exchangeTotal - exchangeDiscount
  // The difference is settled in money: + the customer pays extra, − they get money back.
  const exBalance = Math.round((netExchange - returnTotal) * 100) / 100
  const hasBalance = Math.abs(exBalance) >= 0.01
  const [balanceMethod, setBalanceMethod] = useState<'cash' | 'card' | 'bank_transfer' | 'easypaisa' | 'jazzcash' | 'store_credit'>('cash')
  // The discount that makes the exchange exactly even (only when the new goods cost more).
  const evenDiscount = Math.max(0, Math.round((exchangeTotal - returnTotal) * 100) / 100)

  const addExchangeItem = (product: AllProduct) => {
    setExchangeItems((prev) => [
      ...prev,
      {
        product_id: product.product_id,
        product_name: product.product_name,
        product_code: product.product_code,
        qty: 1,
        unit_price: product.selling_price,
      },
    ])
    setExchangeSearch('')
  }

  const updateExchangeQty = (product_id: number, qty: number) => {
    setExchangeItems((prev) =>
      prev.map((i) => (i.product_id === product_id ? { ...i, qty } : i))
    )
  }

  const removeExchangeItem = (product_id: number) => {
    setExchangeItems((prev) => prev.filter((i) => i.product_id !== product_id))
  }

  const handleSubmit = async () => {
    const returnedItems: ReturnItem[] = orderDetails
      .filter((d) => (returnQtys[d.product_id] || 0) > 0)
      .map((d) => ({
        product_id: d.product_id,
        product_name: d.product_name,
        product_code: d.product_code,
        qty: returnQtys[d.product_id],
        unit_price: d.selling_price,
      }))

    if (returnedItems.length === 0) {
      toast.error('Please select at least one item to return')
      return
    }

    if (returnType === 'exchange' && exchangeItems.length === 0) {
      toast.error('Please add exchange items')
      return
    }

    if (returnType === 'payment' && dedMode === 'amount' && dedRaw > refundTotal + 0.001) {
      toast.error(`The deduction can't be more than the refund (${refundTotal.toFixed(2)})`)
      return
    }
    if (returnType === 'exchange') {
      if (discountMode === 'amount' && discountRaw > exchangeTotal + 0.001) {
        toast.error(`The discount can't be more than the exchange value (${exchangeTotal.toFixed(2)})`)
        return
      }
      if (exchangeItems.length === 0) {
        toast.error('Choose the new product(s) the customer takes')
        return
      }
    }

    setLoading(true)
    const res = await ProcessReturn({
      order_id: orderId,
      return_type: returnType,
      refund_method: returnType === 'payment' ? refundMethod : (hasBalance ? balanceMethod : undefined),
      returned_items: returnedItems,
      exchange_items: returnType === 'exchange' ? exchangeItems : undefined,
      exchange_discount: returnType === 'exchange' ? exchangeDiscount : undefined,
      refund_deduction: returnType === 'payment' ? refundDeduction : undefined,
      note,
      processed_by: processedBy,
    })
    setLoading(false)

    if (res.success) {
      if (photoFiles.length > 0 && res.return_id) {
        try {
          const upload = await UploadEntityPhotos('return', res.return_id, photoFiles, processedBy)
          if (!upload.success) toast.error(`Return processed, but the photos were not uploaded: ${upload.error}`)
        } catch (photoErr) {
          console.error('Failed to upload photos:', photoErr)
          toast.error('Return processed, but photos failed to upload')
        }
      }
      toast.success(res.message)
      onSuccess()
    } else {
      toast.error(res.message)
    }
  }

  return (
    <div
      className="modal fade in"
      style={{
        display: 'block',
        background: 'rgba(0,0,0,0.5)',
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        overflowY: 'auto',
      }}
    >
      <div className="modal-dialog modal-lg" style={{ marginTop: '40px' }}>
        <div className="modal-content">
          <div className="modal-header" style={{ background: '#d9534f', color: '#fff' }}>
            <button onClick={onClose} className="close" style={{ color: '#fff', opacity: 1 }}>
              ×
            </button>
            <h4 className="modal-title">
              <i className="fa fa-undo" /> Process Return — {/^\d+$/.test(String(orderNo)) ? `Order #${orderNo}` : orderNo}
            </h4>
          </div>

          <div className="modal-body">
            {/* Return Type */}
            <div className="form-group">
              <label className="control-label">Return Type</label>
              <div>
                <label className="radio-inline">
                  <input
                    type="radio"
                    value="payment"
                    checked={returnType === 'payment'}
                    onChange={() => setReturnType('payment')}
                  />{' '}
                  <strong>Payment Refund</strong> — Refund money, restore stock
                </label>
                &nbsp;&nbsp;&nbsp;
                <label className="radio-inline">
                  <input
                    type="radio"
                    value="exchange"
                    checked={returnType === 'exchange'}
                    onChange={() => setReturnType('exchange')}
                  />{' '}
                  <strong>Exchange</strong> — Swap with another product of same value
                </label>
              </div>
            </div>

            {returnType === 'payment' && (
              <div className="form-group">
                <label className="control-label">Refund Method</label>
                <select
                  className="form-control"
                  value={refundMethod}
                  onChange={(e) => setRefundMethod(e.target.value as typeof refundMethod)}
                  style={{ maxWidth: 280 }}
                >
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="easypaisa">Easypaisa</option>
                  <option value="jazzcash">JazzCash</option>
                  <option value="store_credit">Store Credit</option>
                </select>
              </div>
            )}

            <hr />

            {/* Items to Return */}
            <h5>
              <strong>Select Items to Return</strong>
            </h5>
            <table className="table table-bordered table-sm">
              <thead className="thead-light">
                <tr>
                  <th>Product</th>
                  <th>Sold Qty</th>
                  <th>Unit Price</th>
                  <th>Return Qty</th>
                  <th>Return Value</th>
                </tr>
              </thead>
              <tbody>
                {orderDetails.map((d) => {
                  const rQty = returnQtys[d.product_id] || 0
                  return (
                    <tr key={d.product_id}>
                      <td>{d.product_name}{d.source && <div><span className="label label-info" style={{ fontWeight: 600 }} data-testid="rm-from-exchange">{d.source}</span></div>}</td>
                      <td>{d.product_quantity}</td>
                      <td>{d.selling_price.toFixed(2)}</td>
                      <td>
                        <input
                          type="number"
                          className="form-control"
                          style={{ width: 90 }}
                          min={0}
                          max={d.product_quantity}
                          step="any"
                          value={rQty || ''}
                          placeholder="0"
                          onChange={(e) => {
                            const v = Math.min(
                              parseFloat(e.target.value) || 0,
                              d.product_quantity
                            )
                            setReturnQtys((prev) => ({ ...prev, [d.product_id]: v }))
                          }}
                        />
                      </td>
                      <td className="text-right">
                        {(rQty * d.selling_price).toFixed(2)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4} className="text-right">
                    <strong>Total Return Value:</strong>
                  </td>
                  <td className="text-right">
                    <strong>{returnTotal.toFixed(2)}</strong>
                  </td>
                </tr>
                {returnType === 'payment' && saleDiscShare > 0.009 && (
                  <tr>
                    <td colSpan={4} className="text-right">
                      <strong>Less sale discount</strong>
                      <div className="text-muted" style={{ fontSize: 11 }}>these items&apos; share of the discount the customer got on the sale</div>
                    </td>
                    <td className="text-right" style={{ color: '#c0392b' }} data-testid="refund-sale-disc">− {saleDiscShare.toFixed(2)}</td>
                  </tr>
                )}
                {returnType === 'payment' && returnTotal > 0 && (
                  <tr>
                    <td colSpan={4} className="text-right" style={{ verticalAlign: 'middle' }}>
                      <strong>Deduction / discount on refund:</strong>
                      <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginLeft: 8 }}>
                        <div className="btn-group btn-group-xs">
                          <button type="button" className={`btn btn-xs ${dedMode === 'amount' ? 'btn-primary' : 'btn-default'}`} onClick={() => setDedMode('amount')} data-testid="ref-ded-amount">Amount</button>
                          <button type="button" className={`btn btn-xs ${dedMode === 'percent' ? 'btn-primary' : 'btn-default'}`} onClick={() => setDedMode('percent')} data-testid="ref-ded-percent">%</button>
                        </div>
                        <input type="number" min={0} step="any" inputMode="decimal" className="form-control input-sm" style={{ width: 110, display: 'inline-block' }}
                          placeholder={dedMode === 'percent' ? '0 %' : '0.00'} value={dedInput} onChange={(e) => setDedInput(e.target.value)} data-testid="ref-deduction" />
                      </div>
                    </td>
                    <td className="text-right" style={{ verticalAlign: 'middle', color: '#c0392b' }} data-testid="ref-ded-value">{refundDeduction > 0 ? `− ${refundDeduction.toFixed(2)}` : '0.00'}</td>
                  </tr>
                )}
                {returnType === 'payment' && returnTotal > 0 && (
                  <tr>
                    <td colSpan={4} className="text-right"><strong>Refund to customer</strong></td>
                    <td className="text-right"><strong style={{ color: '#d9403a', fontSize: 15 }} data-testid="refund-to-customer">{refundNet.toFixed(2)}</strong></td>
                  </tr>
                )}
              </tfoot>
            </table>

            {/* Exchange Section */}
            {returnType === 'exchange' && (
              <>
                <hr />
                <h5>
                  <strong>Select Exchange Products</strong>{' '}
                  <small className="text-muted">
                    (returned items worth {returnTotal.toFixed(2)} — any difference is paid or given back)
                  </small>
                </h5>

                <div className="input-group mb-2">
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Search product to exchange with..."
                    value={exchangeSearch}
                    onChange={(e) => setExchangeSearch(e.target.value)}
                  />
                </div>

                {/* Search Results */}
                {exchangeSearch && (
                  <div
                    className="list-group"
                    style={{ maxHeight: 200, overflowY: 'auto', marginBottom: 12 }}
                  >
                    {filteredExchangeProducts.slice(0, 20).map((p) => (
                      <button
                        key={p.product_id}
                        type="button"
                        className="list-group-item list-group-item-action"
                        onClick={() => addExchangeItem(p)}
                      >
                        <strong>{p.product_name}</strong> — {p.product_code} — Price:{' '}
                        {p.selling_price.toFixed(2)} — Stock: {p.inventory}
                      </button>
                    ))}
                    {filteredExchangeProducts.length === 0 && (
                      <div className="list-group-item text-muted">No products found</div>
                    )}
                  </div>
                )}

                {exchangeItems.length > 0 && (
                  <table className="table table-bordered table-sm">
                    <thead className="thead-light">
                      <tr>
                        <th>Product</th>
                        <th>Unit Price</th>
                        <th>Qty</th>
                        <th>Total</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {exchangeItems.map((item) => (
                        <tr key={item.product_id}>
                          <td>{item.product_name}</td>
                          <td>{item.unit_price.toFixed(2)}</td>
                          <td>
                            <input
                              type="number"
                              className="form-control"
                              style={{ width: 80 }}
                              min={0.1}
                              step="any"
                              value={item.qty}
                              onChange={(e) =>
                                updateExchangeQty(
                                  item.product_id,
                                  parseFloat(e.target.value) || 1
                                )
                              }
                            />
                          </td>
                          <td>{(item.qty * item.unit_price).toFixed(2)}</td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-danger btn-xs"
                              onClick={() => removeExchangeItem(item.product_id)}
                            >
                              <i className="fa fa-trash" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={3} className="text-right">
                          <strong>Exchange Total:</strong>
                        </td>
                        <td className="text-right" data-testid="ex-total">
                          <strong>{exchangeTotal.toFixed(2)}</strong>
                        </td>
                        <td />
                      </tr>
                      <tr>
                        <td colSpan={3} className="text-right" style={{ verticalAlign: 'middle' }}>
                          <strong>Discount:</strong>
                          <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginLeft: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                            <div className="btn-group btn-group-xs">
                              <button type="button" className={`btn btn-xs ${discountMode === 'amount' ? 'btn-primary' : 'btn-default'}`} onClick={() => setDiscountMode('amount')} data-testid="ex-disc-amount">Amount</button>
                              <button type="button" className={`btn btn-xs ${discountMode === 'percent' ? 'btn-primary' : 'btn-default'}`} onClick={() => setDiscountMode('percent')} data-testid="ex-disc-percent">%</button>
                            </div>
                            <input
                              type="number" min={0} step="any" inputMode="decimal"
                              className="form-control input-sm" style={{ width: 110, display: 'inline-block' }}
                              placeholder={discountMode === 'percent' ? '0 %' : '0.00'}
                              value={discountInput}
                              onChange={(e) => setDiscountInput(e.target.value)}
                              data-testid="ex-discount"
                            />
                            {evenDiscount > 0 && (
                              <button type="button" className="btn btn-xs btn-default" title="Discount the difference so the customer pays nothing extra"
                                onClick={() => { setDiscountMode('amount'); setDiscountInput(String(evenDiscount)) }} data-testid="ex-disc-even">
                                Make it even ({evenDiscount.toFixed(2)})
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="text-right" style={{ verticalAlign: 'middle', color: '#c0392b' }} data-testid="ex-disc-value">
                          {exchangeDiscount > 0 ? `− ${exchangeDiscount.toFixed(2)}` : '0.00'}
                        </td>
                        <td />
                      </tr>
                      <tr>
                        <td colSpan={3} className="text-right">
                          <strong>Net Exchange Value:</strong>
                        </td>
                        <td className="text-right" data-testid="ex-net">
                          <strong>{netExchange.toFixed(2)}</strong>
                        </td>
                        <td />
                      </tr>
                      <tr>
                        <td colSpan={3} className="text-right">
                          <strong>Less returned items:</strong>
                        </td>
                        <td className="text-right">− {returnTotal.toFixed(2)}</td>
                        <td />
                      </tr>
                      <tr style={{ background: !hasBalance ? '#f0fdf4' : exBalance > 0 ? '#eff6ff' : '#fef2f2' }}>
                        <td colSpan={3} className="text-right" style={{ verticalAlign: 'middle' }}>
                          <strong style={{ fontSize: 15 }} data-testid="ex-balance-label">
                            {!hasBalance ? 'Even — nothing to pay' : exBalance > 0 ? 'Customer pays' : 'Give back to customer'}
                          </strong>
                          {hasBalance && (
                            <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginLeft: 10 }}>
                              <span className="text-muted" style={{ fontSize: 12 }}>by</span>
                              <select className="form-control input-sm" style={{ width: 150, display: 'inline-block' }} value={balanceMethod}
                                onChange={(e) => setBalanceMethod(e.target.value as typeof balanceMethod)} data-testid="ex-balance-method">
                                <option value="cash">Cash</option>
                                <option value="card">Card</option>
                                <option value="bank_transfer">Bank Transfer</option>
                                <option value="easypaisa">Easypaisa</option>
                                <option value="jazzcash">JazzCash</option>
                                {exBalance < 0 && <option value="store_credit">Store Credit</option>}
                              </select>
                            </span>
                          )}
                        </td>
                        <td className="text-right" style={{ verticalAlign: 'middle', fontSize: 16, color: !hasBalance ? '#15803d' : exBalance > 0 ? '#1d4ed8' : '#c0392b' }} data-testid="ex-balance">
                          <strong>{hasBalance ? Math.abs(exBalance).toFixed(2) : '0.00'}</strong>
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                )}
              </>
            )}

            <hr />
            <div className="form-group">
              <label>Note / Reason</label>
              <textarea
                className="form-control"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional note about this return..."
              />
            </div>

            <div className="form-group">
              <PhotoPicker files={photoFiles} onChange={setPhotoFiles} label="Photos (condition of returned item)" />
            </div>

            {returnType === 'payment' && (
              <div className="alert alert-warning">
                <i className="fa fa-exclamation-triangle" />{' '}
                <strong>Payment Refund:</strong> Selected items go back into stock and the customer gets the
                refund shown above. If everything is refunded, the sale is marked Refunded.
              </div>
            )}
            {returnType === 'exchange' && (
              <div className="alert alert-info">
                <i className="fa fa-exchange" />{' '}
                <strong>Exchange:</strong> Returned items go back into stock and the new items come off stock.
                The customer can return or exchange the new items again later from this sale.
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-default" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={loading}
              onClick={handleSubmit}
            >
              {loading ? (
                <>
                  <i className="fa fa-spinner fa-spin" /> Processing...
                </>
              ) : (
                <>
                  <i className="fa fa-undo" />{' '}
                  {returnType === 'payment' ? 'Process Refund' : 'Process Exchange'}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
