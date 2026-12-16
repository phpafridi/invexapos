import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { checkVerifyToken } from "@/lib/emailVerify";
import { appUrl } from "@/lib/appUrl";

export const dynamic = "force-dynamic";

// The link in the confirmation email. Marks the account verified, then sends the owner to their login page.
export async function GET(req: Request) {
  const r = checkVerifyToken(new URL(req.url).searchParams.get("token"));
  if (!r.ok) return NextResponse.redirect(`${appUrl()}/signup?verify=${r.reason}`, 303);
  const t = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: r.tenantId }, include: { shops: { select: { login_slug: true }, orderBy: [{ is_head_office: "desc" }, { shop_id: "asc" }], take: 1 } } });
  if (!t) return NextResponse.redirect(`${appUrl()}/signup?verify=invalid`, 303);
  if (!t.email_verified_at) {
    await rawPrisma.tbl_tenant.update({ where: { tenant_id: t.tenant_id }, data: { email_verified_at: new Date() } });
    await rawPrisma.tbl_subscription_event.create({ data: { tenant_id: t.tenant_id, type: "email_verified", message: "Owner confirmed their email", actor: t.owner_email } });
  }
  const slug = t.shops[0]?.login_slug;
  return NextResponse.redirect(`${appUrl()}${slug ? `/login/${slug}` : "/"}?verified=1`, 303);
}
