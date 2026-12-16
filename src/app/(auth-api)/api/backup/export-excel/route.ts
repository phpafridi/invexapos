import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { rawPrisma } from "@/lib/prisma";
import { exportTenantTables } from "@/lib/backup/tenantData";
import { buildWorkbook } from "@/lib/backup/excel";

export const dynamic = "force-dynamic";

// "Take my data with me": the account owner downloads everything as an Excel workbook.
// Allowed even when the subscription is blocked — the data belongs to the customer.
export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const u = session?.user as { tenant_id?: number | null; is_super_admin?: boolean; flag?: string | null; is_platform_admin?: boolean; is_active?: boolean; email?: string | null } | undefined;
    if (!u || u.is_active === false) return NextResponse.json({ success: false, error: "Please log in again." }, { status: 401 });
    let tenantId = u.tenant_id ?? null;
    if (u.is_platform_admin) tenantId = Number(new URL(req.url).searchParams.get("tenant_id")) || null;
    else if (!u.is_super_admin && u.flag !== "1") return NextResponse.json({ success: false, error: "Only the account owner can download the data." }, { status: 403 });
    if (!tenantId) return NextResponse.json({ success: false, error: "No customer account selected." }, { status: 400 });

    const tenant = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId } });
    if (!tenant) return NextResponse.json({ success: false, error: "Account not found" }, { status: 404 });

    const tables = await exportTenantTables(rawPrisma as any, tenantId);
    const file = await buildWorkbook(tenant.business_name, tables);
    await rawPrisma.tbl_subscription_event.create({ data: { tenant_id: tenantId, type: "data_exported", message: "Excel export downloaded", actor: u.email || "unknown" } });

    const safe = tenant.tenant_code.replace(/[^a-z0-9_-]/gi, "");
    return new NextResponse(new Uint8Array(file), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${safe}-data-${new Date().toISOString().slice(0, 10)}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("Excel export failed:", e);
    return NextResponse.json({ success: false, error: "Export failed" }, { status: 500 });
  }
}
