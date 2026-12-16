import { ensureSettings } from "@/lib/platformSettings";
import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { requireTenantAdmin } from "@/lib/apiGuards";
import { createPendingPayment } from "@/lib/billing/service";
import { getGateway } from "@/lib/billing/gateways";
import { appUrl } from "@/lib/appUrl";

export const dynamic = "force-dynamic";

/**
 * Starts a payment. The browser sends only {plan_code, cycle, gateway}; the amount is always read
 * from the plan on the server, so it cannot be tampered with.
 */
export async function POST(req: Request) {
  await ensureSettings();
  try {
    const who = await requireTenantAdmin();
    if (who instanceof NextResponse) return who;
    const body = await req.json().catch(() => ({}));
    const gateway = getGateway(String(body.gateway || ""));
    if (!gateway || !gateway.configured()) return NextResponse.json({ success: false, error: "That payment method is not available" }, { status: 400 });

    const tenant = await rawPrisma.tbl_tenant.findUniqueOrThrow({ where: { tenant_id: who.tenantId } });
    const payment = await createPendingPayment({
      tenantId: who.tenantId, planCode: String(body.plan_code || ""), cycle: String(body.cycle || ""),
      gateway: gateway.id, createdBy: who.email, proofNote: body.proof_note ? String(body.proof_note) : null,
    });
    const action = await gateway.createCheckout({
      reference: payment.reference, amount: Number(payment.amount),
      description: `Invexa subscription (${payment.billing_cycle})`,
      customer: { email: tenant.owner_email, phone: tenant.owner_phone, name: tenant.owner_name }, baseUrl: appUrl(),
    });
    return NextResponse.json({ success: true, data: { reference: payment.reference, amount: Number(payment.amount), action } });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "Could not start payment" }, { status: 400 });
  }
}

/** Customer attaches their transfer's transaction id to a pending manual payment so the admin can match it. */
export async function PUT(req: Request) {
  const who = await requireTenantAdmin();
  if (who instanceof NextResponse) return who;
  const body = await req.json().catch(() => ({}));
  const note = String(body.proof_note || "").trim().slice(0, 500);
  if (!note) return NextResponse.json({ success: false, error: "Please enter your transaction ID" }, { status: 400 });
  const r = await rawPrisma.tbl_payment.updateMany({
    where: { reference: String(body.reference || ""), tenant_id: who.tenantId, status: "pending", gateway: "manual" },
    data: { proof_note: note },
  });
  return r.count ? NextResponse.json({ success: true }) : NextResponse.json({ success: false, error: "Payment not found" }, { status: 404 });
}
