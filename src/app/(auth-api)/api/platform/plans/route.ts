import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/apiGuards";

export const dynamic = "force-dynamic";

const num = (v: unknown, min = 0) => { const n = Number(v); if (!Number.isFinite(n) || n < min) throw new Error("Prices and limits must be valid numbers"); return n; };

export async function GET() {
  const admin = await requirePlatformAdmin();
  if (admin instanceof NextResponse) return admin;
  const plans = await rawPrisma.tbl_plan.findMany({ orderBy: { sort_order: "asc" }, include: { _count: { select: { tenants: true } } } });
  return NextResponse.json({ success: true, data: plans.map((p) => ({ ...p, price_monthly: Number(p.price_monthly), price_semiannual: Number(p.price_semiannual), price_yearly: Number(p.price_yearly), customers: p._count.tenants })) });
}

// Create or update (by plan_code). Price changes affect FUTURE invoices only; existing paid periods are untouched.
export async function POST(req: Request) {
  try {
    const admin = await requirePlatformAdmin();
    if (admin instanceof NextResponse) return admin;
    const b = await req.json().catch(() => ({}));
    const plan_code = String(b.plan_code || "").toLowerCase().replace(/[^a-z0-9_-]/g, "");
    if (!plan_code || !String(b.name || "").trim()) return NextResponse.json({ success: false, error: "Plan code and name are required" }, { status: 400 });
    const data = {
      name: String(b.name).trim().slice(0, 100), description: b.description ? String(b.description).slice(0, 255) : null,
      price_monthly: num(b.price_monthly), price_semiannual: num(b.price_semiannual), price_yearly: num(b.price_yearly),
      max_shops: Math.trunc(num(b.max_shops)), max_users: Math.trunc(num(b.max_users)), is_active: b.is_active !== false, sort_order: Math.trunc(num(b.sort_order ?? 0)),
    };
    const plan = await rawPrisma.tbl_plan.upsert({ where: { plan_code }, create: { plan_code, ...data }, update: data });
    return NextResponse.json({ success: true, data: { plan_id: plan.plan_id } });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
  }
}

// Delete a plan. Only allowed when nobody uses it and no payment refers to it (payment history must stay readable);
// otherwise the owner moves those customers first, or simply hides the plan ("Available to customers" off).
export async function DELETE(req: Request) {
  const admin = await requirePlatformAdmin();
  if (admin instanceof NextResponse) return admin;
  const code = String(new URL(req.url).searchParams.get("code") || "");
  const plan = await rawPrisma.tbl_plan.findUnique({ where: { plan_code: code }, include: { _count: { select: { tenants: true, payments: true } } } });
  if (!plan) return NextResponse.json({ success: false, error: "Plan not found" }, { status: 404 });
  if (plan._count.tenants > 0) {
    return NextResponse.json({ success: false, error: `${plan._count.tenants} customer(s) are on this plan. Move them to another plan first (Manage → Plan), or untick "Available to customers" to hide it from new customers.` }, { status: 409 });
  }
  if (plan._count.payments > 0) {
    return NextResponse.json({ success: false, error: `This plan has ${plan._count.payments} payment(s) in its history, so it cannot be deleted. Untick "Available to customers" to hide it instead.` }, { status: 409 });
  }
  await rawPrisma.tbl_plan.delete({ where: { plan_code: code } });
  return NextResponse.json({ success: true });
}
