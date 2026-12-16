import { checkPassword } from "@/lib/security/policy";
import { NextResponse } from "next/server";
import { safeUploadName } from "@/lib/safeFile";
import { assertWithinPlan } from "@/lib/billing/service";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcrypt";
import { writeFile } from "fs/promises";
import { join } from "path";
import { cleanStaffPermissions } from "@/lib/staffPermissions";
import { getShopScope, canManageUsers } from "@/lib/getShopScope";
import { logActivity } from "@/lib/auditLog";
import { rejectIfNotLoggedIn } from "@/lib/apiGuards";
import { uploadSizeError } from "@/lib/uploadLimits";

export async function POST(req: Request) {
  try {
    // Reject anonymous callers before buffering what can now be a large body.
    const denied = await rejectIfNotLoggedIn();
    if (denied) return denied;

    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const sizeError = file ? uploadSizeError(file.size, "Photo") : null;
    if (sizeError) {
      return NextResponse.json({ error: sizeError }, { status: 413 });
    }
    const name = formData.get("name") as string;
    const email = formData.get("email") as string;
    const password = formData.get("password") as string;
    const user_type = formData.get("user_type") === "1" ? "1" : "0"; // only staff or shop admin — nothing else
    const menus = JSON.parse(formData.get("menus") as string || "[]") as string[];

    if (!name || !email || !password) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 });
    }

    const scope = await getShopScope();
    if (!canManageUsers(scope)) {
      return NextResponse.json({ error: "Only a franchise admin or Head Office can create staff accounts" }, { status: 403 });
    }
    if (scope.tenantId) await assertWithinPlan(scope.tenantId, "users"); // plan limit
    const requestedShopId = formData.get("shop_id") ? Number(formData.get("shop_id")) : null;
    const requestedSuperAdmin = formData.get("is_super_admin") === "true";

    // A shop-level admin can only create staff for their own shop and can
    // never grant the CEO/super-admin flag. Only an existing super admin
    // can register another super admin or assign someone to a different shop.
    const shop_id = scope.isSuperAdmin ? requestedShopId : (scope.shopId ?? requestedShopId);
    const is_super_admin = scope.isSuperAdmin ? requestedSuperAdmin : false;

    // Save image or use default
    let imageName: string;
    if (file && file.size > 0) {
      const buffer = Buffer.from(await file.arrayBuffer());
      imageName = safeUploadName(file.name, "user_");
      await writeFile(join(process.cwd(), "uploads", imageName), buffer);
    } else {
      // ✅ fallback to default picture
      imageName = "user.jpg";
    }

    const badPw = await checkPassword(password, { email, name });
    if (badPw) return NextResponse.json({ success: false, error: `Password: ${badPw}` }, { status: 400 });
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user
    const user = await prisma.user.create({
      data: {
        name,
        email,
        password: hashedPassword,
        flag: user_type,
        image: imageName, // either uploaded filename OR default
        shop_id,
        is_super_admin,
      },
    });

    // Save roles for normal user
    if (menus.length > 0 && user_type === "0") {
      // only permissions this business offers — anything else sent to the server is dropped
      const uniqueMenus = await cleanStaffPermissions(scope.tenantId, menus);
      const rolesData = uniqueMenus.map((menu) => ({
        email: user.email,
        menu_name: menu,
      }));
      await prisma.user_role.createMany({ data: rolesData });
    }

    await logActivity({
      action: 'user.create',
      entityType: 'user',
      entityId: user.id,
      description: `Staff account created: ${user.name} (${user.email}), role: ${is_super_admin ? 'Head Office' : user_type === '1' ? 'Franchise Admin' : 'Staff'}`,
      shopIdOverride: shop_id ?? undefined,
    });

    return NextResponse.json({ success: true, user });
  } catch (err: any) {
    // plan / demo limit: a normal answer the screen can show, not a crash
    if (/plan allows/i.test(String(err?.message))) return NextResponse.json({ success: false, error: err.message, code: "PLAN_LIMIT" }, { status: 403 });
    console.error(err);
    return NextResponse.json({ error: `Failed to create user: ${err?.message || err}` }, { status: 500 });
  }
}
