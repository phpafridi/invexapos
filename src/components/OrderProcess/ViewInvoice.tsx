'use client'

import React, { useEffect, useState } from 'react'
import { printElementAs } from '@/lib/print/thermal'
import FetchOrderById, { OrderWithDetails } from './actions/FetchOrderById'
import { getCompanyLogo, getCompanyName } from './actions/FetchCompanyDetails'
import { FetchReturnByOrder } from './actions/ProcessReturn'
import InvoicePDF from './InvoicePDF'
import ReturnModal from './ReturnModal'
import { heldItems } from '@/lib/heldItems'
import ReturnInvoice from './ReturnInvoice'
import FetchProducts from '../Product/actions/FetchProduct'
import { useSession } from 'next-auth/react'
import { hasPermission } from '@/lib/clientPermissions'
import PrintReceipt from '../Print/PrintReceipt'
import FetchFiscalInfo, { FiscalInfo } from './actions/FetchFiscalInfo'
import { saleStatus, netTotal, REFUND_METHOD_LABEL } from '@/lib/refunds'

type OrderDetail = {
  product_id: number
  product_name: string
  product_code: string
  product_quantity: number
  selling_price: number
  sub_total: number
  measurement_units: string
  packet_size: number
  attributes: { attribute_name: string; attribute_value: string }[]
  serial_no?: string | null
  warranty_until?: string | null
  warranty_label?: string | null
  warranty_terms?: string
}

const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1)

type OrderData = {
  order_no: string
  customer_name: string
  customer_email: string
  customer_phone: string
  customer_address: string
  sales_person: string
  tax: number
  sub_total: number
  discount: number
  discount_amount: number
  loyalty_points_redeemed: number
  loyalty_discount_amount: number
  payment_method: string
  pay_account_label: string
  pay_note: string
  datetime: string
  order_status: number
  details: OrderDetail[]
  grand_total: number
  refunded_total: number
  sub_total_raw?: number
}

type AllProduct = {
  product_id: number
  product_name: string
  product_code: string
  selling_price: number
  inventory: number
}

type ReturnRecord = {
  return_id: number
  return_no: number
  return_type: string
  refund_method?: string | null
  refund_amount?: number
  exchange_discount?: number
  refund_deduction?: number
  exchange_balance?: number
  return_date: string
  note: string | null
  processed_by: string
  items: {
    return_item_id: number
    product_id?: number
    product_name: string
    product_code: string
    qty: number
    unit_price: number
    sub_total: number
    item_type: string
    attributes?: { attribute_name: string; attribute_value: string }[]
  }[]
}

type Props = {
  id: string
  isOrder: boolean
}

export default function ViewInvoice({ id, isOrder }: Props) {
  const { data: session } = useSession()
  const canView = hasPermission(session, isOrder ? 'action:view-order' : 'action:view-invoice', 'view')
  const [order, setOrder] = useState<OrderData | null>(null)
  const [fiscal, setFiscal] = useState<FiscalInfo | null>(null)
  const [rawDetails, setRawDetails] = useState<OrderDetail[]>([])
  const [companyName, setCompanyName] = useState<string>('')
  const [companyLogo, setCompanyLogo] = useState<string>('')
  const [showReturnModal, setShowReturnModal] = useState(false)
  const [returns, setReturns] = useState<ReturnRecord[]>([])
  const [showReturnInvoice, setShowReturnInvoice] = useState<ReturnRecord | null>(null)
  const [allProducts, setAllProducts] = useState<AllProduct[]>([])
  const orderId = Number(id)

  const getDisplayQuantity = (detail: OrderDetail) => {
    const packetSize = detail.packet_size
    const isMultiplePackets = packetSize > 0 && detail.product_quantity % packetSize === 0
    const displayQty = isMultiplePackets ? detail.product_quantity / packetSize : detail.product_quantity
    const displayUnit = isMultiplePackets ? 'packet' : detail.measurement_units
    return { displayQty, displayUnit }
  }

  // printer for "Sale invoice" in Settings → Printer (thermal by default)
  const printInvoice = (id: string) => { void printElementAs('invoice', id, `Invoice ${orderId}`) }

  const loadReturns = async () => {
    const data = await FetchReturnByOrder(orderId)
    setReturns(
      (data as any[]).map((r) => ({
        return_id: r.return_id,
        return_no: r.return_no,
        return_type: r.return_type,
        return_date: typeof r.return_date === 'string' ? r.return_date : r.return_date.toISOString(),
        note: r.note,
        processed_by: r.processed_by,
        refund_method: r.refund_method,
        refund_amount: Number(r.refund_amount || 0),
        exchange_discount: Number(r.exchange_discount || 0),
        refund_deduction: Number(r.refund_deduction || 0),
        exchange_balance: Number(r.exchange_balance || 0),
        items: r.items.map((item: any) => ({
          return_item_id: item.return_item_id,
          product_id: item.product_id,
          product_name: item.product_name,
          product_code: item.product_code,
          qty: Number(item.qty),
          unit_price: Number(item.unit_price),
          sub_total: Number(item.sub_total),
          item_type: item.item_type,
        })),
      }))
    )
  }

  useEffect(() => {
    const fetchOrder = async () => {
      const o = await FetchOrderById(orderId)
      if (!o) return
      const details: OrderDetail[] = (o.details as any[]).map((d) => ({
        product_id: (d as any).product_id || 0,
        product_name: d.product_name,
        product_code: (d as any).product_code || '',
        product_quantity: d.product_quantity,
        selling_price: d.selling_price,
        sub_total: d.sub_total,
        measurement_units: d.product?.measurement_units || '',
        packet_size: d.product?.packet_size || 0,
        attributes: d.product?.attributes || [],
        serial_no: d.serial_no ?? null,
        warranty_until: d.warranty_until ?? null,
        warranty_label: (d as any).warranty_label ?? null,
        warranty_terms: (d as any).warranty_terms || '',
      }))
      const mapped: OrderData = {
        order_no: o.order_number || `${o.order_no}`,
        customer_name: o.customer_name,
        customer_email: o.customer_email,
        customer_phone: o.customer_phone,
        customer_address: o.customer_address,
        sales_person: o.sales_person,
        order_status: o.order_status,
        tax: o.total_tax,
        sub_total: o.sub_total,
        discount: o.discount,
        discount_amount: o.discount_amount,
        loyalty_points_redeemed: o.loyalty_points_redeemed,
        loyalty_discount_amount: o.loyalty_discount_amount,
        payment_method: o.payment_method,
        pay_account_label: o.pay_account_label,
        pay_note: o.pay_note,
        datetime: new Date(o.order_date).toLocaleString(),
        details,
        grand_total: o.grand_total,
        refunded_total: o.refunded_total ?? 0,
      }
      setOrder(mapped)
      setRawDetails(details)
      FetchFiscalInfo(orderId).then(setFiscal)
    }
    const fetchCompany = async () => {
      const name = await getCompanyName()
      const logo = await getCompanyLogo()
      if (name) setCompanyName(name)
      if (logo) setCompanyLogo(logo)
    }
    const fetchProducts = async () => {
      const res = await FetchProducts()
      setAllProducts(
        (res || []).map((p: any) => ({
          product_id: p.product_id,
          product_name: p.product_name,
          product_code: p.product_code,
          selling_price: Number(p.prices?.[0]?.selling_price) || 0,
          inventory: Number(p.inventories?.[0]?.product_quantity) || 0,
        }))
      )
    }
    fetchOrder()
    fetchCompany()
    loadReturns()
    fetchProducts()
  }, [id])

  if (!order) return <div>Loading...</div>

  if (session && !canView) {
    return (
      <div className="text-center" style={{ padding: 40 }}>
        <div className="alert alert-danger" style={{ display: 'inline-block' }}>
          <i className="fa fa-lock" style={{ marginRight: 8 }} />
          You don&apos;t have permission to view {isOrder ? 'order' : 'invoice'} details. Ask your admin to grant &quot;{isOrder ? 'View Order Detail' : 'View Invoice Detail'}&quot; access.
        </div>
      </div>
    )
  }

  const st = saleStatus(order)
  // refunded_total is the money that has gone back on this sale overall; it also carries exchange differences
  // (+ when the customer got money back, − when they paid extra). Show refunds and exchange money separately.
  const refunded = Number(order.refunded_total || 0)
  const exchangeMoney = Math.round(returns.filter(r => r.return_type === 'exchange').reduce((t, r) => t + Number(r.exchange_balance || 0), 0) * 100) / 100
  const refundedPay = Math.round((refunded + exchangeMoney) * 100) / 100
  const moneyMoved = refundedPay > 0.009 || Math.abs(exchangeMoney) >= 0.01

  // Refund breakdown per return: list value of the items − their share of the sale discount − deduction = refunded.
  const refundParts = (r: ReturnRecord) => {
    const value = r.items.filter(i => i.item_type === 'returned').reduce((t, i) => t + i.sub_total, 0)
    const amount = Number(r.refund_amount || 0), deduction = Number(r.refund_deduction || 0)
    return { value, amount, deduction, saleDisc: Math.max(0, Math.round((value - amount - deduction) * 100) / 100) }
  }
  const refundTotals = returns.filter(r => r.return_type === 'payment').map(refundParts).reduce((a, p) => ({ value: a.value + p.value, saleDisc: a.saleDisc + p.saleDisc, deduction: a.deduction + p.deduction }), { value: 0, saleDisc: 0, deduction: 0 })
  const net = netTotal(order)
  const canReturn = (order.order_status === 2 || order.order_status === 4) && st.key !== 'refunded'

  return (
    <div className="right-side" suppressHydrationWarning style={{ minHeight: '945px' }}>
      <section className="content-header text-center">
        <ol className="breadcrumb">
          <li><a href="/dashboard/order-process/manage-order">{isOrder ? 'Manage Order' : 'Manage Invoice'}</a></li>
          <li><a href="#">{order.order_no}</a></li>
        </ol>
      </section>

      <br />
      <div className="container-fluid">
        <section className="content">
          <div className="row">
            <div className="col-md-12">
              <div className="box box-primary">
                <div className="box-header box-header-background with-border" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <h3 className="box-title">{order.order_no}</h3>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span className={`label ${st.cls}`} style={{ fontSize: 12 }} data-testid="sale-status">{st.label}</span>
                    <button
                      onClick={() => document.getElementById('hiddenPrintBtn')?.click()}
                      className="btn btn-primary btn-sm"
                      title="Print on the receipt (thermal) printer, same as a new sale"
                    >
                      <i className="fa fa-print"></i> Print Receipt
                    </button>
                    <button onClick={() => printInvoice('printableArea')} className="btn btn-default btn-sm" data-testid="print-invoice" title="Print the full invoice on the printer chosen for “Sale invoice” in Settings → Printer (thermal, or A4 if you chose it)"><i className="fa fa-file-text-o"></i> Invoice</button>
                    <span className="btn btn-default btn-sm" style={{ padding: '5px 10px' }}><InvoicePDF order={order} /></span>
                    {canReturn && (
                      <button className="btn btn-danger btn-sm" onClick={() => setShowReturnModal(true)}>
                        <i className="fa fa-undo" /> Return / Exchange
                      </button>
                    )}
                  </div>
                </div>

                <div className="box-background" style={{ padding: 24 }}>
                  <div id="printableArea">
                    {companyLogo && (
                      <div className="text-center" style={{ marginBottom: 12 }}>
                        <img src={`/api/uploads/${encodeURIComponent(companyLogo ?? 'default.jpg')}`} alt="Company Logo" style={{ maxHeight: 60 }} />
                      </div>
                    )}

                    <div className="row">
                      <div className="col-sm-4">
                        <p style={{ marginBottom: 2 }}><strong>Date:</strong> {order.datetime}</p>
                        <p style={{ marginBottom: 2 }}><strong>Sales Person:</strong> {order.sales_person}</p>
                        <p style={{ marginBottom: 2 }} className="text-capitalize"><strong>Payment Method:</strong> {order.payment_method}</p>
                        {(order.pay_account_label || order.pay_note) && (
                          // on screen only: .no-print is removed from every print
                          <div className="no-print" data-testid="inv-pay-info" style={{ marginTop: 4, padding: '6px 8px', background: '#F3F4F6', borderRadius: 6, fontSize: 12 }}>
                            {order.pay_account_label && <div><strong>Paid into:</strong> {order.pay_account_label}</div>}
                            {order.pay_note && <div><strong>Payment note:</strong> {order.pay_note}</div>}
                            <div style={{ color: '#9CA3AF', fontSize: 11 }}><i className="fa fa-eye-slash" /> Not printed</div>
                          </div>
                        )}
                      </div>
                      {!isOrder && (
                        <div className="col-sm-4 col-sm-offset-4">
                          <p style={{ marginBottom: 2 }}><strong>Customer:</strong> {order.customer_name}</p>
                          {order.customer_phone && <p style={{ marginBottom: 2 }}>{order.customer_phone}</p>}
                          {order.customer_email && <p style={{ marginBottom: 2 }}>{order.customer_email}</p>}
                          {order.customer_address && <p style={{ marginBottom: 2 }}>{order.customer_address}</p>}
                        </div>
                      )}
                    </div>

                    <hr />

                    <div className="table-responsive">
                    <table className="table table-striped table-bordered" style={{ marginBottom: 0 }}>
                      <thead>
                        <tr>
                          <th className="active">#</th>
                          <th className="active">DESCRIPTION</th>
                          <th className="active text-right">UNIT PRICE</th>
                          <th className="active text-right">TAX</th>
                          <th className="active text-right">QUANTITY</th>
                          <th className="active">UNIT</th>
                          <th className="active text-right">TOTAL</th>
                        </tr>
                      </thead>
                      <tbody>
                        {order.details.map((d, idx) => {
                          const { displayQty, displayUnit } = getDisplayQuantity(d)
                          return (
                            <tr key={idx}>
                              <td>{idx + 1}</td>
                              <td>
                                {d.product_name}
                                {d.serial_no && <div style={{ fontSize: 11, color: '#374151', marginTop: 2 }} data-testid="inv-serial">IMEI / SN: <b>{d.serial_no}</b></div>}
                                {d.warranty_until && <div style={{ fontSize: 11, color: '#374151' }} data-testid="inv-warranty">{cap(d.warranty_label || 'Warranty')} — till <b>{new Date(d.warranty_until).toLocaleDateString('en-GB')}</b>{d.warranty_terms ? <span style={{ color: '#6b7280' }}> · {d.warranty_terms}</span> : null}</div>}
                                {d.attributes && d.attributes.length > 0 && (
                                  <div style={{ fontSize: 11, color: '#6b7280', marginTop: 2 }}>
                                    {d.attributes.map((a, ai) => (
                                      <span key={ai} style={{ marginRight: 8 }}>{a.attribute_name}: {a.attribute_value}</span>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td className="text-right">{d.selling_price.toFixed(2)}</td>
                              <td className="text-right">{order.tax}</td>
                              <td className="text-right">{displayQty}</td>
                              <td>{displayUnit}</td>
                              <td className="text-right">{d.sub_total.toFixed(2)}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                    </div>

                    <div className="row" style={{ marginTop: 16 }}>
                      <div className="col-sm-4 col-sm-offset-8">
                        <table className="table" style={{ marginBottom: 0 }}>
                          <tbody>
                            <tr><td>Subtotal</td><td className="text-right">{order.sub_total.toFixed(2)}</td></tr>
                            {order.discount_amount > 0 && (
                              <tr><td>Discount{order.discount > 0 ? ` (${order.discount}%)` : ''}</td><td className="text-right" style={{ color: '#d9403a' }}>-{order.discount_amount.toFixed(2)}</td></tr>
                            )}
                            {order.loyalty_points_redeemed > 0 && (
                              <tr>
                                <td style={{ color: '#b8860b' }}><i className="fa fa-star" style={{ marginRight: 4 }}></i>Points Redeemed ({order.loyalty_points_redeemed} pts)</td>
                                <td className="text-right" style={{ color: '#b8860b' }}>-{order.loyalty_discount_amount.toFixed(2)}</td>
                              </tr>
                            )}
                            {order.tax > 0 && (
                              <tr><td>Tax</td><td className="text-right">{order.tax}</td></tr>
                            )}
                            <tr style={{ borderTop: '2px solid #eee' }}><td><strong>Grand Total</strong></td><td className="text-right"><strong style={{ fontSize: moneyMoved ? 14 : 16 }}>{order.grand_total.toFixed(2)}</strong></td></tr>
                            {moneyMoved && (
                              <>
                                {refundedPay > 0.009 && <tr><td style={{ color: '#d9403a' }}>Refunded</td><td className="text-right" style={{ color: '#d9403a' }} data-testid="refunded-line">-{refundedPay.toFixed(2)}</td></tr>}
                                {exchangeMoney >= 0.01 && <tr><td style={{ color: '#1d4ed8' }}>Paid on exchange</td><td className="text-right" style={{ color: '#1d4ed8' }} data-testid="exchange-money-line">+{exchangeMoney.toFixed(2)}</td></tr>}
                                {exchangeMoney <= -0.01 && <tr><td style={{ color: '#d9403a' }}>Given back on exchange</td><td className="text-right" style={{ color: '#d9403a' }} data-testid="exchange-money-line">-{(-exchangeMoney).toFixed(2)}</td></tr>}
                                {(refundTotals.saleDisc > 0.009 || refundTotals.deduction > 0) && (
                                  <tr><td colSpan={2} className="text-right text-muted" style={{ fontSize: 12, borderTop: 0, paddingTop: 0 }} data-testid="refund-breakdown">
                                    items {refundTotals.value.toFixed(2)}{refundTotals.saleDisc > 0.009 && <> · sale discount −{refundTotals.saleDisc.toFixed(2)}</>}{refundTotals.deduction > 0 && <> · deduction −{refundTotals.deduction.toFixed(2)}</>}
                                  </td></tr>
                                )}
                                <tr style={{ borderTop: '2px solid #eee' }}><td><strong>Net Total</strong></td><td className="text-right"><strong style={{ fontSize: 16 }} data-testid="net-total">{net.toFixed(2)}</strong></td></tr>
                              </>
                            )}
                          </tbody>
                        </table>
                        {fiscal && (
                          <div style={{ marginTop: 12, textAlign: 'center' }}>
                            {fiscal.status === 'submitted' && fiscal.invoiceNumber ? (
                              <>
                                <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12 }}>
                                  {fiscal.protocol === 'di'
                                    ? <img src="/fbr/di-logo.png" alt="FBR Digital Invoicing System" style={{ width: '1in', height: '1in' }} />
                                    : <div style={{ fontWeight: 700 }}>FBR POS Invoice</div>}
                                  {/* DI spec section 6: QR version 2, printed 1.0 × 1.0 inch */}
                                  {fiscal.qrDataUrl && <img src={fiscal.qrDataUrl} alt="FBR invoice QR code" style={{ width: '1in', height: '1in' }} />}
                                </div>
                                <div style={{ fontSize: 12 }}>FBR Invoice No: <strong>{fiscal.invoiceNumber}</strong></div>
                              </>
                            ) : (
                              <div className="text-muted" style={{ fontSize: 12 }}>{fiscal.status === 'failed' ? 'FBR did not accept this invoice yet — see FBR settings.' : 'FBR invoice number pending…'}</div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {returns.length > 0 && (
                      <div style={{ marginTop: 20, borderTop: '2px dashed #ccc', paddingTop: 12 }}>
                        <strong style={{ color: '#d9534f' }}>
                          <i className="fa fa-undo" /> RETURN / EXCHANGE HISTORY
                        </strong>
                        {returns.map((r) => (
                          <div key={r.return_id} style={{ marginTop: 6, background: '#fff8f8', border: '1px solid #f5c6cb', borderRadius: 4, padding: '4px 10px', fontSize: 13 }}>
                            <strong>RET-{r.return_no}</strong> — {r.return_type === 'payment' ? <>Refund <strong>{Number(r.refund_amount || 0).toFixed(2)}</strong>{r.refund_method ? ` (${REFUND_METHOD_LABEL[r.refund_method] || r.refund_method})` : ''}{(() => { const p = refundParts(r); return (p.saleDisc > 0.009 || p.deduction > 0) ? <span className="text-muted" data-testid="hist-refund-parts"> [items {p.value.toFixed(2)}{p.saleDisc > 0.009 ? ` · sale discount −${p.saleDisc.toFixed(2)}` : ''}{p.deduction > 0 ? ` · deduction −${p.deduction.toFixed(2)}` : ''}]</span> : null })()}</> : <>Exchange{Number(r.exchange_discount || 0) > 0 && <> (discount <strong>{Number(r.exchange_discount).toFixed(2)}</strong>)</>}{Number(r.exchange_balance || 0) > 0 && <> · customer paid <strong>{Number(r.exchange_balance).toFixed(2)}</strong>{r.refund_method ? ` (${REFUND_METHOD_LABEL[r.refund_method] || r.refund_method})` : ''}</>}{Number(r.exchange_balance || 0) < 0 && <> · given back <strong>{(-Number(r.exchange_balance)).toFixed(2)}</strong>{r.refund_method ? ` (${REFUND_METHOD_LABEL[r.refund_method] || r.refund_method})` : ''}</>}</>} — {new Date(r.return_date).toLocaleDateString()} — by {r.processed_by}
                            {r.note && <span className="text-muted"> | Note: {r.note}</span>}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="text-center text-muted" style={{ marginTop: 20, fontSize: 12 }}>{companyName || 'Company Name'}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {returns.length > 0 && (
        <div className="container-fluid">
        <div className="box box-primary" style={{ marginTop: 0 }}>
          <div className="box-header box-header-background with-border">
            <h3 className="box-title"><i className="fa fa-undo" /> Return / Exchange Records</h3>
          </div>
          <div className="box-background" style={{ padding: 0 }}>
            <div className="box-body">
              <div className="table-responsive">
              <table className="table table-bordered table-hover">
                <thead>
                  <tr>
                    <th>Return No</th><th>Type</th><th className="text-right">Refunded</th><th>Date</th><th>Processed By</th><th>Items</th><th>Note</th><th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {returns.map((r) => (
                    <tr key={r.return_id}>
                      <td>RET-{r.return_no}</td>
                      <td>{r.return_type === 'payment' ? <span className="label label-danger">Refund</span> : <span className="label label-info">Exchange</span>}</td>
                      <td className="text-right">{r.return_type === 'payment' ? Number(r.refund_amount || 0).toFixed(2) : Number(r.exchange_discount || 0) > 0 ? <span className="text-muted">discount {Number(r.exchange_discount).toFixed(2)}</span> : '—'}</td>
                      <td>{new Date(r.return_date).toLocaleDateString()}</td>
                      <td>{r.processed_by}</td>
                      <td>{r.items.filter((i) => i.item_type === 'returned').length} item(s)</td>
                      <td>{r.note || '—'}</td>
                      <td><button className="btn btn-xs btn-default" onClick={() => setShowReturnInvoice(r)}><i className="fa fa-eye" /> View</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          </div>
        </div>
        </div>
        )}

      {showReturnModal && (
        <ReturnModal
          orderId={orderId}
          orderNo={order.order_no}
          // what the customer has now: original items − returned + items given in earlier exchanges
          orderDetails={heldItems(rawDetails, returns)}
          orderTotals={{ sub_total: order.sub_total, grand_total: order.grand_total, refunded_total: refunded }}
          allProducts={allProducts}
          processedBy={session?.user?.name || session?.user?.email || 'Staff'}
          onClose={() => setShowReturnModal(false)}
          onSuccess={async () => {
            setShowReturnModal(false)
            await loadReturns()
            const o = await FetchOrderById(orderId)
            if (o) setOrder((prev) => prev ? { ...prev, order_status: o.order_status, refunded_total: o.refunded_total ?? 0 } : prev)
          }}
        />
      )}

      {showReturnInvoice && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 9999, overflowY: 'auto', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: 40 }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowReturnInvoice(null) }}>
          <div style={{ background: '#fff', borderRadius: 8, padding: 24, maxWidth: 750, width: '95%' }}>
            <ReturnInvoice
              returnData={{
                return_id: showReturnInvoice.return_id,
                return_no: showReturnInvoice.return_no,
                return_type: showReturnInvoice.return_type as 'payment' | 'exchange',
                refund_method: showReturnInvoice.refund_method,
                refund_amount: showReturnInvoice.refund_amount,
                exchange_discount: showReturnInvoice.exchange_discount,
                refund_deduction: showReturnInvoice.refund_deduction,
                exchange_balance: showReturnInvoice.exchange_balance,
                return_date: showReturnInvoice.return_date,
                order_no: order.order_no,
                customer_name: order.customer_name,
                customer_phone: order.customer_phone,
                processed_by: showReturnInvoice.processed_by,
                note: showReturnInvoice.note || undefined,
                items: showReturnInvoice.items.map(i => ({ ...i, item_type: i.item_type as 'exchange' | 'returned' })),

                companyName,
              }}
              onClose={() => setShowReturnInvoice(null)}
            />
          </div>
        </div>
      )}

      {/* Hidden thermal reprint trigger — reconstructs receipt data from the saved order, not live cart state */}
      <PrintReceipt
        customer={{ customer_name: order.customer_name }}
        cart={order.details.map(d => ({
          product_name: d.product_name,
          qty: d.product_quantity,
          price: d.selling_price,
          taxAmount: 0,
          packet_size: d.packet_size,
          measurement_units: d.measurement_units,
          attributes: d.attributes,
          serial: d.serial_no || undefined,
          warranty_until: d.warranty_until ? new Date(d.warranty_until).toLocaleDateString('en-GB') : undefined,
          warranty_label: d.warranty_label || undefined,
        }))}
        subtotal={order.sub_total}
        discount={order.discount_amount}
        grandTotal={order.grand_total}
        paidAmount={order.payment_method === 'pending' ? 0 : order.grand_total}
        changeAmount={0}
        orderNo={order.order_no}
        orderDate={order.datetime}
        salesPerson={order.sales_person}
        fiscalNumber={fiscal?.status === 'submitted' ? fiscal.invoiceNumber : null}
        fiscalLogo={fiscal?.protocol === 'di'}
        fiscalAuthority={fiscal?.protocol === 'pra' ? 'PRA' : 'FBR'}
        fiscalPending={Boolean(fiscal && fiscal.status !== 'submitted')}
        reprint
        refund={refundedPay > 0.009 ? {
          total: refundedPay,
          status: st.key === 'refunded' ? 'Refunded' : 'Partially Refunded',
          itemsValue: refundTotals.value,
          saleDiscount: refundTotals.saleDisc,
          deduction: refundTotals.deduction,
          // each refunded line valued at what the customer paid (the refund's own amount split across its items)
          items: returns.filter(r => r.return_type === 'payment').flatMap(r => {
            const lines = r.items.filter(i => i.item_type === 'returned')
            const list = lines.reduce((t, i) => t + i.sub_total, 0)
            return lines.map(i => ({ product_name: i.product_name, qty: i.qty, amount: list > 0 ? Number(r.refund_amount || 0) * i.sub_total / list : 0 }))
          }),
        } : null}
      />
    </div>
  )
}
