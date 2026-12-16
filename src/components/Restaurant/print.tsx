'use client'
// Kitchen order tickets (KOT) and pre-bills on the thermal printer through QZ Tray.
// KOTs go to the printer set to "Kitchen (KOT)" in Printer Settings (else the receipt printer).
// With no printer set up, a small print window opens instead, so a KOT is never lost.
import React from 'react'
import { Br, Cut, Line, Printer, Text, Row, render } from 'react-thermal-printer'
import { printerFor, sendRaw, printPage, slipPage, type PrintSetup } from '@/lib/print/thermal'
import type { KotPrint, Ticket } from './actions'

/** Print window version (no printer set up, "Print window" chosen, or QZ Tray not running). */
async function htmlFallback(s: PrintSetup, title: string, lines: string[], head: boolean) {
  await printPage(s, await slipPage(s, title, lines.join(''), { head }))
}

async function toPrinter(s: PrintSetup, doc: Parameters<typeof render>[0], drawer = false): Promise<boolean> {
  if (!s.name || s.layout.method !== 'qz' || s.paperMm >= 200) return false
  const data: Uint8Array = await render(doc)
  let bin = ''; for (let k = 0; k < data.length; k += 0x8000) bin += String.fromCharCode(...data.subarray(k, k + 0x8000))
  return sendRaw(s, btoa(bin), { drawer })
}

const typeLabel = (t: string, table: string | null) => t === 'dine_in' ? `DINE-IN  ${table ? 'TABLE ' + table : ''}` : t === 'takeaway' ? 'TAKEAWAY' : 'DELIVERY'
const time = (iso: string) => new Date(iso).toLocaleString('en-PK', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' })

export async function printKot(kot: KotPrint): Promise<void> {
  const printer = await printerFor('kitchen')
  const kotLines = [
      `<h2>KOT #${kot.kot_no}</h2><div style="text-align:center;font-weight:bold">${typeLabel(kot.order_type, kot.table)}</div>`,
      `<div>Order #${kot.ticket_no} · ${kot.waiter}<br>${time(kot.created_at)}</div><hr>`,
      ...kot.items.map(i => `<div style="font-size:17px;font-weight:bold">${i.qty} × ${i.product_name}</div>${i.note ? `<div>&nbsp;&nbsp;» ${i.note}</div>` : ''}`),
      '<hr>',
  ]
  const w = printer.paperMm >= 80 ? 42 : 32
  if (await toPrinter(printer, (
    <Printer type="epson" width={w}>
      <Text align="center" bold size={{ width: 2, height: 2 }}>KOT #{kot.kot_no}</Text>
      <Text align="center" bold>{typeLabel(kot.order_type, kot.table)}</Text>
      <Row left={`Order #${kot.ticket_no}`} right={time(kot.created_at)} />
      <Text>Waiter: {kot.waiter}</Text>
      <Line />
      {kot.items.map((i, k) => (
        <React.Fragment key={k}>
          <Text bold size={{ width: 1, height: 2 }}>{`${i.qty} x ${i.product_name}`}</Text>
          {i.note ? <Text>{`   >> ${i.note}`}</Text> : null}
        </React.Fragment>
      ))}
      <Line />
      <Br />
      <Cut />
    </Printer>
  ))) return
  await htmlFallback(printer, `KOT ${kot.kot_no}`, kotLines, false) // the kitchen needs no logo
}

/** Pre-bill ("check") for the table before payment. */
export async function printPreBill(t: Ticket, currency: string, shopName = ''): Promise<void> {
  const live = t.items.filter(i => !i.void)
  const printer = await printerFor('receipt')
  const billLines = [
      `<h2>BILL</h2><div style="text-align:center">${typeLabel(t.order_type, t.table)} · Order #${t.ticket_no}</div><hr>`,
      ...live.map(i => `<div style="display:flex;justify-content:space-between"><span>${i.qty} × ${i.product_name}</span><span>${(i.qty * i.price).toFixed(2)}</span></div>`),
      t.service > 0 ? `<div style="display:flex;justify-content:space-between"><span>Service ${t.service_pct}%</span><span>${t.service.toFixed(2)}</span></div>` : '',
      t.delivery_charge > 0 ? `<div style="display:flex;justify-content:space-between"><span>Delivery</span><span>${t.delivery_charge.toFixed(2)}</span></div>` : '',
      `<hr><div class="grand" style="display:flex;justify-content:space-between;font-size:1.3em"><span>TOTAL</span><span>${currency} ${t.total.toFixed(2)}</span></div><p style="text-align:center">Not a receipt — please pay at the counter</p>`,
  ]
  const w = printer.paperMm >= 80 ? 42 : 32
  if (await toPrinter(printer, (
    <Printer type="epson" width={w}>
      {shopName ? <Text align="center" bold>{shopName}</Text> : null}
      <Text align="center" bold>BILL</Text>
      <Text align="center">{`${typeLabel(t.order_type, t.table)}  Order #${t.ticket_no}`}</Text>
      <Line />
      {live.map((i, k) => <Row key={k} left={`${i.qty} x ${i.product_name}`} right={(i.qty * i.price).toFixed(2)} />)}
      {t.service > 0 ? <Row left={`Service charge ${t.service_pct}%`} right={t.service.toFixed(2)} /> : null}
      {t.delivery_charge > 0 ? <Row left="Delivery charge" right={t.delivery_charge.toFixed(2)} /> : null}
      <Line />
      <Text bold size={{ width: 1, height: 2 }}>{`TOTAL: ${currency} ${t.total.toFixed(2)}`}</Text>
      <Text align="center">Not a receipt - please pay at the counter</Text>
      <Br />
      <Cut />
    </Printer>
  ))) return
  await htmlFallback(printer, `Bill ${t.ticket_no}`, billLines, true)
}
