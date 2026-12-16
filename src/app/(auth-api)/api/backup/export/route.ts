import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { rawPrisma } from "@/lib/prisma";
import { exportTenantTables } from "@/lib/backup/tenantData";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const u = session?.user as { tenant_id?: number | null; is_super_admin?: boolean; flag?: string | null; is_platform_admin?: boolean; is_active?: boolean } | undefined;
    if (!u || u.is_active === false) return NextResponse.json({ success: false, error: "Please log in again." }, { status: 401 });

    // A customer exports only their own data; the platform admin picks a customer with ?tenant_id=.
    let tenantId = u.tenant_id ?? null;
    if (u.is_platform_admin) tenantId = Number(new URL(req.url).searchParams.get("tenant_id")) || null;
    else if (!u.is_super_admin && u.flag !== "1") return NextResponse.json({ success: false, error: "Only the account owner can export a backup." }, { status: 403 });
    if (!tenantId) return NextResponse.json({ success: false, error: "No customer account selected." }, { status: 400 });

    const tables = await exportTenantTables(rawPrisma as any, tenantId);

    const payload = JSON.stringify(
      { created_at: new Date().toISOString(), tenant_id: tenantId, tables },
      (_k, v) => (typeof v === "bigint" ? v.toString() : v)
    );
    return new NextResponse(payload, {
      headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="backup-tenant${tenantId}-${new Date().toISOString().slice(0, 10)}.json"` },
    });
  } catch (error) {
    console.error("Backup export failed:", error);
    return NextResponse.json({ success: false, error: "Backup export failed" }, { status: 500 });
  }
}
