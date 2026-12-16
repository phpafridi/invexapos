'use server';

import { prisma } from '@/lib/prisma';
import { getShopScope } from '@/lib/getShopScope';
import { assertCanModifyRecord } from '@/lib/syncSettings';
import { guardDelete, logDelete, isInUse, asResult } from '@/lib/secureDelete';

/**
 * A product that was never sold / bought is deleted. One with history (sales, purchases, stock moves) is
 * DEACTIVATED instead — hidden from selling, but old invoices and reports stay correct.
 */
async function run(id: number, reason?: string): Promise<{ deactivated: boolean }> {
    const g = await guardDelete('action:delete-product', reason);

    const product = await prisma.tbl_product.findUnique({ where: { product_id: id } });
    if (!product) throw new Error('Product not found');

    const scope = await getShopScope();
    assertCanModifyRecord(scope, product.shop_id);

    const [sold, bought] = await Promise.all([
        prisma.tbl_order_details.count({ where: { product_id: id } }).catch(() => 0),
        prisma.tbl_purchase_product.count({ where: { product_id: id } }).catch(() => 0),
    ]);
    const deactivate = async () => {
        await prisma.tbl_product.update({ where: { product_id: id }, data: { status: 0 } });
        await logDelete(g, 'product', id, `product ${product.product_name} (${product.product_code}) — had history, so it was deactivated instead`, product.shop_id);
        return { deactivated: true };
    };
    if (sold > 0 || bought > 0) return deactivate();

    try {
        await prisma.$transaction([
            prisma.tbl_product_price.deleteMany({ where: { product_id: id } }),
            prisma.tbl_inventory.deleteMany({ where: { product_id: id, product_quantity: { lte: 0 } } }),
            prisma.tbl_product.delete({ where: { product_id: id } }),
        ]);
    } catch (e) {
        if (isInUse(e)) return deactivate();
        throw e;
    }
    await logDelete(g, 'product', id, `product ${product.product_name} (${product.product_code})`, product.shop_id);
    return { deactivated: false };
}

export async function deleteProductById(id: number, reason?: string) {
    return asResult(() => run(id, reason))
}
