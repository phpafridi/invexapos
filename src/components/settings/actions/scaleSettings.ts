'use server'
// Settings → Shop Details → Weighing Scale: how this shop's scale writes its barcodes, and which product each scale
// item code (PLU) is. The sale screens read these to turn a scanned scale label into the right product, weight and price.
import { prisma } from '@/lib/prisma'
import { getShopScope, scopeShopIdForWrite, assertShopInTenant } from '@/lib/getShopScope'
import { sessionHasPermission } from '@/lib/serverPermissions'
import { logActivity } from '@/lib/auditLog'
import { parseScaleSettings, type ScaleSettings } from '@/lib/scaleBarcode'

type R<T> = { success: true; data: T } | { success: false; message: string }
const fail = (e: unknown): { success: false; message: string } => ({ success: false, message: e instanceof Error ? e.message : String(e) })
const PERM = '/dashboard/settings/business-profile'

export type ScaleProduct = { product_id: number; name: string; code: string; unit: string; price: number; category: string; scale_code: string }

async function shopFor(shopId?: number | null): Promise<number> {
  const scope = await getShopScope()
  return scope.isSuperAdmin && shopId ? assertShopInTenant(shopId) : scopeShopIdForWrite(scope)
}

/** For the sale screens (any signed-in staff): this shop's scale settings. */
export async function getScaleSettings(shopId?: number | null): Promise<R<ScaleSettings>> {
  try {
    const sid = await shopFor(shopId)
    const p = await prisma.tbl_business_profile.findFirst({ where: { shop_id: sid }, select: { scale_barcode: true } })
    return { success: true, data: parseScaleSettings(p?.scale_barcode) }
  } catch (e) { return fail(e) }
}

/** Settings tab: the settings plus the products, with their scale codes. */
export async function getScaleSetup(): Promise<R<{ settings: ScaleSettings; products: ScaleProduct[] }>> {
  try {
    if (!(await sessionHasPermission(PERM, 'admin'))) throw new Error('Only the owner or manager can change scale settings.')
    const sid = await shopFor()
    const p = await prisma.tbl_business_profile.findFirst({ where: { shop_id: sid }, select: { scale_barcode: true } })
    const rows = await prisma.tbl_product.findMany({
      where: { status: 1 },
      orderBy: { product_name: 'asc' },
      take: 3000,
      select: { product_id: true, product_name: true, product_code: true, measurement_units: true, scale_code: true, category: { select: { category_name: true } }, prices: { where: { shop_id: sid }, select: { selling_price: true }, take: 1 } },
    })
    return {
      success: true,
      data: {
        settings: parseScaleSettings(p?.scale_barcode),
        products: rows.map(r => ({ product_id: r.product_id, name: r.product_name, code: r.product_code, unit: r.measurement_units || '', price: Number(r.prices[0]?.selling_price || 0), category: r.category?.category_name || '', scale_code: r.scale_code || '' })),
      },
    }
  } catch (e) { return fail(e) }
}

export async function saveScaleSettings(input: Partial<ScaleSettings>): Promise<R<ScaleSettings>> {
  try {
    if (!(await sessionHasPermission(PERM, 'admin'))) throw new Error('Only the owner or manager can change scale settings.')
    const sid = await shopFor()
    const s = parseScaleSettings(input)
    const p = await prisma.tbl_business_profile.findFirst({ where: { shop_id: sid }, select: { business_profile_id: true } })
    if (!p) throw new Error('Save your shop details first (Business Profile tab).')
    await prisma.tbl_business_profile.update({ where: { business_profile_id: p.business_profile_id }, data: { scale_barcode: JSON.stringify(s) } })
    await logActivity({ action: 'settings.scale', entityType: 'shop', entityId: sid, description: `Weighing scale ${s.enabled ? 'on' : 'off'}: prefix ${s.prefixes}, item code ${s.codeLength} digits, ${s.value === 'price' ? `price (${s.priceDecimals} decimals)` : 'weight in grams'}` }).catch(() => {})
    return { success: true, data: s }
  } catch (e) { return fail(e) }
}

/** Links a product to a scale item code (empty = unlink). A code can belong to one product only. */
export async function setScaleCode(product_id: number, code: string): Promise<R<{ product_id: number; scale_code: string }>> {
  try {
    if (!(await sessionHasPermission(PERM, 'admin'))) throw new Error('Only the owner or manager can change scale settings.')
    const c = String(code || '').trim()
    if (c && !/^\d{1,6}$/.test(c)) throw new Error('A scale item code is digits only (up to 6), the same number as on the scale.')
    const norm = c.replace(/^0+/, '')
    if (c && !norm) throw new Error('The scale item code can\'t be all zeros.')
    const prod = await prisma.tbl_product.findFirst({ where: { product_id }, select: { product_id: true, product_name: true } })
    if (!prod) throw new Error('Product not found.')
    if (c) {
      const others = await prisma.tbl_product.findMany({ where: { scale_code: { not: null }, NOT: { product_id } }, select: { product_name: true, scale_code: true } })
      const clash = others.find(o => (o.scale_code || '').replace(/^0+/, '') === norm)
      if (clash) throw new Error(`Scale code ${c} is already ${clash.product_name}.`)
    }
    await prisma.tbl_product.update({ where: { product_id }, data: { scale_code: c || null } })
    await logActivity({ action: 'product.scale_code', entityType: 'product', entityId: product_id, description: c ? `${prod.product_name} → scale code ${c}` : `${prod.product_name}: scale code removed` }).catch(() => {})
    return { success: true, data: { product_id, scale_code: c } }
  } catch (e) { return fail(e) }
}
