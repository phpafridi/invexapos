import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { rawPrisma } from "@/lib/prisma";
import { requireTenantAdmin } from "@/lib/apiGuards";
import { applyBusinessType } from "@/lib/businessSetup";
import { isBusinessType, businessType } from "@/lib/businessTypes";

export const dynamic = "force-dynamic";

// The owner (or a shop's admin, for their own shop) sees and changes the business type of their shops.
export async function GET() {
  const a = await requireTenantAdmin();
  if (a instanceof NextResponse) return a;
  const s = await getServerSession(authOptions);
  const u = s?.user as { is_super_admin?: boolean; shop_id?: number | null } | undefined;
  const shops = await rawPrisma.tbl_shop.findMany({
    where: { tenant_id: a.tenantId, is_active: true, ...(u?.is_super_admin ? {} : { shop_id: u?.shop_id ?? -1 }) },
    select: { shop_id: true, shop_name: true, is_head_office: true, business_type: true }, orderBy: { shop_id: "asc" },
  });
  const t = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: a.tenantId }, select: { business_type: true } });
  return NextResponse.json({ success: true, data: { main: t?.business_type || "general", shops: shops.filter((x) => !x.is_head_office) } });
}

// body: { shop_id, business_type }
export async function POST(req: Request) {
  const a = await requireTenantAdmin();
  if (a instanceof NextResponse) return a;
  const s = await getServerSession(authOptions);
  const u = s?.user as { is_super_admin?: boolean; shop_id?: number | null } | undefined;
  const b = await req.json().catch(() => ({}));
  if (!isBusinessType(b.business_type)) return NextResponse.json({ success: false, error: "Choose a business type." }, { status: 400 });
  const shopId = Number(b.shop_id);
  const shop = await rawPrisma.tbl_shop.findFirst({ where: { shop_id: shopId, tenant_id: a.tenantId, is_head_office: false } });
  if (!shop) return NextResponse.json({ success: false, error: "Shop not found." }, { status: 404 });
  if (!u?.is_super_admin && u?.shop_id !== shopId) return NextResponse.json({ success: false, error: "You can only change your own shop." }, { status: 403 });
  const first = await rawPrisma.tbl_shop.findFirst({ where: { tenant_id: a.tenantId, is_head_office: false }, orderBy: { shop_id: "asc" }, select: { shop_id: true } });
  await applyBusinessType(a.tenantId, shopId, b.business_type, { main: first?.shop_id === shopId, actor: a.email });
  return NextResponse.json({ success: true, data: { label: businessType(b.business_type).label } });
}
