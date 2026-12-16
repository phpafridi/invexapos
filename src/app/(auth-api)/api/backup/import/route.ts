import { NextResponse } from "next/server";
import { rawPrisma as prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/apiGuards";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB, formatFileSize } from "@/lib/uploadLimits";

export async function POST(req: Request) {
  try {
    // A restore truncates and replaces EVERY table of EVERY customer, so only the platform
    // owner may do it, and only with an explicit confirmation phrase. Customers cannot restore
    // here (it would wipe other customers); per-customer restore is done by support.
    const admin = await requirePlatformAdmin();
    if (admin instanceof NextResponse) return admin;

    const declaredSize = Number(req.headers.get("content-length") || 0);
    if (declaredSize > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { success: false, error: `Backup file is too large (${formatFileSize(declaredSize)}). The maximum allowed size is ${MAX_UPLOAD_MB} MB.` },
        { status: 413 }
      );
    }

    const body = await req.json();
    if (body.confirm !== "WIPE ALL CUSTOMERS AND RESTORE") {
      return NextResponse.json({ success: false, error: 'Add "confirm": "WIPE ALL CUSTOMERS AND RESTORE" to the file to proceed. This replaces the data of ALL customers.' }, { status: 400 });
    }
    const tables = (body.tables || {}) as Record<string, Record<string, unknown>[]>;

    if (Object.keys(tables).length === 0) {
      return NextResponse.json({ success: false, error: "Backup file has no table data" }, { status: 400 });
    }

    await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(`SET FOREIGN_KEY_CHECKS=0`);

        for (const [tableName, rows] of Object.entries(tables)) {
          await tx.$executeRawUnsafe(`TRUNCATE TABLE \`${tableName}\``);
          if (!rows || rows.length === 0) continue;

          const columns = Object.keys(rows[0]);
          const colList = columns.map((c) => `\`${c}\``).join(", ");
          const placeholders = columns.map(() => "?").join(", ");

          for (const row of rows) {
            const values = columns.map((c) => row[c]);
            await tx.$executeRawUnsafe(
              `INSERT INTO \`${tableName}\` (${colList}) VALUES (${placeholders})`,
              ...values
            );
          }
        }

        await tx.$executeRawUnsafe(`SET FOREIGN_KEY_CHECKS=1`);
      },
      { timeout: 120000, maxWait: 10000 }
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Backup import failed:", error);
    return NextResponse.json({ success: false, error: "Backup import failed. No changes may have been applied — check the file and try again." }, { status: 500 });
  }
}
