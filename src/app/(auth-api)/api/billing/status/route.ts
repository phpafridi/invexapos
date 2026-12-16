import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { requireTenantAdmin } from "@/lib/apiGuards";
import { computeAccess } from "@/lib/billing/access";
import { availableGateways } from "@/lib/billing/gateways";

export const dynamic = "force-dynamic";

// Subscription overview for the logged-in customer. Works even while the account is blocked
// (the middleware allows /api/billing/*), because this is how a blocked owner gets to pay.
export async function GET() {
  const who = await requireTenantAdmin();
  if (who instanceof NextResponse) return who;

  const tenant = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: who.tenantId }, include: { plan: true } });
  if (!tenant) return NextResponse.json({ success: false, error: "Account not found" }, { status: 404 });

  const [plans, payments] = await Promise.all([
    rawPrisma.tbl_plan.findMany({ where: { is_active: true }, orderBy: { sort_order: "asc" } }),
    rawPrisma.tbl_payment.findMany({ where: { tenant_id: who.tenantId }, orderBy: { created_at: "desc" }, take: 20 }),
  ]);

  return NextResponse.json({
    success: true,
    data: {
      tenant: { business_name: tenant.business_name, status: tenant.status, is_demo: tenant.is_demo, buying: tenant.status === "trial" && !tenant.is_demo && Boolean(tenant.trial_ends_at) && tenant.trial_ends_at!.getTime() - tenant.created_at.getTime() < 120_000, billing_cycle: tenant.billing_cycle, current_period_end: tenant.current_period_end, trial_ends_at: tenant.trial_ends_at, plan: tenant.plan?.name ?? null, plan_code: tenant.plan?.plan_code ?? null },
      access: computeAccess(tenant),
      plans: plans.map((p) => ({ plan_code: p.plan_code, name: p.name, description: p.description, price_monthly: Number(p.price_monthly), price_semiannual: Number(p.price_semiannual), price_yearly: Number(p.price_yearly), max_shops: p.max_shops, max_users: p.max_users })),
      gateways: availableGateways(),
      payments: payments.map((p) => ({ reference: p.reference, amount: Number(p.amount), gateway: p.gateway, status: p.status, has_proof: Boolean(p.proof_file), reject_reason: p.reject_reason, billing_cycle: p.billing_cycle, created_at: p.created_at, paid_at: p.paid_at, period_end: p.period_end })),
    },
  });
}
