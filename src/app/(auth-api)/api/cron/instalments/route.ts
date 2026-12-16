import { ensureSettings, setting } from "@/lib/platformSettings";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import nodemailer from "nodemailer";
import { rawPrisma } from "@/lib/prisma";
import { applyLateFees, runReminders, sendSmsVia } from "@/lib/instalments/core";
import { platformMailConfigured, sendPlatformEmail } from "@/lib/billing/email";

export const dynamic = "force-dynamic";

/** Email a buyer from the shop's own mailbox (Notification settings), or the system mailbox if the shop has none. */
async function emailFromShop(tenantId: number, to: string, subject: string, text: string): Promise<boolean> {
  const c = await rawPrisma.tbl_notification_config.findFirst({ where: { tenant_id: tenantId } });
  if (c?.smtp_host && c.smtp_user && c.smtp_password) {
    const t = nodemailer.createTransport({ host: c.smtp_host, port: c.smtp_port || 587, secure: c.smtp_secure, auth: { user: c.smtp_user, pass: c.smtp_password } });
    await t.sendMail({ from: `"${c.smtp_from_name || "Shop"}" <${c.smtp_from_email || c.smtp_user}>`, to, subject, text });
    return true;
  }
  if (!platformMailConfigured()) return false;
  await sendPlatformEmail(to, subject, text);
  return true;
}

/**
 * Daily instalment job: adds late fees, then sends the automatic reminders (email / SMS) that are due today.
 *   30 9 * * *  curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://yourdomain/api/cron/instalments
 * Safe to run more than once a day: late fees are added once per instalment, each reminder is sent once.
 */
async function run(req: Request) {
  await ensureSettings();
  const secret = setting("CRON_SECRET");
  if (secret.length < 16) return NextResponse.json({ success: false, error: "CRON_SECRET is not configured (min 16 chars)" }, { status: 503 });
  const given = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(given), b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  const lateFees = await applyLateFees(rawPrisma);
  const reminders = await runReminders(rawPrisma, { email: emailFromShop, sms: (s, phone, text) => sendSmsVia(s, phone, text) });
  return NextResponse.json({ success: true, lateFees, reminders });
}

export async function POST(req: Request) { return run(req); }
export async function GET(req: Request) { return run(req); }
