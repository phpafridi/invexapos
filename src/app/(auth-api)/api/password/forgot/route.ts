import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { getClientIp } from "@/lib/loginRateLimit";
import { issueResetToken, RESET_MINUTES } from "@/lib/security/reset";
import { emailCustomer, platformMailConfigured } from "@/lib/billing/email";
import { appUrl } from "@/lib/appUrl";
import { ensureSettings } from "@/lib/platformSettings";

export const dynamic = "force-dynamic";

const GENERIC = "If this email has an account, a reset link is on its way. Check your inbox (and spam) in a minute.";

// "Forgot password": always the same answer, so nobody can find out which emails have accounts.
export async function POST(req: Request) {
  await ensureSettings();
  const ip = getClientIp(req.headers as any);
  const b = await req.json().catch(() => ({}));
  const email = String(b.email || "").trim().toLowerCase();
  const hour = new Date(Date.now() - 3600_000);
  const fromIp = await rawPrisma.tbl_login_attempt.count({ where: { email: "forgot", ip_address: ip, attempted_at: { gte: hour } } });
  if (fromIp >= 5) return NextResponse.json({ success: false, error: "Too many requests. Please try again in an hour." }, { status: 429 });
  await rawPrisma.tbl_login_attempt.create({ data: { email: "forgot", ip_address: ip, success: true } });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return NextResponse.json({ success: false, error: "Enter your email address." }, { status: 400 });
  if (!platformMailConfigured()) return NextResponse.json({ success: true, message: "Email is not set up on this system yet. Ask your shop owner (or the provider) to set a new password for you." });

  const user = await rawPrisma.user.findUnique({ where: { email } });
  if (user && user.is_active && user.password) {
    const recent = await rawPrisma.tbl_password_reset.count({ where: { user_id: user.id, created_at: { gte: hour } } });
    if (recent < 3) {
      const token = await issueResetToken(user.id, ip);
      await emailCustomer(user.email, {
        subject: "Reset your password",
        text: `Assalam o Alaikum ${user.name || ""},\n\nSomeone (hopefully you) asked to reset the password for ${user.email}.\nSet a new password here (works once, for ${RESET_MINUTES} minutes):\n\n${appUrl()}/reset-password?token=${token}\n\nIf you did not ask for this, ignore this email — your password stays the same.\n`,
      });
    }
  }
  return NextResponse.json({ success: true, message: GENERIC });
}
