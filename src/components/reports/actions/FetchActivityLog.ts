'use server'

import { fetchActivityLog, type ActivityLogRow } from '@/lib/auditLog'
import { prisma } from '@/lib/prisma'
import { getShopScope } from '@/lib/getShopScope'
import { guardDelete, logDelete } from '@/lib/secureDelete'

export async function FetchActivityLog(filters: {
  shopId?: number
  action?: string
  userEmail?: string
  startDate?: string
  endDate?: string
  limit?: number
}): Promise<ActivityLogRow[]> {
  return fetchActivityLog(filters)
}

const KEEP_LOG_DAYS = 90

/**
 * Removes OLD activity log entries — Head Office only, with a reason. The last 90 days can never be cleared
 * (the log is the record of who deleted what), and clearing is itself written to the log.
 */
export async function ClearActivityLog(olderThanDays: number, reason?: string): Promise<{ success: true; deleted: number } | { success: false; error: string }> {
  try {
    const scope = await getShopScope()
    if (!scope.isSuperAdmin) throw new Error('Only Head Office can clear the activity log')
    const g = await guardDelete([], reason)
    const days = Math.floor(Number(olderThanDays))
    if (!(days >= KEEP_LOG_DAYS)) throw new Error(`Only entries older than ${KEEP_LOG_DAYS} days can be cleared.`)
    const result = await prisma.tbl_activity_log.deleteMany({ where: { created_at: { lt: new Date(Date.now() - days * 86400000) } } })
    await logDelete(g, 'activity_log', `older-than-${days}d`, `${result.count} activity log entries older than ${days} days`)
    return { success: true, deleted: result.count }
  } catch (e) { return { success: false, error: (e as Error).message } }
}
