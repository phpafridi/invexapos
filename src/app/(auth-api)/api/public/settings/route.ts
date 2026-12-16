import { NextResponse } from "next/server";
import { ensureSettings, setting } from "@/lib/platformSettings";
import { demoHours } from "@/lib/demo";

export const dynamic = "force-dynamic";

// Public, non-secret settings for the signup / billing pages.
export async function GET() {
  await ensureSettings();
  return NextResponse.json({ success: true, data: {
    app_name: setting("APP_NAME") || "Invexa",
    demo_hours: demoHours(),
    signup_enabled: setting("SIGNUP_ENABLED") !== "false",
    support_phone: setting("SUPPORT_PHONE") || null,
    announcement: setting("ANNOUNCEMENT") || null,
    maintenance_message: setting("MAINTENANCE_MESSAGE") || null,
    password_min: Number(setting("PASSWORD_MIN_LENGTH") || 8),
  } });
}
