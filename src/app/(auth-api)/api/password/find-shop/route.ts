import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { getClientIp } from "@/lib/loginRateLimit";
import { emailCustomer, platformMailConfigured } from "@/lib/billing/email";
import { appUrl } from "@/lib/appUrl";
import { ensureSettings } from "@/lib/platformSettings";

export const dynamic = "force-dynamic";

// "I forgot my shop's login address": emails the login link(s) for that email. Same answer for every email.
export async function POST(req: Request) {
  await ensureSettings();
  const ip = getClientIp(req.headers as any);
  const hour = new Date(Date.now() - 3600_000);
  if ((await rawPrisma.tbl_login_attempt.count({ where: { email: "findshop", ip_address: ip, attempted_at: { gte: hour } } })) >= 5)
    return NextResponse.json({ success: false, error: "Too many requests. Please try again in an hour." }, { status: 429 });
  await rawPrisma.tbl_login_attempt.create({ data: { email: "findshop", ip_address: ip, success: true } });
  const b = await req.json().catch(() => ({}));
  const email = String(b.email || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return NextResponse.json({ success: false, error: "Enter your email address." }, { status: 400 });
  if (!platformMailConfigured()) return NextResponse.json({ success: true, message: "Email is not set up on this system yet. Ask your provider for your shop's login address." });
  const user = await rawPrisma.user.findUnique({ where: { email }, select: { email: true, name: true, is_super_admin: true, shop_id: true, tenant_id: true, is_active: true } });
  if (user?.is_active && user.tenant_id) {
    const shops = await rawPrisma.tbl_shop.findMany({ where: user.is_super_admin ? { tenant_id: user.tenant_id, is_active: true } : { shop_id: user.shop_id ?? -1 }, select: { shop_name: true, login_slug: true, is_head_office: true } });
    const lines = shops.filter((s) => s.login_slug).map((s) => `• ${s.shop_name}${s.is_head_office ? " (owner)" : ""}: ${appUrl()}/login/${s.login_slug}`).join("\n");
    if (lines) await emailCustomer(user.email, { subject: "Your shop login address", text: `Assalam o Alaikum ${user.name || ""},\n\nHere is where you log in:\n${lines}\n\nTip: bookmark it, or add it to your phone's home screen.\n` });
  }
  return NextResponse.json({ success: true, message: "If this email has an account, we sent its login address. Check your inbox (and spam)." });
}
