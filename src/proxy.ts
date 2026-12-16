// Next.js 16 "proxy" (formerly middleware): runs before every matched request — login, permissions, tenant header.
import { getToken } from "next-auth/jwt";
import { isTailorPath, isFbrPath, isInstalmentPath, isRestaurantPath } from "@/lib/modules";
import { NextResponse, NextRequest } from "next/server";
import { TENANT_HEADER, signTenantHeader } from "@/lib/tenancy/tenantContext";

// APIs that must keep working for a customer whose subscription has lapsed:
// logging in/out, paying, and the public pieces the login page needs.
const ALLOWED_WHEN_BLOCKED = ["/api/auth", "/api/billing", "/api/public", "/api/ping", "/api/theme-settings", "/api/shops/by-slug", "/api/cron", "/api/webhooks", "/api/backup/export"];

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  // Never trust a tenant header from the outside — rebuild it from the verified login token.
  const reqHeaders = new Headers(request.headers);
  reqHeaders.delete(TENANT_HEADER);

  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
  });

  const isPlatformAdmin = token?.is_platform_admin === true;
  const blocked = token?.tenant_blocked === true && !isPlatformAdmin;
  const tailorOff = token?.tenant_tailor === false && !isPlatformAdmin && Boolean(token?.tenant_id);
  // FBR is opt-in: anything but an explicit `true` from the platform owner means OFF.
  const fbrOff = token?.tenant_fbr !== true && !isPlatformAdmin && Boolean(token?.tenant_id);
  const restaurantOff = token?.tenant_restaurant !== true && !isPlatformAdmin && Boolean(token?.tenant_id);
  const instalmentsOff = token?.tenant_instalments !== true && !isPlatformAdmin && Boolean(token?.tenant_id);

  if (token?.tenant_id && !isPlatformAdmin) {
    reqHeaders.set(TENANT_HEADER, await signTenantHeader(Number(token.tenant_id)));
  }
  const pass = () => NextResponse.next({ request: { headers: reqHeaders } });
  const isApi = pathname.startsWith("/api/");
  const authApi = pathname.startsWith("/api/auth") || pathname.startsWith("/api/public") || pathname.startsWith("/api/password");

  // Logged out everywhere (password reset, "log out all devices", session time limit, account disabled).
  if (token && token.is_active === false && !authApi) {
    if (isApi) return NextResponse.json({ success: false, error: "Please log in again." }, { status: 401 });
    const response = NextResponse.redirect(new URL("/", request.url));
    response.cookies.delete("next-auth.session-token");
    response.cookies.delete("__Secure-next-auth.session-token");
    return response;
  }
  // Maintenance mode (Platform → Settings → All customers): customers wait; the platform owner works normally.
  if (token?.maintenance === true && !isPlatformAdmin && !authApi && !pathname.startsWith("/api/cron") && !pathname.startsWith("/api/webhooks")) {
    if (isApi) return NextResponse.json({ success: false, error: "Maintenance in progress. Please try again shortly.", code: "MAINTENANCE" }, { status: 503 });
    return NextResponse.redirect(new URL("/maintenance", request.url));
  }
  // Two-step login is required but not set up yet → the security page first.
  if (token?.needs_2fa_setup === true && !isApi && !pathname.startsWith("/account/security")) {
    return NextResponse.redirect(new URL("/account/security?required=1", request.url));
  }

  // ---- API routes: only add the tenant header and enforce the subscription block.
  if (tailorOff && isTailorPath(pathname)) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ success: false, error: "The Tailor module is not enabled for your account.", code: "MODULE_DISABLED" }, { status: 403 });
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  if (restaurantOff && isRestaurantPath(pathname)) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ success: false, error: "The Restaurant module is not enabled for your account.", code: "MODULE_DISABLED" }, { status: 403 });
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  if (instalmentsOff && isInstalmentPath(pathname)) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ success: false, error: "Instalments are not enabled for your account.", code: "MODULE_DISABLED" }, { status: 403 });
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  if (fbrOff && isFbrPath(pathname)) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ success: false, error: "FBR integration is not enabled for your account.", code: "MODULE_DISABLED" }, { status: 403 });
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  if (pathname.startsWith("/api/")) {
    if (blocked && !ALLOWED_WHEN_BLOCKED.some((p) => pathname.startsWith(p))) {
      return NextResponse.json(
        { success: false, error: "Your subscription is not active. Please renew to continue.", code: "SUBSCRIPTION_INACTIVE" },
        { status: 402 }
      );
    }
    if (pathname.startsWith("/api/platform") && !isPlatformAdmin) {
      return NextResponse.json({ success: false, error: "Platform admin only." }, { status: 403 });
    }
    return pass();
  }

  // ---- Platform (SaaS owner) area
  if (pathname.startsWith("/platform")) {
    if (!token) return NextResponse.redirect(new URL("/", request.url));
    if (!isPlatformAdmin) return NextResponse.redirect(new URL("/dashboard", request.url));
    return pass();
  }

  // ---- Customer billing / account pages: any logged-in tenant user (also when blocked)
  if (pathname.startsWith("/account")) {
    if (!token) return NextResponse.redirect(new URL("/", request.url));
    if (pathname.startsWith("/account/security")) return pass(); // every logged-in person, platform owner included
    if (isPlatformAdmin) return NextResponse.redirect(new URL("/platform", request.url));
    return pass();
  }

  const isPublicPath = pathname === "/";

  // 1. Public path `/`
  if (isPublicPath) {
    if (token) {
      if (isPlatformAdmin) return NextResponse.redirect(new URL("/platform", request.url));
      if (blocked) return NextResponse.redirect(new URL("/account/billing", request.url));
      if (token.flag === "1") {
        return NextResponse.redirect(new URL("/dashboard", request.url));
      }

      const roles = (token.roles as string[]) || [];
      const firstAllowed = roles.find((r) => r.startsWith("/dashboard"));

      return NextResponse.redirect(new URL(firstAllowed || "/dashboard", request.url));
    }
    return pass();
  }

  // 2. Private paths `/dashboard`
  if (pathname.startsWith("/dashboard")) {
    if (!token) {
      return NextResponse.redirect(new URL("/", request.url));
    }
    if (isPlatformAdmin) return NextResponse.redirect(new URL("/platform", request.url));

    // Unpaid / expired / suspended customer: everything except the billing page is locked.
    if (blocked) return NextResponse.redirect(new URL("/account/billing", request.url));

    // Force logout for a disabled account — the periodic re-check in the
    // jwt callback (auth.ts) catches this within 60 seconds even if the
    // person is already mid-session, not just on their next fresh login.
    if (token.is_active === false) {
      const response = NextResponse.redirect(new URL("/", request.url));
      response.cookies.delete("next-auth.session-token");
      response.cookies.delete("__Secure-next-auth.session-token");
      return response;
    }

    // Admin bypass
    if (token.flag === "1") {
      return pass();
    }

    const roles = (token.roles as string[]) || [];

    // `/dashboard` root — if the user has the actual Dashboard
    // permission, let them see it. Otherwise send them to their first
    // allowed page instead.
    if (pathname === "/dashboard") {
      if (roles.includes("/dashboard")) {
        return pass();
      }
      const firstAllowed = roles.find((r) => r.startsWith("/dashboard/"));
      // no pages at all: "/" would send them straight back here (endless redirect loop)
      return NextResponse.redirect(new URL(firstAllowed || "/no-access", request.url));
    }

    // Deliberately no exact-path permission check here (dynamic detail routes can never match
    // a static permission). Page/action access is enforced by hasPermission() and by scoped
    // data access (scopeWhere + the tenant-isolation client).
  }

  return pass();
}

export const config = {
  matcher: ["/", "/dashboard/:path*", "/api/:path*", "/account/:path*", "/platform/:path*"],
};
