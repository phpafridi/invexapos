/** Paths that belong to the optional Tailor module (hidden/blocked for customers it is switched off for). */
export const TAILOR_PATHS = ['/dashboard/tailor', '/dashboard/settings/tailor-style-options', '/api/tailor-style-options']

export function isTailorPath(pathname: string): boolean {
  return TAILOR_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'))
}

/** Paths that belong to the optional FBR (Pakistan tax POS) module (hidden/blocked for customers it is switched off for). */
export const FBR_PATHS = ['/dashboard/settings/fbr', '/api/fbr']

export function isFbrPath(pathname: string): boolean {
  return FBR_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'))
}

/** Paths of the optional Instalments (qist) module. */
export const INSTALMENT_PATHS = ['/dashboard/instalments', '/api/instalments']

export function isInstalmentPath(pathname: string): boolean {
  return INSTALMENT_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'))
}

/** Paths of the optional Restaurant module (tables, KOT, waiter screen, recipes, expenses & P&L). */
export const RESTAURANT_PATHS = ['/dashboard/restaurant', '/api/restaurant']

export function isRestaurantPath(pathname: string): boolean {
  return RESTAURANT_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'))
}
