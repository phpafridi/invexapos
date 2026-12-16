import { readFile } from "fs/promises";
import { join, basename } from "path";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { rawPrisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: any
) {
  try {
    const params = await context.params;            // ✅ await params
    const filename = basename(params.filename);     // safe from path traversal
    // Uploaded files (staff photos, product/customer photos) are private to logged-in users.
    // Only business logos/favicons are public, because the login page shows them.
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      const isBranding = await rawPrisma.tbl_business_profile.findFirst({ where: { OR: [{ logo: filename }, { favicon: filename }] }, select: { business_profile_id: true } });
      if (!isBranding) return new Response("Not found", { status: 404 });
    }
    const filePath = join(process.cwd(), "uploads", filename);

    const fileBuffer = await readFile(filePath);    // Node Buffer
    const uint8Array = new Uint8Array(fileBuffer);  // convert to Uint8Array

    const ext = filename.split(".").pop()?.toLowerCase();
    let contentType = "application/octet-stream";
    if (ext === "png") contentType = "image/png";
    if (ext === "jpg" || ext === "jpeg") contentType = "image/jpeg";
    if (ext === "webp") contentType = "image/webp";

    return new Response(uint8Array, {               // ✅ use Uint8Array
      headers: { "Content-Type": contentType },
    });
  } catch (err) {
    return new Response("File not found", { status: 404 });
  }
}
