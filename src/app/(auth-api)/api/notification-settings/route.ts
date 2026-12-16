import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getShopScope } from "@/lib/getShopScope";
import { rejectIfNotLoggedIn } from "@/lib/apiGuards";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // This returns SMTP credentials, so it must never be reachable anonymously.
    const denied = await rejectIfNotLoggedIn();
    if (denied) return denied;
    const scope = await getShopScope();
    if (!scope.isSuperAdmin && !scope.isShopAdmin) {
      return NextResponse.json({ success: false, error: "Not allowed" }, { status: 403 });
    }
    const config = await prisma.tbl_notification_config.findFirst();
    // Never send the stored secrets back to the browser.
    const safe = config ? { ...config, smtp_password: config.smtp_password ? "********" : null, whatsapp_api_token: config.whatsapp_api_token ? "********" : null } : config;
    return NextResponse.json({ success: true, data: safe });
  } catch (error) {
    console.error("Error fetching notification settings:", error);
    return NextResponse.json({ success: false, error: `Failed to fetch notification settings: ${error instanceof Error ? error.message : String(error)}` }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const scope = await getShopScope();
    if (!scope.isSuperAdmin) {
      return NextResponse.json({ success: false, error: "Only Head Office can change notification settings" }, { status: 403 });
    }
    const body = await req.json();

    // One config row per customer account (the tenant-scoped client filters by tenant).
    const existing = await prisma.tbl_notification_config.findFirst();
    const MASK = "********";
    const keepOrSet = (incoming: unknown, current: string | null | undefined) =>
      incoming === MASK ? (current ?? null) : ((incoming as string) || null);

    const data = {
      notify_email_enabled: Boolean(body.notify_email_enabled),
      notify_whatsapp_enabled: Boolean(body.notify_whatsapp_enabled),
      smtp_host: body.smtp_host || null,
      smtp_port: body.smtp_port ? Number(body.smtp_port) : 587,
      smtp_secure: Boolean(body.smtp_secure),
      smtp_user: body.smtp_user || null,
      smtp_password: keepOrSet(body.smtp_password, existing?.smtp_password),
      smtp_from_email: body.smtp_from_email || null,
      smtp_from_name: body.smtp_from_name || null,
      whatsapp_api_url: body.whatsapp_api_url || null,
      whatsapp_api_token: keepOrSet(body.whatsapp_api_token, existing?.whatsapp_api_token),
    };
    const saved = existing
      ? await prisma.tbl_notification_config.update({ where: { config_id: existing.config_id }, data })
      : await prisma.tbl_notification_config.create({ data });
    const config = { ...saved, smtp_password: saved.smtp_password ? MASK : null, whatsapp_api_token: saved.whatsapp_api_token ? MASK : null };

    return NextResponse.json({ success: true, data: config });
  } catch (error) {
    console.error("Error updating notification settings:", error);
    return NextResponse.json({ success: false, error: `Failed to update notification settings: ${error instanceof Error ? error.message : String(error)}` }, { status: 500 });
  }
}
