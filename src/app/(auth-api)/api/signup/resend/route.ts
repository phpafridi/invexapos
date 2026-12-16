import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { getClientIp } from "@/lib/loginRateLimit";
import { issueVerifyToken, verifyMessage } from "@/lib/emailVerify";
import { platformMailConfigured, sendPlatformEmail } from "@/lib/billing/email";
import { appUrl } from "@/lib/appUrl";

export const dynamic = "force-dynamic";

// "Send me the link again." Always answers the same way so it cannot be used to discover which emails are registered.
export async function POST(req: Request) {
  const generic = NextResponse.json({ success: true, message: "If that address is waiting for confirmation, we have sent the link again." });
  try {
    const ip = getClientIp(req.headers as any);
    const since = new Date(Date.now() - 60 * 60_000);
    const recent = await rawPrisma.tbl_login_attempt.count({ where: { email: "verify-resend", ip_address: ip, attempted_at: { gte: since } } });
    if (recent >= 5) return NextResponse.json({ success: false, error: "Too many requests. Try again later." }, { status: 429 });
    await rawPrisma.tbl_login_attempt.create({ data: { email: "verify-resend", ip_address: ip, success: true } });

    const b = await req.json().catch(() => ({}));
    const email = String(b.email || "").trim().toLowerCase();
    if (!email || !platformMailConfigured()) return generic;
    const t = await rawPrisma.tbl_tenant.findFirst({ where: { owner_email: email, email_verified_at: null } });
    if (t) {
      const m = verifyMessage(t.owner_name || t.business_name, `${appUrl()}/api/signup/verify?token=${issueVerifyToken(t.tenant_id)}`);
      await sendPlatformEmail(t.owner_email, m.subject, m.text).catch((e) => console.error("verify resend failed", e));
    }
  } catch (e) { console.error("verify resend error", e); }
  return generic;
}
