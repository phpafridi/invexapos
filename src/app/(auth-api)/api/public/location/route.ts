import { notifyTicket } from "@/lib/realtime/notify";
import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { getClientIp } from "@/lib/loginRateLimit";

export const dynamic = "force-dynamic";
const valid = (t: string) => /^[A-Za-z0-9_-]{16,40}$/.test(t);

// The customer's "send my location" page. Public: knows nothing but the random link token.
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("t") || "";
  if (!valid(token)) return NextResponse.json({ success: false, error: "Link not valid" }, { status: 404 });
  const t = await rawPrisma.tbl_rest_ticket.findUnique({ where: { location_token: token }, select: { ticket_no: true, shop_id: true, delivery_status: true, location_at: true, status: true } });
  if (!t || t.status === "cancelled") return NextResponse.json({ success: false, error: "This link is no longer active." }, { status: 404 });
  const shop = await rawPrisma.tbl_business_profile.findFirst({ where: { shop_id: t.shop_id }, select: { company_name: true, phone: true } });
  return NextResponse.json({ success: true, data: { order_no: t.ticket_no, shop: shop?.company_name || "", shop_phone: shop?.phone || "", delivered: t.delivery_status === "delivered", sent: Boolean(t.location_at) } });
}

// body: { t, lat, lng }
export async function POST(req: Request) {
  const ip = getClientIp(req.headers as any);
  const hour = new Date(Date.now() - 3600_000);
  if ((await rawPrisma.tbl_login_attempt.count({ where: { email: "location", ip_address: ip, attempted_at: { gte: hour } } })) >= 30)
    return NextResponse.json({ success: false, error: "Too many tries. Please call the restaurant." }, { status: 429 });
  await rawPrisma.tbl_login_attempt.create({ data: { email: "location", ip_address: ip, success: true } });
  const b = await req.json().catch(() => ({}));
  const token = String(b.t || ""), lat = Number(b.lat), lng = Number(b.lng);
  if (!valid(token) || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return NextResponse.json({ success: false, error: "Location not valid" }, { status: 400 });
  const t = await rawPrisma.tbl_rest_ticket.findUnique({ where: { location_token: token }, select: { ticket_id: true, status: true, delivery_status: true } });
  if (!t || t.status === "cancelled" || t.delivery_status === "delivered") return NextResponse.json({ success: false, error: "This link is no longer active." }, { status: 404 });
  await rawPrisma.tbl_rest_ticket.update({ where: { ticket_id: t.ticket_id }, data: { delivery_lat: lat, delivery_lng: lng, location_at: new Date() } });
  notifyTicket(t.ticket_id, ['dispatch', 'rider', 'floor']); // the pin appears on the board and the rider's map at once
  return NextResponse.json({ success: true });
}
