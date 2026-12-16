// A 10-minute pass for the live-update service (every customer account — the app does not poll).
// The pass lists the shops whose changes this login may hear about, its account and itself; the service puts the
// socket in those rooms only.
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { rawPrisma } from "@/lib/prisma";
import { setting } from "@/lib/platformSettings";
import { signRealtime } from "@/lib/realtime/token";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession(authOptions);
  const u = session?.user as { id?: string; tenant_id?: number | null; shop_id?: number | null; is_super_admin?: boolean } | undefined;
  if (!u?.id || !u.tenant_id) return NextResponse.json({ enabled: false }, { status: 401 });
  if (setting("REALTIME_ENABLED") === "false" || !process.env.NEXTAUTH_SECRET) return NextResponse.json({ enabled: false });
  const shops = u.is_super_admin || !u.shop_id
    ? (await rawPrisma.tbl_shop.findMany({ where: { tenant_id: u.tenant_id, is_active: true }, select: { shop_id: true } })).map((s) => s.shop_id)
    : [u.shop_id];
  const token = signRealtime({ u: u.id, t: u.tenant_id, s: shops }, process.env.NEXTAUTH_SECRET);
  return NextResponse.json({ enabled: true, token, url: setting("REALTIME_PUBLIC_URL") || "", path: "/socket.io" }, { headers: { "cache-control": "no-store" } });
}
