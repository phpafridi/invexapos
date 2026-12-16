import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// Public price list for the landing page.
export async function GET() {
  const plans = await rawPrisma.tbl_plan.findMany({ where: { is_active: true }, orderBy: { sort_order: "asc" } });
  return NextResponse.json({
    success: true,
    data: plans.map((p) => ({ plan_code: p.plan_code, name: p.name, description: p.description, price_monthly: Number(p.price_monthly), price_semiannual: Number(p.price_semiannual), price_yearly: Number(p.price_yearly), max_shops: p.max_shops, max_users: p.max_users })),
  });
}
