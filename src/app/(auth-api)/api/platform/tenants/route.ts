import { ensureSettings, setting } from "@/lib/platformSettings";
import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/apiGuards";
import { computeAccess } from "@/lib/billing/access";
import { provisionTenant } from "@/lib/billing/provision";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const admin = await requirePlatformAdmin();
  if (admin instanceof NextResponse) return admin;
  const sp = new URL(req.url).searchParams;
  const q = (sp.get("q") || "").trim();
  const status = sp.get("status") || "";

  const tenants = await rawPrisma.tbl_tenant.findMany({
    where: {
      ...(status ? { status } : {}),
      ...(q ? { OR: [{ business_name: { contains: q } }, { owner_email: { contains: q } }, { tenant_code: { contains: q } }, { owner_phone: { contains: q } }] } : {}),
    },
    include: { plan: true, _count: { select: { shops: true, users: true } }, payments: { where: { status: "paid" }, orderBy: { paid_at: "desc" }, take: 1 } },
    orderBy: { created_at: "desc" },
  });

  const now = new Date();
  const data = tenants.map((t) => {
    const a = computeAccess(t, now);
    return {
      tenant_id: t.tenant_id, tenant_code: t.tenant_code, business_name: t.business_name, owner_name: t.owner_name, owner_email: t.owner_email, owner_phone: t.owner_phone,
      status: t.status, billing_cycle: t.billing_cycle, plan: t.plan?.name ?? null, auto_block: t.auto_block, tailor_enabled: t.tailor_enabled, fbr_enabled: t.fbr_enabled, instalments_enabled: t.instalments_enabled, restaurant_enabled: t.restaurant_enabled, business_type: t.business_type, is_demo: t.is_demo, grace_days: t.grace_days,
      trial_ends_at: t.trial_ends_at, current_period_end: t.current_period_end, access: a,
      shops: t._count.shops, users: t._count.users,
      last_payment: t.payments[0] ? { amount: Number(t.payments[0].amount), paid_at: t.payments[0].paid_at, gateway: t.payments[0].gateway } : null,
      created_at: t.created_at,
    };
  });

  const [pendingPayments, revenue] = await Promise.all([
    rawPrisma.tbl_payment.count({ where: { status: "pending", gateway: "manual", OR: [{ proof_file: { not: null } }, { proof_note: { not: null } }] } }), // screenshots waiting for you
    rawPrisma.tbl_payment.aggregate({ where: { status: "paid", paid_at: { gte: new Date(now.getFullYear(), now.getMonth(), 1) } }, _sum: { amount: true } }),
  ]);
  const count = (f: (t: (typeof data)[number]) => boolean) => data.filter(f).length;
  return NextResponse.json({
    success: true,
    summary: {
      total: data.length,
      active: count((t) => t.access.state === "active"),
      trial: count((t) => t.access.state === "trial"),
      grace: count((t) => t.access.state === "grace"),
      blocked: count((t) => !t.access.allowed),
      expiring_7d: count((t) => t.access.allowed && t.access.daysLeft !== null && t.access.daysLeft <= 7 && t.access.state !== "grace"),
      pending_confirmations: pendingPayments,
      revenue_this_month: Number(revenue._sum.amount ?? 0),
    },
    data,
  });
}

export async function POST(req: Request) {
  await ensureSettings();
  try {
    const admin = await requirePlatformAdmin();
    if (admin instanceof NextResponse) return admin;
    const b = await req.json().catch(() => ({}));
    const r = await provisionTenant({
      business_name: String(b.business_name || ""), owner_name: b.owner_name ? String(b.owner_name) : null, owner_email: String(b.owner_email || ""),
      owner_phone: b.owner_phone ? String(b.owner_phone) : null, password: String(b.password || ""), plan_code: b.plan_code ? String(b.plan_code) : "starter",
      business_type: b.business_type, trial_days: b.trial_days !== undefined && b.trial_days !== "" ? Number(b.trial_days) : Number(setting("DEFAULT_TRIAL_DAYS") || 14), actor: admin.email, tailor_enabled: b.tailor_enabled === true, fbr_enabled: b.fbr_enabled === true, instalments_enabled: b.instalments_enabled === true, restaurant_enabled: b.restaurant_enabled === true,
    });
    return NextResponse.json({ success: true, data: { tenant_id: r.tenant.tenant_id, login_slug: r.loginSlug } });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "Could not create customer" }, { status: 400 });
  }
}
