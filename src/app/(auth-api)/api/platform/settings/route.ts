import { NextResponse } from "next/server";
import { requirePlatformAdmin } from "@/lib/apiGuards";
import { listSettings, saveSettings, SERVER_ONLY_KEYS, platformLoginSlug, setting } from "@/lib/platformSettings";
import { sendPlatformEmail, platformMailConfigured } from "@/lib/billing/email";

export const dynamic = "force-dynamic";

// Platform → Settings. Everything from .env except what the server needs before it can reach the database.
export async function GET() {
  const admin = await requirePlatformAdmin();
  if (admin instanceof NextResponse) return admin;
  const db = process.env.DATABASE_URL || "";
  const server = SERVER_ONLY_KEYS.map((k) => ({
    key: k,
    value: k === "DATABASE_URL" ? db.replace(/\/\/([^:@]+):[^@]*@/, "//$1:••••@") : k === "NEXTAUTH_SECRET" ? (process.env.NEXTAUTH_SECRET ? "set (hidden)" : "NOT SET") : process.env[k] || "",
  }));
  return NextResponse.json({ success: true, data: { settings: await listSettings(), server, platform_login: `/login/${platformLoginSlug()}` } });
}

// body: { values: { KEY: value }, clear?: [KEY] }  — blank secret = keep; blank normal value = use .env
export async function PATCH(req: Request) {
  const admin = await requirePlatformAdmin();
  if (admin instanceof NextResponse) return admin;
  const b = await req.json().catch(() => ({}));
  try {
    const r = await saveSettings(b.values || {}, admin.email || "platform", { clear: Array.isArray(b.clear) ? b.clear : [] });
    return NextResponse.json({ success: true, data: { saved: r.saved, platform_login: `/login/${platformLoginSlug()}` } });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "Could not save" }, { status: 400 });
  }
}

// body: { action: 'test_email', to }
export async function POST(req: Request) {
  const admin = await requirePlatformAdmin();
  if (admin instanceof NextResponse) return admin;
  const b = await req.json().catch(() => ({}));
  if (b.action !== "test_email") return NextResponse.json({ success: false, error: "Unknown action" }, { status: 400 });
  const to = String(b.to || setting("PLATFORM_ALERT_EMAIL") || admin.email || "").trim();
  if (!platformMailConfigured()) return NextResponse.json({ success: false, error: "Fill in SMTP server, username and password first, then Save." }, { status: 400 });
  try {
    await sendPlatformEmail(to, `${setting("APP_NAME") || "Invexa"}: test email`, "This is a test from Platform → Settings. Your email settings work.");
    return NextResponse.json({ success: true, data: { to } });
  } catch (e) {
    return NextResponse.json({ success: false, error: `Sending failed: ${e instanceof Error ? e.message : e}` }, { status: 400 });
  }
}
