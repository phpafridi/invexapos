'use server';

import { prisma } from '@/lib/prisma';
import { assertCanModifyRecord } from '@/lib/syncSettings';
import { guardDelete, logDelete, isInUse, asResult } from '@/lib/secureDelete';

async function run(id: number, reason?: string) {
    const g = await guardDelete([], reason);

    const row = await prisma.tbl_tax.findUnique({ where: { tax_id: id } });
    if (!row) throw new Error('Tax rule not found');
    assertCanModifyRecord(g.scope, row.shop_id);

    try {
        await prisma.tbl_tax.delete({ where: { tax_id: id } });
    } catch (e) {
        if (isInUse(e)) throw new Error('This tax rule is still used by products or sales, so it can\'t be deleted.');
        throw e;
    }
    await logDelete(g, 'tax', id, `tax rule ${row.tax_title}`, row.shop_id);
}

export async function deleteTaxRuleId(id: number, reason?: string) {
    return asResult(() => run(id, reason))
}
