# Invexa SaaS — setup & operations

## What was added
| Area | What it does |
|---|---|
| **Tenants** | `tbl_tenant` = one paying customer (may own several shops). Every customer's data is walled off automatically by a tenant-scoped Prisma client (`src/lib/prisma.ts`). |
| **Plans / billing** | `tbl_plan` (Starter / Business / Pro, edit prices in **/platform → Plans**), `tbl_payment`, `tbl_subscription_event` (audit trail). Monthly, 6-month and yearly cycles. |
| **Auto-block** | `POST /api/cron/billing` once a day: past the paid period → *grace* (default 3 days, per customer) → **suspended**. Suspended owners can still log in, but only to the billing page, where they pay. Paying unblocks within a minute. |
| **Gateways** | JazzCash, Easypaisa, Safepay (cards) + manual bank/Easypaisa/JazzCash transfer you confirm in the admin. One interface: `src/lib/billing/gateways/`. |
| **Platform admin** | `/platform` (log in at `/login/platform`): who is paid / overdue / blocked, mark paid, confirm transfers, extend, block/unblock, plans & prices. |
| **Customer billing** | `/account/billing` and self-service signup at `/signup` (14-day trial). |

## 1. Deploy on your VPS
```bash
# Node 20+ and MySQL 8 / MariaDB 10.6+ installed
cp .env.example .env        # then fill it in (see below)
npm ci
npx prisma generate
npx prisma migrate deploy   # applies 20261104000000_saas_multitenancy  (BACK UP FIRST)
npx tsx scripts/create-platform-admin.ts you@yourdomain.pk 'a-long-password'
npm run build
pm2 start "npm start" --name invexa     # or systemd
```
**Linux MySQL is case-sensitive.** Your migrations were written on Windows (`User` vs `user`). On a Linux VPS set
`lower_case_table_names=1` in `my.cnf` **before** creating the database, or table lookups will fail.

**Brand-new database (no existing data):** your old migration history does not contain the base tables (they came from `db push`).
Use `npx prisma db push`, then mark every migration applied:
`for d in prisma/migrations/*/; do npx prisma migrate resolve --applied "$(basename $d)"; done`.
Then the SaaS template rows (starter theme/units/sync settings) are *not* created — copy them from an existing install or ask me to add a seed.

**Existing install (your current data):** the migration moves everything into one tenant called `default` with `auto_block = off`,
so nothing is locked out. Open **/platform → Customers**, give it a plan if you want to bill it, and turn auto-block on.

## 2. Nginx + HTTPS (required — gateways only call back to https)
```nginx
server {
  server_name app.yourdomain.pk;
  location / { proxy_pass http://127.0.0.1:3000; proxy_set_header Host $host;
               proxy_set_header X-Forwarded-For $remote_addr; proxy_set_header X-Forwarded-Proto $scheme; }
  client_max_body_size 12m;
}
# certbot --nginx -d app.yourdomain.pk
```

## 3. The daily auto-block job
```cron
0 2 * * *  curl -fsS -X POST -H "Authorization: Bearer YOUR_CRON_SECRET" https://app.yourdomain.pk/api/cron/billing >> /var/log/invexa-billing.log 2>&1
```
Idempotent — safe to run more than once. Sends renewal reminders (7, 3, 1 days before, and when overdue) if `PLATFORM_SMTP_*` is set.

## 4. Payment gateways
Fill only what you have; unconfigured gateways are hidden from customers. **Manual transfer works from day one** — set the
`PAY_*` variables and confirm incoming transfers under **/platform → Payments**.

| Gateway | Callback URL to register with the provider |
|---|---|
| JazzCash | `https://app.yourdomain.pk/api/webhooks/jazzcash` (Return URL) |
| Easypaisa | `https://app.yourdomain.pk/api/webhooks/easypaisa` (postback / IPN URL) |
| Safepay | `https://app.yourdomain.pk/api/webhooks/safepay` (webhook, set the shared secret) |

**Important:** the three online adapters are written to each provider's documented flow, with signature/inquiry verification
and unit tests for the signing logic, but they have **not** been run against live merchant accounts (I had none). Test each in the
provider's **sandbox** before switching `*_ENV=live`: pay, check the payment turns `paid` and the customer is unblocked.
Money safety already built in: amounts come from the plan row (never the browser); a payment can only be marked paid once; an
amount mismatch is refused; Easypaisa is confirmed by asking Easypaisa directly, not by trusting the callback.

## 5. Rotate your secrets
The `.env` in the zip you shared contains your real database URL, auth secret and API key. Treat them as exposed:
change the DB password, generate a new `NEXTAUTH_SECRET`. Never put `.env` in a zip or git.

## 6. Tests
```bash
npm test                                   # 26 unit tests (subscription rules, isolation rules)
TEST_DB=mysql://user:pw@127.0.0.1/db_with_saas_tables npm test           # + billing against a real DB
TEST_ISO_DB=mysql://user:pw@127.0.0.1/iso_test npm test                  # + cross-customer attack tests
```

## 7. Tailor public API (for each customer's website)

Each customer creates their own keys at `/account/api-keys` (shown once, stored only as a hash, revocable).
Endpoints: `GET /api/public/v1/tailor/orders` and `GET /api/public/v1/tailor/orders/{orderNumber}`.
Keys are scoped to the customer's own data, rate limited (120/min per key), and stop working with HTTP 402 when the
account is blocked for non-payment. Full reference: `docs/tailor-api.md`.
The old `/api/public/tailor-status` (one shared key) still works but is deprecated.

## 8. Safety behaviour to know about

- Web requests with no logged-in tenant that touch customer data fail with an error instead of returning data (fail-closed).
  Scripts and cron have no request context; use `rawPrisma` there deliberately.
- Restoring a backup (`/api/backup/import`) is platform-admin only and wipes ALL customers; it needs the confirm phrase.

## 9. Signup protection, receipts and alerts

- Signup uses a hidden honeypot field, a signed form token (must be 3 seconds to 2 hours old), a throwaway-email blocklist and 5 signups/hour per IP.
- Customers get a printable receipt for each paid payment (`/account/billing`, "receipt" link).
- When the nightly job blocks an account, the owner gets an email. Set `PLATFORM_ALERT_EMAIL` to be emailed yourself if a gateway
  callback cannot be verified or a paid payment cannot be applied. All of these need `PLATFORM_SMTP_*`.

## 10. Customer data export & per-customer restore

- A customer owner can download all their data as Excel (one sheet per table, passwords excluded) from `/account/billing`,
  even when blocked for non-payment. The JSON "Full backup" is the same data in restorable form.
- You (platform admin) can do both for any customer from Platform > Manage > Data, and **restore one customer from a JSON backup**
  without touching anyone else. You must type `RESTORE <customer code>` to confirm. The restore is all-or-nothing and refuses
  files that belong to another customer, point outside the customer, or use unknown tables.
- Every export and restore is written to that customer's history.
- Tests for this use stub tables (`TEST_BK_DB`); do a trial restore on a copy of your real data before relying on it.

## 11. Optional Tailor module (per customer)

Tailor is **off by default for new customers**; customers that existed before this update keep it on. Turn it on or off in
Platform > Manage > Plan & rules > "Tailor module" (or tick it when adding a customer). When off, the customer's menus, dashboard tile,
tailor pages, tailor style settings and the public tailor API are hidden/blocked (HTTP 403 / `module_disabled`). Their data is kept, so turning it
back on restores everything. The switch reaches people who are already logged in within about a minute.

## 12. Signup email confirmation

When `PLATFORM_SMTP_*` is set, new signups must click the link we email (valid 48 hours) before they can log in. "Resend" is on the signup page.
Without a mail server, signups are auto-confirmed so nobody is locked out. Customers you add yourself and customers that existed before are confirmed automatically.

## 13. How a new customer's account is laid out

- **One-shop plan (Starter):** the owner gets an ordinary shop with full POS, stock, purchasing, customers and reports. No Head Office.
- **Multi-shop plans (Business/Pro):** the owner gets a Head Office (reports and oversight) and adds shops under it. The Head Office does not count toward the shop limit.
- To give a one-shop customer several shops: set a Business/Pro plan, then Platform > Manage > Shops > "Convert to multi-shop". A Head Office is added above their shop and the owner logs into it. Their shop, data and staff are untouched, but the owner no longer logs in *as* that shop, so they should create a shop-admin login for it in Employee Management.

## 14. FBR (Pakistan) — optional, per customer

Off for everyone by default. You switch it on per customer: **Platform → Manage customer → "FBR (tax POS)"** (or tick it when adding a customer). It is logged in the customer's history. A customer without it sees no menu item, and its pages/APIs refuse them; a logged-in customer sees the menu within a minute of you switching it on.

**Two FBR systems are supported; each shop picks the one FBR/PRAL registered it for:**
- **Digital Invoicing (DI API)** — the default. Built from PRAL's *Technical Specification for DI API v1.12* (24-Jul-2025): post/validate addresses, field names, `statusCode "00"` success, error codes, debit notes, sandbox scenarios, logo and QR rules.
- **FBR POS (IMS)** — the older system for Tier-1 retailers with an FBR POS ID. Built on the publicly described IMS format only (no official document); verify in its sandbox if a customer uses it.

**What the customer fills in** (owner/admin → *Settings → System → FBR (Tax POS)*, per shop): the security token from PRAL, Sandbox or Production, and for DI: seller NTN (7 digits) or CNIC (13), business name, province, address; optionally HS code, sale type, unit of measure, and the sandbox scenario (SN002 = standard rate to unregistered buyers; SN026–28 only if registered as a retailer). **"Check with FBR"** sends the latest sale to FBR's *validate* method — FBR checks it and records nothing — so the shop can test its setup safely. The token is stored encrypted, never shown again (last 4 characters only), and left out of backups.

**What happens on a sale:** the sale saves first, then goes to FBR straight away. FBR slow or down → the sale still completes and the invoice is re-sent automatically (1 min, 5 min, 15 min, 1 h, 3 h, 6 h, then every 12 h; 25 tries). FBR's invoice number is stored and printed on the thermal receipt and the invoice screen together with the **FBR Digital Invoicing System logo** and a **QR code (version 2, 1 × 1 inch)** as section 6 of the spec requires. If FBR refuses an invoice, it shows **Needs attention** with FBR's error code and message (e.g. `[0046] Provide rate.`); the owner fixes the cause and presses **Try again**. An accepted invoice can never be sent twice.
**Returns** go to DI as a **Debit Note** quoting the original sale's FBR number (if that sale is still waiting, the return waits for it). An exchange also sends a new Sale Invoice for the replacement goods.

**One more cron line** (retries the waiting invoices; every 5 minutes):

```
0-59/5 * * * *  curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://yourdomain/api/cron/fbr
```

**Before going live, test in FBR's sandbox (everything so far was tested against a fake FBR server):**
1. Products have no HS code or FBR unit of their own yet — the shop's defaults are sent for every item. A shop selling different kinds of goods will need per-product codes (FBR's reference APIs 5.3 / 5.6 / 5.9 list them); tell me if you want that added.
2. Tax rate is sent as worked out from the sale (e.g. `18%`); it must be a rate FBR knows for that sale type (reference API 5.8).
3. Returns: the spec lists only "Sale Invoice" and "Debit Note", and its error list mentions a required *reason* (codes 0027/0028) without naming the field. If the sandbox asks for it on returns, that is one small addition.
4. Buyers: walk-in customers go as *Unregistered* "Walk-in Customer"; the app has no buyer NTN field yet, so sales to registered businesses also go as unregistered.
5. Thermal printers: the printer itself chooses the QR version; at the size used it prints about 1 inch. Check one printed receipt.

## 15. Customers can see their expiry date

Owners and admins (not ordinary staff) see a chip in the top bar on every page: "Trial ends 18 Nov 2026 · 13 days left" or "Paid until …". It turns amber in the last 7 days and red once the paid period is over ("Expired — renew within N days"). Clicking it, or the "Subscription & Billing" menu item, opens the Billing page (renew, receipts, data download). It refreshes within a minute of a payment.

## 16. Free demo (self signup) and the simple menu

**Demo.** Anyone who signs up on `/signup` gets a **1-day demo** (change with `DEMO_HOURS` in `.env`, e.g. `DEMO_HOURS=48`). The demo shop comes with 6 sample products (with stock and 18% tax), 2 sample customers and a sample supplier, all marked "(sample)". The dashboard shows a **getting-started guide** to the owner: make a sale → buy stock → add your own product → shop details on receipts → add a salesperson → choose a plan. Each step ticks itself when it is done. **"Start fresh"** (offered only before the first payment, typed confirmation) deletes the sample data and every test sale/purchase, keeps the owner's own products (stock set to 0) and settings.
- The top bar shows "Free demo · ends 5 Nov, 3:06 pm (23 h left) · Choose a plan".
- When the demo ends the shop is locked and the owner lands on the Billing page: **"Your free demo has ended. Choose a plan below to keep using your shop — everything you entered is kept."**
- A paying customer whose subscription runs out sees **"Your subscription has expired. Please renew to continue."**
- One demo per person: the same email, or the same mobile number in any format (0300…, +92 300…), cannot start another demo — they are told to log in and choose a plan.
- Customers you create yourself on the platform screen are not demos (they keep the trial length you choose there). Demo accounts show a "demo" tag in your platform list.

**Simple menu.** Everyone gets a short menu by default — **Home, Sales, Purchase, Settings** — with only the everyday screens:
- *Sales*: New Sale, Sales History, Returns, Customers, Sales Report (+ Tailor Orders if on).
- *Purchase*: New Purchase, Purchase History, Products, Suppliers, Stock Report.
- *Settings*: Shop Details, Staff, Printer, Subscription (+ FBR if on).
Everything else is under **More options** (the full menu); "Simple menu" goes back, remembered per browser. In simple mode the top bar only shows the subscription chip, Logout, and alert icons when they have something to show. Staff only see what they are allowed.

**Business names are unique.** A name already used (any capitals/spaces/dashes, e.g. "Al Noor" / "al-noor") is refused at signup and on the platform screen, instead of quietly becoming "alnoor2". Words like "platform", "admin", "login" are reserved.

**Access corrections.** In Manage → Access: **+ Add** / **− Remove** days or months, or type the exact **end date** and press **Set date**. Every change is written to the customer's history. Extending a trial adds to the remaining trial, not to today.

**More shops (branches).** A customer on a one-shop plan (Starter) has a single shop. When they move to a plan with more shops — they pay for it on their Billing page, or you change their plan in Manage → Plan — a **Head Office is added automatically** and the owner becomes its admin (same login link still works). The owner then opens **Settings → Branches → add**: branch name + a short code. Each branch gets its own stock, prices, staff and login page `/login/<business>-<code>` (e.g. `/login/alnoor-saddar`); staff for a branch are added under Staff and pick that branch. The plan's shop limit is checked when adding (Head Office not counted). Two different businesses can both have a "SADDAR" branch.

**Plans.** "Shops" in a plan = how many branches (outlets) the customer may run, each with its own stock, staff and login page; Head Office is not counted; 0 = unlimited. "Staff" = how many logins. A plan nobody uses (and with no payments in its history) can be deleted; a plan in use can be hidden by unticking "Available to customers".

## 17. Bank transfer payments with screenshot

1. **Platform → Bank accounts → + Add account**: your bank account (bank name, account title, number, IBAN, branch) and/or Easypaisa / JazzCash wallet numbers. Untick "Show" to hide one; Remove to delete. (The old `PAY_BANK_*` lines in `.env` are only used while no account is added here.)
2. The customer picks a plan and **Bank transfer / Easypaisa / JazzCash** on their Billing page, sees your accounts with *Copy* buttons and a payment reference, pays, and **uploads the screenshot** (JPG/PNG/WEBP or PDF, max 5 MB; the file is checked to really be an image/PDF). Optional transaction ID. They can also press "Later" and come back to **Upload screenshot** from their payment history.
3. You get an email "Payment screenshot to check" (to `PLATFORM_ALERT_EMAIL`). **Platform → Payments** shows it as *to check* with **View screenshot** and which account they say they paid into.
4. **Confirm** → their account is activated at once and they get a "Payment received" email with the receipt link. **Reject** → you type the reason; they get an email with it and see it on their Billing page.
- The same transaction ID cannot be used for two payments (blocked at upload, and you are warned at Confirm).
- Screenshots are private: stored in `storage/payment-proofs/` (outside `public/`; change with `PAYMENT_PROOF_DIR`), viewable only by you and that customer's owner/admin. Include this folder in your server backups.
- Emails need `PLATFORM_SMTP_*`; without it everything works but no emails are sent.

## 18. Instalments (qist sales) — optional, per customer

Off by default. Switch it on per customer: **Platform → Manage → "Instalments"** (or tick it when adding a customer). The customer then sees **Sales → Instalments**.

- **New instalment sale**: pick products (price + tax like the POS), buyer (name, mobile, CNIC, email, address — becomes/updates a customer), guarantor (name, mobile, CNIC, address), down payment, markup (% of the balance or fixed PKR), number of instalments, monthly / every 2 weeks / weekly, first due date, late fee + grace days. A live preview shows the total and every due date before saving. Saving records a normal sale (stock out, invoice, FBR if on, no loyalty points) **and** the plan, with a down-payment receipt.
- **Recovery** screen: *Due today*, *Overdue* (days late), *Next 30 days*, plus totals (due today, overdue, still to collect, collected this month). Every row has **Receive** and a **WhatsApp Remind** button (opens WhatsApp with the message already typed — free, no setup).
- **Receive payment**: any amount; applied oldest instalment first (late fee included); cannot exceed the balance; two people receiving at the same moment cannot double-collect. Each payment gets a receipt number (INS-0001-R1…) and a printable receipt. Fully paid → plan **Completed**.
- **Plan page**: buyer & guarantor, terms, schedule with paid/balance per instalment, payments, **Print agreement** (with schedule, clauses and signature lines), mark **Defaulted** / **Cancel** / re-open (owner/admin, with a note).
- **Reminders** (Instalments → Reminders): days before due, on the due day, when late (first one as soon as it is late, then every N days, max M), by **email** (buyer's email; sent from the shop's own mailbox if set, else the system mailbox) and **SMS** (any Pakistani SMS provider with a URL API: paste its send-link with `{phone}` and `{message}`; stored encrypted; "Send test"). Message text editable (English + Roman Urdu by default). Default markup and late fee for new plans.
- **Staff permissions** (Staff → edit): New Instalment Sale, Recovery, All Plans, Receive Instalment Payment, Reminder Settings.

**One more daily cron line** (late fees + automatic reminders; safe to run twice):
```
30 9 * * *  curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://yourdomain/api/cron/instalments
```

## 19. Browser tests

`e2e/` has Playwright click-through scripts (see `e2e/README.md`): signup, email confirmation, tailor on/off, billing, Excel download, blocking, API keys, and `fbr.js` for the FBR flow (27 checks, with a fake FBR server — it never contacts FBR). All passed on a local test copy; the original theme's two console messages (hydration warning, DataTables message) are fixed and no longer appear. `npm run build` was verified to succeed.

## 20. Restaurant module — optional, per customer
Turn on in Platform → customer → **Restaurant** (or on the create form). The customer then gets a *Restaurant* menu:
Tables & Orders, Waiter App (phone browser), Kitchen & Delivery, Recipes & Food Cost, Expenses, Profit & Loss, Tables Setup.
- **Printers:** in Settings → Printer add the kitchen printer with "Kitchen (KOT)". KOTs print there through QZ Tray (receipt printer if none; a print window if no printer at all).
- **Charges:** Tables Setup → Charges: service charge % (dine-in, optionally takeaway/delivery) and default delivery charge. The cashier can remove the service charge at payment.
- **Staff permissions** (Staff → Permissions → Restaurant): Tables & Orders, Take Payment, Waiter App, Kitchen screen, Void/Cancel sent items, Recipes, Expenses, Profit & Loss, Tables Setup. A waiter normally gets only "Waiter App"; the kitchen only "Kitchen & Delivery".
- **Recipes:** ingredients per serving in small units (g / ml / pcs). Selling a dish takes ingredients out of stock and records the recipe cost; dishes show "Made to order" in New Sale and are never blocked as out of stock.
- **PRA** (Punjab): Settings → FBR → system "PRA e-IMS". POS ID + token from e.pra.punjab.gov.pk (POS Details tab); for production, email eims@pra.punjab.gov.pk to whitelist your server IP.

## 21. Touch screen mode
New Sale and New Purchase have a **Touch ON/OFF** button (remembered per device): category tabs, big product tiles, bigger buttons, and a number pad for the amount paid.

## 22. Daily backups (do this on the VPS)
```bash
chmod +x /var/www/invexa/scripts/backup-db.sh
sudo mkdir -p /var/backups/invexa
crontab -e
# add:
15 3 * * * /var/www/invexa/scripts/backup-db.sh >> /var/log/invexa-backup.log 2>&1
```
Keeps 14 days in `/var/backups/invexa` (database of all customers + `storage/`, uploads and `.env`). Also copy them OFF the server: set
`BACKUP_REMOTE="user@other-server:/backups/invexa"` (scp) or `BACKUP_REMOTE="rclone:gdrive:invexa-backups"` (rclone) in the crontab line.
Restore: `zcat db_invexa_<date>.sql.gz | mysql -u root -p invexa` (stop the app first: `pm2 stop all`).

## 23. Business types
Every shop has a type: Super Store, Pharmacy, Electronics & Mobiles, Clothes, Shoes, Tailor, Restaurant, or Other.
It is chosen when the customer signs up (step 1 of the signup page), when you add a customer (Platform → + Add customer),
when the owner adds a branch (Branches → each branch can be a different type), and can be changed in Settings → Shop Details
(or on the Billing page during the demo/trial, or by you in Platform → Manage → Business).
The type: switches on the module it needs (Restaurant, Tailor), adds starter categories and product options (Size/Color,
Generic Name, Brand/Model/Storage…), gives the demo matching sample products, and adds type screens:
- **Electronics** — IMEI / serial box on every sale line, warranty months on products, warranty date on receipt and invoice, *Sales → Warranty Check*.
- **Pharmacy** — expiry dates on products/batches and *Products → Expiry Report*.
Changing a type never deletes anything.

## 24. Platform → Settings (instead of editing .env)
Everything in `.env` except `DATABASE_URL`, `NEXTAUTH_SECRET` and `NEXTAUTH_URL` can be set in the portal: website address,
**your own login address** (`/login/<anything you choose>`), product name, alert email, support phone, demo length, signups on/off,
default trial days, SMTP (with *Send test email*), Easypaisa / JazzCash / Safepay keys, cron secret, API keys, screenshot folder.
A value saved there wins over `.env`; empty = use `.env`. Passwords/keys are encrypted and never shown again.
You can also change your own login email and password there.
If you forget the login address you set: `mysql -u root -p invexa -e "DELETE FROM tbl_platform_setting WHERE setting_key='PLATFORM_LOGIN_SLUG'"` → it is `/login/platform` again.

## 25. Security (login, signup, accounts)
- **Forgot password** on every login page: emailed single-use link (1 hour, only a hash is stored), same answer for unknown emails,
  rate-limited; a reset logs the account out everywhere and unlocks it. **Forgot shop address**: emails the login link(s).
- **Password rule** everywhere a password is set: minimum length (Settings → Security, default 8), letters + numbers, no common
  passwords, not the email. Strength meter, show/hide and Caps Lock warning on the forms.
- **Lockout**: wrong passwords per account / per network and lock minutes are settings. Platform → **Security** tab shows who is
  locked and failed logins, with **Unlock**.
- **Two-step login (TOTP)** for anyone in *Settings → Security* (`/account/security`): QR for Google/Microsoft Authenticator,
  8 single-use backup codes, secret encrypted. Can be required for the platform owner and/or shop owners. Platform → Manage can
  reset an owner's two-step login (lost phone) and **Log out all users** of a customer.
- **Sessions**: auto log-out after SESSION_HOURS (default 8); password change/reset or "Log out all devices" ends every session
  within ~1 minute.
- **Login alerts** (optional): owners are emailed when their account logs in from a new network.
- **Maintenance mode** and an **announcement bar** for all customers (Settings → All customers).
- **Signup**: per-network limit, extra blocked email domains, email confirmation on/off, default modules.
- **Security headers** on every page (no framing, nosniff, referrer policy, permissions policy, HSTS in production).


## 26. Restaurant screens (Kitchen Screen, Delivery & Riders, Rider App)

Deploy: `npx prisma migrate deploy` (adds `20261119000000_kitchen_dispatch`), `npx prisma generate`, build, restart.

| Who | Give them (Staff → permissions → Restaurant) | They open |
|---|---|---|
| Cashier / counter | Tables & Orders, Take Payment, Delivery Dispatch | Tables & Orders, Delivery & Riders |
| Waiter | Waiter App | Waiter App on the phone |
| Cook | Kitchen Screen (cooks) | Kitchen Screen on a TV / tablet → Full screen |
| Rider | Rider App | Rider App on the phone → ON DUTY |

- Kitchen timing (amber / late minutes, delivery late minutes): Settings → Tables, Charges & Timing.
- The Kitchen Screen beeps only after someone has touched the page once (browser rule) — tap it when you open it in the morning.
- Riders' location is shared only while they are ON DUTY and the Rider App is open; the phone must allow location for the site (HTTPS).
- Restaurant-only accounts see the restaurant menu automatically; accounts with restaurant and shop branches see both.

## 27. Warranty / guarantee and claims

Deploy: `npx prisma migrate deploy` (adds `20261120000000_warranty`), `npx prisma generate`, build, restart.
- Set it per product: Products → Edit → Warranty / guarantee (type, period + days/months/years, terms). 0 = none.
- Old electronics products keep their months; new sales print "12 months warranty" etc. Older sales show "Warranty".
- Sales → Warranty Check (serial, invoice no. or phone) → Register claim. Sales → Warranty Claims to move claims on.
- Staff need "Warranty Check & Claims" (or Manage Invoice) in their permissions.

## 28. Restaurant live updates (Socket.IO service)

Every account uses it (see §37) — nothing in the app polls any more. If the service is down, screens show
"○ Reconnecting…" and catch up as soon as it is back, or when you return to the tab.

**1. Install and start (same folder as the app):**
```bash
npm install                 # brings socket.io
pm2 delete invexa           # if you started the app the old way
pm2 start ecosystem.config.js   # starts "invexa" (port 3000) and "invexa-realtime" (127.0.0.1:3101)
pm2 save && pm2 startup
curl -s localhost:3101/health   # {"ok":true,"connections":0,...}
```
The service reads `NEXTAUTH_SECRET` from `.env` (same secret as the app — that is how it checks logins).

**2. nginx — add inside your `server { … }` block, above `location /`:**
```nginx
location /socket.io/ {
    proxy_pass http://127.0.0.1:3101;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
}
```
and in `/etc/nginx/nginx.conf`: `events { worker_connections 8192; }` and `worker_rlimit_nofile 65535;`. Then `nginx -t && systemctl reload nginx`.

**3. Open-file limit (otherwise it stops at ~1,000 screens):** add `LimitNOFILE=65535` to the pm2 systemd unit
(`systemctl edit pm2-root` → `[Service]` / `LimitNOFILE=65535`, then `systemctl daemon-reload && pm2 resurrect`).

**4. Super Admin → Settings → Restaurant live updates:** On/Off. Leave both addresses empty for the setup above.

Capacity (rough): one 2 vCPU / 4 GB VPS holds about 5,000–10,000 connected restaurant screens (≈ 500–1,000 restaurants
open at once). The service carries no business data — only "shop 12 changed" — and each login hears only its own shop.

## 29. Free demo limits

Super Admin → Settings → Demo & signup: **Shops a demo can have** (default 2) and **Staff logins a demo can add**
(default 4, not counting the owner and the automatic shop logins). Settings → "Try 2 shops (demo)" lets the demo owner
add a second shop: a Head Office is added above (the same as upgrading to a multi-shop plan), the new shop gets the
same products and prices, and both shops get their own login (shown once). Paid accounts keep their plan limits.

## 30. Look: colours, floating menu and the modern header

No migration and no new settings. Every login picks its own look from the header's **Look** button:

- **Colour**: Aurora, Ocean, Sunset, Emerald, Royal or Graphite. The header, logo badge, avatar and menu change at once.
- **Menu**: **Dock** (floating menu at the bottom, the default), **Auto-hide** (hidden; move the mouse to the bottom
  edge or tap "☰ Menu" to bring it back) or **Sidebar** (the classic left menu). The dock's own **Hide** button
  switches to Auto-hide; **Keep** pins it again.
- On the busy screens (New Sale, New Purchase, New Instalment, restaurant tables and the kitchen screen) the dock
  folds into a small round button at the bottom left, so it never covers the Complete Sale button.
- The choice is saved per login on that device (browser storage). Printing hides the header and the menu.

## 31. Login address from the email, photo cropping

- **Signup asks for the email first.** If it already has an account the owner is sent to log in. Otherwise the page
  shows the shop's login address straight away: it comes from the email (`ali.khan@gmail.com` → `/login/alikhan`;
  then `alikhangmail`, `alikhan2`… if taken). Business names can now repeat ("Al Noor Shoes" in every city).
  Existing shops keep their current address. `/api/signup/check-email` is rate-limited (40 checks per IP per hour).
- **Photos (products and staff) are cropped before upload:** drag, zoom, rotate or "Whole photo". Products are saved
  as 800×800 JPEG, staff as 480×480 — small uploads and neat lists. Photos the browser cannot read (some HEIC) are
  uploaded as they are.

## 32. Money for every business: expenses, staff salaries, profit & loss

Migration `20261121000000_money_bakery`. Menu → **Money** (all business types; Head Office sees all shops):

- **Expenses** – rent, bills, tea, fuel, ingredients… with categories, quick chips, search and a by-category bar.
- **Staff Salaries** – payroll for anyone (with or without a login): monthly salary, **advance**, **bonus**,
  **deduction**; "Pay" fills in exactly what is still owed; payslip print; staff who left keep their history.
  Every salary / advance / bonus paid is also an expense under "Salaries" (deductions move no money).
- **Profit & Loss** – sales − cost of goods (− ingredient bills − bakery wastage) − expenses = net profit.
- Permissions: Staff → Permissions → **Money** (the older Restaurant → Expenses / Profit & Loss ticks still work).
  `/dashboard/restaurant/expenses` and `/profit-loss` now redirect to Money.

## 33. Bakery, and "do kitchens need purchase & inventory?"

New business type **Bakery & Sweets** (signup, Shop Details, Branches). Bakery-only accounts get the menu
Bakery · Stock · Money · Settings:

- **Today's Baking** – "+ Baked" puts the batch on the shelf and takes the recipe's ingredients out of stock; selling
  a baked item only takes it off the shelf (ingredients are not used twice). **Leftover / waste** at closing (stale,
  broken, given free, staff meal) is counted as wastage in Profit & Loss. Same-day entries can be undone.
- **Cake Orders** – birthday cakes, mithai boxes, party orders: customer, message on cake, flavour, weight, ready-by
  time, delivery address, total and **advance**. Booked → Baking → Ready, WhatsApp the customer, print the slip
  (customer + kitchen copy). **Deliver** takes the balance and records the whole order as one sale with a receipt.
- **Recipes & Cost** – the restaurant recipe editor, worded for a bakery.

**Ingredients: stock or expenses** (restaurants and bakeries; asked at signup, changeable in Bakery → Today's Baking
or Restaurant → Tables, Charges & Timing):

- **Simple** – ingredient bills are just Expenses (category "Ingredients"); no ingredient stock is kept. Profit & Loss
  counts those bills as the cost of goods. The menu shows "Ingredient Bills (expenses)" and "Buy Drinks & Ready Items".
- **Full** – ingredients are bought through Purchase and recipes take them out of stock. Exact food cost and
  "running low" warnings. Existing restaurants stay on Full.

## 34. Restaurant: ingredients leave stock when the kitchen gets the order

Migration `20261122000000_cook_stock`. With **Full** ingredient stock (Restaurant → Tables, Charges & Timing):
buy potatoes, buns, beef… through **Purchase**, give each dish a recipe (Menu & Recipes), and the moment an order is
**sent to the kitchen** its ingredients come out of stock — not later when the bill is paid. A dish voided before the
kitchen presses **Ready** puts its ingredients back; a cancelled order returns only what was not cooked yet. Items
billed without going to the kitchen use their ingredients at billing. Staff list now has **Add staff login**.

## 35. Security fix: Head Office totals only ever include the account's own shops

**Bug (fixed):** on the Head Office dashboard ("Network Overview") the totals — revenue, profit, sales count,
stock value, trend, monthly chart — and the Head Office sales report were calculated with raw SQL that had no
customer filter, so they added up **every customer's shops on the server**. Warranty search, top products and
the invoice list for a Head Office read sale lines without a customer filter too.

Fix:
- `scopeShopIds(scope)` (src/lib/getShopScope.ts): raw SQL always uses `shop_id IN (this account's shops)`.
- Defence in depth: the tenant layer now filters **child rows** (sale lines, invoices, return lines, purchase lines,
  restaurant ticket items, instalments, ledger lines…) through their parent for every read
  (`CHILD_PARENT` in src/lib/tenancy/tenantScope.ts), so a screen that forgets can no longer leak.
- Test: `e2e/hqleak.js` and `tests/tenantScope.test.ts`.

**eCommerce removed:** the "eCommerce Website" box used one platform-wide API key for every customer; the box,
its action and the `ONLINE_ORDERS_API_*` settings are gone.

**Paying never changes the account layout any more.** A one-shop owner on a multi-shop plan stays on their shop and
gets **Settings → Add a branch** (the Head Office is created then). An owner with a Head Office but only one shop sees
"You have only one shop → Use my shop screens", which removes the unused Head Office (only if it has no sales,
purchases, stock, transfers or staff of its own) and sends them back to their shop login.

## 36. Simple Kitchen Stock, rider payments in income, shop payment accounts

Migration `20261123000000_pay_accounts` (adds `tbl_business_profile.pay_accounts`, and `tbl_product_price.buying_price`
becomes DECIMAL(12,4) so ingredients can be costed per gram).

**Kitchen Stock** (Restaurant → Kitchen Stock, Bakery → Stock → Kitchen Stock) replaces purchase forms for ingredients:
- **+ Ingredient**: name, "by weight / by volume / by piece", price per kg, how much you have, warn-below. Stock is kept
  in grams / ml / pieces (exact recipes) and shown in kg / litre / dozen.
- **Bought**: "10 kg for Rs 1,200" → stock up, average cost per kg updated, the money is an **Ingredients** expense.
- **Count**: "there is really 9.5 kg" → stock corrected (logged).
- **Used today** per ingredient, **Low / Finished** badges, stock value.
- Cooking uses it up: restaurant = when the order is sent to the kitchen; bakery = when a batch is baked.
- Profit & Loss: with ingredient stock (Full), ingredient bills are stock — the food cost is counted as dishes are sold,
  never twice. With Simple, the bills are the food cost.
- Drinks and ready-made items are still bought with Purchase ("Buy Drinks & Ready Items").

**Rider payments are income now.** Before, a delivery that was not billed at the counter stayed an open order after
the rider delivered it, so the money only showed as "cash with the rider", not in sales. Now:
- Rider presses **Delivered** → the order becomes a sale immediately (cash, or **📱 Sent online** to the shop's
  JazzCash / Easypaisa / bank → no cash to hand in, or card).
- **Cash received** on the dispatch board also turns any older delivered-but-unbilled orders into sales.

**Where customers can send money** (Settings → Shop Details): Easypaisa, JazzCash, bank account or Raast ID. The rider
app shows them on every cash-on-delivery job, with Copy and **Send accounts to the customer on WhatsApp**
(amount + order number + accounts).

## 37. Live updates everywhere (no polling), trial length, "Buy" goes to payment, ingredients leave stock on Ready

**No polling.** Every screen now listens on the Socket.IO service (§28) instead of asking the server every few seconds:
kitchen, tables, delivery, riders, top-bar alerts, the billing page, low stock, and the session itself (a payment, a
plan change, "log out everywhere", a changed password or a disabled staff login arrive instantly). Screens also catch up
when the connection comes back and when you return to the tab. **The `invexa-realtime` service is now needed by every
account**, not only restaurants — make sure `pm2 start ecosystem.config.js` started it and nginx has the `/socket.io/`
block from §28. Check: `curl -s localhost:3101/health`.

**Trial length.** Platform → Settings → Demo & signup → "Free trial for new signups (hours — 24 = 1 day)" is what the
home page, signup and billing pages show ("Start 1-day free trial"). If it is empty, "Trial days when you add a customer
yourself" is used. The home page no longer says 14 days.

**"Buy" on a plan goes straight to payment.** Each plan card on the home page has a **Buy <plan>** button. It opens
signup with that plan: no demo, no sample products, no free trial, one shop to start (branches can be added later from
Settings on a multi-shop plan). After confirming the email and logging in, the owner lands on Subscription with that
plan selected and the shop opens as soon as the payment is confirmed. "Start free trial" still gives the demo.

**Recipes take stock when the food is made.** Define each dish's ingredients once (Menu & Recipes: pizza → 250 g beef,
200 g flour…; naan → 120 g wheat flour). Restaurant: when the kitchen presses **Ready**, each dish's ingredients come off
Kitchen Stock (orders that never go through the kitchen screen take them when the bill is paid; never twice). Bakery:
"I baked 50 naan" takes the flour etc. for 50 naan and adds 50 naan to the shelf. Shops set to "Simple — I just record
what I spend" keep no ingredient stock, as before.

No database migration in this update. Deploy: `npm run build`, `pm2 restart all` (both `invexa` and `invexa-realtime`).

## 38. Printing: every document on the thermal printer, set up in Settings → Printer

Every print in the app now goes through one place (`src/lib/print/thermal.ts`) and follows **Settings → Printer**:
sale receipts, restaurant bills and kitchen tickets, sale invoices, returns, purchase invoices and GRNs, stock
transfers, tailor slips, bakery cake orders, instalment agreements and receipts, warranty claims, payslips and the
salary sheet, reports and the money statement, and barcode labels.

Per printer you choose:
- **How to print** — *Direct (QZ Tray)*, silent, to the printer named exactly as on the computer; or *Print window*,
  which opens the browser dialog sized to the paper. Direct falls back to the print window when QZ Tray is not running.
- **Paper** — 58 mm or 80 mm thermal roll, or A4 for a normal printer (e.g. a second printer only for reports).
- **Prints these documents** — "All documents", or tick the ones this printer prints. Anything not given to a printer
  goes to the default printer. With no printer at all, everything prints as an 80 mm slip in the print window.
- **Copies, cut paper, open cash drawer** (sale receipts), **label width × height** (barcode labels).
- **Look** — text size, font (receipt mono / clean sans), line spacing, side margin, logo size, bold totals,
  header and footer text — and **what is on the slip** (logo, shop name, address & phone, order no, date, cashier,
  SKU, size/colour, tax line, big order number). A live preview shows the result; **Test print** prints a sample.

On thermal paper, wide tables (invoice lines, reports) print as one block per line so nothing is cut off.
Not changed: the platform's subscription receipt and the 2-step backup codes (account pages, printed normally).
No database migration (the settings live in the existing printer table).

## 39. Purchases & Suppliers (restaurant and bakery)

Migration `20261124000000_supplier_payables` (run `npx prisma migrate deploy`): adds discount, amount paid, pay-by date
and note to purchases (old purchases are marked as paid), more decimals for purchase rates, and the
`tbl_supplier_payment` table (payments to suppliers).

Stock → Purchases & Suppliers: enter every supplier bill as a purchase invoice (many items, discount, paid now / balance
due). Stock and buying prices update automatically; what is owed shows per supplier with Pay and Statement. Menu and
product photos are stored in `./uploads` — include it in backups.

## Update: staff permissions, secure delete, rider TID (Nov 2026)
Migration `20261125000000_door_payment` (run `npx prisma migrate deploy`): adds `door_method`, `door_ref`, `door_amount` to `tbl_rest_ticket`.
Then `npx prisma generate`, `npm run build`, restart (`pm2 restart all`).
After updating, staff accounts with no permissions ticked have no access — tick their permissions in Employee Management.

## Printing: QZ Tray, receipt printer and label printer (Nov 2026)
Every print goes through **QZ Tray** (free, https://qz.io/download). Install it on every computer that prints and keep it running (it starts with Windows).

**1. Stop QZ Tray asking "Allow?" on every print** (do once, on the server):
```
openssl req -x509 -newkey rsa:2048 -keyout qz-private-key.pem -out qz-certificate.pem -days 11499 -nodes -subj "/CN=Invexa POS"
```
Keep both files outside the web folder (e.g. `/etc/invexa/`), then add to `.env` and restart:
```
QZ_CERTIFICATE_FILE=/etc/invexa/qz-certificate.pem
QZ_PRIVATE_KEY_FILE=/etc/invexa/qz-private-key.pem
```
On each shop computer: copy `qz-certificate.pem` to the QZ Tray folder (Windows: `C:\Program Files\QZ Tray\`) renamed to `override.crt`, then restart QZ Tray. The first print asks once — tick "Remember this decision" and Allow. Never copy the private key to shop computers.

**2. Receipt printer:** Settings → Printer Settings → Add. Applies To: All documents. Printer name exactly as Windows shows it (e.g. `POS-80`; pick it from the list). Paper 80 mm. Tick Default. Save → Test.

**3. Label printer:** Add → Applies To: **Barcode Labels** (or Barcode + QR Code Labels). Name e.g. `IT-505U`. Pick the label size, tick name / price / code. Tick Default label printer. Save → Test. Upside down? Tick "Print upside down".

**4.** Labels no longer use the Windows default printer, so set your receipt printer (e.g. POS-80) back as the Windows default.

## Update: Easypaisa / Bank on sales (Nov 2026)
Migration `20261126000000_order_payment_note` adds `pay_account_label` and `pay_note` to `tbl_order`. Run `npx prisma migrate deploy`, `npm run build`, `pm2 restart all`.
Then add your accounts in Settings → Shop Details → "Where customers can send money" and mark one Easypaisa and one bank account as Default.

## Update: Payment Settings tab, touch keypad, Pakistan time (Nov 2026)
No migration. `npm run build`, then `pm2 restart all`.
The app counts report days in Pakistan time by itself (when no `TZ` is set on the server). To use another timezone, set `TZ` (e.g. in `ecosystem.config.js`).

## Update: weighing-scale labels (Nov 2026)
Migration `20261127000000_weighing_scale` adds the scale settings and product scale codes, and keeps quantities to 0.001 (stock, sales, returns, batches, restaurant tickets). Run `npx prisma migrate deploy`, `npm run build`, `pm2 restart all`.
Then: Settings → Shop Details → Weighing Scale → turn on, set the prefix / item-code digits / price or weight, link each product's scale item code, and scan a label in "Test a label".

## Update: clean build (Nov 2026)
Before copying the new files: delete `src/middleware.ts` (it is now `src/proxy.ts`) and the folder `src/generated` (the Prisma client now lives in `node_modules/.prisma/client`).
Then `npm install` (once) → `npm run build` → `pm2 restart all`. No migration.

## Update: single-product report and returns history (Nov 2026)

No migration. Copy the files, stop the app, `npm run build`, start it again.
- Reports → Sales Report → **Single product** tab (`?tab=product`).
- Invoices → Returns & Exchanges → **History by date** tab (`?tab=history`).

## Update: multi-product report + Excel, exchange discount (Nov 2026)

Migration `20261128000000_exchange_discount` adds `tbl_return.exchange_discount`. Stop the app, then `npx prisma migrate deploy`, `npm run build`, and start it again.

## Update: refund breakdown and deduction (Nov 2026)

Migration `20261129000000_refund_deduction` adds `tbl_return.refund_deduction`. Stop the app, then `npx prisma migrate deploy`, `npm run build`, and start it again.

## Update: exchange difference (Nov 2026)

Migration `20261130000000_exchange_balance` adds `tbl_return.exchange_balance`. Stop the app, then `npx prisma migrate deploy`, `npm run build`, and start it again.
