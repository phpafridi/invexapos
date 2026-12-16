'use server'

import { warrantyEnd, warrantyLabel } from '@/lib/warranty'
import { parsePayAccounts, accountsFor, accountLabel } from '@/lib/payAccounts'
import { toPlain } from '@/lib/plain'
import { prisma } from '@/lib/prisma'
import { getShopScope, scopeShopIdForWrite, assertShopInTenant } from '@/lib/getShopScope'
import { logActivity } from '@/lib/auditLog'
import { nextOrderNumber, nextInvoiceNumber } from '@/lib/documentNumbers'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'

type OrderItem = {
  product_id: number
  qty: number
  price: number
  tax_amount?: number
  /** electronics: IMEI / serial number(s), comma separated */
  serial?: string
}

type OrderPayload = {
  sales_person: string
  customer_id: number
  sale_ref: string
  payment_method: 'cash' | 'cheque' | 'card' | 'easypaisa' | 'bank' | 'pending' | 'instalment'
  /** Paid by Easypaisa / Bank: which of the shop's accounts (as shown on the sale screen). Checked on the server. */
  pay_account?: string
  /** Payment note (e.g. who sent it, transaction ID). Shown on the order / invoice screen, never printed. */
  pay_note?: string
  paid_amount: number
  points_redeemed?: number
  discount: number
  sale_date?: string
  cart: OrderItem[]
  shop_id_override?: number // only honored for super admins, via a shop-switcher control
  /** Restaurant: delivery charge etc., added on top of the bill. */
  extra_charge?: number
  extra_label?: string
  note?: string
  /** Restaurant bill: the kitchen already took these dishes' ingredients out of stock. */
  rest_ticket_id?: number
}

export async function AddOrder(payload: OrderPayload) {
  try {
    const { customer_id, sale_ref, payment_method,
            paid_amount, discount, cart, sale_date, points_redeemed } = payload

    // Resolved server-side, not trusted from the client — avoids a
    // timing issue where an order submitted before the session finishes
    // loading in the browser would fall back to a generic "Staff" label
    // even though the person is genuinely logged in.
    const session = await getServerSession(authOptions)
    const sales_person = session?.user?.name || session?.user?.email || payload.sales_person || 'Unknown'

    if (!cart || cart.length === 0) {
      throw new Error('Cart cannot be empty')
    }

    const scope = await getShopScope()
    const shopId = scope.isSuperAdmin && payload.shop_id_override
      ? await assertShopInTenant(payload.shop_id_override)
      : scopeShopIdForWrite(scope)

    // Easypaisa / Bank: the account must be one of this shop's accounts (Settings → Shop Details)
    let payAccountLabel = ''
    if ((payment_method === 'easypaisa' || payment_method === 'bank') && payload.pay_account) {
      const prof = await prisma.tbl_business_profile.findFirst({ where: { shop_id: shopId }, select: { pay_accounts: true } })
      const acc = accountsFor(parsePayAccounts(prof?.pay_accounts), payment_method).find(a => accountLabel(a) === payload.pay_account)
      if (!acc) throw new Error('That payment account is not one of this shop\'s accounts — reload the page.')
      payAccountLabel = accountLabel(acc).slice(0, 200)
    }
    const payNote = String(payload.pay_note || '').replace(/\s+/g, ' ').trim().slice(0, 500)

    // ── 1. Fetch customer ────────────────────────────────────────────────────
    const customer = await prisma.tbl_customer.findUnique({
      where: { customer_id },
    })
    const custId      = customer?.customer_id  ?? 0
    const custName    = customer?.customer_name ?? 'Walking Client'
    const custEmail   = customer?.email         ?? 'null'
    const custPhone   = customer?.phone         ?? '00'
    const custAddress = customer?.address       ?? 'null'

    // Never trust the client's claimed redemption amount — clamp to
    // whatever the customer's actual current balance is, only if
    // they're a real gold member, and only if Head Office currently has
    // the loyalty system turned on at all (checked here server-side so
    // a disabled system can't be bypassed by an outdated client still
    // showing the redemption UI).
    const { getLoyaltyConfig } = await import('@/lib/loyaltyConfig')
    const loyaltyConfig = await getLoyaltyConfig()
    const pointsToDeduct = (loyaltyConfig.enabled && customer?.is_gold_member && points_redeemed && points_redeemed > 0)
      ? Math.min(points_redeemed, customer.loyalty_points)
      : 0
    const loyaltyDiscountAmount = pointsToDeduct * loyaltyConfig.redeemValuePerPoint

    // ── 2. Compute totals ────────────────────────────────────────────────────
    const subtotal       = cart.reduce((s, i) => s + Number(i.qty) * Number(i.price), 0)
    const discountAmount = Number(discount)
    const extraCharge    = Math.max(0, Number(payload.extra_charge || 0))
    const orderNote      = [payload.note || '', extraCharge > 0 ? `${payload.extra_label || 'Extra charge'}: ${extraCharge.toFixed(2)}` : ''].filter(Boolean).join(' | ').slice(0, 250)
    const orderStatus    = payment_method === 'pending' ? 0 : 2
    const orderDate      = sale_date ? new Date(sale_date) : new Date()
    const orderNo        = Math.floor(Date.now() / 1000)
    const orderNumber    = await nextOrderNumber(shopId)

    // ── 3. Fetch product details before writing anything ────────────────────
    const productIds = cart.map(i => i.product_id)
    const products   = await prisma.tbl_product.findMany({
      where: { product_id: { in: productIds } },
      include: { prices: { where: { shop_id: shopId } }, tax: true },
    })
    const productMap = new Map(products.map(p => [p.product_id, p]))

    // Restaurant recipes: a dish's cost is its ingredients' cost, and selling it uses up the ingredients.
    const { recipesFor } = await import('@/lib/restaurant/recipes')
    const recipes = await recipesFor(productIds, shopId)

    // ── 4. Pre-compute taxes ─────────────────────────────────────────────────
    let totalTax = 0
    const enrichedCart = cart.map(item => {
      const product    = productMap.get(item.product_id)
      const buyPrice   = recipes.has(item.product_id) ? recipes.get(item.product_id)!.cost : Number(product?.prices?.[0]?.buying_price  ?? 0)
      const taxRate    = Number(product?.tax?.tax_rate               ?? 0)
      const taxType    = product?.tax?.tax_type ?? 1
      const itemQty    = Number(item.qty)
      const itemPrice  = Number(item.price)
      let   taxAmount  = item.tax_amount ? Number(item.tax_amount) : 0
      if (taxAmount === 0) {
        taxAmount = taxType === 1
          ? (itemPrice * itemQty * taxRate) / 100
          : taxRate * itemQty
      }
      totalTax += taxAmount
      return {
        ...item,
        itemQty,
        itemPrice,
        buyPrice,
        taxAmount,
        productCode: product?.product_code ?? '',
        productName: product?.product_name ?? '',
        serial: String(item.serial || '').replace(/\s+/g, ' ').trim().slice(0, 300) || null,
        warrantyUntil: warrantyEnd(orderDate ?? new Date(), (product as any)?.warranty_months, (product as any)?.warranty_unit),
        warrantyLabel: warrantyLabel((product as any)?.warranty_type, (product as any)?.warranty_months, (product as any)?.warranty_unit) || null,
        inventory:   null as null, // filled below
      }
    })

    // ── 5. Fetch inventories ────────────────────────────────────────────────
    const inventories = await prisma.tbl_inventory.findMany({
      where: { product_id: { in: productIds }, shop_id: shopId },
    })
    const invMap = new Map(inventories.map(i => [i.product_id, i]))

    // ── 6. INSERT order (raw — no transaction) ───────────────────────────────
    await prisma.$executeRaw`
      INSERT INTO tbl_order (
        shop_id, order_no, order_number, customer_id, customer_name, customer_email,
        customer_phone, customer_address, shipping_address,
        sub_total, discount, discount_amount, loyalty_points_redeemed, loyalty_discount_amount, total_tax, grand_total,
        payment_method, payment_ref, order_status, note, sales_person,
        order_date, pay_account_label, pay_note
      ) VALUES (
        ${shopId}, ${orderNo}, ${orderNumber}, ${custId}, ${custName}, ${custEmail},
        ${custPhone}, ${custAddress}, ${custAddress},
        ${subtotal}, ${discount}, ${discountAmount}, ${pointsToDeduct}, ${loyaltyDiscountAmount}, 0, ${subtotal - discountAmount},
        ${payment_method}, ${sale_ref}, ${orderStatus}, ${orderNote}, ${sales_person || 'Unknown'},
        ${orderDate}, ${payAccountLabel}, ${payNote}
      )
    `

    // ── 7. Get order_id ───────────────────────────────────────────────────────
    // Looked up by the unique order number we just wrote. (`SELECT LAST_INSERT_ID()` is per database connection, and a
    // separate query can be served by a different pooled connection under load — attaching the items to the wrong order.)
    const created = await prisma.tbl_order.findFirst({ where: { order_number: orderNumber, shop_id: shopId }, select: { order_id: true } })
    const orderId = Number(created?.order_id)
    if (!orderId) throw new Error('Failed to get order ID after insert')

    // ── 8. INSERT order details ──────────────────────────────────────────────
    for (const item of enrichedCart) {
      await prisma.$executeRaw`
        INSERT INTO tbl_order_details (
          product_id, order_id, product_code, product_name,
          product_quantity, buying_price, selling_price,
          product_tax, sub_total, price_option, serial_no, warranty_until, warranty_label
        ) VALUES (
          ${item.product_id}, ${orderId}, ${item.productCode}, ${item.productName},
          CAST(${item.itemQty} AS DECIMAL(12,3)),
          CAST(${item.buyPrice} AS DECIMAL(10,2)),
          CAST(${item.itemPrice} AS DECIMAL(10,2)),
          CAST(${item.taxAmount} AS DECIMAL(10,2)),
          CAST(${item.itemQty * item.itemPrice + item.taxAmount} AS DECIMAL(10,2)),
          'default', ${item.serial}, ${item.warrantyUntil}, ${item.warrantyLabel}
        )
      `
    }

    // ── 9. UPDATE order total_tax + grand_total ──────────────────────────────
    await prisma.$executeRaw`
      UPDATE tbl_order
      SET total_tax   = ${totalTax},
          grand_total = ${subtotal - discountAmount + totalTax + extraCharge}
      WHERE order_id  = ${orderId}
    `

    // ── 10. UPDATE inventory ─────────────────────────────────────────────────
    for (const item of enrichedCart) {
      const inv = invMap.get(item.product_id)
      if (inv) {
        const newQty = Number(inv.product_quantity) - item.itemQty
        await prisma.$executeRaw`
          UPDATE tbl_inventory
          SET product_quantity = CAST(${newQty} AS DECIMAL(12,3))
          WHERE inventory_id  = ${inv.inventory_id}
        `
        invMap.set(item.product_id, { ...inv, product_quantity: newQty as any }) // same product twice in one sale
      }
    }

    // a restaurant order's ingredients left stock when it went to the kitchen (see Restaurant/actions sendKot)
    const kitchenDone = payload.rest_ticket_id ? Boolean(await prisma.tbl_rest_ticket.findFirst({ where: { ticket_id: payload.rest_ticket_id, shop_id: shopId, status: 'billing' }, select: { ticket_id: true } })) : false
    if (recipes.size > 0 && !kitchenDone) {
      const { useIngredients, recipesToUseOnSale } = await import('@/lib/restaurant/recipes')
      const using = await recipesToUseOnSale(recipes, shopId)
      if (using.size) await useIngredients(shopId, enrichedCart.map(i => ({ product_id: i.product_id, qty: i.itemQty })), using, -1)
    }

    // ── 11. CREATE invoice (if not pending) ──────────────────────────────────
    let invoice = null
    if (payment_method !== 'pending') {
      invoice = await prisma.tbl_invoice.create({
        data: {
          invoice_no:   Math.floor(Date.now() / 1000),
          invoice_number: await nextInvoiceNumber(shopId),
          order_id:     orderId,
          invoice_date: orderDate,
        },
      })
    }

    // ── 12. FETCH completed order OUTSIDE transaction ─────────────────────────
    // Small retry in case replication lag on PlanetScale/serverless
    let order = null
    for (let attempt = 0; attempt < 3; attempt++) {
      order = await prisma.tbl_order.findUnique({
        where:   { order_id: orderId },
        include: { details: true },
      })
      if (order) break
      await new Promise(r => setTimeout(r, 200))
    }

    if (!order) throw new Error('Failed to retrieve created order')

    // ── 13. Serialize Decimals ───────────────────────────────────────────────
    const serializedOrder = {
      ...order,
      sub_total:       Number(order.sub_total),
      discount:        Number(order.discount),
      discount_amount: Number(order.discount_amount),
      total_tax:       Number(order.total_tax),
      grand_total:     Number(order.grand_total),
      order_date:      order.order_date.toISOString(),
      details: order.details.map((d: any) => ({
        ...d,
        product_quantity: Number(d.product_quantity),
        buying_price:     Number(d.buying_price),
        selling_price:    Number(d.selling_price),
        product_tax:      Number(d.product_tax),
        sub_total:        Number(d.sub_total),
      })),
    }

    const serializedInvoice = invoice ? {
      ...invoice,
      invoice_date: invoice.invoice_date.toISOString(),
    } : null

    // FBR (only when the platform owner enabled it for this customer and the shop set it up). Never blocks or fails the sale.
    let fbr: { status: string; invoice_number: string | null; authority?: 'FBR' | 'PRA' } | null = null
    if (payment_method !== 'pending') {
      const { queueSale } = await import('@/lib/fbr/service')
      const q = await queueSale(orderId)
      if (q.queued) {
        const fs = await prisma.tbl_fbr_setting.findUnique({ where: { shop_id: shopId }, select: { protocol: true } })
        fbr = { status: q.status || 'pending', invoice_number: q.invoiceNumber ?? null, authority: fs?.protocol === 'pra' ? 'PRA' : 'FBR' }
      }
    }

    await logActivity({
      action: 'sale.create',
      entityType: 'order',
      entityId: order.order_id,
      description: `Sale #${orderNo} — ${cart.length} item(s), total ${(subtotal - discountAmount).toFixed(2)}, payment: ${payment_method}`,
      shopIdOverride: shopId,
    })

    // Deduct redeemed points — separate from the awarding step below,
    // since a customer can redeem and earn in the same transaction
    // (e.g. redeem some toward this purchase, earn new ones on what's
    // still paid in cash).
    if (pointsToDeduct > 0) {
      await prisma.tbl_customer.update({
        where: { customer_id: custId },
        data: { loyalty_points: { decrement: pointsToDeduct } },
      })
    }

    // Award loyalty points — only for actually-paid orders (not pending),
    // and only if this sale didn't ALSO redeem points. Earning and
    // redeeming on the same transaction would often cancel each other
    // out (e.g. redeem 1 point, spend enough to immediately earn 1 back),
    // making a real redemption look like it silently failed even though
    // both operations worked correctly. Standard loyalty program rule:
    // you don't earn on a transaction you paid for partly with points.
    let loyaltyAwarded = 0
    // no loyalty points on instalment sales: the money has not been received yet
    if (payment_method !== 'pending' && (payment_method as string) !== 'instalment' && custId && pointsToDeduct === 0) {
      try {
        const { awardLoyaltyPoints } = await import('@/lib/loyalty')
        const result = await awardLoyaltyPoints(custId, subtotal - discountAmount + totalTax)
        loyaltyAwarded = result.awarded
      } catch (err) {
        console.error('Failed to award loyalty points:', err)
        // Never let a loyalty-points failure block the sale itself
      }
    }
    // the shop's other screens (alerts, dashboards) refresh live — nothing polls
    import('@/lib/realtime/notify').then(m => m.notifyShop(shopId, ['alerts', 'sales'])).catch(() => {})

    return {
      success: true,
      order:   toPlain(serializedOrder),
      invoice: toPlain(serializedInvoice),
      fbr,
      loyalty_points_awarded: loyaltyAwarded,
      loyalty_points_redeemed: pointsToDeduct,
      message: payment_method === 'pending'
        ? 'Order saved as pending'
        : 'Order completed successfully',
    }
  } catch (err: any) {
    console.error('❌ AddOrder error:', err.message)
    return { success: false, message: err.message || 'Failed to save order' }
  }
}
