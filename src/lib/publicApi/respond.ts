import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'

/** Every public-API response has the same shape:  { data, meta }  or  { error: { code, message, details? } }. */
export type ApiErrorCode =
  | 'missing_api_key' | 'invalid_api_key' | 'forbidden_scope' | 'validation_error' | 'not_found'
  | 'rate_limited' | 'subscription_inactive' | 'module_disabled' | 'internal_error'

const STATUS: Record<ApiErrorCode, number> = {
  missing_api_key: 401, invalid_api_key: 401, forbidden_scope: 403, validation_error: 400, not_found: 404,
  rate_limited: 429, subscription_inactive: 402, module_disabled: 403, internal_error: 500,
}

const baseHeaders = (requestId: string, extra: Record<string, string> = {}) => ({
  'Cache-Control': 'no-store', 'X-Request-Id': requestId, 'X-Content-Type-Options': 'nosniff',
  // Server-to-server API: browsers on other sites must not call it directly (that would expose the key).
  ...extra,
})

export function ok<T>(data: T, meta: Record<string, unknown> = {}, requestId: string = randomUUID(), headers: Record<string, string> = {}) {
  return NextResponse.json({ data, meta: { request_id: requestId, ...meta } }, { status: 200, headers: baseHeaders(requestId, headers) })
}

export function fail(code: ApiErrorCode, message: string, requestId: string = randomUUID(), details?: unknown, headers: Record<string, string> = {}) {
  return NextResponse.json({ error: { code, message, ...(details ? { details } : {}) } }, { status: STATUS[code], headers: baseHeaders(requestId, headers) })
}
