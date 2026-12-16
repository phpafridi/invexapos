import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { rawPrisma } from "@/lib/prisma";
import { readProof, mimeForProof } from "@/lib/billing/proof";

export const dynamic = "force-dynamic";

// Shows a payment screenshot to the platform owner, or to the customer's own owner/admin. Nobody else.
export async function GET(_req: Request, ctx: { params: Promise<{ reference: string }> }) {
  const { reference } = await ctx.params;
  const session = await getServerSession(authOptions);
  const u = session?.user as any;
  if (!u || u.is_active === false) return NextResponse.json({ success: false, error: "Please log in." }, { status: 401 });
  const p = await rawPrisma.tbl_payment.findUnique({ where: { reference }, select: { tenant_id: true, proof_file: true } });
  const allowed = u.is_platform_admin || (p && u.tenant_id === p.tenant_id && (u.is_super_admin || u.flag === "1"));
  if (!p || !allowed || !p.proof_file) return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
  try {
    const data = await readProof(p.proof_file);
    return new NextResponse(new Uint8Array(data), { headers: { "Content-Type": mimeForProof(p.proof_file), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": `inline; filename="${reference}.${p.proof_file.split(".").pop()}"` } });
  } catch {
    return NextResponse.json({ success: false, error: "File missing" }, { status: 404 });
  }
}
