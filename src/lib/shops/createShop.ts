// Creates a shop (branch / franchise / warehouse) in the current customer's account, with its own login.
// Used by Settings → Branches (Head Office) and by the demo's "Add a second shop".
import { normalizeBusinessType } from "@/lib/businessTypes";
import { applyBusinessType } from "@/lib/businessSetup";
import { prisma, rawPrisma } from "@/lib/prisma";
import { seedShopDefaults } from "@/lib/seedShopDefaults";
import { randomBytes } from "crypto";
import bcrypt from "bcrypt";

export type CreateShopResult =
  | { ok: true; shop: Awaited<ReturnType<typeof prisma.tbl_shop.create>>; owner_login: { email: string; password: string } }
  | { ok: false; error: string; status: number };

/** A readable one-time password for a new shop login: 4 letters + 4 digits + symbol, e.g. "Kmtr-4821!". */
export function shopPassword(): string {
  const L = "ABCDEFGHJKMNPQRSTUVWXYZ", l = "abcdefghjkmnpqrstuvwxyz";
  const b = randomBytes(9);
  const word = L[b[0] % L.length] + l[b[1] % l.length] + l[b[2] % l.length] + l[b[3] % l.length];
  const digits = String(1000 + (b.readUInt16BE(4) % 9000));
  return `${word}-${digits}${"!@#$%"[b[8] % 5]}`;
}

export async function createShop(tenantId: number | null, body: any, opts: { copyPricesFrom?: number } = {}): Promise<CreateShopResult> {
  const shop_name = String(body.shop_name || "").trim();
  let shop_code = String(body.shop_code || "").trim().toUpperCase().replace(/\s+/g, "-");
  const address = body.address ? String(body.address) : null;
  const phone = body.phone ? String(body.phone) : null;
  const email = body.email ? String(body.email) : null;
  const is_warehouse = Boolean(body.is_warehouse);

  if (!shop_name || !shop_code) {
    return { ok: false, error: "shop_name and shop_code are required", status: 400 };
  }

  // Branch codes and login addresses belong to THIS business: "SADDAR" in two different businesses must not clash,
  // and nobody should get a look-alike address with a number added. Address = <business>-<branch>, e.g. alnoor-saddar.
  const tenant = tenantId ? await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId }, select: { tenant_code: true } }) : null;
  const tcode = (tenant?.tenant_code || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const mine = await prisma.tbl_shop.findFirst({ where: { OR: [{ shop_code }, { shop_code: `${tcode.toUpperCase()}-${shop_code}` }] }, select: { shop_id: true } }); // tenant-scoped
  if (mine) return { ok: false, error: "You already have a shop with this code. Choose another code.", status: 409 };
  if (await rawPrisma.tbl_shop.findUnique({ where: { shop_code } })) shop_code = `${tcode.toUpperCase()}-${shop_code}`.slice(0, 30); // used by another business → make it ours
  if (await rawPrisma.tbl_shop.findUnique({ where: { shop_code } })) return { ok: false, error: "This code is already used. Choose another code.", status: 409 };

  const branchPart = String(body.shop_code || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const login_slug = (tcode ? `${tcode}-${branchPart}` : branchPart).slice(0, 50);
  if (!branchPart) return { ok: false, error: "The code needs letters or numbers.", status: 400 };
  if (await rawPrisma.tbl_shop.findUnique({ where: { login_slug } })) {
    return { ok: false, error: `The login address /login/${login_slug} is already in use. Choose another code.`, status: 409 };
  }

  const shop = await prisma.tbl_shop.create({
    data: { shop_name, shop_code, address, phone, email, login_slug, is_warehouse, business_type: normalizeBusinessType(body.business_type) },
  });
  // the branch's business type switches on what it needs (e.g. a restaurant branch → Restaurant module)
  const tid = (await rawPrisma.tbl_shop.findUnique({ where: { shop_id: shop.shop_id }, select: { tenant_id: true } }))?.tenant_id;
  if (tid) await applyBusinessType(tid, shop.shop_id, body.business_type, { actor: "branch-created" });

  // New franchise inherits every existing product's default pricing (0)
  // so it shows up in their inventory immediately at qty 0 — they only
  // need to set price and receive stock, never re-create the product.
  const products = await prisma.tbl_product.findMany({ select: { product_id: true } });
  if (products.length > 0) {
    await prisma.tbl_inventory.createMany({
      data: products.map((p) => ({ product_id: p.product_id, shop_id: shop.shop_id, product_quantity: 0 })),
    });
    // prices start at 0, or are copied from another shop (the demo's second shop sells at the same prices)
    const from = opts.copyPricesFrom ? new Map((await prisma.tbl_product_price.findMany({ where: { shop_id: opts.copyPricesFrom }, select: { product_id: true, buying_price: true, selling_price: true } })).map((x) => [x.product_id, x])) : null;
    await prisma.tbl_product_price.createMany({
      data: products.map((p) => ({ product_id: p.product_id, shop_id: shop.shop_id, buying_price: from?.get(p.product_id)?.buying_price ?? 0, selling_price: from?.get(p.product_id)?.selling_price ?? 0 })),
    });
  }

  // Every franchise starts with its own walk-in customer, wholesale
  // supplier, and (shared, platform-wide) a "No Tax" rule and "nil"
  // category so they can add products/make a sale immediately without
  // first having to set these up manually.
  await seedShopDefaults(prisma, shop.shop_id);

  // Auto-create the shop's owner login with full, unrestricted access
  // (no granular user_roles rows = every menu shows, same as a
  // franchise/warehouse owner should have from day one) — instead of
  // leaving Head Office to build this account by hand afterward via Add
  // Employee, where it's easy to miss a checkbox and end up with a
  // login that's silently missing something like Manage Purchase.
  const ownerEmail = `${login_slug}@${is_warehouse ? 'warehouse' : 'shop'}.local`;
  const ownerPassword = shopPassword();
  const hashedPassword = await bcrypt.hash(ownerPassword, 10);
  await prisma.user.create({
    data: {
      name: `${shop_name} Owner`,
      email: ownerEmail,
      password: hashedPassword,
      flag: '1', // shop admin — full access within their own shop
      shop_id: shop.shop_id,
      is_super_admin: false,
    },
  });


  return { ok: true, shop, owner_login: { email: ownerEmail, password: ownerPassword } };
}
