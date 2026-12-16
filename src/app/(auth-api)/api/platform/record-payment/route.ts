import { NextResponse } from "next/server";
import { requirePlatformAdmin } from "@/lib/apiGuards";
import { createPendingPayment, markPaymentPaid } from "@/lib/billing/service";

export const dynamic = "force-dynamic";

// "Mark as paid": the admin received money outside the app (cash, bank, Easypaisa to your own number).
// Creates the invoice and confirms it in one step, so the customer is activated immediately.
export async function POST(req: Request) {
  try {
    const admin = await requirePlatformAdmin();
    if (admin instanceof NextResponse) return admin;
    const b = await req.json().catch(() => ({}));
    const channel = ["cash", "bank_transfer", "manual"].includes(b.channel) ? b.channel : "manual";
    const p = await createPendingPayment({ tenantId: Number(b.tenant_id), planCode: String(b.plan_code || ""), cycle: String(b.cycle || ""), gateway: channel, createdBy: admin.email, proofNote: b.note ? String(b.note) : null });
    const r = await markPaymentPaid({ reference: p.reference, gatewayTxnId: b.txn_id ? String(b.txn_id).slice(0, 120) : null, confirmedBy: admin.email });
    return r.ok ? NextResponse.json({ success: true, data: { reference: p.reference } }) : NextResponse.json({ success: false, error: r.error }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
  }
}
