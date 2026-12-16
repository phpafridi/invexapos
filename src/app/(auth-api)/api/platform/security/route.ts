import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/apiGuards";
import { ensureSettings, settingNum } from "@/lib/platformSettings";

export const dynamic = "force-dynamic";

// Platform → Security: who is locked out right now, recent failed logins, unlock.
export async function GET() {
  const admin = await requirePlatformAdmin();
  if (admin instanceof NextResponse) return admin;
  await ensureSettings();
  const mins = settingNum("LOGIN_LOCK_MINUTES", 15, 1, 1440);
  const since = new Date(Date.now() - mins * 60_000);
  const day = new Date(Date.now() - 24 * 3600_000);
  const special = ["signup", "forgot", "findshop", "location"];
  const [byEmail, byIp, recent, twoFa, users] = await Promise.all([
    rawPrisma.tbl_login_attempt.groupBy({ by: ["email"], where: { success: false, attempted_at: { gte: since }, email: { notIn: special } }, _count: { _all: true } }),
    rawPrisma.tbl_login_attempt.groupBy({ by: ["ip_address"], where: { success: false, attempted_at: { gte: since } }, _count: { _all: true } }),
    rawPrisma.tbl_login_attempt.findMany({ where: { attempted_at: { gte: day }, email: { notIn: special } }, orderBy: { attempted_at: "desc" }, take: 100 }),
    rawPrisma.user.count({ where: { two_factor_enabled: true } }),
    rawPrisma.user.count({ where: { is_active: true } }),
  ]);
  const maxE = settingNum("LOGIN_MAX_FAILURES_EMAIL", 6, 3, 50), maxI = settingNum("LOGIN_MAX_FAILURES_IP", 15, 5, 500);
  return NextResponse.json({ success: true, data: {
    locked_emails: byEmail.filter((r) => r._count._all >= maxE).map((r) => ({ email: r.email, failures: r._count._all })),
    locked_ips: byIp.filter((r) => r._count._all >= maxI).map((r) => ({ ip: r.ip_address, failures: r._count._all })),
    recent, failed_24h: recent.filter((r) => !r.success).length, two_factor_users: twoFa, active_users: users, lock_minutes: mins,
  } });
}

// body: { unlock_email } | { unlock_ip }
export async function POST(req: Request) {
  const admin = await requirePlatformAdmin();
  if (admin instanceof NextResponse) return admin;
  const b = await req.json().catch(() => ({}));
  if (b.unlock_email) await rawPrisma.tbl_login_attempt.deleteMany({ where: { email: String(b.unlock_email), success: false } });
  else if (b.unlock_ip) await rawPrisma.tbl_login_attempt.deleteMany({ where: { ip_address: String(b.unlock_ip), success: false } });
  else return NextResponse.json({ success: false, error: "Nothing to unlock" }, { status: 400 });
  return NextResponse.json({ success: true });
}
