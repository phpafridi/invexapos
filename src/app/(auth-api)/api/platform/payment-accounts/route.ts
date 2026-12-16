import { NextResponse } from "next/server";
import { rawPrisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/apiGuards";

export const dynamic = "force-dynamic";
const KINDS = ["bank", "easypaisa", "jazzcash", "other"];
const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

// The platform owner's own accounts that customers transfer money into.
export async function GET() {
  const admin = await requirePlatformAdmin();
  if (admin instanceof NextResponse) return admin;
  const rows = await rawPrisma.tbl_payment_account.findMany({ orderBy: [{ sort_order: "asc" }, { payment_account_id: "asc" }] });
  return NextResponse.json({ success: true, data: rows });
}

// body: { id?, kind, provider, account_title, account_number, iban?, branch?, instructions?, is_active?, sort_order? }
export async function POST(req: Request) {
  const admin = await requirePlatformAdmin();
  if (admin instanceof NextResponse) return admin;
  const b = await req.json().catch(() => ({}));
  const kind = KINDS.includes(b.kind) ? b.kind : "bank";
  const data = {
    kind, provider: str(b.provider, 100) || (kind === "easypaisa" ? "Easypaisa" : kind === "jazzcash" ? "JazzCash" : ""),
    account_title: str(b.account_title, 150), account_number: str(b.account_number, 60),
    iban: str(b.iban, 40).toUpperCase().replace(/\s+/g, "") || null, branch: str(b.branch, 150) || null, instructions: str(b.instructions, 500) || null,
    is_active: b.is_active !== false, sort_order: Number.isFinite(Number(b.sort_order)) ? Math.trunc(Number(b.sort_order)) : 0,
  };
  if (!data.provider || !data.account_title || !data.account_number) {
    return NextResponse.json({ success: false, error: "Bank / service name, account title and account number are required." }, { status: 400 });
  }
  if (data.iban && !/^PK\d{2}[A-Z]{4}[0-9A-Z]{16}$/.test(data.iban)) {
    return NextResponse.json({ success: false, error: "IBAN should look like PK36SCBL0000001123456702 (24 characters)." }, { status: 400 });
  }
  const id = Number(b.id) || 0;
  const row = id
    ? await rawPrisma.tbl_payment_account.update({ where: { payment_account_id: id }, data })
    : await rawPrisma.tbl_payment_account.create({ data });
  return NextResponse.json({ success: true, data: row });
}

export async function DELETE(req: Request) {
  const admin = await requirePlatformAdmin();
  if (admin instanceof NextResponse) return admin;
  const id = Number(new URL(req.url).searchParams.get("id"));
  const r = await rawPrisma.tbl_payment_account.deleteMany({ where: { payment_account_id: id } });
  return r.count ? NextResponse.json({ success: true }) : NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
}
