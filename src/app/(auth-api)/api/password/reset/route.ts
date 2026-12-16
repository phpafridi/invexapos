import { NextResponse } from "next/server";
import { notifyUser } from "@/lib/realtime/notify";
import { hash } from "bcrypt";
import { rawPrisma } from "@/lib/prisma";
import { getClientIp } from "@/lib/loginRateLimit";
import { userForToken, hashToken } from "@/lib/security/reset";
import { checkPassword } from "@/lib/security/policy";
import { emailCustomer } from "@/lib/billing/email";

export const dynamic = "force-dynamic";

// GET ?token= → is the link still valid (for the page to show the form or "expired")
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") || "";
  const user = await userForToken(token);
  return NextResponse.json({ success: true, data: { valid: Boolean(user), email: user ? user.email.replace(/^(.{2}).*(@.*)$/, "$1•••$2") : null } });
}

// body: { token, password }
export async function POST(req: Request) {
  const ip = getClientIp(req.headers as any);
  const b = await req.json().catch(() => ({}));
  const user = await userForToken(String(b.token || ""));
  if (!user) return NextResponse.json({ success: false, error: "This link has expired or was already used. Ask for a new one." }, { status: 400 });
  const bad = await checkPassword(String(b.password || ""), { email: user.email, name: user.name });
  if (bad) return NextResponse.json({ success: false, error: bad }, { status: 400 });
  await rawPrisma.$transaction([
    rawPrisma.user.update({ where: { id: user.id }, data: { password: await hash(String(b.password), 10), password_changed_at: new Date(), session_version: { increment: 1 } } }),
    rawPrisma.tbl_password_reset.update({ where: { token_hash: hashToken(String(b.token)) }, data: { used_at: new Date() } }),
    rawPrisma.tbl_login_attempt.deleteMany({ where: { email: user.email, success: false } }), // unlock
  ]);
  notifyUser(user.id); // logged-in devices log out at once
  await emailCustomer(user.email, { subject: "Your password was changed", text: `Your password was just changed (network ${ip}). Everyone logged in with your account was logged out.\nIf this was not you, contact your shop owner or provider immediately.\n` });
  return NextResponse.json({ success: true });
}
