import { ensureSettings } from "@/lib/platformSettings";
import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { getGateway } from "@/lib/billing/gateways";
import { markPaymentPaid } from "@/lib/billing/service";
import { alertPlatform } from "@/lib/billing/email";
import { appUrl } from "@/lib/appUrl";

export const dynamic = "force-dynamic";

/**
 * Payment gateway callbacks (server-to-server notifications AND the customer's browser coming back).
 * Nothing here is trusted until the gateway adapter has verified it (signature, or a direct inquiry
 * to the gateway). Only then is the payment marked paid — idempotently, so retries are harmless.
 */
async function handle(req: Request, params: Promise<{ gateway: string }>) {
  await ensureSettings();
  const { gateway: id } = await params;
  const gateway = getGateway(id);
  if (!gateway || gateway.id === "manual") return NextResponse.json({ success: false, error: "Unknown gateway" }, { status: 404 });

  const rawBody = req.method === "GET" ? "" : await req.text();
  const query = new URL(req.url).searchParams;

  let verified;
  try {
    verified = await gateway.verifyCallback({ method: req.method, headers: req.headers, rawBody, query });
  } catch (e) {
    console.error(`[webhook:${id}] verification error`, e);
    await alertPlatform(`${id} callback could not be verified`, `Error: ${e instanceof Error ? e.message : String(e)}\nCheck the gateway credentials and that the gateway can reach your server.`);
    return NextResponse.json({ success: false, error: "Could not verify" }, { status: 502 });
  }
  if (!verified) {
    console.warn(`[webhook:${id}] rejected unverifiable callback`);
    return NextResponse.json({ success: false, error: "Invalid callback" }, { status: 400 });
  }

  let outcome = "failed";
  if (verified.paid) {
    const r = await markPaymentPaid({
      reference: verified.reference, gatewayTxnId: verified.txnId, payload: verified.raw,
      confirmedBy: `system:webhook:${id}`, paidAmount: verified.amount,
    });
    outcome = r.ok ? "paid" : "failed";
    if (!r.ok) {
      console.error(`[webhook:${id}] ${verified.reference}: ${r.error}`);
      await alertPlatform(`Paid ${id} payment NOT applied: ${verified.reference}`, `The gateway says this was paid, but it could not be applied: ${r.error}\nCheck it in the Payments tab and record it manually if needed.`);
    }
  } else {
    // only a still-pending payment can be failed; a paid one is never downgraded
    await rawPrisma.tbl_payment.updateMany({ where: { reference: verified.reference, status: "pending", gateway: id }, data: { status: "failed", gateway_payload: verified.raw as any } });
  }

  if (verified.browserReturn) {
    return NextResponse.redirect(`${appUrl()}/account/billing?${outcome}=${encodeURIComponent(verified.reference)}`, 303);
  }
  return NextResponse.json({ success: true, status: outcome });
}

export async function POST(req: Request, ctx: { params: Promise<{ gateway: string }> }) { return handle(req, ctx.params); }
export async function GET(req: Request, ctx: { params: Promise<{ gateway: string }> }) { return handle(req, ctx.params); }
