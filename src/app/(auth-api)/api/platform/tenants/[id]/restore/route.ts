import { NextResponse } from "next/server";
import { rawPrisma, clearTenantShopCache } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/apiGuards";
import { restoreTenant } from "@/lib/backup/tenantData";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from "@/lib/uploadLimits";

export const dynamic = "force-dynamic";

/**
 * Restore ONE customer from a JSON backup (the file from /api/backup/export). Other customers are untouched.
 * Body: the backup file contents plus  "confirm": "RESTORE <tenant_code>".
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requirePlatformAdmin();
    if (admin instanceof NextResponse) return admin;
    const id = Number((await ctx.params).id);
    const tenant = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: id } });
    if (!tenant) return NextResponse.json({ success: false, error: "Customer not found" }, { status: 404 });
    if (Number(req.headers.get("content-length") || 0) > MAX_UPLOAD_BYTES) return NextResponse.json({ success: false, error: `Backup is larger than ${MAX_UPLOAD_MB} MB.` }, { status: 413 });

    const body = await req.json().catch(() => null);
    if (!body || body.confirm !== `RESTORE ${tenant.tenant_code}`) {
      return NextResponse.json({ success: false, error: `Add "confirm": "RESTORE ${tenant.tenant_code}" to proceed. This replaces ALL of this customer's data.` }, { status: 400 });
    }
    const summary = await restoreTenant(rawPrisma as any, id, body);
    clearTenantShopCache();
    await rawPrisma.tbl_subscription_event.create({ data: { tenant_id: id, type: "data_restored", message: `Restored ${summary.inserted} rows from backup dated ${body.created_at ?? "unknown"}`, actor: admin.email } });
    return NextResponse.json({ success: true, data: summary });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "Restore failed" }, { status: 400 });
  }
}
