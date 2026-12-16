import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireTenantAdmin } from "@/lib/apiGuards";
import { getShopScope } from "@/lib/getShopScope";
import { fbrEnabledForTenant } from "@/lib/fbr/guard";
import { encryptSecret, decryptSecret, maskSecret } from "@/lib/fbr/secret";
import { endpointFor, validEndpoint, normalizeProtocol } from "@/lib/fbr/client";
import { DI_PROVINCES, DI_SCENARIOS, validNtnCnic } from "@/lib/fbr/di";
import { validateSetup } from "@/lib/fbr/service";

export const dynamic = "force-dynamic";

// Per-shop FBR settings. Owner/admin only. The token is write-only: it is never sent back, only a masked hint.
async function gate() {
  const who = await requireTenantAdmin();
  if (who instanceof NextResponse) return who;
  if (!(await fbrEnabledForTenant(who.tenantId))) {
    return NextResponse.json({ success: false, error: "FBR integration is not enabled for your account. Contact support to turn it on.", code: "MODULE_DISABLED" }, { status: 403 });
  }
  return who;
}

async function pickShop(req: Request): Promise<{ shopId: number } | NextResponse> {
  const scope = await getShopScope();
  const asked = Number(new URL(req.url).searchParams.get("shop_id") || 0);
  // franchise admins are tied to their own shop; Head Office may choose any shop of this customer
  let shopId = scope.isSuperAdmin && asked ? asked : scope.shopId;
  if (scope.isSuperAdmin && !asked) {
    // Head Office itself does not sell: default to the customer's first selling shop
    const first = await prisma.tbl_shop.findFirst({ where: { is_head_office: false }, orderBy: { shop_id: "asc" }, select: { shop_id: true } });
    if (first) shopId = first.shop_id;
  }
  if (!shopId) return NextResponse.json({ success: false, error: "Choose a shop." }, { status: 400 });
  const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: shopId }, select: { shop_id: true } }); // tenant-scoped: other customers' shops are not found
  if (!shop) return NextResponse.json({ success: false, error: "Shop not found." }, { status: 404 });
  return { shopId };
}

export async function GET(req: Request) {
  const g = await gate(); if (g instanceof NextResponse) return g;
  const sh = await pickShop(req); if (sh instanceof NextResponse) return sh;
  const [s, shops] = await Promise.all([
    prisma.tbl_fbr_setting.findUnique({ where: { shop_id: sh.shopId } }),
    prisma.tbl_shop.findMany({ where: { is_head_office: false }, select: { shop_id: true, shop_name: true }, orderBy: { shop_name: "asc" } }),
  ]);
  const env = s?.environment || "sandbox";
  const protocol = normalizeProtocol(s?.protocol);
  return NextResponse.json({
    success: true,
    data: {
      shop_id: sh.shopId, shops,
      active: s?.active ?? false, environment: env, pos_id: s?.pos_id ?? "", seller_ntn: s?.seller_ntn ?? "", seller_name: s?.seller_name ?? "",
      endpoint_url: s?.endpoint_url ?? "", default_pct_code: s?.default_pct_code ?? "0000.0000",
      token_hint: maskSecret(decryptSecret(s?.token_enc)), has_token: Boolean(s?.token_enc),
      effective_url: endpointFor(env, s?.endpoint_url, protocol),
      protocol, seller_province: s?.seller_province ?? "", seller_address: s?.seller_address ?? "",
      scenario_id: s?.scenario_id ?? "SN002", sale_type: s?.sale_type ?? "Goods at standard rate (default)", default_uom: s?.default_uom ?? "Numbers, pieces, units",
      provinces: DI_PROVINCES, scenarios: DI_SCENARIOS,
    },
  });
}

export async function PUT(req: Request) {
  const g = await gate(); if (g instanceof NextResponse) return g;
  const sh = await pickShop(req); if (sh instanceof NextResponse) return sh;
  const b = await req.json().catch(() => ({}));
  const bad = (error: string) => NextResponse.json({ success: false, error }, { status: 400 });

  const environment = b.environment === "production" ? "production" : "sandbox";
  const protocol = normalizeProtocol(b.protocol);
  const seller_ntn = String(b.seller_ntn ?? "").replace(/[-\s]/g, "").slice(0, 30);
  const seller_name = String(b.seller_name ?? "").trim().slice(0, 150);
  const seller_province = String(b.seller_province ?? "").trim();
  const seller_address = String(b.seller_address ?? "").trim().slice(0, 250);
  const scenario_id = String(b.scenario_id ?? "SN002").trim().toUpperCase();
  const sale_type = String(b.sale_type ?? "").trim().slice(0, 120) || "Goods at standard rate (default)";
  const default_uom = String(b.default_uom ?? "").trim().slice(0, 80) || "Numbers, pieces, units";
  if (seller_province && !(DI_PROVINCES as readonly string[]).includes(seller_province)) return NextResponse.json({ success: false, error: "Choose the province from the list." }, { status: 400 });
  if (!/^SN\d{3}$/.test(scenario_id)) return NextResponse.json({ success: false, error: "Sandbox scenario looks like SN002." }, { status: 400 });
  const pos_id = String(b.pos_id ?? "").trim().slice(0, 40);
  const endpoint = String(b.endpoint_url ?? "").trim().slice(0, 300);
  const pct = String(b.default_pct_code ?? "").trim().slice(0, 20) || "0000.0000";
  if (pos_id && !/^[A-Za-z0-9_-]+$/.test(pos_id)) return bad("POS ID can only contain letters, numbers, - and _.");
  if (!/^[0-9.]+$/.test(pct)) return bad("PCT / HS code looks like 0000.0000 — digits and dots only.");
  if (endpoint && !validEndpoint(endpoint)) return bad("The FBR address must start with https:// (or http://localhost for FBR's desktop service).");

  const existing = await prisma.tbl_fbr_setting.findUnique({ where: { shop_id: sh.shopId } });
  const newToken = typeof b.token === "string" ? b.token.trim() : "";
  const token_enc = newToken ? encryptSecret(newToken) : existing?.token_enc ?? null; // blank = keep the saved token
  const active = Boolean(b.active);
  if (active && !token_enc) return bad("Enter the access token (from PRAL / FBR) before switching FBR on.");
  if (active && protocol !== "di" && !pos_id) return bad(protocol === "pra" ? "PRA needs the POS ID from your PRA POS registration." : "The FBR POS (IMS) system needs the POS ID.");
  if (active && protocol === "di") {
    if (!validNtnCnic(seller_ntn)) return bad("Seller NTN must be 7 digits, or CNIC 13 digits.");
    if (!seller_name || !seller_province || !seller_address) return bad("Digital Invoicing needs the seller business name, province and address.");
  }
  if (active && environment === "production" && existing?.environment !== "production" && b.confirm_production !== true) {
    return bad("Switching to the live FBR system reports real invoices to the tax authority. Tick the confirmation to continue.");
  }

  const data = {
    active, environment, pos_id, token_enc, endpoint_url: endpoint || null, default_pct_code: pct,
    seller_ntn: seller_ntn || null, seller_name: seller_name || null,
    protocol, seller_province: seller_province || null, seller_address: seller_address || null, scenario_id, sale_type, default_uom,
  };
  await prisma.tbl_fbr_setting.upsert({ where: { shop_id: sh.shopId }, create: { shop_id: sh.shopId, ...data }, update: data });
  return NextResponse.json({ success: true });
}

/** "Check connection": sends a validate-only request to FBR (Digital Invoicing). Nothing is recorded at FBR. */
export async function POST(req: Request) {
  const g = await gate(); if (g instanceof NextResponse) return g;
  const sh = await pickShop(req); if (sh instanceof NextResponse) return sh;
  const r = await validateSetup(sh.shopId);
  return NextResponse.json({ success: true, data: { ok: r.ok, message: r.message } });
}
