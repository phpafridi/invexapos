import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireTenantAdmin } from "@/lib/apiGuards";
import { getShopScope } from "@/lib/getShopScope";
import { fbrEnabledForTenant } from "@/lib/fbr/guard";
import { retryFailed } from "@/lib/fbr/service";

export const dynamic = "force-dynamic";

async function gate() {
  const who = await requireTenantAdmin();
  if (who instanceof NextResponse) return who;
  if (!(await fbrEnabledForTenant(who.tenantId))) {
    return NextResponse.json({ success: false, error: "FBR integration is not enabled for your account.", code: "MODULE_DISABLED" }, { status: 403 });
  }
  return who;
}

// The FBR queue: what was sent, what is waiting, what FBR refused.
export async function GET(req: Request) {
  const g = await gate(); if (g instanceof NextResponse) return g;
  const scope = await getShopScope();
  const u = new URL(req.url);
  const status = u.searchParams.get("status");
  const asked = Number(u.searchParams.get("shop_id") || 0);
  const where: any = {};
  if (["pending", "failed", "submitted"].includes(status || "")) where.status = status;
  if (!scope.isSuperAdmin) where.shop_id = scope.shopId ?? -1; else if (asked) where.shop_id = asked;
  const [rows, counts] = await Promise.all([
    prisma.tbl_fbr_invoice.findMany({
      where, orderBy: { fbr_invoice_id: "desc" }, take: 200,
      select: { fbr_invoice_id: true, shop_id: true, kind: true, usin: true, ref_usin: true, status: true, attempts: true, next_attempt_at: true, fbr_invoice_number: true, response_code: true, last_error: true, submitted_at: true, created_at: true },
    }),
    prisma.tbl_fbr_invoice.groupBy({ by: ["status"], where: !scope.isSuperAdmin ? { shop_id: scope.shopId ?? -1 } : {}, _count: { _all: true } }),
  ]);
  const summary: Record<string, number> = { pending: 0, failed: 0, submitted: 0 };
  for (const c of counts) summary[c.status] = c._count._all;
  return NextResponse.json({ success: true, data: rows, summary });
}

// body: { id } — try a failed / waiting invoice again right now
export async function POST(req: Request) {
  const g = await gate(); if (g instanceof NextResponse) return g;
  const scope = await getShopScope();
  const b = await req.json().catch(() => ({}));
  const id = Number(b.id);
  if (!id) return NextResponse.json({ success: false, error: "Missing id" }, { status: 400 });
  const row = await prisma.tbl_fbr_invoice.findUnique({ where: { fbr_invoice_id: id }, select: { shop_id: true } }); // tenant-scoped
  if (!row || (!scope.isSuperAdmin && row.shop_id !== scope.shopId)) return NextResponse.json({ success: false, error: "Invoice not found." }, { status: 404 });
  const r = await retryFailed(prisma, id);
  return NextResponse.json({ success: true, data: r });
}
