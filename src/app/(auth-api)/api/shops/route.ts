import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getShopScope } from "@/lib/getShopScope";
import { assertWithinPlan } from "@/lib/billing/service";
import { createShop } from "@/lib/shops/createShop";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const scope = await getShopScope();
    const { searchParams } = new URL(req.url);
    const typeFilter = searchParams.get("type"); // "warehouse" | "franchise" | null (all)

    const where: any = scope.isSuperAdmin ? {} : { shop_id: scope.shopId ?? -1 };
    if (typeFilter === "warehouse") where.is_warehouse = true;
    if (typeFilter === "franchise") where.is_warehouse = false;

    // Everyone can see the list of shops (needed for dropdowns like "assign
    // user to shop"), but only super admins get the full management view;
    // regular users are limited to their own shop for safety.
    const shops = await prisma.tbl_shop.findMany({
      where,
      orderBy: { shop_id: "asc" },
    });

    return NextResponse.json({ success: true, data: shops });
  } catch (error) {
    console.error("Error fetching shops:", error);
    return NextResponse.json({ success: false, error: `Failed to fetch shops: ${error instanceof Error ? error.message : String(error)}` }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const scope = await getShopScope();
    if (!scope.isSuperAdmin) {
      return NextResponse.json({ success: false, error: "Only the CEO/head-office account can register a new franchise" }, { status: 403 });
    }

    if (scope.tenantId) await assertWithinPlan(scope.tenantId, 'shops'); // plan limit (throws a friendly message)
    const body = await req.json();
    const r = await createShop(scope.tenantId, body);
    if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
    return NextResponse.json({ success: true, data: r.shop, owner_login: r.owner_login });
  } catch (error) {
    console.error("Error creating shop:", error);
    const msg = error instanceof Error ? error.message : String(error);
    // plan limit: a normal answer, not a crash
    if (/plan allows/i.test(msg)) return NextResponse.json({ success: false, error: msg, code: "PLAN_LIMIT" }, { status: 403 });
    return NextResponse.json({ success: false, error: `Failed to add the shop: ${msg}` }, { status: 500 });
  }
}
