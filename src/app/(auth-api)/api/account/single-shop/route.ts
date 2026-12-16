// Owner: "I only have one shop" — remove an unused Head Office and go back to the normal shop screens.
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { rawPrisma } from "@/lib/prisma";
import { revertToSingleShop } from "@/lib/billing/provision";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const session = await getServerSession(authOptions);
    const u = session?.user as { email?: string; tenant_id?: number | null; is_super_admin?: boolean } | undefined;
    if (!u?.email || !u.tenant_id) return NextResponse.json({ success: false, error: "Please log in again." }, { status: 401 });
    const t = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: u.tenant_id }, select: { owner_email: true } });
    if (!t || t.owner_email.toLowerCase() !== u.email.toLowerCase() || !u.is_super_admin)
      return NextResponse.json({ success: false, error: "Only the owner can do this." }, { status: 403 });
    const r = await revertToSingleShop(u.tenant_id, `owner:${u.email}`);
    return NextResponse.json({ success: true, data: r });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : String(e) }, { status: 409 });
  }
}
