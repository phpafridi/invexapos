import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { requireTenantAdmin } from "@/lib/apiGuards";
import { generateApiKey } from "@/lib/publicApi/keys";

export const dynamic = "force-dynamic";
const MAX_ACTIVE_KEYS = 10;

// Manage the public-API keys of the logged-in customer. The plain key is returned ONCE, at creation.
export async function GET() {
  const who = await requireTenantAdmin();
  if (who instanceof NextResponse) return who;
  const keys = await rawPrisma.tbl_api_key.findMany({ where: { tenant_id: who.tenantId }, orderBy: { created_at: "desc" } });
  return NextResponse.json({ success: true, data: keys.map((k) => ({ key_id: k.key_id, name: k.name, key_prefix: k.key_prefix, scopes: k.scopes, created_at: k.created_at, last_used_at: k.last_used_at, revoked_at: k.revoked_at })) });
}

export async function POST(req: Request) {
  const who = await requireTenantAdmin();
  if (who instanceof NextResponse) return who;
  const t = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: who.tenantId }, select: { tailor_enabled: true } });
  if (!t?.tailor_enabled) return NextResponse.json({ success: false, error: "The Tailor module is not enabled for your account. Contact support to turn it on." }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const name = String(b.name || "").trim().slice(0, 100);
  if (name.length < 2) return NextResponse.json({ success: false, error: "Give the key a name, e.g. 'Website order tracking'" }, { status: 400 });
  const active = await rawPrisma.tbl_api_key.count({ where: { tenant_id: who.tenantId, revoked_at: null } });
  if (active >= MAX_ACTIVE_KEYS) return NextResponse.json({ success: false, error: `You can have at most ${MAX_ACTIVE_KEYS} active keys. Revoke one first.` }, { status: 400 });

  const k = generateApiKey();
  const row = await rawPrisma.tbl_api_key.create({ data: { tenant_id: who.tenantId, name, key_prefix: k.prefix, key_hash: k.hash, scopes: "tailor:read", created_by: who.email } });
  return NextResponse.json({ success: true, data: { key_id: row.key_id, name, key: k.plain, note: "Copy this key now — it will not be shown again." } });
}

export async function DELETE(req: Request) {
  const who = await requireTenantAdmin();
  if (who instanceof NextResponse) return who;
  const id = Number(new URL(req.url).searchParams.get("id"));
  const r = await rawPrisma.tbl_api_key.updateMany({ where: { key_id: id, tenant_id: who.tenantId, revoked_at: null }, data: { revoked_at: new Date() } });
  return r.count ? NextResponse.json({ success: true }) : NextResponse.json({ success: false, error: "Key not found" }, { status: 404 });
}
