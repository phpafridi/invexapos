'use server'

import { prisma } from '@/lib/prisma'
import { logActivity } from '@/lib/auditLog'
import { getShopScope, scopeWhere } from '@/lib/getShopScope'
import { refundValue, round2 } from '@/lib/refunds'
import { heldItems } from '@/lib/heldItems'

export type ReturnItem = {
  product_id: number
  product_name: string
  product_code: string
  qty: number
  unit_price: number
}

export type ExchangeItem = {
  product_id: number
  product_name: string
  product_code: string
  qty: number
  unit_price: number
}

export type ReturnPayload = {
  order_id: number
  return_type: 'payment' | 'exchange'
  // Only meaningful when return_type = 'payment'. How the money actually
  // went back to the customer — distinct from an exchange, where no cash
  // moves at all.
  refund_method?: 'cash' | 'card' | 'bank_transfer' | 'easypaisa' | 'jazzcash' | 'store_credit'
  returned_items: ReturnItem[]
  exchange_items?: ExchangeItem[]
  /** Exchange only: discount (money) taken off the replacement goods. */
  exchange_discount?: number
  /** Refund only: amount kept back from the refund (a deduction/discount on the refund). */
  refund_deduction?: number
  note?: string
  processed_by: string
}

export async function ProcessReturn(payload: ReturnPayload) {
  try {
    const { order_id, return_type, refund_method, returned_items, exchange_items, note, processed_by } = payload
    let exchangeDiscount = 0
    // Exchange difference settled in money: + the customer pays extra, − the customer gets money back.
    let exchangeBalance = 0

    if (!returned_items || returned_items.length === 0) {
      throw new Error('No return items specified')
    }

    if (return_type === 'exchange') {
      if (!exchange_items || exchange_items.length === 0) {
        throw new Error('Exchange items are required for exchange return type')
      }
      const returnTotal   = returned_items.reduce((s, i) => s + i.qty * i.unit_price, 0)
      const exchangeTotal = exchange_items.reduce((s, i) => s + i.qty * i.unit_price, 0)
      exchangeDiscount = round2(Number(payload.exchange_discount) || 0)
      if (!Number.isFinite(exchangeDiscount) || exchangeDiscount < 0) throw new Error('The discount can\'t be negative')
      if (exchangeDiscount > exchangeTotal + 0.001) throw new Error(`The discount (${exchangeDiscount.toFixed(2)}) is more than the exchange value (${exchangeTotal.toFixed(2)})`)
      const netExchange = exchangeTotal - exchangeDiscount
      // The new items don't have to match: a dearer item → the customer pays the difference; a cheaper one → they
      // get the difference back. Worked out here, never trusted from the browser.
      exchangeBalance = round2(netExchange - returnTotal)
      if (Math.abs(exchangeBalance) < 0.01) exchangeBalance = 0
      if (exchangeBalance !== 0 && !refund_method) throw new Error(exchangeBalance > 0 ? 'Choose how the customer pays the difference' : 'Choose how the difference is given back')
    }

    // The return always belongs to the same shop as the original order —
    // stock gets restored/deducted there, not wherever the current user
    // happens to be scoped to (relevant for a CEO processing a return
    // on behalf of a franchise).
    const order = await prisma.tbl_order.findUnique({
      where: { order_id },
      select: { shop_id: true, sub_total: true, grand_total: true, refunded_total: true, order_status: true },
    })
    if (!order) throw new Error('Original order not found')
    if (order.order_status === 3) throw new Error('This sale has already been fully refunded')
    const orderNums = { sub_total: Number(order.sub_total), grand_total: Number(order.grand_total), refunded_total: Number(order.refunded_total) }
    // What the customer paid for these items (the sale's discount spread across lines), less any deduction typed in.
    const refundGross = return_type === 'payment' ? refundValue(orderNums, returned_items) : 0
    let refundDeduction = 0
    if (return_type === 'payment') {
      refundDeduction = round2(Number(payload.refund_deduction) || 0)
      if (!Number.isFinite(refundDeduction) || refundDeduction < 0) throw new Error('The deduction can\'t be negative')
      if (refundDeduction > refundGross + 0.001) throw new Error(`The deduction (${refundDeduction.toFixed(2)}) is more than the refund (${refundGross.toFixed(2)})`)
    }
    const refundAmount = round2(refundGross - refundDeduction)
    const shopId = order.shop_id

    if (exchangeBalance < 0) {
      const remaining = round2(orderNums.grand_total - orderNums.refunded_total)
      if (-exchangeBalance > remaining + 0.001) throw new Error(`Only ${remaining.toFixed(2)} can still be given back on this sale`)
    }

    const scope = await getShopScope()
    if (!scope.isSuperAdmin && scope.shopId !== shopId) {
      throw new Error('This order does not belong to your franchise')
    }

    // The customer can only hand back what they have from this sale now: the original items − everything already
    // returned + everything given to them in earlier exchanges (so an exchanged item can be returned/exchanged again).
    {
      const [lines, past] = await Promise.all([
        prisma.tbl_order_details.findMany({ where: { order_id }, select: { product_id: true, product_name: true, product_code: true, product_quantity: true, selling_price: true } }),
        prisma.tbl_return.findMany({ where: { order_id }, select: { return_no: true, return_type: true, exchange_discount: true, items: { select: { product_id: true, product_name: true, product_code: true, qty: true, unit_price: true, item_type: true } } } }),
      ])
      const held = new Map(heldItems(
        lines.map(l => ({ ...l, product_quantity: Number(l.product_quantity), selling_price: Number(l.selling_price) })),
        past.map(r => ({ ...r, exchange_discount: Number(r.exchange_discount), items: r.items.map(i => ({ ...i, qty: Number(i.qty), unit_price: Number(i.unit_price) })) })),
      ).map(h => [h.product_id, h]))
      const want = new Map<number, number>()
      for (const i of returned_items) want.set(i.product_id, (want.get(i.product_id) || 0) + Number(i.qty))
      for (const [pid, q] of want) {
        const h = held.get(pid)
        if (!(q > 0)) throw new Error('Return quantities must be more than 0')
        if (!h || q > h.product_quantity + 0.0005) {
          const name = h?.product_name || returned_items.find(i => i.product_id === pid)?.product_name || 'this product'
          throw new Error(h ? `Only ${h.product_quantity} of ${name} can be returned from this sale` : `${name} isn't part of this sale (or was already returned)`)
        }
      }
    }

    // ── Fetch all inventories upfront ────────────────────────────────────────
    const allProductIds = [
      ...returned_items.map(i => i.product_id),
      ...(exchange_items?.map(i => i.product_id) ?? []),
    ]
    const inventories = await prisma.tbl_inventory.findMany({
      where: { product_id: { in: allProductIds }, shop_id: shopId },
    })
    const invMap = new Map(inventories.map(i => [i.product_id, i]))

    // ── 1. Create return header ──────────────────────────────────────────────
    const returnNo = Math.floor(Date.now() / 1000)
    const returnRecord = await prisma.tbl_return.create({
      data: {
        shop_id: shopId,
        return_no: returnNo,
        order_id,
        return_type,
        refund_method: return_type === 'payment' ? (refund_method || 'cash') : (exchangeBalance !== 0 ? refund_method || 'cash' : null),
        refund_amount: refundAmount,
        exchange_discount: exchangeDiscount,
        refund_deduction: refundDeduction,
        exchange_balance: exchangeBalance,
        note: note || '',
        processed_by,
      },
    })

    // ── 2. Insert returned items + restore inventory ─────────────────────────
    for (const item of returned_items) {
      await prisma.$executeRaw`
        INSERT INTO tbl_return_item (
          return_id, product_id, product_name, product_code,
          qty, unit_price, sub_total, item_type
        ) VALUES (
          ${returnRecord.return_id}, ${item.product_id},
          ${item.product_name}, ${item.product_code},
          CAST(${item.qty} AS DECIMAL(12,3)),
          CAST(${item.unit_price} AS DECIMAL(10,2)),
          CAST(${item.qty * item.unit_price} AS DECIMAL(10,2)),
          'returned'
        )
      `
      const inv = invMap.get(item.product_id)
      if (inv) {
        const newQty = Number(inv.product_quantity) + Number(item.qty)
        await prisma.$executeRaw`
          UPDATE tbl_inventory
          SET product_quantity = CAST(${newQty} AS DECIMAL(12,3))
          WHERE inventory_id = ${inv.inventory_id}
        `
        // Update local map so subsequent items use fresh qty
        invMap.set(item.product_id, { ...inv, product_quantity: newQty as any })
      }
    }

    // Returned restaurant dishes put their ingredients back.
    {
      const { recipesFor, useIngredients, recipesToUseOnSale } = await import('@/lib/restaurant/recipes')
      const rec = await recipesToUseOnSale(await recipesFor(returned_items.map(i => i.product_id), shopId), shopId)
      if (rec.size) await useIngredients(shopId, returned_items.map(i => ({ product_id: i.product_id, qty: Number(i.qty) })), rec, 1)
    }

    if (return_type === 'payment') {
      // ── 3a. Payment return: record the refunded money. Only a FULL refund voids the
      // sale; a partial one keeps it as a sale worth (grand_total − refunded_total).
      const newRefunded = round2(orderNums.refunded_total + refundAmount)
      const full = newRefunded >= orderNums.grand_total - 0.01
      await prisma.$executeRaw`UPDATE tbl_order SET refunded_total = CAST(${newRefunded} AS DECIMAL(10,2)) WHERE order_id = ${order_id}`
      if (full) await prisma.$executeRaw`UPDATE tbl_order SET order_status = 3 WHERE order_id = ${order_id}`
      if (full) await prisma.$executeRaw`UPDATE tbl_invoice SET invoice_no = NULL WHERE order_id = ${order_id}`

    } else if (return_type === 'exchange' && exchange_items) {
      // ── 3b. Exchange: insert exchange items + deduct inventory ────────────
      for (const exItem of exchange_items) {
        await prisma.$executeRaw`
          INSERT INTO tbl_return_item (
            return_id, product_id, product_name, product_code,
            qty, unit_price, sub_total, item_type
          ) VALUES (
            ${returnRecord.return_id}, ${exItem.product_id},
            ${exItem.product_name}, ${exItem.product_code},
            CAST(${exItem.qty} AS DECIMAL(12,3)),
            CAST(${exItem.unit_price} AS DECIMAL(10,2)),
            CAST(${exItem.qty * exItem.unit_price} AS DECIMAL(10,2)),
            'exchange'
          )
        `
        const inv = invMap.get(exItem.product_id)
        if (inv) {
          const newQty = Number(inv.product_quantity) - Number(exItem.qty)
          await prisma.$executeRaw`
            UPDATE tbl_inventory
            SET product_quantity = CAST(${newQty} AS DECIMAL(12,3))
            WHERE inventory_id = ${inv.inventory_id}
          `
          invMap.set(exItem.product_id, { ...inv, product_quantity: newQty as any })
        }
      }
      // The difference is real money: it moves the sale's refunded total (down when the customer pays extra, up when
      // they get money back), so cash, dashboards and every report see it — the sale changes only by this difference.
      if (exchangeBalance !== 0) await prisma.$executeRaw`UPDATE tbl_order SET refunded_total = CAST(${round2(orderNums.refunded_total - exchangeBalance)} AS DECIMAL(10,2)) WHERE order_id = ${order_id}`
      if (orderNums.refunded_total - exchangeBalance <= 0.001) await prisma.$executeRaw`UPDATE tbl_order SET order_status = 4 WHERE order_id = ${order_id}`
    }

    // FBR credit note (and a new sale for exchanged goods) — only when enabled for this customer; never blocks the return.
    const { queueReturn } = await import('@/lib/fbr/service')
    await queueReturn(returnRecord.return_id, return_type === 'exchange' ? 'exchange' : 'return')

    const totalReturned = return_type === 'payment' ? refundAmount : returned_items.reduce((s, i) => s + i.qty * i.unit_price, 0)
    await logActivity({
      action: return_type === 'payment' ? 'refund.process' : 'exchange.process',
      entityType: 'return',
      entityId: returnRecord.return_id,
      description: return_type === 'payment'
        ? `Refund #${returnRecord.return_no} for order #${order_id} — ${returned_items.length} item(s), ${totalReturned.toFixed(2)} refunded via ${refund_method || 'cash'}` + (refundDeduction ? ` (deduction ${refundDeduction.toFixed(2)})` : '')
        : `Exchange #${returnRecord.return_no} for order #${order_id} — ${returned_items.length} returned, ${exchange_items?.length ?? 0} exchanged` + (exchangeDiscount ? `, discount ${exchangeDiscount.toFixed(2)}` : '') + (exchangeBalance > 0 ? `, customer paid ${exchangeBalance.toFixed(2)} (${refund_method})` : exchangeBalance < 0 ? `, ${(-exchangeBalance).toFixed(2)} given back (${refund_method})` : ''),
      shopIdOverride: shopId,
    })

    return {
      success:   true,
      return_id: returnRecord.return_id,
      return_no: returnRecord.return_no,
      refund_amount: refundAmount,
      message: return_type === 'payment'
        ? `Refund of ${refundAmount.toFixed(2)} processed. Stock restored.`
        : exchangeBalance > 0 ? `Exchange done. Customer pays ${exchangeBalance.toFixed(2)}.` : exchangeBalance < 0 ? `Exchange done. Give back ${(-exchangeBalance).toFixed(2)} to the customer.` : 'Exchange processed successfully. Stock updated.',
      exchange_balance: exchangeBalance,
    }
  } catch (err: any) {
    console.error('❌ ProcessReturn error:', err)
    return { success: false, message: err.message || 'Failed to process return' }
  }
}

export async function FetchReturnByOrder(order_id: number) {
  try {
    const scope = await getShopScope()
    const returns = await prisma.tbl_return.findMany({
      where:   { order_id, order: scopeWhere(scope) },
      include: {
        items: {
          include: {
            product: {
              select: {
                attributes: { select: { attribute_name: true, attribute_value: true } },
              },
            },
          },
        },
      },
      orderBy: { return_date: 'desc' },
    })
    return returns.map(r => ({
      ...r,
      refund_amount: Number(r.refund_amount),
      exchange_discount: Number(r.exchange_discount),
      refund_deduction: Number(r.refund_deduction),
      exchange_balance: Number(r.exchange_balance),
      return_date: r.return_date.toISOString(),
      items: r.items.map(item => ({
        ...item,
        qty:        Number(item.qty),
        unit_price: Number(item.unit_price),
        sub_total:  Number(item.sub_total),
        attributes: item.product?.attributes || [],
      })),
    }))
  } catch { return [] }
}

export async function FetchAllReturns() {
  try {
    const scope = await getShopScope()
    const returns = await prisma.tbl_return.findMany({
      where: scopeWhere(scope),
      include: {
        order: { select: { order_id: true, order_no: true, customer_name: true, grand_total: true } },
        items: {
          include: {
            product: {
              select: {
                attributes: { select: { attribute_name: true, attribute_value: true } },
              },
            },
          },
        },
      },
      orderBy: { return_date: 'desc' },
    })
    return returns.map(r => ({
      ...r,
      refund_amount: Number(r.refund_amount),
      exchange_discount: Number(r.exchange_discount),
      refund_deduction: Number(r.refund_deduction),
      exchange_balance: Number(r.exchange_balance),
      return_date: r.return_date.toISOString(),
      order: { ...r.order, grand_total: Number(r.order.grand_total) },
      items: r.items.map(item => ({
        ...item,
        qty:        Number(item.qty),
        unit_price: Number(item.unit_price),
        sub_total:  Number(item.sub_total),
        attributes: item.product?.attributes || [],
      })),
    }))
  } catch { return [] }
}
