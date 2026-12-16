'use server'

import { prisma } from '@/lib/prisma'
import { revalidatePath } from 'next/cache'
import { supplierVisibilityWhere, assertCanModifyRecord } from '@/lib/syncSettings'
import { guardDelete, logDelete, isInUse, asResult } from '@/lib/secureDelete'

async function run(id: number, reason?: string) {
  const g = await guardDelete('action:delete-supplier', reason)
  const supplier = await prisma.tbl_supplier.findFirst({
    where: { supplier_id: id, ...supplierVisibilityWhere(g.scope) },
  })
  if (!supplier) {
    throw new Error('Supplier not found or belongs to another franchise')
  }
  assertCanModifyRecord(g.scope, supplier.shop_id)

  const bills = await prisma.tbl_purchase.count({ where: { supplier_id: id } })
  if (bills > 0) throw new Error(`${supplier.supplier_name} has ${bills} purchase invoice(s) — a supplier with purchase history can't be deleted.`)

  try {
    await prisma.tbl_supplier.delete({ where: { supplier_id: id } })
  } catch (e) {
    if (isInUse(e)) throw new Error(`${supplier.supplier_name} is used in other records and can't be deleted.`)
    throw e
  }
  await logDelete(g, 'supplier', id, `supplier ${supplier.supplier_name}`, supplier.shop_id)

  revalidatePath('/dashboard/manage-purchase/supplier/manage-supplier')
}

export async function DeleteSupplier(id: number, reason?: string) {
    return asResult(() => run(id, reason))
}
