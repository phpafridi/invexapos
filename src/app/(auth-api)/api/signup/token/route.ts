import { NextResponse } from "next/server";
import { issueSignupToken } from "@/lib/signupGuard";

export const dynamic = "force-dynamic";
export async function GET() { return NextResponse.json({ success: true, token: issueSignupToken() }, { headers: { "Cache-Control": "no-store" } }); }
