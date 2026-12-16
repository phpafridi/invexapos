# Tailor order-tracking API (v1)

Lets **your own website** show your customers the status of their tailoring orders.
Call it from your **server**, never from the browser (the key would be visible to everyone).

Base URL: `https://app.yourdomain.pk/api/public/v1`

## Authentication
Create a key in the app: **Billing → API keys → Create key**. The key is shown once; copy it.
Send it on every request:

```
Authorization: Bearer ivx_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```
A key only ever sees **your** account's orders. Revoke a key at any time; it stops working immediately.

## List orders — `GET /tailor/orders`
| Query | Meaning |
|---|---|
| `email` | customer's email |
| `phone` | customer's phone — any style works: `0300-1234567`, `+92 300 1234567`, `923001234567` |
| `order_number` | exact order number, e.g. `ACME-2-TLR-0001` |
| `status` | `received` · `in_process` · `ready` · `delivered` · `cancelled` |
| `limit` | 1–50 (default 20) |
| `cursor` | pass `meta.next_cursor` from the previous page |

At least one of `email`, `phone`, `order_number` is required.

```bash
curl "https://app.yourdomain.pk/api/public/v1/tailor/orders?phone=03001234567&status=ready" \
  -H "Authorization: Bearer $KEY"
```
```json
{
  "data": [{
    "order_number": "ACME-2-TLR-0007",
    "status": "ready",
    "status_label": "Ready for pickup",
    "garment_type": "Shalwar Kameez",
    "quantity": 2,
    "shop": "Acme Bara",
    "ordered_at": "2026-10-28T09:14:00.000Z",
    "promised_date": "2026-11-05",
    "ready_at": "2026-11-03T11:00:00.000Z",
    "delivered_at": null,
    "amount": { "total": 6000, "advance_paid": 2000, "balance_due": 4000 },
    "delivery": { "method": "pickup", "tracking_note": null }
  }],
  "meta": { "request_id": "2b0c…", "count": 1, "next_cursor": null }
}
```

## One order — `GET /tailor/orders/{order_number}`
Same object plus `history`: `[{ "status": "received", "at": "…" }, …]`.

## Errors
Always `{ "error": { "code", "message", "details?" } }` with the matching HTTP status.

| HTTP | code | Meaning |
|---|---|---|
| 400 | `validation_error` | bad parameter — `details.field` names it |
| 401 | `missing_api_key` / `invalid_api_key` | no key, wrong key, or revoked |
| 402 | `subscription_inactive` | the account's subscription has lapsed |
| 403 | `forbidden_scope` | key lacks `tailor:read` |
| 404 | `not_found` | no such order |
| 429 | `rate_limited` | 120 requests/minute per key; see `Retry-After` |
| 500 | `internal_error` | quote `meta`/`X-Request-Id` to support |

Every response carries `X-Request-Id`. Responses are never cached (`Cache-Control: no-store`).

## What is never returned
Staff names, internal notes, delivery addresses, rider details, measurements, internal ids.

## Migrating from the old endpoint
`GET /api/public/tailor-status` (one shared key via `x-api-key`) still works but is **deprecated** and answers with a
`Deprecation: true` header. Switch to the v1 endpoint above; the old one will be removed.
