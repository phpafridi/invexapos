import { parseReply, type FbrReply } from './payload'
import { DI_ENDPOINTS } from './di'

/** Older FBR POS (IMS) addresses — publicly documented, not in the DI spec. Each shop can override the URL in its FBR settings. */
export const FBR_ENDPOINTS = {
  sandbox: 'https://esp.fbr.gov.pk:8244/FBR/v1/api/Live/PostData',
  production: 'https://gw.fbr.gov.pk/imsp/v1/api/Live/PostData',
} as const

/** Punjab Revenue Authority (PRA) e-IMS — same PostData JSON as FBR IMS (PRA Software Fiscal Device spec 1.2). Production needs the server IP whitelisted by eims@pra.punjab.gov.pk. */
export const PRA_ENDPOINTS = {
  sandbox: 'https://ims.pral.com.pk/ims/sandbox/api/Live/PostData',
  production: 'https://ims.pral.com.pk/ims/production/api/Live/PostData',
} as const

export type FiscalProtocol = 'di' | 'ims' | 'pra'
export const normalizeProtocol = (p: unknown): FiscalProtocol => (p === 'ims' ? 'ims' : p === 'pra' ? 'pra' : 'di')

export function endpointFor(env: string, override?: string | null, protocol: FiscalProtocol = 'ims'): string {
  const o = (override || '').trim()
  if (o) return o
  if (protocol === 'pra') return env === 'production' ? PRA_ENDPOINTS.production : PRA_ENDPOINTS.sandbox
  if (protocol === 'di') return env === 'production' ? DI_ENDPOINTS.post.production : DI_ENDPOINTS.post.sandbox
  return env === 'production' ? FBR_ENDPOINTS.production : FBR_ENDPOINTS.sandbox
}

export function validateEndpointFor(env: string): string {
  return env === 'production' ? DI_ENDPOINTS.validate.production : DI_ENDPOINTS.validate.sandbox
}

/** Only https:// endpoints (or localhost for the FBR desktop service) are allowed, so a typo cannot send the token over plain http to the internet. */
export function validEndpoint(url: string): boolean {
  try {
    const u = new URL(url)
    if (u.protocol === 'https:') return true
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')
  } catch { return false }
}

export async function postToFbr(opts: { url: string; token: string; body: unknown; timeoutMs?: number; fetchImpl?: typeof fetch; parse?: (status: number, body: any) => FbrReply }): Promise<FbrReply> {
  const f = opts.fetchImpl || fetch
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 15000)
  try {
    const res = await f(opts.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${opts.token}` },
      body: JSON.stringify(opts.body),
      signal: ctl.signal,
    })
    const raw = await res.text()
    let json: any = null
    try { json = raw ? JSON.parse(raw) : null } catch { /* non-JSON answer */ }
    if (!json && res.ok) return { outcome: 'retry', error: 'FBR sent an answer we could not read.' }
    return (opts.parse || parseReply)(res.status, json)
  } catch (e: any) {
    return { outcome: 'retry', error: e?.name === 'AbortError' ? 'FBR did not answer in time.' : `Could not reach FBR: ${e?.message || e}` }
  } finally {
    clearTimeout(timer)
  }
}
