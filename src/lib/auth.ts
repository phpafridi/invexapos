import { featuresFor } from './businessTypes';
import { ensureSettings, platformLoginSlug, setting, settingOn, settingNum } from './platformSettings';
import { verifyTotp, useBackupCode } from './security/totp';
import { decryptSecret } from './fbr/secret';
import NextAuth, { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { rawPrisma as prisma } from "@/lib/prisma"; // login happens before any tenant is known, so it must use the unscoped client
import { computeAccess } from "@/lib/billing/access";
import { compare } from "bcrypt";
import { checkLoginRateLimit, recordLoginAttempt, getClientIp } from "@/lib/loginRateLimit";

/** Subscription claims copied into the login token (refreshed every 60s by the jwt callback). */
async function tenantClaims(tenantId: number | null | undefined) {
  if (!tenantId) return { tenant_id: null, tenant_blocked: false, tenant_state: null as string | null, tenant_days_left: null as number | null, tenant_name: null as string | null, tenant_tailor: true, tenant_fbr: false, tenant_paid_until: null as string | null, tenant_is_demo: false, tenant_instalments: false, tenant_restaurant: false, tenant_features: '', tenant_multi: false }
  const t = await prisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId }, include: { plan: { select: { max_shops: true } } } })
  if (!t) return { tenant_id: tenantId, tenant_blocked: true, tenant_state: 'cancelled', tenant_days_left: null, tenant_name: null, tenant_tailor: false, tenant_fbr: false, tenant_paid_until: null, tenant_is_demo: false, tenant_instalments: false, tenant_restaurant: false, tenant_features: '', tenant_multi: false }
  const a = computeAccess(t)
  return { tenant_id: t.tenant_id, tenant_blocked: !a.allowed, tenant_state: a.state, tenant_days_left: a.daysLeft, tenant_name: t.business_name, tenant_tailor: t.tailor_enabled, tenant_fbr: t.fbr_enabled,
    // the date shown to the customer: end of the trial, or the date they have paid up to
    tenant_paid_until: (t.status === 'trial' ? t.trial_ends_at : t.current_period_end)?.toISOString() ?? null, tenant_is_demo: t.is_demo && t.status === 'trial', tenant_instalments: t.instalments_enabled, tenant_restaurant: t.restaurant_enabled,
    // business-type features of any of the account's shops, e.g. "serials,expiry"
    tenant_features: await featureList(t.tenant_id, t.business_type, t.restaurant_enabled),
    // the plan allows more than one shop (owner can add a branch)
    tenant_multi: Boolean(t.plan && t.plan.max_shops !== 1) }
}

/** "serials,expiry,…" for the account's shops; "food" when every shop is a restaurant (the menu is then built around the restaurant). */
async function featureList(tenantId: number, tenantType: string, restaurantOn: boolean): Promise<string> {
  const shops = await prisma.tbl_shop.findMany({ where: { tenant_id: tenantId, is_active: true }, select: { business_type: true, ingredient_stock: true } })
  const types = [tenantType, ...shops.map((x) => x.business_type)]
  const list = Object.entries(featuresFor(types)).filter(([k, v]) => v && ['serials', 'expiry', 'sizes', 'bakery'].includes(k)).map(([k]) => k)
  if (restaurantOn && types.filter(Boolean).length > 0 && types.filter(Boolean).every((x) => x === 'restaurant')) list.push('food')
  if (types.filter(Boolean).length > 0 && types.filter(Boolean).every((x) => x === 'bakery')) list.push('bakeonly')
  // kitchens / bakeries that keep ingredients as expenses (no ingredient stock): the menu offers "Ingredient bills" instead of buying stock
  const kitchens = shops.filter((x) => x.business_type === 'restaurant' || x.business_type === 'bakery')
  if (kitchens.length > 0 && kitchens.every((x) => !x.ingredient_stock)) list.push('simplekitchen')
  return list.join(',')
}

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        shopSlug: { label: "Shop", type: "text" },
        otp: { label: "Code", type: "text" },
      },
      async authorize(credentials, req) {
        if (!credentials?.email || !credentials?.password) return null;
        await ensureSettings();

        const email = credentials.email.trim().toLowerCase();
        const ip = getClientIp(req?.headers || {});

        const rateLimit = await checkLoginRateLimit(email, ip);
        if (!rateLimit.allowed) {
          // Deliberately don't touch the database further or record this
          // as another attempt — the whole point is to stop wasting work
          // on a request we've already decided to reject.
          throw new Error(rateLimit.reason);
        }

        const user = await prisma.user.findUnique({
          where: { email },
          include: { user_roles: true },
        });

        if (!user || !user.password) {
          await recordLoginAttempt(email, ip, false);
          return null;
        }

        const isValid = await compare(credentials.password, user.password);
        if (!isValid) {
          await recordLoginAttempt(email, ip, false);
          return null;
        }

        if (user.tenant_id && !user.is_platform_admin) {
          const tn = await prisma.tbl_tenant.findUnique({ where: { tenant_id: user.tenant_id }, select: { email_verified_at: true } });
          if (tn && !tn.email_verified_at) {
            await recordLoginAttempt(email, ip, false);
            throw new Error('Please confirm your email first — we sent you a link. Use "resend" on the signup page if you cannot find it.');
          }
        }

        if (!user.is_active) {
          await recordLoginAttempt(email, ip, false);
          throw new Error('This account has been disabled. Contact Head Office or your franchise admin.');
        }

        const shop = user.shop_id ? await prisma.tbl_shop.findUnique({ where: { shop_id: user.shop_id }, select: { is_warehouse: true, login_slug: true, is_active: true } }) : null;

        if (shop && !shop.is_active && !user.is_super_admin) {
          await recordLoginAttempt(email, ip, false);
          throw new Error('This franchise/warehouse has been deactivated. Contact Head Office.');
        }

        // A franchise-specific login page (/login/[slug]) passes shopSlug —
        // reject anyone who isn't actually a member of that franchise, even
        // with correct credentials. Head Office can log in anywhere.
        // The SaaS owner signs in at /login/platform; that account belongs to no shop.
        await ensureSettings();
        const platformSlug = platformLoginSlug();
        if (user.is_platform_admin && credentials.shopSlug && credentials.shopSlug !== platformSlug) {
          await recordLoginAttempt(email, ip, false);
          return null;
        }
        if (credentials.shopSlug && !user.is_super_admin && !(user.is_platform_admin && credentials.shopSlug === platformSlug)) {
          const loginShop = await prisma.tbl_shop.findUnique({ where: { login_slug: credentials.shopSlug } });
          if (!loginShop || user.shop_id !== loginShop.shop_id) {
            await recordLoginAttempt(email, ip, false);
            return null;
          }
        }

        // Maintenance: only the platform owner can log in.
        if (settingOn('MAINTENANCE_MODE') && !user.is_platform_admin) {
          throw new Error(setting('MAINTENANCE_MESSAGE') || 'We are doing maintenance. Please try again in a little while.');
        }

        // Two-step login: a 6-digit code from the authenticator app, or one of the backup codes.
        if (user.two_factor_enabled && user.two_factor_secret) {
          const code = String(credentials.otp || '').trim();
          if (!code) throw new Error('OTP_REQUIRED');
          const secret = decryptSecret(user.two_factor_secret);
          let ok2 = Boolean(secret && verifyTotp(secret, code));
          if (!ok2) {
            const left = useBackupCode(user.two_factor_backup, code);
            if (left) { ok2 = true; await prisma.user.update({ where: { id: user.id }, data: { two_factor_backup: JSON.stringify(left) } }); }
          }
          if (!ok2) { await recordLoginAttempt(email, ip, false); throw new Error('OTP_INVALID'); }
        }

        const newNetwork = !(await prisma.tbl_login_attempt.findFirst({ where: { email, ip_address: ip, success: true }, select: { attempt_id: true } }));
        await recordLoginAttempt(email, ip, true);
        if (newNetwork && settingOn('LOGIN_ALERT_EMAILS') && user.tenant_id && (user.is_super_admin || user.flag === '1')) {
          const { emailCustomer } = await import('./billing/email');
          emailCustomer(user.email, { subject: 'New login to your shop', text: `Assalam o Alaikum ${user.name || ''},\n\nYour account was just logged into from a new network (IP ${ip}) at ${new Date().toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}.\n\nIf this was not you, change your password now (use "Forgot password" on your login page) and turn on two-step login in Settings → Security.\n` }).catch(() => {});
        }

        return {
          id: String(user.id),
          name: user.name,
          email: user.email,
          image: user.image,
          flag: user.flag ?? null,
          roles: user.user_roles.map((r) => r.menu_name),
          shop_id: user.shop_id ?? null,
          is_super_admin: user.is_super_admin,
          is_platform_admin: user.is_platform_admin,
          ...(await tenantClaims(user.tenant_id)),
          is_warehouse: shop?.is_warehouse ?? false,
          login_slug: shop?.login_slug ?? null,
          session_version: user.session_version,
          needs_2fa_setup: !user.two_factor_enabled && ((user.is_platform_admin && settingOn('REQUIRE_2FA_PLATFORM')) || (!user.is_platform_admin && Boolean(user.tenant_id) && (user.is_super_admin || user.flag === '1') && settingOn('REQUIRE_2FA_OWNERS'))),
        };
      },
    }),
  ],
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60, // upper bound; the real limit is SESSION_HOURS (Platform → Settings → Security, default 8 h), enforced in the jwt callback
  },
  callbacks: {
    async jwt({ token, user, trigger }) {
      if (user) {
        token.id = (user as any).id;
        token.image = (user as any).image;
        token.flag = (user as any).flag;
        token.roles = (user as any).roles;
        token.shop_id = (user as any).shop_id;
        token.is_super_admin = (user as any).is_super_admin;
        token.is_platform_admin = (user as any).is_platform_admin;
        token.tenant_id = (user as any).tenant_id;
        token.tenant_blocked = (user as any).tenant_blocked;
        token.tenant_state = (user as any).tenant_state;
        token.tenant_days_left = (user as any).tenant_days_left;
        token.tenant_name = (user as any).tenant_name;
        token.tenant_tailor = (user as any).tenant_tailor;
        token.tenant_fbr = (user as any).tenant_fbr === true;
        token.tenant_paid_until = (user as any).tenant_paid_until ?? null;
        token.tenant_is_demo = (user as any).tenant_is_demo === true;
        token.tenant_multi = (user as any).tenant_multi === true;
        token.tenant_instalments = (user as any).tenant_instalments === true;
        token.tenant_restaurant = (user as any).tenant_restaurant === true;
        token.tenant_features = (user as any).tenant_features || '';
        token.is_warehouse = (user as any).is_warehouse;
        token.login_slug = (user as any).login_slug;
        token.is_active = true; // login already rejects a disabled account, so this is always true at sign-in
        token.session_version = (user as any).session_version ?? 0;
        token.needs_2fa_setup = (user as any).needs_2fa_setup === true;
        token.loginAt = Date.now();
        token.rolesCheckedAt = Date.now();
        return token;
      }

      // Re-check permissions from the database periodically (every 60s),
      // not just at login — otherwise editing an employee's access in
      // Edit Employee has zero effect until that employee logs out and
      // back in, since the JWT would keep serving whatever roles existed
      // at sign-in time for the entire life of the session.
      const lastChecked = (token.rolesCheckedAt as number) || 0;
      // …or straight away when the page asks (useSession().update(), e.g. after the demo adds a Head Office)
      if ((trigger === 'update' || Date.now() - lastChecked > 60_000) && token.email) {
        const dbUser = await prisma.user.findUnique({
          where: { email: token.email as string },
          include: { user_roles: true },
        });
        if (dbUser) {
          token.roles = dbUser.user_roles.map((r) => r.menu_name);
          token.shop_id = dbUser.shop_id ?? null;
          token.is_super_admin = dbUser.is_super_admin;
          token.is_platform_admin = dbUser.is_platform_admin;
          token.flag = dbUser.flag ?? null;
          // Subscription status is re-read here too, so a payment (or a suspension) takes effect
          // within a minute for people who are already logged in.
          Object.assign(token, await tenantClaims(dbUser.tenant_id));
          // Re-checked here too, not just at login — this is what forces
          // a mid-session logout when an account gets disabled while the
          // person is already logged in, rather than waiting for their
          // token to naturally expire (up to 8 hours per the session
          // maxAge above).
          token.is_active = dbUser.is_active;
          // "Log out everywhere" (password reset, owner/platform action) bumps session_version.
          if ((dbUser.session_version ?? 0) !== ((token.session_version as number) ?? 0)) token.is_active = false;
          if (dbUser.two_factor_enabled) token.needs_2fa_setup = false;
          if (dbUser.shop_id) {
            const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: dbUser.shop_id }, select: { is_warehouse: true, login_slug: true, is_active: true } });
            token.is_warehouse = shop?.is_warehouse ?? false;
            token.login_slug = shop?.login_slug ?? null;
            // A deactivated franchise/warehouse forces out everyone
            // logged in under it, the same way a deactivated individual
            // account does — Head Office is exempt since they aren't
            // tied to any one shop.
            if (shop && !shop.is_active && !dbUser.is_super_admin) {
              token.is_active = false;
            }
          } else {
            token.is_warehouse = false;
            token.login_slug = null;
          }
        }
        token.rolesCheckedAt = Date.now();
      }
      // Platform → Settings → Security → "Log people out after (hours)"
      const maxHours = settingNum('SESSION_HOURS', 8, 1, 720);
      if (token.loginAt && Date.now() - (token.loginAt as number) > maxHours * 3600_000) token.is_active = false;
      token.maintenance = settingOn('MAINTENANCE_MODE') && token.is_platform_admin !== true;

      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.image = token.image as string | null;
        (session.user as any).flag = token.flag as string | null;
        (session.user as any).roles = token.roles as string[];
        (session.user as any).shop_id = token.shop_id as number | null;
        (session.user as any).is_super_admin = token.is_super_admin as boolean;
        (session.user as any).is_warehouse = token.is_warehouse as boolean;
        (session.user as any).is_active = token.is_active as boolean;
        (session.user as any).needs_2fa_setup = token.needs_2fa_setup === true;
        (session.user as any).login_slug = token.login_slug as string | null;
        (session.user as any).is_platform_admin = Boolean(token.is_platform_admin);
        (session.user as any).tenant_id = (token.tenant_id as number | null) ?? null;
        (session.user as any).tenant_blocked = Boolean(token.tenant_blocked);
        (session.user as any).tenant_state = (token.tenant_state as string | null) ?? null;
        (session.user as any).tenant_days_left = (token.tenant_days_left as number | null) ?? null;
        (session.user as any).tenant_is_demo = token.tenant_is_demo === true;
        (session.user as any).tenant_multi = token.tenant_multi === true;
        (session.user as any).tenant_instalments = token.tenant_instalments === true;
        (session.user as any).tenant_restaurant = token.tenant_restaurant === true;
        (session.user as any).tenant_features = (token.tenant_features as string) || '';
        (session.user as any).tenant_name = (token.tenant_name as string | null) ?? null;
        (session.user as any).tenant_tailor = token.tenant_tailor !== false;
        (session.user as any).tenant_fbr = token.tenant_fbr === true;
        (session.user as any).tenant_paid_until = (token.tenant_paid_until as string | null) ?? null;
        (session.user as any).tenant_days_left = (token.tenant_days_left as number | null) ?? null;
      }
      return session;
    },
  },
  pages: {
    signIn: "/login",
  },
};
