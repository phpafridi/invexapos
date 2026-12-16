# Browser click-through tests (Playwright)

These drive the real app in a real browser: signup, email confirmation, login, Tailor on/off, billing, Excel download, blocking, API keys, the nightly job.
They were written against a local test setup, so adjust before pointing them at a real server:

- `npm i -D playwright && npx playwright install chromium`
- Start the app on a **test** database (never production): the tests create customers and use `mysql -uroot <db>` (see the `sql()` helper at the top of `e2e.js`).
- A platform admin `owner@platform.test` / `PlatformPass123` must exist (create with `npm run platform-admin`).
- `smtp_sink.py` is a tiny fake mail server (port 2525, writes `mail/*.eml`). Point `PLATFORM_SMTP_HOST=127.0.0.1 PLATFORM_SMTP_PORT=2525` at it.
- `CRON_SECRET` in the test app must equal the one used in `e2e.js`.
- Run: `BASE_URL=http://localhost:3000 node e2e/e2e.js` and `node e2e/verify.js`.

## FBR flow

`node e2e/fbr.js` (needs `CRON_SECRET` in the environment, same value as the app's) starts a fake FBR server on port 9911, creates two customers, switches FBR on from the platform screen, saves settings, makes real POS sales, simulates FBR being down, runs the retry cron, and checks that another customer cannot see or retry the invoices.
Notes for a sandbox test database only: if your test MariaDB is not in UTC, the script writes "due" times with `UTC_TIMESTAMP()`; and with the engine-free Prisma adapter used in the original author's sandbox the server needed `SET GLOBAL sql_mode=''` (a raw-insert date quirk of that adapter, not of the real Prisma engine).

## Demo, simple menu, expiry

`node e2e/demo.js` (signup demo, guide, simple menu, start fresh, one demo per person, demo-ended and renew screens, cashier permissions) and `node e2e/expiry.js` (expiry chip, no-access page).

`node e2e/instalments.js` — instalments module: switch on/off, sale on qist, schedule, receive, overdue, late fee + reminder job, settings, isolation. `node e2e/banktransfer.js`, `node e2e/branches.js`, `node e2e/platform.js` cover the other recent features.
