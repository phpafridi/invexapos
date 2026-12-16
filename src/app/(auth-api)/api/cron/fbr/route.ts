import { ensureSettings, setting } from "@/lib/platformSettings";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { processDue } from "@/lib/fbr/service";

export const dynamic = "force-dynamic";

/**
 * FBR retry job: sends every queued invoice that is due (the ones FBR could not be reached for).
 * Run it every 5 minutes from the VPS cron:
 *   0-59/5 * * * *  curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://yourdomain/api/cron/fbr
 * Safe to overlap: every invoice is claimed before it is sent.
 */
async function run(req: Request) {
  await ensureSettings();
  const secret = setting("CRON_SECRET");
  if (secret.length < 16) return NextResponse.json({ success: false, error: "CRON_SECRET is not configured (min 16 chars)" }, { status: 503 });
  const given = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(given), b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ success: true, ...(await processDue(100)) });
}

export async function POST(req: Request) { return run(req); }
export async function GET(req: Request) { return run(req); }
