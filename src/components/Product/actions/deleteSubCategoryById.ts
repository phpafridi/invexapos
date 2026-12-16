'use server';

import { prisma } from '@/lib/prisma';
import { assertCanModifyRecord } from '@/lib/syncSettings';
import { guardDelete, logDelete, isInUse, asResult } from '@/lib/secureDelete';

async function run(id: number, reason?: string) {
    const g = await guardDelete('action:manage-subcategory', reason);

    const row = await prisma.tbl_subcategory.findUnique({ where: { subcategory_id: id } });
    if (!row) throw new Error('Sub category not found');
    assertCanModifyRecord(g.scope, row.shop_id);

    const used = await prisma.tbl_product.count({ where: { subcategory_id: id } });
    if (used > 0) throw new Error(`${used} product(s) are in this sub category — move them first.`);

    try {
        await prisma.tbl_subcategory.delete({ where: { subcategory_id: id } });
    } catch (e) {
        if (isInUse(e)) throw new Error('This sub category is still used by products or sales, so it can\'t be deleted.');
        throw e;
    }
    await logDelete(g, 'subcategory', id, `sub category ${row.subcategory_name}`, row.shop_id);
}

export async function deleteSubCategoryById(id: number, reason?: string) {
    return asResult(() => run(id, reason))
}
