import { NextResponse } from "next/server";
import { requireTenantAdmin } from "@/lib/apiGuards";
import { demoSteps, startFresh } from "@/lib/demo";

export const dynamic = "force-dynamic";

// The demo guide (owner/admin only): which getting-started steps are done.
export async function GET() {
  const who = await requireTenantAdmin();
  if (who instanceof NextResponse) return who;
  return NextResponse.json({ success: true, data: await demoSteps(who.tenantId) });
}

// "Start fresh": remove sample + test data before going live. body: { confirm: "START FRESH" }
export async function POST(req: Request) {
  const who = await requireTenantAdmin();
  if (who instanceof NextResponse) return who;
  const b = await req.json().catch(() => ({}));
  if (b.confirm !== "START FRESH") return NextResponse.json({ success: false, error: 'Type START FRESH to confirm.' }, { status: 400 });
  try {
    const r = await startFresh(who.tenantId);
    return NextResponse.json({ success: true, data: r });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "Could not start fresh" }, { status: 400 });
  }
}
