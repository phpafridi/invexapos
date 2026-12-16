import { ensureSettings } from "@/lib/platformSettings";
import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { requireTenantAdmin } from "@/lib/apiGuards";
import { saveProof, MAX_PROOF_BYTES } from "@/lib/billing/proof";
import { alertPlatform, proofReceivedMessage } from "@/lib/billing/email";
import { appUrl } from "@/lib/appUrl";

export const dynamic = "force-dynamic";

/**
 * Customer uploads the screenshot of their transfer for a pending transfer payment.
 * multipart/form-data: reference, file, account_id (which of our accounts they paid into), txn (optional transaction id)
 */
export async function POST(req: Request) {
  await ensureSettings();
  try {
    const who = await requireTenantAdmin();
    if (who instanceof NextResponse) return who;
    const form = await req.formData();
    const reference = String(form.get("reference") || "");
    const file = form.get("file");
    const txn = String(form.get("txn") || "").trim().slice(0, 120);
    const accountId = Number(form.get("account_id")) || null;
    if (!(file instanceof Blob) || file.size === 0) return NextResponse.json({ success: false, error: "Please choose the screenshot of your payment." }, { status: 400 });
    if (file.size > MAX_PROOF_BYTES) return NextResponse.json({ success: false, error: "The file is too big (max 5 MB)." }, { status: 400 });

    const payment = await rawPrisma.tbl_payment.findFirst({ where: { reference, tenant_id: who.tenantId, gateway: "manual" }, include: { tenant: true } });
    if (!payment) return NextResponse.json({ success: false, error: "Payment not found." }, { status: 404 });
    if (payment.status !== "pending") return NextResponse.json({ success: false, error: `This payment is already ${payment.status}.` }, { status: 400 });

    if (txn) {
      // the same bank / wallet transaction cannot pay for two invoices
      const used = await rawPrisma.tbl_payment.findFirst({ where: { reference: { not: reference }, status: { in: ["paid", "pending"] }, OR: [{ gateway_txn_id: txn }, { proof_note: txn }] }, select: { reference: true } });
      if (used) return NextResponse.json({ success: false, error: `This transaction ID was already used for payment ${used.reference}. Please check it, or leave it empty and just upload the screenshot.` }, { status: 409 });
    }
    const account = accountId && accountId > 0 ? await rawPrisma.tbl_payment_account.findUnique({ where: { payment_account_id: accountId } }) : null;
    const name = await saveProof(who.tenantId, reference, Buffer.from(await file.arrayBuffer()));
    await rawPrisma.tbl_payment.update({
      where: { payment_id: payment.payment_id },
      data: { proof_file: name, proof_uploaded_at: new Date(), proof_note: txn || payment.proof_note, payment_account_id: account?.payment_account_id ?? null },
    });
    await rawPrisma.tbl_subscription_event.create({ data: { tenant_id: who.tenantId, type: "payment_proof", message: `Screenshot uploaded for ${reference}`, actor: who.email } });
    const m = proofReceivedMessage(payment.tenant, { reference, amount: Number(payment.amount), account: account ? `${account.provider} ${account.account_number}` : null, note: txn || null }, appUrl());
    await alertPlatform(m.subject, m.text);
    return NextResponse.json({ success: true });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "Upload failed" }, { status: 400 });
  }
}

/** The accounts the customer can pay into (to show again when they come back to upload a screenshot later). */
export async function GET() {
  await ensureSettings();
  const who = await requireTenantAdmin();
  if (who instanceof NextResponse) return who;
  const { activePayAccounts } = await import("@/lib/billing/gateways/manual");
  return NextResponse.json({ success: true, data: await activePayAccounts() });
}
