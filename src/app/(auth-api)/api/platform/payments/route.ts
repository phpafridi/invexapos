import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/apiGuards";
import { markPaymentPaid } from "@/lib/billing/service";
import { emailCustomer, paymentConfirmedMessage, paymentRejectedMessage } from "@/lib/billing/email";
import { appUrl } from "@/lib/appUrl";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const admin = await requirePlatformAdmin();
  if (admin instanceof NextResponse) return admin;
  const sp = new URL(req.url).searchParams;
  const status = sp.get("status") || "";
  const rows = await rawPrisma.tbl_payment.findMany({
    // "pending" lists the ones with a screenshot (waiting for you) first
    where: status && status !== "all" ? { status } : {}, orderBy: status === "pending" ? [{ proof_uploaded_at: { sort: "desc", nulls: "last" } }, { created_at: "desc" }] : { created_at: "desc" }, take: 200,
    include: { tenant: { select: { business_name: true, owner_email: true, owner_phone: true } }, plan: { select: { name: true } } },
  });
  const accounts = new Map((await rawPrisma.tbl_payment_account.findMany()).map((a) => [a.payment_account_id, `${a.provider} · ${a.account_number}`]));
  return NextResponse.json({ success: true, data: rows.map((p) => ({ ...p, amount: Number(p.amount), has_proof: Boolean(p.proof_file), account_label: p.payment_account_id ? accounts.get(p.payment_account_id) ?? null : null, proof_file: undefined, gateway_payload: undefined })) });
}

/** Confirm (money received → activates the account) or reject a pending manual payment. */
export async function POST(req: Request) {
  try {
    const admin = await requirePlatformAdmin();
    if (admin instanceof NextResponse) return admin;
    const b = await req.json().catch(() => ({}));
    const reference = String(b.reference || "");
    if (b.action === "confirm") {
      const txn = b.txn_id ? String(b.txn_id).slice(0, 120) : null;
      if (txn) {
        const dup = await rawPrisma.tbl_payment.findFirst({ where: { reference: { not: reference }, status: "paid", gateway: "manual", gateway_txn_id: txn }, include: { tenant: { select: { business_name: true } } } });
        if (dup) return NextResponse.json({ success: false, error: `Careful: transaction ID "${txn}" was already confirmed for ${dup.reference} (${dup.tenant.business_name}). The same transfer cannot pay twice — check the screenshot, then reject this one.` }, { status: 409 });
      }
      const r = await markPaymentPaid({ reference, gatewayTxnId: b.txn_id ? String(b.txn_id).slice(0, 120) : null, confirmedBy: admin.email });
      if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: 400 });
      let emailed = false;
      if (!r.alreadyProcessed) {
        const p = await rawPrisma.tbl_payment.findUnique({ where: { reference }, include: { tenant: true, plan: { select: { name: true } } } });
        if (p) emailed = await emailCustomer(p.tenant.owner_email, paymentConfirmedMessage(p.tenant, { reference, amount: Number(p.amount), plan: p.plan?.name, cycle: p.billing_cycle, periodEnd: p.period_end }, appUrl()));
      }
      return NextResponse.json({ success: true, alreadyProcessed: r.alreadyProcessed, emailed });
    }
    if (b.action === "reject") {
      const reason = String(b.reason || "").trim().slice(0, 500);
      if (reason.length < 3) return NextResponse.json({ success: false, error: "Write the reason — the customer will see it in the email." }, { status: 400 });
      const r = await rawPrisma.tbl_payment.updateMany({ where: { reference, status: "pending" }, data: { status: "rejected", reject_reason: reason, confirmed_by: admin.email } });
      if (!r.count) return NextResponse.json({ success: false, error: "Payment is not pending" }, { status: 400 });
      const p = await rawPrisma.tbl_payment.findUnique({ where: { reference }, include: { tenant: true } });
      if (p) await rawPrisma.tbl_subscription_event.create({ data: { tenant_id: p.tenant_id, type: "payment_rejected", message: `Payment ${reference} rejected: ${reason}`, actor: admin.email } });
      const emailed = p ? await emailCustomer(p.tenant.owner_email, paymentRejectedMessage(p.tenant, { reference, amount: Number(p.amount) }, reason, appUrl())) : false;
      return NextResponse.json({ success: true, emailed });
    }
    return NextResponse.json({ success: false, error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
  }
}
