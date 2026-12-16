import { NextResponse } from "next/server";
import { tenantClient } from "@/lib/prisma";
import { authenticateApiKey } from "@/lib/publicApi/auth";
import { ok, fail } from "@/lib/publicApi/respond";
import { toPublicOrder } from "@/lib/publicApi/tailor";

export const dynamic = "force-dynamic";

/** GET /api/public/v1/tailor/orders/{order_number} — one order, including its status history. */
export async function GET(req: Request, context: { params: Promise<{ orderNumber: string }> }) {
  const ctx = await authenticateApiKey(req, "tailor:read");
  if (ctx instanceof NextResponse) return ctx;

  const { orderNumber } = await context.params;
  if (!/^[A-Za-z0-9._-]{3,30}$/.test(orderNumber)) return fail("validation_error", "order_number is not valid", ctx.requestId, { field: "order_number" }, ctx.headers);

  try {
    const db = tenantClient(ctx.tenantId);
    const o = await db.tbl_tailor_order.findFirst({
      where: { order_number: orderNumber },
      select: {
        order_number: true, garment_type: true, quantity: true, status: true, order_date: true, promised_date: true, ready_date: true, delivered_date: true,
        price: true, advance_paid: true, delivery_method: true, tracking_note: true, shop: { select: { shop_name: true } },
        status_history: { orderBy: { changed_at: "asc" }, select: { status: true, changed_at: true } },
      },
    });
    if (!o) return fail("not_found", "No order with that number.", ctx.requestId, undefined, ctx.headers);
    const history = o.status_history.map((h) => ({ status: h.status, at: h.changed_at.toISOString() }));
    return ok({ ...toPublicOrder(o), history }, {}, ctx.requestId, ctx.headers);
  } catch (e) {
    console.error("[public-api] tailor get failed", ctx.requestId, e);
    return fail("internal_error", "Something went wrong. Quote the request id to support.", ctx.requestId, undefined, ctx.headers);
  }
}
