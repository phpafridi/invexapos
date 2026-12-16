import { NextResponse } from "next/server";
import { notifyUser } from "@/lib/realtime/notify";
import { getServerSession } from "next-auth";
import { compare, hash } from "bcrypt";
import QRCode from "qrcode";
import { authOptions } from "@/lib/auth";
import { rawPrisma } from "@/lib/prisma";
import { encryptSecret, decryptSecret } from "@/lib/fbr/secret";
import { newSecret, verifyTotp, otpauthUrl, newBackupCodes, useBackupCode } from "@/lib/security/totp";
import { checkPassword } from "@/lib/security/policy";
import { ensureSettings, setting, settingOn } from "@/lib/platformSettings";
import { emailCustomer } from "@/lib/billing/email";

export const dynamic = "force-dynamic";

async function me() {
  const s = await getServerSession(authOptions);
  const email = (s?.user as { email?: string } | undefined)?.email;
  if (!email) return null;
  return rawPrisma.user.findUnique({ where: { email } });
}
const required = (u: { is_platform_admin: boolean; tenant_id: number | null; is_super_admin: boolean; flag: string | null }) =>
  (u.is_platform_admin && settingOn("REQUIRE_2FA_PLATFORM")) || (!u.is_platform_admin && Boolean(u.tenant_id) && (u.is_super_admin || u.flag === "1") && settingOn("REQUIRE_2FA_OWNERS"));

// My security: two-step login, password, log out everywhere, recent logins.
export async function GET() {
  await ensureSettings();
  const u = await me();
  if (!u) return NextResponse.json({ success: false, error: "Please log in again." }, { status: 401 });
  let backupLeft = 0; try { backupLeft = JSON.parse(u.two_factor_backup || "[]").length; } catch {}
  const logins = await rawPrisma.tbl_login_attempt.findMany({ where: { email: u.email }, orderBy: { attempted_at: "desc" }, take: 12, select: { ip_address: true, success: true, attempted_at: true } });
  return NextResponse.json({ success: true, data: { email: u.email, two_factor_enabled: u.two_factor_enabled, backup_left: backupLeft, password_changed_at: u.password_changed_at, required: required(u), logins } });
}

export async function POST(req: Request) {
  await ensureSettings();
  const u = await me();
  if (!u || !u.password) return NextResponse.json({ success: false, error: "Please log in again." }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const bad = (m: string) => NextResponse.json({ success: false, error: m }, { status: 400 });
  const pwOk = async () => compare(String(b.password || ""), u.password!);

  switch (b.action) {
    case "start_2fa": {
      if (u.two_factor_enabled) return bad("Two-step login is already on.");
      const secret = newSecret();
      await rawPrisma.user.update({ where: { id: u.id }, data: { two_factor_secret: encryptSecret(secret) } });
      const url = otpauthUrl(secret, u.email, setting("APP_NAME") || "Invexa");
      return NextResponse.json({ success: true, data: { secret, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }) } });
    }
    case "enable_2fa": {
      const secret = decryptSecret(u.two_factor_secret);
      if (!secret) return bad("Start again: press “Turn on two-step login”.");
      if (!verifyTotp(secret, String(b.code || ""))) return bad("That code is not right. Type the 6 digits your app shows now.");
      const { codes, hashes } = newBackupCodes();
      await rawPrisma.user.update({ where: { id: u.id }, data: { two_factor_enabled: true, two_factor_backup: JSON.stringify(hashes) } });
      emailCustomer(u.email, { subject: "Two-step login turned on", text: "Two-step login was turned on for your account. From now on you need your phone's authenticator code to log in.\n" }).catch(() => {});
      return NextResponse.json({ success: true, data: { backup_codes: codes } });
    }
    case "disable_2fa": {
      if (required(u)) return bad("Two-step login is required for your account by the system owner.");
      if (!(await pwOk())) return bad("Wrong password.");
      const secret = decryptSecret(u.two_factor_secret);
      const code = String(b.code || "");
      if (!(secret && verifyTotp(secret, code)) && !useBackupCode(u.two_factor_backup, code)) return bad("Wrong code.");
      await rawPrisma.user.update({ where: { id: u.id }, data: { two_factor_enabled: false, two_factor_secret: null, two_factor_backup: null } });
      emailCustomer(u.email, { subject: "Two-step login turned off", text: "Two-step login was turned OFF for your account. If this was not you, change your password now.\n" }).catch(() => {});
      return NextResponse.json({ success: true });
    }
    case "backup_codes": {
      if (!u.two_factor_enabled) return bad("Turn on two-step login first.");
      if (!(await pwOk())) return bad("Wrong password.");
      const { codes, hashes } = newBackupCodes();
      await rawPrisma.user.update({ where: { id: u.id }, data: { two_factor_backup: JSON.stringify(hashes) } });
      return NextResponse.json({ success: true, data: { backup_codes: codes } });
    }
    case "change_password": {
      if (!(await pwOk())) return bad("Your current password is wrong.");
      const np = String(b.new_password || "");
      const problem = await checkPassword(np, { email: u.email, name: u.name });
      if (problem) return bad(problem);
      if (await compare(np, u.password)) return bad("Choose a password different from the current one.");
      await rawPrisma.user.update({ where: { id: u.id }, data: { password: await hash(np, 10), password_changed_at: new Date(), session_version: { increment: 1 } } });
      emailCustomer(u.email, { subject: "Your password was changed", text: "Your password was just changed and every device was logged out. If this was not you, use “Forgot password” now.\n" }).catch(() => {});
      notifyUser(u.id); // other devices log out at once
      return NextResponse.json({ success: true });
    }
    case "logout_all": {
      if (!(await pwOk())) return bad("Wrong password.");
      await rawPrisma.user.update({ where: { id: u.id }, data: { session_version: { increment: 1 } } });
      notifyUser(u.id); // every other device logs out at once
      return NextResponse.json({ success: true });
    }
  }
  return bad("Unknown action");
}
