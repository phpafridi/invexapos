import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { getClientIp } from "@/lib/loginRateLimit";
import { loginSlugForEmail } from "@/lib/billing/provision";

export const dynamic = "force-dynamic";

// Signup step 1: is this email free, and which login address will the shop get? Rate-limited per IP.
export async function POST(req: Request) {
  try {
    const ip = getClientIp(req.headers as any);
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const recent = await rawPrisma.tbl_login_attempt.count({ where: { email: "signup-check", ip_address: ip, attempted_at: { gte: since } } });
    if (recent >= 40) return NextResponse.json({ success: false, error: "Too many checks from this network. Please try again later." }, { status: 429 });
    await rawPrisma.tbl_login_attempt.create({ data: { email: "signup-check", ip_address: ip, success: true } });
    const b = await req.json().catch(() => ({}));
    const email = String(b.email || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 190) return NextResponse.json({ success: false, error: "Please enter a valid email address" }, { status: 400 });
    if (await rawPrisma.user.findUnique({ where: { email }, select: { id: true } })) {
      return NextResponse.json({ success: true, data: { registered: true } });
    }
    return NextResponse.json({ success: true, data: { registered: false, login_slug: await loginSlugForEmail(email) } });
  } catch {
    return NextResponse.json({ success: false, error: "Could not check right now" }, { status: 500 });
  }
}
