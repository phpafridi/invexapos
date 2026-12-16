'use client'

import React, { useEffect, useState } from "react"
import { fetchCurrency } from "../settings/actions/fetchCurrency"
import { Br, Cut, Line, Printer, Text, Row, render, Image, QRCode } from "react-thermal-printer"
import { getCompanyLogo, getCompanyName, getCompanyAddress, getCompanyPhone } from '../OrderProcess/actions/FetchCompanyDetails'
import { printerFor, sendRaw, printPage, slipPage, parseLayout, type PrintSetup, type PrintLayout as SharedLayout, type DocKind } from "@/lib/print/thermal"

type CartItem = {
  product_name: string
  qty: number
  price: number
  taxAmount?: number
  packet_size?: number
  measurement_units?: string
  attributes?: { attribute_name: string; attribute_value: string }[]
  serial?: string          // electronics: IMEI / serial
  warranty_until?: string  // dd/mm/yyyy
  warranty_label?: string  // "1 year warranty", "6 months guarantee"
}

type Customer = {
  customer_name: string
}

type TailorReceiptDetails = {
  phone?: string
  garmentType?: string
  fabricDetails?: string
  promisedDate?: string | Date
  status?: string
  deliveryMethod?: string
  deliveryAddress?: string
  deliveryPhone?: string
  styleOptions?: string[]
  measurements?: { label: string; value: string }[]
  tailoringAmount?: number
  extraStitchingAmount?: number
  otherChargesAmount?: number
}

type PrintReceiptProps = {
  printerName?: string
  /** which printer setting to use (Settings → Printer); tailor orders use "tailor" */
  kind?: DocKind
  customer: Customer
  cart: CartItem[]
  subtotal: number
  discount: number
  grandTotal: number
  paidAmount: number
  changeAmount: number
  orderNo?: number | string
  orderDate?: string | Date
  salesPerson?: string
  loyaltyPointsEarned?: number
  loyaltyPointsRedeemed?: number
  loyaltyPointsBalance?: number
  tailorDetails?: TailorReceiptDetails
  /** FBR fiscal invoice number, once FBR accepted the sale. `fiscalPending` = sale is queued for FBR but has no number yet. */
  fiscalNumber?: string | null
  fiscalPending?: boolean
  /** print the FBR Digital Invoicing System logo (required by the DI spec) */
  fiscalLogo?: boolean
  /** Reprint from the order/invoice page: marks the copy and prints refunds. New sales leave these out. */
  reprint?: boolean
  /** Which tax authority issued fiscalNumber. */
  fiscalAuthority?: 'FBR' | 'PRA'
  refund?: {
    total: number
    status: 'Partially Refunded' | 'Refunded'
    items: { product_name: string; qty: number; amount: number }[]
    /** list value of the returned items, their share of the sale discount, and any deduction kept back */
    itemsValue?: number
    saleDiscount?: number
    deduction?: number
  } | null
}

type PrinterLayout = SharedLayout
const defaultLayout: PrinterLayout = parseLayout('{}')

/** Loads the FBR Digital Invoicing logo for the thermal printer at about 1 inch wide (200 dots at 203 dpi). */
const fbrLogoReader = async (elem: any): Promise<{ data: Uint8Array; width: number; height: number }> => {
  const src: string = elem.props.src
  return new Promise((resolve, reject) => {
    const img = new window.Image()
    img.onload = () => {
      const width = 200
      const height = Math.round((img.height / img.width) * width)
      const canvas = document.createElement('canvas')
      canvas.width = width; canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) return reject(new Error('Canvas context not available'))
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, width, height)
      ctx.drawImage(img, 0, 0, width, height)
      const d = ctx.getImageData(0, 0, width, height)
      resolve({ data: new Uint8Array(d.data.buffer), width, height })
    }
    img.onerror = () => reject(new Error('FBR logo could not be loaded'))
    img.src = src
  })
}

export default function PrintReceipt({
  printerName,
  kind = 'receipt',
  customer,
  cart,
  subtotal,
  discount,
  grandTotal,
  paidAmount,
  changeAmount,
  orderNo,
  orderDate,
  salesPerson,
  loyaltyPointsEarned,
  loyaltyPointsRedeemed,
  loyaltyPointsBalance,
  tailorDetails,
  fiscalNumber,
  fiscalPending,
  fiscalLogo = true,
  reprint = false,
  fiscalAuthority = 'FBR',
  refund = null,
}: PrintReceiptProps) {
  const [currency, setCurrency] = useState<string>("")
  const [companyLogo, setCompanyLogo] = useState<string>("")
  const [companyName, setCompanyName] = useState<string>("")
  const [companyAddress, setCompanyAddress] = useState<string>("")
  const [companyPhone, setCompanyPhone] = useState<string>("")
  const [setup, setSetup] = useState<PrintSetup | null>(null)
  const settingsReadyRef = React.useRef(false)
  const [layout, setLayout] = useState<PrinterLayout>(defaultLayout)
  const [paperWidthMm, setPaperWidthMm] = useState<number>(80)

  const getDisplayQuantity = (item: CartItem) => {
    const packetSize = item.packet_size ?? 0
    const isMultiplePackets = packetSize > 0 && item.qty % packetSize === 0
    const displayQty = isMultiplePackets ? (item.qty / packetSize) : item.qty
    const displayUnit = isMultiplePackets ? 'packet' : (item.measurement_units || 'pcs')
    
    return { displayQty, displayUnit }
  }

  useEffect(() => {
    const loadCurrency = async () => {
      try {
        const cur = await fetchCurrency()
        if (typeof cur === "string") {
          setCurrency(cur)
        } else if (cur && typeof cur === "object" && "currency" in cur) {
          setCurrency(cur.currency)
        } else {
          setCurrency("Rs")
        }
      } catch (err) {
        console.error("Failed to load currency:", err)
        setCurrency("Rs")
      }
    }

    const loadCompanyDetails = async () => {
      try {
        const logo = await getCompanyLogo()
        const name = await getCompanyName()
        const address = await getCompanyAddress()
        const phone = await getCompanyPhone()
        setCompanyName(name || "")
        setCompanyAddress(address || "")
        setCompanyPhone(phone || "")

        // Verify the logo file genuinely loads before trusting it for
        // print — a broken/stale file reference (deleted or moved logo)
        // should just mean no logo on the receipt, not risk the whole
        // print pipeline failing on an image that can't actually load.
        if (logo) {
          const testImg = new window.Image()
          testImg.onload = () => setCompanyLogo(logo)
          testImg.onerror = () => setCompanyLogo("")
          testImg.src = `/api/uploads/${encodeURIComponent(logo)}`
        } else {
          setCompanyLogo("")
        }
      } catch (err) {
        console.error("Failed to load company details:", err)
      }
    }

    loadCurrency()
    loadCompanyDetails()

    // Settings → Printer: the printer chosen for "Sale receipt" (its paper, look, copies, cash drawer)
    const loadPrinterSettings = async () => {
      try {
        const sp = await printerFor(kind)
        const chosen = printerName ? { ...sp, name: printerName, layout: { ...sp.layout, method: 'qz' as const } } : sp
        setSetup(chosen); setPaperWidthMm(chosen.paperMm >= 200 ? 80 : chosen.paperMm); setLayout(chosen.layout)
      } catch (err) {
        console.error("Failed to load printer settings:", err)
      } finally {
        settingsReadyRef.current = true
      }
    }
    loadPrinterSettings()
  }, [printerName, kind])

  const printReceipt = async () => {
    // Wait for the printer settings fetch to actually finish before
    // proceeding — without this, a print triggered very soon after mount
    // (like tailor orders, which auto-print immediately on creation)
    // could fire before resolvedPrinterName had been updated from its
    // hardcoded default, silently trying to print to a printer name
    // that doesn't match what's actually configured. Capped at 3s so a
    // failed settings fetch doesn't block printing forever — falls back
    // to the default name instead.
    const waitStart = Date.now()
    while (!settingsReadyRef.current && Date.now() - waitStart < 3000) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }

    const charsPerLine = paperWidthMm >= 80 ? 42 : 32
    // The fontSize setting existed in printer config but was never actually
    // applied anywhere in the render below — wire it up for real now.
    const largeText = layout.fontSize === 'large'
    const receipt = (
      <Printer type="epson" width={charsPerLine}>
        {reprint && <Text align="center" bold={true}>*** REPRINT ***</Text>}
        {/* Optional header text from printer settings */}
        {layout.headerText && (
          <>
            <Text align="center" bold={true} size={largeText ? { width: 2, height: 2 } : undefined}>{layout.headerText}</Text>
            <Br />
          </>
        )}

        {/* ✅ Company Logo centered */}
        {layout.showLogo && companyLogo && (
          <>
            <Image
              src={`/api/uploads/${encodeURIComponent(companyLogo ?? "default.jpg")}`}
              align="center"
              reader={async (elem) => {
                const src: string = elem.props.src
                return new Promise((resolve, reject) => {
                  try {
                    const img = new window.Image()
                    img.crossOrigin = "anonymous"
                    img.onload = () => {
                      try {
                        const baseWidth = paperWidthMm >= 80 ? 384 : 280 // scale to actual paper width, not always 80mm
                        const sizeMultiplier = layout.logoSize === 'large' ? 0.9 : layout.logoSize === 'small' ? 0.4 : 0.65
                        const targetWidth = Math.round(baseWidth * sizeMultiplier)
                        const scale = Math.min(1, targetWidth / img.width)
                        const drawWidth = Math.round(img.width * scale)
                        const drawHeight = Math.round(img.height * scale)

                        const canvas = document.createElement("canvas")
                        canvas.width = targetWidth
                        canvas.height = drawHeight

                        const ctx = canvas.getContext("2d")
                        if (!ctx) {
                          reject(new Error("Canvas context not available"))
                          return
                        }

                        ctx.fillStyle = "#FFFFFF"
                        ctx.fillRect(0, 0, canvas.width, canvas.height)

                        // center horizontally
                        const x = Math.round((canvas.width - drawWidth) / 2)
                        ctx.drawImage(img, x, 0, drawWidth, drawHeight)

                        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)

                        resolve({
                          width: imageData.width,
                          height: imageData.height,
                          data: new Uint8Array(imageData.data.buffer),
                        })
                      } catch (innerErr) {
                        reject(innerErr)
                      }
                    }
                    img.onerror = (e) => reject(new Error("Failed to load image: " + String(e)))
                    img.src = src
                  } catch (err) {
                    reject(err)
                  }
                })
              }}
            />
            <Br />
          </>
        )}

        {/* ✅ Company Name */}
        {layout.showBusinessName && companyName && (
          <>
            <Text align="center" bold={true}>{companyName}</Text>
            <Br />
          </>
        )}

        {/* Business address/phone — previously a config toggle that had no effect */}
        {layout.showBusinessAddress && (companyAddress || companyPhone) && (
          <>
            {companyAddress && <Text align="center" size={{ width: 1, height: 1 }}>{companyAddress}</Text>}
            {companyPhone && <Text align="center" size={{ width: 1, height: 1 }}>{companyPhone}</Text>}
            <Br />
          </>
        )}

        <Text size={{ width: 2, height: 2 }}>
          {currency}{(refund && refund.total > 0 ? Math.max(0, paidAmount - refund.total) : paidAmount).toFixed(2)}
        </Text>
        {refund && refund.total > 0 ? (
          <Text bold={true}>{refund.status}</Text>
        ) : paidAmount >= grandTotal ? (
          <Text bold={true}>Payment Complete</Text>
        ) : (
          <>
            <Text bold={true}>Partial Payment</Text>
            <Text bold={true}>Balance Due: {currency}{(grandTotal - paidAmount).toFixed(2)}</Text>
          </>
        )}
        <Br />
        <Line />
        {layout.showOrderNumber && orderNo !== undefined && (
          <Row left="Order #" right={String(orderNo)} />
        )}
        {layout.showDateTime && !tailorDetails && (
          <Row left="Date" right={new Date(orderDate || Date.now()).toLocaleString()} />
        )}
        <Row left="Customer" right={customer.customer_name} />

        {tailorDetails && (
          <>
            {tailorDetails.garmentType && (
              <>
                <Line />
                <Text bold={true} size={{ width: 1, height: 1 }}>{tailorDetails.garmentType}</Text>
              </>
            )}
            {orderDate && <Row left="Rec Date" right={new Date(orderDate).toLocaleDateString()} />}
            {tailorDetails.promisedDate && <Row left="Del Date" right={new Date(tailorDetails.promisedDate).toLocaleDateString()} />}
            <Line />
          </>
        )}

        {layout.showCashier && salesPerson && (
          <Row left="Cashier" right={salesPerson} />
        )}
        {tailorDetails && (tailorDetails.tailoringAmount !== undefined) ? (
          <>
            <Row left="Tailoring Amount" right={`${currency}${(tailorDetails.tailoringAmount || 0).toFixed(2)}`} />
            <Row left="Sp. Stitching Amount" right={`${currency}${(tailorDetails.extraStitchingAmount || 0).toFixed(2)}`} />
            <Row left="Other Amount" right={`${currency}${(tailorDetails.otherChargesAmount || 0).toFixed(2)}`} />
          </>
        ) : null}
        <Row left="Order Total" right={`${currency}${grandTotal.toFixed(2)}`} />
        <Row left="Paid" right={`${currency}${paidAmount.toFixed(2)}`} />
        {paidAmount >= grandTotal ? (
          <Row left="Change" right={`${currency}${changeAmount.toFixed(2)}`} />
        ) : (
          <Row left="Balance Due" right={`${currency}${(grandTotal - paidAmount).toFixed(2)}`} />
        )}
        <Line />

        {cart.map((item, idx) => {
          const { displayQty, displayUnit } = getDisplayQuantity(item)
          const attrText = (item.attributes || []).map(a => `${a.attribute_name}: ${a.attribute_value}`).join(', ')
          const skuText = (item as any).sku

          return (
            <React.Fragment key={idx}>
              <Row
                left={`${item.product_name} x${displayQty} ${displayUnit}`}
                right={`${currency}${(item.price * item.qty + (item.taxAmount ?? 0)).toFixed(2)}`}
              />
              {layout.showSku && skuText && <Text size={{ width: 1, height: 1 }}>  SKU: {skuText}</Text>}
              {layout.showAttributes && attrText && <Text size={{ width: 1, height: 1 }}>  {attrText}</Text>}
              {item.serial && <Text size={{ width: 1, height: 1 }}>  IMEI/SN: {item.serial}</Text>}
              {item.warranty_until && <Text size={{ width: 1, height: 1 }}>  {item.warranty_label ? item.warranty_label.charAt(0).toUpperCase() + item.warranty_label.slice(1) : 'Warranty'} till: {item.warranty_until}</Text>}
            </React.Fragment>
          )
        })}

        <Br />
        <Line />
        <Row left="Subtotal" right={`${currency}${subtotal.toFixed(2)}`} />
        <Row left="Discount" right={`- ${currency}${discount.toFixed(2)}`} />
        {layout.showTaxBreakdown && (
          <Row left="Tax" right={`${currency}${cart.reduce((sum, i) => sum + (i.taxAmount ?? 0), 0).toFixed(2)}`} />
        )}
        <Row left="Grand Total" right={`${currency}${grandTotal.toFixed(2)}`} />
        <Line />
        {refund && refund.total > 0 ? (
          <>
            <Text bold={true}>REFUNDED ITEMS</Text>
            {refund.items.map((it, i) => (
              <Row key={i} left={`${it.product_name} x${it.qty}`} right={`- ${currency}${it.amount.toFixed(2)}`} />
            ))}
            <Line />
            {(refund.saleDiscount || 0) > 0.009 || (refund.deduction || 0) > 0 ? (
              <>
                <Row left="Items Value" right={`${currency}${(refund.itemsValue || 0).toFixed(2)}`} />
                {(refund.saleDiscount || 0) > 0.009 ? <Row left="Sale Discount" right={`- ${currency}${(refund.saleDiscount || 0).toFixed(2)}`} /> : null}
                {(refund.deduction || 0) > 0 ? <Row left="Deduction" right={`- ${currency}${(refund.deduction || 0).toFixed(2)}`} /> : null}
              </>
            ) : null}
            <Row left="Total Refunded" right={`- ${currency}${refund.total.toFixed(2)}`} />
            <Row left="Net Total" right={`${currency}${Math.max(0, grandTotal - refund.total).toFixed(2)}`} />
            <Line />
          </>
        ) : null}

        {(loyaltyPointsEarned || loyaltyPointsRedeemed) ? (
          <>
            <Br />
            {loyaltyPointsRedeemed ? <Row left="Points Redeemed" right={`-${loyaltyPointsRedeemed}`} /> : null}
            {loyaltyPointsEarned ? <Row left="Points Earned" right={`+${loyaltyPointsEarned}`} /> : null}
            {loyaltyPointsBalance !== undefined ? <Row left="Points Balance" right={String(loyaltyPointsBalance)} /> : null}
            <Line />
          </>
        ) : null}

        <Br />
        {tailorDetails && (
          <>
            <Text align="center" size={{ width: 1, height: 1 }}>Check your order status online by creating an account on millionairepk.com and visiting the Tailor section under your Profile tab.</Text>
            <Br />
          </>
        )}
        <Text align="center" size={largeText ? { width: 2, height: 2 } : undefined}>{layout.footerText}</Text>
        {layout.showBarcode && orderNo !== undefined && (
          <>
            <Br />
            <Text align="center" bold={true} size={{ width: 2, height: 1 }}>#{orderNo}</Text>
          </>
        )}
        {fiscalNumber ? (
          <>
            <Br />
            <Line />
            {fiscalLogo && fiscalAuthority === 'FBR'
              ? <Image src="/fbr/di-logo.png" align="center" reader={fbrLogoReader} />
              : <Text align="center" bold={true}>{fiscalAuthority === 'PRA' ? 'PRA e-IMS Invoice' : 'FBR POS Invoice'}</Text>}
            <Text align="center">{fiscalAuthority} Invoice No:</Text>
            <Text align="center" bold={true}>{fiscalNumber}</Text>
            <Br />
            {/* ~1 inch on a 203-dpi printer: 25 modules (version 2) x 8 dots */}
            <QRCode content={fiscalNumber} align="center" model="model2" cellSize={8} correction="M" />
            <Br />
          </>
        ) : fiscalPending ? (
          <>
            <Br />
            <Text align="center">FBR invoice number pending</Text>
          </>
        ) : null}
        <Cut />
      </Printer>
    )

    const sp: PrintSetup = setup || await printerFor(kind)
    if (sp.name && sp.layout.method === 'qz' && sp.paperMm < 200) {
      const data: Uint8Array = await render(receipt)
      let bin = ''; for (let k = 0; k < data.length; k += 0x8000) bin += String.fromCharCode(...data.subarray(k, k + 0x8000))
      if (await sendRaw(sp, btoa(bin), { drawer: true })) return
    }
    // print window (no printer set up, "Print window" chosen, A4, or QZ Tray not running) — same content as a slip
    await printPage(sp, await slipPage(sp, `Receipt ${orderNo ?? ''}`, receiptHtml()))
  }

  /** The receipt as a page, for the print window. Follows the same layout switches as the thermal receipt. */
  const receiptHtml = () => {
    const e = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
    const m = (n: number) => `${e(currency)}${(Number(n) || 0).toFixed(2)}`
    const row = (l: string, r: string, cls = '') => `<tr class="${cls}"><td>${l}</td><td>${r}</td></tr>`
    const tax = cart.reduce((a, i) => a + (i.taxAmount ?? 0), 0)
    const net = refund && refund.total > 0 ? Math.max(0, paidAmount - refund.total) : paidAmount
    const out: string[] = []
    if (reprint) out.push('<div style="text-align:center;font-weight:bold">*** REPRINT ***</div>')
    out.push(`<div style="text-align:center;font-size:1.6em;font-weight:bold">${m(net)}</div>`)
    out.push(`<div style="text-align:center;font-weight:bold">${refund && refund.total > 0 ? e(refund.status) : paidAmount >= grandTotal ? 'Payment Complete' : `Partial Payment — Balance Due ${m(grandTotal - paidAmount)}`}</div><hr>`)
    const info: string[] = []
    if (layout.showOrderNumber && orderNo !== undefined) info.push(row('Order #', e(orderNo)))
    if (layout.showDateTime) info.push(row('Date', e(new Date(orderDate || Date.now()).toLocaleString())))
    info.push(row('Customer', e(customer.customer_name)))
    if (tailorDetails?.garmentType) info.push(row('Garment', e(tailorDetails.garmentType)))
    if (tailorDetails?.promisedDate) info.push(row('Del Date', e(new Date(tailorDetails.promisedDate).toLocaleDateString())))
    if (layout.showCashier && salesPerson) info.push(row('Cashier', e(salesPerson)))
    out.push(`<table class="kv">${info.join('')}</table>`)
    out.push('<table><tr><th>Item</th><th>Amount</th></tr>' + cart.map(item => {
      const { displayQty, displayUnit } = getDisplayQuantity(item)
      const extra = [
        layout.showSku && (item as any).sku ? `SKU: ${e((item as any).sku)}` : '',
        layout.showAttributes ? (item.attributes || []).map(a => `${e(a.attribute_name)}: ${e(a.attribute_value)}`).join(', ') : '',
        item.serial ? `IMEI/SN: ${e(item.serial)}` : '',
        item.warranty_until ? `${e(item.warranty_label || 'Warranty')} till ${e(item.warranty_until)}` : '',
      ].filter(Boolean).map(x => `<div style="font-size:.9em">&nbsp;&nbsp;${x}</div>`).join('')
      return row(`${e(item.product_name)} x${displayQty} ${e(displayUnit)}${extra}`, m(item.price * item.qty + (item.taxAmount ?? 0)))
    }).join('') + '</table>')
    const tot = [row('Subtotal', m(subtotal)), row('Discount', '- ' + m(discount))]
    if (layout.showTaxBreakdown) tot.push(row('Tax', m(tax)))
    tot.push(row('Grand Total', m(grandTotal), 'grand'), row('Paid', m(paidAmount)))
    tot.push(paidAmount >= grandTotal ? row('Change', m(changeAmount)) : row('Balance Due', m(grandTotal - paidAmount), 'total'))
    out.push(`<table class="kv">${tot.join('')}</table>`)
    if (refund && refund.total > 0) out.push('<div style="font-weight:bold">REFUNDED ITEMS</div><table>' + refund.items.map(it => row(`${e(it.product_name)} x${it.qty}`, '- ' + m(it.amount))).join('') + ((refund.saleDiscount || 0) > 0.009 || (refund.deduction || 0) > 0 ? row('Items Value', m(refund.itemsValue || 0)) + ((refund.saleDiscount || 0) > 0.009 ? row('Sale Discount', '- ' + m(refund.saleDiscount || 0)) : '') + ((refund.deduction || 0) > 0 ? row('Deduction', '- ' + m(refund.deduction || 0)) : '') : '') + row('Total Refunded', '- ' + m(refund.total), 'total') + row('Net Total', m(Math.max(0, grandTotal - refund.total)), 'grand') + '</table>')
    if (loyaltyPointsEarned || loyaltyPointsRedeemed) out.push('<table>' + (loyaltyPointsRedeemed ? row('Points Redeemed', `-${loyaltyPointsRedeemed}`) : '') + (loyaltyPointsEarned ? row('Points Earned', `+${loyaltyPointsEarned}`) : '') + (loyaltyPointsBalance !== undefined ? row('Points Balance', String(loyaltyPointsBalance)) : '') + '</table>')
    if (layout.showBarcode && orderNo !== undefined) out.push(`<div style="text-align:center;font-weight:bold;font-size:1.2em;word-break:break-all">#${e(orderNo)}</div>`)
    if (fiscalNumber) out.push(`<hr><div style="text-align:center">${fiscalAuthority} Invoice No:<br><b>${e(fiscalNumber)}</b></div>`)
    else if (fiscalPending) out.push('<div style="text-align:center">FBR invoice number pending</div>')
    return out.join('')
  }

  return (
    <button onClick={printReceipt} style={{ display: "none" }} id="hiddenPrintBtn">
      Print
    </button>
  )
}