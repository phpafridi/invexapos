import { ensureSettings, platformLoginSlug } from "@/lib/platformSettings";
import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma"; // public endpoint: reads only branding of the shop the link points at

export const dynamic = "force-dynamic";

/** Branding for a login link (/login/<slug>). Anonymous by design, so it uses the unscoped client and returns only name + logo. */
export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;

    // The SaaS owner logs in at /login/platform (configurable) — a pseudo-shop, no branding.
    await ensureSettings();
    if (slug === platformLoginSlug()) {
      return NextResponse.json({ success: true, data: { shop_name: "Platform admin", is_active: true, logo: null, is_head_office: false, is_platform: true } });
    }

    // 1) a shop's own login link
    let shop = await rawPrisma.tbl_shop.findUnique({ where: { login_slug: slug }, select: { shop_id: true, shop_name: true, is_active: true, tenant_id: true } });
    let isHeadOffice = false;

    // 2) a customer's configurable "Head Office login slug" (Settings → Theme)
    if (!shop) {
      const hq = await rawPrisma.tbl_theme_setting.findFirst({ where: { setting_key: "head_office_login_slug", setting_value: slug, NOT: { tenant_id: null } }, select: { tenant_id: true } });
      if (hq?.tenant_id) {
        shop = await rawPrisma.tbl_shop.findFirst({ where: { tenant_id: hq.tenant_id, is_head_office: true }, select: { shop_id: true, shop_name: true, is_active: true, tenant_id: true } });
        isHeadOffice = true;
      }
    }
    if (!shop) return NextResponse.json({ success: false, error: "No franchise found for this login link" }, { status: 404 });

    const own = await rawPrisma.tbl_business_profile.findFirst({ where: { shop_id: shop.shop_id } });
    let logo = own?.logo || null;
    if (!logo) {
      const hqShop = await rawPrisma.tbl_shop.findFirst({ where: { tenant_id: shop.tenant_id, is_head_office: true }, select: { shop_id: true } });
      logo = hqShop ? (await rawPrisma.tbl_business_profile.findFirst({ where: { shop_id: hqShop.shop_id } }))?.logo || null : null;
    }
    const name = isHeadOffice ? (own?.company_name || shop.shop_name) : shop.shop_name;
    return NextResponse.json({ success: true, data: { shop_name: name, is_active: shop.is_active, logo, is_head_office: isHeadOffice } });
  } catch (error) {
    console.error("Error looking up shop by slug:", error);
    return NextResponse.json({ success: false, error: "Failed to look up franchise" }, { status: 500 });
  }
}
