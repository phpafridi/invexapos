import { applyBusinessType } from "@/lib/businessSetup";
import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/apiGuards";
import { computeAccess } from "@/lib/billing/access";
import { convertToMultiShop, ensureLayoutForPlan } from "@/lib/billing/provision";
import { notifyTenant } from "@/lib/realtime/notify";
import { suspendTenant, reactivateTenant, extendTenant, setAccessEnd } from "@/lib/billing/service";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const admin = await requirePlatformAdmin();
  if (admin instanceof NextResponse) return admin;
  const id = Number((await ctx.params).id);
  const t = await rawPrisma.tbl_tenant.findUnique({
    where: { tenant_id: id },
    include: { plan: true, payments: { orderBy: { created_at: "desc" }, take: 50 }, events: { orderBy: { created_at: "desc" }, take: 50 }, shops: { select: { shop_id: true, shop_name: true, shop_code: true, is_active: true, is_head_office: true, login_slug: true } } },
  });
  if (!t) return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
  return NextResponse.json({ success: true, data: { ...t, access: computeAccess(t) } });
}

/** Actions: suspend | reactivate | extend | set_plan | update */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requirePlatformAdmin();
    if (admin instanceof NextResponse) return admin;
    const id = Number((await ctx.params).id);
    const b = await req.json().catch(() => ({}));
    const exists = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: id } });
    if (!exists) return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });

    switch (b.action) {
      case "suspend": await suspendTenant(id, String(b.reason || "Suspended by admin"), admin.email); break;
      case "reactivate": await reactivateTenant(id, admin.email, Number(b.courtesy_days) || 7); break;
      case "extend": {
        // positive = add time, negative = take time back (e.g. an extension given by mistake)
        const days = Math.trunc(Number(b.days) || 0), months = Math.trunc(Number(b.months) || 0);
        if (!days && !months) return NextResponse.json({ success: false, error: "Enter days or months" }, { status: 400 });
        if (Math.abs(days) > 3660 || Math.abs(months) > 120) return NextResponse.json({ success: false, error: "That is too much at once" }, { status: 400 });
        await extendTenant(id, months ? { months } : { days }, admin.email);
        break;
      }
      case "set_end_date": {
        const d = new Date(String(b.date || "") + "T23:59:59+05:00"); // end of that day, Pakistan time
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.date || "")) || isNaN(d.getTime())) return NextResponse.json({ success: false, error: "Choose a date" }, { status: 400 });
        await setAccessEnd(id, d, admin.email);
        break;
      }
      case "set_plan": {
        const plan = await rawPrisma.tbl_plan.findUnique({ where: { plan_code: String(b.plan_code || "") } });
        if (!plan) return NextResponse.json({ success: false, error: "Unknown plan" }, { status: 400 });
        await rawPrisma.tbl_tenant.update({ where: { tenant_id: id }, data: { plan_id: plan.plan_id } });
        await rawPrisma.tbl_subscription_event.create({ data: { tenant_id: id, type: "plan_changed", message: `Plan set to ${plan.plan_code}`, actor: admin.email } });
        await ensureLayoutForPlan(id, admin.email); // a plan with more shops adds the Head Office automatically
        break;
      }
      case "convert_to_multi_shop": {
        const r = await convertToMultiShop(id, admin.email);
        return NextResponse.json({ success: true, data: r });
      }
      case "update": {
        const data: Record<string, unknown> = {};
        if (typeof b.auto_block === "boolean") data.auto_block = b.auto_block;
        if (typeof b.tailor_enabled === "boolean") {
          data.tailor_enabled = b.tailor_enabled;
          await rawPrisma.tbl_subscription_event.create({ data: { tenant_id: id, type: "module_changed", message: `Tailor module ${b.tailor_enabled ? "enabled" : "disabled"}`, actor: admin.email } });
        }
        if (b.logout_all === true) {
          await rawPrisma.user.updateMany({ where: { tenant_id: id }, data: { session_version: { increment: 1 } } });
          await rawPrisma.tbl_subscription_event.create({ data: { tenant_id: id, type: "security", message: "All users logged out by the platform owner", actor: admin.email } });
        }
        if (b.reset_owner_2fa === true) {
          const t = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: id }, select: { owner_email: true } });
          if (t) await rawPrisma.user.updateMany({ where: { email: t.owner_email, tenant_id: id }, data: { two_factor_enabled: false, two_factor_secret: null, two_factor_backup: null, session_version: { increment: 1 } } });
          await rawPrisma.tbl_subscription_event.create({ data: { tenant_id: id, type: "security", message: "Owner's two-step login reset by the platform owner (lost phone)", actor: admin.email } });
        }
        if (typeof b.business_type === "string" && b.business_type) {
          const shop = await rawPrisma.tbl_shop.findFirst({ where: { tenant_id: id, is_head_office: false }, orderBy: { shop_id: "asc" }, select: { shop_id: true } });
          const type = await applyBusinessType(id, shop?.shop_id ?? null, b.business_type, { main: true, actor: admin.email });
          await rawPrisma.tbl_subscription_event.create({ data: { tenant_id: id, type: "business_type", message: `Business type set to ${type}`, actor: admin.email } });
        }
        if (typeof b.restaurant_enabled === "boolean") {
          data.restaurant_enabled = b.restaurant_enabled;
          await rawPrisma.tbl_subscription_event.create({ data: { tenant_id: id, type: "module_changed", message: `Restaurant module ${b.restaurant_enabled ? "enabled" : "disabled"}`, actor: admin.email } });
        }
        if (typeof b.instalments_enabled === "boolean") {
          data.instalments_enabled = b.instalments_enabled;
          await rawPrisma.tbl_subscription_event.create({ data: { tenant_id: id, type: "module_changed", message: `Instalments module ${b.instalments_enabled ? "enabled" : "disabled"}`, actor: admin.email } });
        }
        if (typeof b.fbr_enabled === "boolean") {
          data.fbr_enabled = b.fbr_enabled;
          await rawPrisma.tbl_subscription_event.create({ data: { tenant_id: id, type: "module_changed", message: `FBR integration ${b.fbr_enabled ? "enabled" : "disabled"}`, actor: admin.email } });
        }
        if (b.grace_days !== undefined) { const g = Number(b.grace_days); if (!Number.isInteger(g) || g < 0 || g > 60) return NextResponse.json({ success: false, error: "Grace days must be 0-60" }, { status: 400 }); data.grace_days = g; }
        if (typeof b.admin_notes === "string") data.admin_notes = b.admin_notes.slice(0, 5000);
        if (typeof b.owner_phone === "string") data.owner_phone = b.owner_phone.slice(0, 40);
        if (typeof b.business_name === "string" && b.business_name.trim()) data.business_name = b.business_name.trim().slice(0, 150);
        await rawPrisma.tbl_tenant.update({ where: { tenant_id: id }, data });
        break;
      }
      default: return NextResponse.json({ success: false, error: "Unknown action" }, { status: 400 });
    }
    notifyTenant(id, ['session', 'billing']); // the customer's open screens refresh at once
    return NextResponse.json({ success: true });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
  }
}
