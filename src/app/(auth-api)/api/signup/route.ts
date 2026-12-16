import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { provisionTenant } from "@/lib/billing/provision";
import { demoHours } from "@/lib/demo";
import { ensureSettings, setting, settingNum, settingOn } from "@/lib/platformSettings";
import { getClientIp } from "@/lib/loginRateLimit";
import { checkSignup, GUARD_MESSAGES } from "@/lib/signupGuard";
import { platformMailConfigured, sendPlatformEmail } from "@/lib/billing/email";
import { appUrl } from "@/lib/appUrl";
import { issueVerifyToken, verifyMessage } from "@/lib/emailVerify";

export const dynamic = "force-dynamic";

// Self-service signup: creates a customer account on a free trial. Public, so it is rate-limited per IP.
export async function POST(req: Request) {
  try {
    await ensureSettings();
    if (setting("SIGNUP_ENABLED") === "false") return NextResponse.json({ success: false, error: "New signups are closed right now. Please contact us." }, { status: 403 });
    const ip = getClientIp(req.headers as any);
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const recent = await rawPrisma.tbl_login_attempt.count({ where: { email: "signup", ip_address: ip, attempted_at: { gte: since } } });
    if (recent >= settingNum("SIGNUPS_PER_IP_HOUR", 5, 1, 1000)) return NextResponse.json({ success: false, error: "Too many signups from this network. Please try again later." }, { status: 429 });
    await rawPrisma.tbl_login_attempt.create({ data: { email: "signup", ip_address: ip, success: true } });

    const b = await req.json().catch(() => ({}));
    const g = checkSignup({ honeypot: b.website, token: b.token, email: b.email });
    if (!g.ok) return NextResponse.json({ success: false, error: GUARD_MESSAGES[g.reason] }, { status: 400 });
    const domain = String(b.email || "").split("@")[1]?.trim().toLowerCase() || "";
    const blocked = setting("BLOCKED_EMAIL_DOMAINS").toLowerCase().split(/[\s,]+/).filter(Boolean);
    if (domain && blocked.some((d) => domain === d || domain.endsWith("." + d))) return NextResponse.json({ success: false, error: GUARD_MESSAGES.disposable_email }, { status: 400 });
    // One demo per person: the same email (checked inside provisionTenant) or mobile number cannot start another one.
    const phoneDigits = String(b.phone || "").replace(/\D/g, "").replace(/^92/, "0");
    if (phoneDigits.length >= 10) {
      const owners = await rawPrisma.tbl_tenant.findMany({ where: { owner_phone: { not: null } }, select: { owner_phone: true } });
      if (owners.some((o) => (o.owner_phone || "").replace(/\D/g, "").replace(/^92/, "0") === phoneDigits)) {
        return NextResponse.json({ success: false, code: "ALREADY_REGISTERED", error: "This mobile number already has an account. Log in to choose a plan (your demo can only be used once)." }, { status: 400 });
      }
    }
    // Chose a plan on the home page → a real account that goes straight to payment (no demo, no sample data, no trial).
    const buyPlan = b.plan_code ? await rawPrisma.tbl_plan.findFirst({ where: { plan_code: String(b.plan_code), is_active: true }, select: { plan_code: true } }) : null;
    const r = await provisionTenant({
      business_name: String(b.business_name || ""), owner_name: b.owner_name ? String(b.owner_name) : null,
      owner_email: String(b.email || ""), owner_phone: b.phone ? String(b.phone) : null, password: String(b.password || ""),
      plan_code: buyPlan?.plan_code || "starter", actor: "system:signup", business_type: b.business_type, is_demo: !buyPlan, trial_hours: buyPlan ? 0 : demoHours(), one_shop: true,
      email_verified: !platformMailConfigured() || setting("REQUIRE_EMAIL_VERIFY") === "false",
      fbr_enabled: settingOn("DEFAULT_FBR"), instalments_enabled: b.instalments === true || settingOn("DEFAULT_INSTALMENTS"), ingredient_stock: typeof b.ingredient_stock === "boolean" ? b.ingredient_stock : undefined, // with no mail server there is no way to verify, so do not lock customers out
    });
    const needsVerification = platformMailConfigured() && setting("REQUIRE_EMAIL_VERIFY") !== "false";
    if (needsVerification) {
      const m = verifyMessage(r.tenant.owner_name || r.tenant.business_name, `${appUrl()}/api/signup/verify?token=${issueVerifyToken(r.tenant.tenant_id)}`);
      try { await sendPlatformEmail(r.tenant.owner_email, m.subject, m.text); }
      catch (e) { console.error("verification email failed", e); } // the owner can use "resend" on the signup page
    }
    return NextResponse.json({ success: true, data: { login_email: r.tenant.owner_email, login_slug: r.loginSlug, trial_ends_at: r.trialEnds, needs_verification: needsVerification, buying: Boolean(buyPlan) } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Signup failed";
    if (/already registered/i.test(msg)) return NextResponse.json({ success: false, code: "ALREADY_REGISTERED", error: "This email already has an account. Log in to choose a plan (your demo can only be used once)." }, { status: 400 });
    return NextResponse.json({ success: false, error: msg }, { status: 400 });
  }
}
