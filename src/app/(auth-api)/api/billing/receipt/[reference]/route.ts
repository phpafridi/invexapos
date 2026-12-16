import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { requireTenantAdmin } from "@/lib/apiGuards";

export const dynamic = "force-dynamic";

// Receipt data for ONE paid payment of the logged-in customer (works while blocked, like the rest of /api/billing).
export async function GET(_req: Request, ctx: { params: Promise<{ reference: string }> }) {
  const who = await requireTenantAdmin();
  if (who instanceof NextResponse) return who;
  const { reference } = await ctx.params;
  const p = await rawPrisma.tbl_payment.findFirst({ where: { reference, tenant_id: who.tenantId, status: "paid" }, include: { plan: true, tenant: true } });
  if (!p) return NextResponse.json({ success: false, error: "Receipt not found" }, { status: 404 });
  return NextResponse.json({ success: true, data: {
    receipt_no: p.reference, business_name: p.tenant.business_name, owner_email: p.tenant.owner_email,
    plan: p.plan?.name ?? null, billing_cycle: p.billing_cycle, months: p.months, amount: Number(p.amount), currency: p.currency,
    gateway: p.gateway, transaction_id: p.gateway_txn_id, paid_at: p.paid_at, period_start: p.period_start, period_end: p.period_end,
  } });
}
