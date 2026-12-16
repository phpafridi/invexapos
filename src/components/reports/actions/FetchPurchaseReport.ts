'use server'

import { prisma } from '@/lib/prisma'
import { getShopScope, scopeWhere } from '@/lib/getShopScope'

export interface PurchaseReportRow {
  id: number
  ref: string
  supplier: string
  date: string
  items: {
    code: string
    barcode: string
    name: string
    categoryId: number
    category: string
    subcategory: string
    unit: string
    price: number
    qty: number
    total: number
  }[]
  grandTotal: number
  shopName?: string
}

export default async function FetchPurchaseReport(
  startDate: string,
  endDate: string
): Promise<PurchaseReportRow[]> {
  try {
    // Parse dates and include full end day
    const start = new Date(startDate)
    const end = new Date(endDate)
    end.setHours(23, 59, 59, 999)

    const scope = await getShopScope()
    const purchases = await prisma.tbl_purchase.findMany({
      where: {
        datetime: {
          gte: start,
          lte: end,
        },
        ...scopeWhere(scope),
      },
      include: {
        supplier: true,
        shop: { select: { shop_name: true } },
        details: {
          include: {
            product: {
              include: {
                category: { select: { category_name: true } },
                subcategory: { select: { subcategory_name: true } },
              },
            },
          },
        },
      },
      orderBy: {
        purchase_id: 'desc',
      },
    })

    return purchases.map<PurchaseReportRow>((p) => ({
      id: p.purchase_id,
      ref: String(p.purchase_order_number ?? ''),
      supplier: p.supplier?.supplier_name ?? (p as any).supplier_name ?? '',
      date: p.datetime.toISOString().split('T')[0],
      items: p.details.map((d) => {
        // a product deleted since the purchase still shows, from what the purchase line recorded
        const prod: any = d.product ?? { product_code: (d as any).product_code ?? '', product_name: (d as any).product_name ?? 'Deleted product', barcode: '', category_id: 0, packet_size: 0, measurement_units: '' }
        const packetSize = Number(prod.packet_size) || 0
        const qtyAsNumber = Number(d.qty)                     // Convert to number
        
        // Check if quantity is multiple of packet size (whole packets)
        const isWholePackets = packetSize > 0 && qtyAsNumber % packetSize === 0
        const displayQty = isWholePackets ? (qtyAsNumber / packetSize) : qtyAsNumber
        const displayUnit = isWholePackets ? 'packet' : (prod.measurement_units || 'pcs')
        
        const price = Number(d.unit_price)  // Convert to number
        const total = Number(d.sub_total)   // Convert to number
        
        return {
          code: prod.product_code || '',
          barcode: prod.barcode || '',
          name: prod.product_name || '',
          categoryId: prod.category_id || 0,
          category: prod.category?.category_name || 'Uncategorised',
          subcategory: prod.subcategory?.subcategory_name || '',
          unit: displayUnit,
          price: price,
          qty: displayQty,
          total: total,
        }
      }),
      grandTotal: Number(p.grand_total),  // Convert to number
      shopName: p.shop?.shop_name,
    }))
  } catch (error) {
    console.error('Error fetching purchase report:', error)
    return []
  }
}