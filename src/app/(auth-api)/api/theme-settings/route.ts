import { NextResponse } from "next/server";
import { prisma, rawPrisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const orderBy = [{ category: "asc" as const }, { setting_key: "asc" as const }];
    const session = await getServerSession(authOptions);
    const user = session?.user as { tenant_id?: number | null } | undefined;
    let settings;
    if (user?.tenant_id) {
      // logged in: the tenant-scoped client returns only this customer's colours
      settings = await prisma.tbl_theme_setting.findMany({ orderBy });
    } else {
      // logged out (login page): the customer is identified by the franchise login link, else the default template
      const slug = new URL(req.url).searchParams.get("slug");
      const shop = slug ? await rawPrisma.tbl_shop.findUnique({ where: { login_slug: slug }, select: { tenant_id: true } }) : null;
      settings = await rawPrisma.tbl_theme_setting.findMany({ where: { tenant_id: shop?.tenant_id ?? null }, orderBy });
    }

    return NextResponse.json({ success: true, data: settings });
  } catch (error) {
    console.error("Error fetching theme settings:", error);
    return NextResponse.json({ success: false, error: `Failed to fetch theme settings: ${error instanceof Error ? error.message : String(error)}` }, { status: 500 });
  }
}

// Bulk update: body = { updates: [{ setting_key, setting_value }, ...] }
export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const updates = Array.isArray(body.updates) ? body.updates : [];

    if (updates.length === 0) {
      return NextResponse.json({ success: false, error: "No updates provided" }, { status: 400 });
    }

    await Promise.all(
      updates.map((u: { setting_key: string; setting_value: string }) =>
        // tenant-scoped client adds tenant_id to this where-clause, so one
        // customer can never change another customer's colours
        prisma.tbl_theme_setting.updateMany({
          where: { setting_key: u.setting_key },
          data: { setting_value: u.setting_value },
        })
      )
    );

    const settings = await prisma.tbl_theme_setting.findMany({
      orderBy: [{ category: "asc" }, { setting_key: "asc" }],
    });

    return NextResponse.json({ success: true, data: settings });
  } catch (error) {
    console.error("Error updating theme settings:", error);
    return NextResponse.json({ success: false, error: `Failed to update theme settings: ${error instanceof Error ? error.message : String(error)}` }, { status: 500 });
  }
}
