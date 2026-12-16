"use client"

import { useEffect } from "react";
import { SessionProvider, signOut, useSession } from "next-auth/react";
import { installSessionOfflineGuard } from "@/lib/sessionOfflineGuard";
import { useLive } from "@/lib/realtime/useRestaurantLive";

// Runs at import time, i.e. before SessionProvider makes its first request.
installSessionOfflineGuard();

/** Logs this browser out as soon as the server says the session is over (password reset, "log out everywhere",
 *  session time limit, account disabled) — without waiting for the next page change. */
function SessionGuard() {
    const { data } = useSession();
    useEffect(() => {
        if ((data?.user as { is_active?: boolean } | undefined)?.is_active === false) signOut({ callbackUrl: "/" });
    }, [data]);
    return null;
}

/** No polling: when the account changes (payment, plan, trial, suspended, logins) the server says so over the
 *  live connection and the session refreshes at once. It also refreshes when the tab gets focus. */
function SessionLive() {
    const { update, status } = useSession();
    useLive(["session"], () => { if (status === "authenticated") update({ refresh: true }).catch(() => {}); });
    return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
    return <SessionProvider refetchInterval={0} refetchOnWindowFocus><SessionGuard /><SessionLive />{children}</SessionProvider>;
}
