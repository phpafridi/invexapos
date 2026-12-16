import { checkPassword } from "@/lib/security/policy";
import { NextResponse } from "next/server";
import { compare, hash } from "bcrypt";
import { rawPrisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/apiGuards";

export const dynamic = "force-dynamic";

// The platform owner changes their own login email / password. Needs the current password.
export async function POST(req: Request) {
  const admin = await requirePlatformAdmin();
  if (admin instanceof NextResponse) return admin;
  const b = await req.json().catch(() => ({}));
  const me = await rawPrisma.user.findUnique({ where: { email: admin.email } });
  if (!me?.password || !me.is_platform_admin) return NextResponse.json({ success: false, error: "Your account was not found." }, { status: 404 });
  if (!(await compare(String(b.current || ""), me.password))) return NextResponse.json({ success: false, error: "The current password is wrong." }, { status: 400 });
  const data: { email?: string; password?: string } = {};
  const email = String(b.email || "").trim().toLowerCase();
  if (email && email !== me.email) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return NextResponse.json({ success: false, error: "Enter a valid email." }, { status: 400 });
    if (await rawPrisma.user.findUnique({ where: { email } })) return NextResponse.json({ success: false, error: "That email is already used by another login." }, { status: 400 });
    data.email = email;
  }
  const pw = String(b.password || "");
  if (pw) {
    const bad = (await checkPassword(pw, { email: me.email })) || (pw.length < 10 ? "Use at least 10 characters for your platform password." : null);
    if (bad) return NextResponse.json({ success: false, error: bad }, { status: 400 });
    data.password = await hash(pw, 10);
    (data as any).password_changed_at = new Date();
  }
  if (!Object.keys(data).length) return NextResponse.json({ success: false, error: "Nothing to change." }, { status: 400 });
  await rawPrisma.user.update({ where: { id: me.id }, data });
  return NextResponse.json({ success: true });
}
