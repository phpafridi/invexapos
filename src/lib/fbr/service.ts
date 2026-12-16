import { prisma, rawPrisma } from '../prisma'
import * as core from './core'

export { MAX_ATTEMPTS, retryDelayMs } from './core'

/** Entry points used by the app. They bind the request's tenant-scoped client (and the unscoped one for platform lookups). */
export const queueSale = (orderId: number, opts: { sendNow?: boolean } = {}) => core.queueSaleWith(prisma, rawPrisma, orderId, opts)
export const queueReturn = (returnId: number, kind: 'return' | 'exchange') => core.queueReturnWith(prisma, rawPrisma, returnId, kind)
/** Cron: send everything that is due, across all customers. */
export const processDue = (limit = 100) => core.processDue(rawPrisma, limit)
/** Manual "try again" from the FBR screen (db = the caller's tenant-scoped client). */
export const retryFailed = (db: any, id: number) => core.retryFailed(db, rawPrisma, id)
/** "Check connection" (DI validate method — nothing is recorded at FBR). */
export const validateSetup = (shopId: number) => core.validateSetup(prisma, rawPrisma, shopId)

/** What a receipt needs for a sale: the fiscal number once FBR accepted it. */
export async function fiscalInfoForOrder(orderId: number): Promise<{ status: string; invoiceNumber: string | null } | null> {
  const row = await prisma.tbl_fbr_invoice.findUnique({ where: { source_key: `sale:${orderId}` }, select: { status: true, fbr_invoice_number: true } })
  return row ? { status: row.status, invoiceNumber: row.fbr_invoice_number } : null
}
