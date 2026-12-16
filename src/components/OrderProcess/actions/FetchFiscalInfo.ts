'use server'

import QRCode from 'qrcode'
import { prisma } from '@/lib/prisma'
import { getShopScope, scopeWhere } from '@/lib/getShopScope'
import { fbrEnabled } from '@/lib/fbr/guard'
import { fiscalInfoForOrder } from '@/lib/fbr/service'

export type FiscalInfo = { status: 'pending' | 'failed' | 'submitted'; invoiceNumber: string | null; qrDataUrl: string | null; protocol: 'di' | 'ims' | 'pra' }

/** DI spec section 6: QR code version 2 (25×25 modules). Level M fits the 22-digit NTN number; a 28-digit CNIC number may need level L. */
async function qrV2(text: string): Promise<string> {
  try { return await QRCode.toDataURL(text, { version: 2, errorCorrectionLevel: 'M', margin: 1, width: 240 }) }
  catch { return QRCode.toDataURL(text, { version: 2, errorCorrectionLevel: 'L', margin: 1, width: 240 }) }
}

/** FBR fiscal number (+ QR image) for a sale, for receipts. Null when the customer does not use FBR or the sale was never queued. */
export default async function FetchFiscalInfo(orderId: number): Promise<FiscalInfo | null> {
  try {
    if (!orderId || !(await fbrEnabled())) return null
    const scope = await getShopScope()
    const ok = await prisma.tbl_order.findFirst({ where: { order_id: orderId, ...scopeWhere(scope) }, select: { order_id: true, shop_id: true } })
    if (!ok) return null
    const f = await fiscalInfoForOrder(orderId)
    if (!f) return null
    const setting = await prisma.tbl_fbr_setting.findUnique({ where: { shop_id: ok.shop_id }, select: { protocol: true } })
    const qrDataUrl = f.status === 'submitted' && f.invoiceNumber ? await qrV2(f.invoiceNumber) : null
    return { status: f.status as FiscalInfo['status'], invoiceNumber: f.invoiceNumber, qrDataUrl, protocol: setting?.protocol === 'ims' ? 'ims' : setting?.protocol === 'pra' ? 'pra' : 'di' }
  } catch {
    return null
  }
}
