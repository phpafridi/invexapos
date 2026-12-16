'use server'

import { prisma } from '@/lib/prisma';
import { sharedOrOwnWhere, assertCanModifyRecord } from '@/lib/syncSettings';
import { guardDelete, logDelete, isInUse } from '@/lib/secureDelete';

export async function DeleteCustomer(CustomerCode: number, reason?: string) {
    try {
        const g = await guardDelete('action:delete-customer', reason)
        const scope = g.scope
        const customer = await prisma.tbl_customer.findFirst({
            where: { customer_code: CustomerCode, ...sharedOrOwnWhere(scope) },
        });

        if (!customer) {
            return { success: false, error: 'Customer not found or belongs to another franchise' };
        }
        assertCanModifyRecord(scope, customer.shop_id)

        const sales = await prisma.tbl_order.count({ where: { customer_id: customer.customer_id } })
        if (sales > 0) {
            return { success: false, error: `${customer.customer_name} has ${sales} sale(s) — a customer with sales history can't be deleted (it would break invoices and dues).` };
        }

        try {
            await prisma.tbl_customer.delete({ where: { customer_id: customer.customer_id } });
        } catch (e) {
            if (isInUse(e)) return { success: false, error: `${customer.customer_name} is used in other records (ledger, orders…) and can't be deleted.` };
            throw e
        }
        await logDelete(g, 'customer', customer.customer_id, `customer ${customer.customer_name} (${customer.phone || customer.customer_code})`, customer.shop_id)

        return { success: true };
    } catch (error) {
        return { success: false, error: (error as Error).message };
    }
}
