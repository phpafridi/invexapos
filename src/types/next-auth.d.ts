import NextAuth, { DefaultSession, DefaultUser } from "next-auth";
import { JWT } from "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      flag?: string | null;
      roles?: string[];
      image?: string | null;
      is_platform_admin?: boolean;
      tenant_id?: number | null;
      tenant_blocked?: boolean;
      tenant_state?: string | null;
      tenant_days_left?: number | null;
      tenant_name?: string | null;
      tenant_tailor?: boolean;
      tenant_fbr?: boolean;
      tenant_paid_until?: string | null;
      tenant_instalments?: boolean;
    tenant_restaurant?: boolean;
    tenant_features?: string;
      tenant_restaurant?: boolean;
      tenant_features?: string;
    tenant_features?: string;
    } & DefaultSession["user"];
  }

  interface User extends DefaultUser {
    id: string;
    flag?: string | null;
    roles?: string[];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    flag?: string | null;
    roles?: string[];
    image?: string | null;
    is_platform_admin?: boolean;
    tenant_id?: number | null;
    tenant_blocked?: boolean;
    tenant_state?: string | null;
    tenant_days_left?: number | null;
    tenant_name?: string | null;
    tenant_tailor?: boolean;
    tenant_fbr?: boolean;
    tenant_paid_until?: string | null;
    tenant_instalments?: boolean;
  }
}
