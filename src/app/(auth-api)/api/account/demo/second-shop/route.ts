// Free demo: "Add a second shop". Turns the demo into the real multi-shop layout a paid plan gets —
// a Head Office above two shops — and gives each shop its own login, so the owner can try branches,
// stock transfers and combined reports. Only the demo owner, only once (later shops: Settings → Branches).
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { rawPrisma } from "@/lib/prisma";
import { assertWithinPlan } from "@/lib/billing/service";
import { convertToMultiShop } from "@/lib/billing/provision";
import { createShop, shopPassword } from "@/lib/shops/createShop";
import { normalizeBusinessType } from "@/lib/businessTypes";
import { logActivity } from "@/lib/auditLog";
import bcrypt from "bcrypt";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const u = session?.user as { email?: string; tenant_id?: number | null } | undefined;
    if (!u?.email || !u.tenant_id) return NextResponse.json({ success: false, error: "Please log in again." }, { status: 401 });
    const t = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: u.tenant_id }, include: { plan: { select: { max_shops: true } } } });
    // the free demo, or a plan that allows more than one shop (paying never adds the Head Office by itself)
    const demo = Boolean(t?.is_demo && t.status === "trial");
    const multiPlan = Boolean(t?.plan && t.plan.max_shops !== 1 && ["active", "trial"].includes(t.status));
    if (!t || (!demo && !multiPlan)) return NextResponse.json({ success: false, error: "Your plan is for one shop. Choose a plan with more shops in Subscription to add a branch.", code: "PLAN_LIMIT" }, { status: 403 });
    if (t.owner_email.toLowerCase() !== u.email.toLowerCase()) return NextResponse.json({ success: false, error: "Only the owner can add a shop." }, { status: 403 });
    if (await rawPrisma.tbl_shop.count({ where: { tenant_id: t.tenant_id, is_head_office: true } }))
      return NextResponse.json({ success: false, error: "You already have a Head Office — add shops from Settings → Branches." }, { status: 409 });

    const body = await req.json().catch(() => ({}));
    const shop_name = String(body.shop_name || "").trim().slice(0, 80);
    if (shop_name.length < 2) return NextResponse.json({ success: false, error: "Give the new shop a name (e.g. “Saddar branch”)." }, { status: 400 });
    await assertWithinPlan(t.tenant_id, "shops"); // demo limit (Super Admin → Settings → Demo & signup)

    const first = await rawPrisma.tbl_shop.findFirst({ where: { tenant_id: t.tenant_id, is_head_office: false, is_warehouse: false }, orderBy: { shop_id: "asc" } });
    if (!first) return NextResponse.json({ success: false, error: "Your first shop was not found." }, { status: 404 });
    const others = await rawPrisma.tbl_shop.findMany({ where: { tenant_id: t.tenant_id }, select: { shop_code: true } });
    let code = shop_name.toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 12) || "SHOP2";
    if (others.some((s) => s.shop_code.endsWith(code))) code = `${code.slice(0, 10)}2`;

    // 1) Head Office above the first shop (owner moves up — same as upgrading to a multi-shop plan)
    const hq = await convertToMultiShop(t.tenant_id, `${demo ? "demo" : "owner"}:${u.email}`);
    // 2) the first shop gets its own login, because the owner no longer logs in AS that shop
    const firstEmail = `${first.login_slug}@shop.local`;
    const firstPassword = shopPassword();
    const existing = await rawPrisma.user.findFirst({ where: { email: firstEmail } });
    if (existing) await rawPrisma.user.update({ where: { id: existing.id }, data: { password: await bcrypt.hash(firstPassword, 10), is_active: true } });
    else await rawPrisma.user.create({ data: { name: `${first.shop_name} Owner`, email: firstEmail, password: await bcrypt.hash(firstPassword, 10), flag: "1", shop_id: first.shop_id, tenant_id: t.tenant_id, is_super_admin: false, is_active: true } });
    // 3) the second shop, same kind of business, same products and prices (stock starts at 0 — send some with Stock Transfer)
    const r = await createShop(t.tenant_id, { shop_name, shop_code: code, business_type: normalizeBusinessType(body.business_type || first.business_type || t.business_type) }, { copyPricesFrom: first.shop_id });
    if (!r.ok) return NextResponse.json({ success: false, error: r.error }, { status: r.status });
    await logActivity({ action: "demo.second_shop", entityType: "shop", entityId: r.shop.shop_id, description: `${demo ? "Demo: " : ""}Head Office added and second shop "${shop_name}" created`, shopIdOverride: hq.shop_id }).catch(() => {});

    return NextResponse.json({
      success: true,
      head_office: { login_slug: hq.login_slug },
      shops: [
        { shop_name: first.shop_name, login_slug: first.login_slug, email: firstEmail, password: firstPassword },
        { shop_name: r.shop.shop_name, login_slug: r.shop.login_slug, email: r.owner_login.email, password: r.owner_login.password },
      ],
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/plan allows/i.test(msg)) return NextResponse.json({ success: false, error: msg, code: "PLAN_LIMIT" }, { status: 403 });
    console.error("demo second shop failed:", e);
    return NextResponse.json({ success: false, error: `Could not add the shop: ${msg}` }, { status: 500 });
  }
}
