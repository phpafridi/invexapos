import { ensureSettings, setting } from "@/lib/platformSettings";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { runDailyBilling } from "@/lib/billing/service";
import { platformMailConfigured, sendPlatformEmail, reminderMessage, suspendedMessage } from "@/lib/billing/email";
import { appUrl } from "@/lib/appUrl";

export const dynamic = "force-dynamic";

/**
 * Daily billing job: blocks overdue accounts, flags the ones in grace, sends renewal reminders.
 * Call it once a day from the VPS cron, e.g.
 *   0 2 * * *  curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://yourdomain/api/cron/billing
 * Safe to run more than once a day (idempotent).
 */
async function run(req: Request) {
  await ensureSettings();
  const secret = setting("CRON_SECRET");
  if (secret.length < 16) return NextResponse.json({ success: false, error: "CRON_SECRET is not configured (min 16 chars)" }, { status: 503 });
  const given = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(given), b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });

  const summary = await runDailyBilling({
    notifySuspended: platformMailConfigured()
      ? async (t) => { const m = suspendedMessage(t, appUrl()); await sendPlatformEmail(t.owner_email, m.subject, m.text); }
      : undefined,
    sendReminder: platformMailConfigured()
      ? async (t, key, daysLeft) => {
          const m = reminderMessage(t, key, daysLeft, appUrl());
          await sendPlatformEmail(t.owner_email, m.subject, m.text);
        }
      : undefined,
  });
  return NextResponse.json({ success: true, ...summary });
}

export async function POST(req: Request) { return run(req); }
export async function GET(req: Request) { return run(req); }
