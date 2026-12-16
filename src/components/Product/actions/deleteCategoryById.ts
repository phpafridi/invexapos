'use server';

import { prisma } from '@/lib/prisma';
import { assertCanModifyRecord } from '@/lib/syncSettings';
import { guardDelete, logDelete, isInUse, asResult } from '@/lib/secureDelete';

async function run(id: number, reason?: string) {
    const g = await guardDelete('action:manage-category', reason);

    const row = await prisma.tbl_category.findUnique({ where: { category_id: id } });
    if (!row) throw new Error('Category not found');
    assertCanModifyRecord(g.scope, row.shop_id);

    const used = await prisma.tbl_product.count({ where: { category_id: id } });
    if (used > 0) throw new Error(`${used} product(s) are in this category — move them to another category first.`);

    try {
        await prisma.tbl_category.delete({ where: { category_id: id } });
    } catch (e) {
        if (isInUse(e)) throw new Error('This category is still used by products or sales, so it can\'t be deleted.');
        throw e;
    }
    await logDelete(g, 'category', id, `category ${row.category_name}`, row.shop_id);
}

export async function deleteCategoryById(id: number, reason?: string) {
    return asResult(() => run(id, reason))
}
