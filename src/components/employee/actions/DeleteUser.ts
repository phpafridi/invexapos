'use server';

import { prisma } from '@/lib/prisma';
import { scopeWhere, canManageUsers } from '@/lib/getShopScope';
import { guardDelete, logDelete, asResult } from '@/lib/secureDelete';

async function run(email: string, reason?: string) {
    const g = await guardDelete('action:delete-employee', reason);
    if (!canManageUsers(g.scope)) {
        throw new Error('Only a franchise admin or Head Office can delete staff accounts');
    }
    if (email.toLowerCase() === g.email.toLowerCase()) throw new Error('You cannot delete your own account.');

    const user = await prisma.user.findFirst({ where: { email, ...scopeWhere(g.scope) } });
    if (!user) throw new Error('User not found or belongs to another franchise');
    if ((user.flag === '1' || user.is_super_admin) && !g.scope.isSuperAdmin) {
        throw new Error('An owner / admin account can only be removed by Head Office.');
    }

    await prisma.user.delete({ where: { email } });
    await logDelete(g, 'user', user.id, `staff account ${user.name} (${user.email})`, user.shop_id);
}

export async function deleteUserById(email: string, reason?: string) {
    return asResult(() => run(email, reason))
}
