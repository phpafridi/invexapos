import { NextResponse } from "next/server";
import { tenantClient } from "@/lib/prisma";
import { authenticateApiKey } from "@/lib/publicApi/auth";
import { ok, fail } from "@/lib/publicApi/respond";
import { parseTailorQuery, phoneCandidates, toPublicOrder } from "@/lib/publicApi/tailor";

export const dynamic = "force-dynamic";

/**
 * GET /api/public/v1/tailor/orders?email=&phone=&order_number=&status=&limit=&cursor=
 * Authorization: Bearer ivx_live_...
 * Lists a customer's tailoring orders, newest first. Pagination: pass meta.next_cursor as ?cursor=.
 */
export async function GET(req: Request) {
  const ctx = await authenticateApiKey(req, "tailor:read");
  if (ctx instanceof NextResponse) return ctx;

  const parsed = parseTailorQuery(new URL(req.url).searchParams);
  if ("error" in parsed) return fail("validation_error", parsed.error, ctx.requestId, { field: parsed.field }, ctx.headers);
  const q = parsed.query;

  try {
    const db = tenantClient(ctx.tenantId); // every query below is confined to this customer's account
    const or: object[] = [];
    if (q.email) or.push({ email: q.email });
    if (q.phone) or.push({ phone: { in: phoneCandidates(q.phone) } });
    const customers = or.length ? await db.tbl_customer.findMany({ where: { OR: or }, select: { customer_id: true } }) : [];

    if (or.length && customers.length === 0 && !q.orderNumber) {
      return ok([], { count: 0, next_cursor: null }, ctx.requestId, ctx.headers);
    }

    const rows = await db.tbl_tailor_order.findMany({
      where: {
        ...(customers.length ? { customer_id: { in: customers.map((c) => c.customer_id) } } : {}),
        ...(q.orderNumber ? { order_number: q.orderNumber } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(q.cursor ? { tailor_order_id: { lt: q.cursor } } : {}),
      },
      orderBy: { tailor_order_id: "desc" },
      take: q.limit + 1,
      select: {
        tailor_order_id: true, order_number: true, garment_type: true, quantity: true, status: true, order_date: true, promised_date: true,
        ready_date: true, delivered_date: true, price: true, advance_paid: true, delivery_method: true, tracking_note: true, shop: { select: { shop_name: true } },
      },
    });

    const page = rows.slice(0, q.limit);
    const nextCursor = rows.length > q.limit ? page[page.length - 1].tailor_order_id : null;
    return ok(page.map(toPublicOrder), { count: page.length, next_cursor: nextCursor }, ctx.requestId, ctx.headers);
  } catch (e) {
    console.error("[public-api] tailor list failed", ctx.requestId, e);
    return fail("internal_error", "Something went wrong. Quote the request id to support.", ctx.requestId, undefined, ctx.headers);
  }
}
