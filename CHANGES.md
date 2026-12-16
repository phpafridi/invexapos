# Changes Made This Session

This document summarizes everything built/changed, in the order you should
apply it, plus what's still outstanding.

## Latest: exchanges for a cheaper or dearer item, with the difference paid or given back (migration 20261130000000_exchange_balance)

- **Before:** an exchange only went through if the new items were worth (almost) the same as the returned ones. Swapping Cooking Oil 420 for Milk 280 was refused with "Amount mismatch", and a discount only made the gap bigger.
- **Now:** any exchange works, and the window settles the difference:
  - Net Exchange Value (new items − discount), less the returned items, gives:
    - **Give back to customer 140.00** when the new item is cheaper (Cash, Card, Bank Transfer, Easypaisa, JazzCash or Store Credit), or
    - **Customer pays 320.00** when it's dearer (same methods, without Store Credit), or
    - **Even**.
  - The discount box and **Make it even** still work. A discount lowers what the customer pays, as before.
  - The server works the difference out itself (never trusting the browser), needs a payment method when there is one, and won't give back more than is still refundable on the sale.
- **The money is real money.** It changes what the sale is worth by exactly the difference, so cash, dashboard, Sales Report, P&L and ledgers all see it. It is not counted as a "refund" (the Sales Report's Refunded column stays for real refunds), and profit is right (Oil → Milk → Ghee example: sale worth 600, profit 600 − ghee cost).
- **Shown everywhere:**
  - Exchange slip / reprint: "Given Back to Customer (Cash): 140.00" or "Customer Paid (Easypaisa): 320.00"
  - Invoice totals: "Given back on exchange" or "Paid on exchange", then Net Total
  - Invoice history
  - Returns → Records and History: a column for each exchange, a card total and a CSV column
- A later refund of the new item gives back what the customer actually paid for it, including what they paid on the exchange.

## Earlier: an exchanged item can be returned or exchanged again (no migration)

- **Before:** the Return / Exchange window listed only the products on the original bill. Once a product was exchanged, the replacement the customer took home could never be returned or exchanged, even if it had the same fault.
- **Now:** the window lists what the customer **has now** from that sale: the original items, minus everything already returned, plus everything handed over in earlier exchanges.
  - An item from an exchange is marked **"from exchange RET-…"** and valued at what the customer effectively got it for. For example, a watch given for 5,000 with a 2,000 exchange discount counts as 3,000. The sale's own discount still applies to refunds, as for the original items.
  - You can exchange the same item again and again (perfume → watch → bag), then refund at the end. Any discount or deduction works at each step.
- **The server checks it too.** You can't return or exchange more than the customer has from that sale, or something not from that sale. For example, if two cashiers try to exchange the same item at once, the second is refused, and stock is never moved twice.
- **Fixed a hidden crash ("This page couldn't load").** An old script (`public/asset/js/admin.js`) faded out and **deleted every box with the "alert" style** 3 seconds after any page loaded, including warning boxes drawn by the app itself. If one was on screen in those 3 seconds, the next change to it crashed the page. Example: open Return / Exchange right after the invoice loads, then switch to Exchange. 20 screens use these boxes. Now that script only hides boxes explicitly marked for it, and never deletes anything.
- The notices in the Return / Exchange window are reworded to match how refunds and exchanges work now.
- **Reports:** when an item that came from an exchange is later refunded, its cost goes back to stock at its buying price. This applies on the Sales Report, dashboard profit and Profit & Loss, so profit stays correct. Before, that cost was missed because the item isn't on the original bill.

## Earlier: PDF buttons no longer slow pages down or crash them (no migration)

- **Cause:** every "Download PDF" button rebuilt the whole PDF in the background each time anything on the page changed: each filter, each letter typed in a search box. On big reports this made the page slow, and changing the data while a PDF was being built could crash it ("This page couldn't load", for example when choosing a category in the Purchase Report).
- **Fix:** a new shared PDF button builds the PDF only when you click it. It is used on the Purchase Report, Sales Report, Sales Summary, Stock Report, sale invoice and purchase invoice. Downloads work the same way.
- **Purchase Report:**
  - The report still loads if a purchase's supplier or a purchased product was later deleted. These used to break the whole report.
  - The search box stays smooth on big reports.
  - When more than 40 purchases match, they start closed (open any with Show).
  - Tested with 303 purchases: choosing a category takes about 0.1 s.

## Earlier: Purchase Report — filter and search by category (no migration)

- **Reports → Purchase Report**: after you press Generate, you can now filter the report.
  - **Category** drop-down: all categories, or one of the categories bought in that period, with how many lines each has.
  - **Search** box: product name, code, barcode, category or sub-category, supplier, or purchase number. A supplier or purchase-number match keeps all of that purchase's lines.
  - Both filter live and work together. **Clear** removes them.
  - When a filter is on, each purchase keeps only the matching lines and opens up to show them. Its total shows the matching amount "of" the full bill. Purchases with nothing matching drop out. The cards and the bottom total are for the matching lines only.
- New **By category** table: purchases, lines, quantity (per unit), amount and share for each category. Click a row to filter by it, and click again to clear.
- Each product line now shows its **category** (and sub-category).
- **Expand all / Collapse all** button.
- **Print** and **PDF** follow the filter. The heading says which filter is on, the PDF has a Category column, and the PDF file name includes the category.

## Earlier: refund discounts shown everywhere, deduction on refunds, exchange discounts in reports (migration 20261129000000_refund_deduction)

- **Refund window** (Invoice → Return / Exchange → Payment Refund) now shows the full breakdown:
  - Total return value (list price of the items)
  - **Less sale discount**: these items' share of the discount the customer got on the sale (10% off the sale → 10% less back)
  - **Deduction / discount on refund** (new, optional): type an amount or a %, and it is kept back from the refund. Empty means no deduction. It can't be more than the refund (also checked on the server).
  - **Refund to customer**
- The breakdown now appears everywhere the refund is shown:
  - **Refund slip / reprint:** Less Sale Discount, Less Deduction, Amount Refunded, and the same in the Refund Summary.
  - **Sale invoice page:** under "Refunded", the items value · sale discount · deduction, and each refund in the Return/Exchange history shows its own breakdown.
  - **Thermal reprint of the sale receipt:** Items Value, Sale Discount, Deduction, then Total Refunded.
  - **Returns & Exchanges → Records:** new **Discount** and **Refunded** columns.
  - **Returns & Exchanges → History:** the Discount column covers refunds too (sale share + deduction). The money-refunded card says how much was discounted, and the CSV has separate columns.
  - **Sales Report → Refunds tab:** new Items Value, Sale Disc. and Deduction columns, plus a "Discounts on refunds" card.
  - **FBR credit note:** now carries the discount, so FBR is told the amount actually refunded, not the full list price.
- **Exchange discounts in reports:**
  - The Sales Report has an **Exch. Discount** column, and the discount card includes exchange discounts.
  - Sales Summary and the PDFs count exchange discounts in the discount figure.
  - **The exchange discount only balances the exchange. It is never taken off the sale.** A sale changes only by the exchange difference (new items − discount − returned items). Example: perfume 3,000 returned, new item 5,000 − 2,000 discount = 3,000, difference 0, so the sale is still worth **3,000**. On the Sales Report row: Selling 5,000 (the goods now sold), Exch. Discount −2,000, Grand Total 3,000. If the discount were 1,900, the sale would be worth 3,100.
  - Profit on the Sales Report, the dashboard and Profit & Loss uses the same rule. The sale's value moves by the difference. The cost moves because the returned item is stock again and the replacement's cost leaves the shop. P&L lists exchange discounts for information only.
- A deduction kept from a refund stays as sale money: the sale stays partly refunded for that amount, and reports count it as revenue.

## Earlier: several products in the product report + Excel, and discount on exchanges (migration 20261128000000_exchange_discount)

- **Reports → Sales Report → Single product**
  - **Add more than one product.** Each product you pick (by name, barcode, code or SKU) becomes a chip, and you remove one with ×. Pick a category, then **Add all N shown** to add every product in it. Scanning a barcode adds it and refreshes the report.
  - With several products you get a **summary table**: one row per product with its attributes, purchased, sold, revenue, profit, returned, refunded, given in exchange, damaged and stock left, plus a total row. Each product's full report sits below. Click a name to jump to it, or use Show/Hide details.
  - **Excel** button: downloads an .xlsx with sheets **Summary, Details** (every field, attributes, tags, stock by shop), **Sales, Purchases, Returns & exchanges, Damage** and **Transfers**. Every line carries the product name and code, numbers are real numbers, dates are real dates, and there are filters and totals.
- **Exchange with a discount** (Invoice → Return / Exchange → Exchange):
  - After choosing the replacement products, enter a **Discount** as an amount or a **%**. A **Make it even** button fills in the difference when the new item costs more. The window shows Exchange total, Discount, **Net exchange value**, and whether a refund is due or the customer pays.
  - The net value (after the discount) must match the returned value, as before. The discount can't be negative or larger than the exchange total, and the server checks this too.
  - The discount is saved on the exchange. It shows on the **reprint** (Discount and Net Exchange Value in the totals and in the Exchange Summary), on the invoice's returns list, in **Returns & Exchanges → History** (new Discount column, total and CSV column), in the activity log, and on the FBR invoice for the replacement goods.

## Earlier: single-product sales report, and returns & exchanges history by date (no migration)

- **Reports → Sales Report** now has two tabs: **All sales** (the report as before) and **Single product**.
  - Find the product by **name, barcode, code or SKU** in the search box (a dropdown lists matches; arrow keys + Enter), or pick a **category** to list its products. Scanning a barcode and pressing Enter opens the report straight away.
  - Choose a **date range** (defaults to this month).
  - The report shows the product's **full details**: photo, code, barcode, SKU, scale code, category/sub-category, unit, status, prices, tax, warranty, expiry, notes, **attributes** (e.g. Color: Navy Blue, Size: M) and tags.
  - **Stock in the period:** purchased, sold (with revenue and average price), returned by customers (and money refunded), given in exchange, damaged/wastage, transfers in/out, profit, and **stock left now**. A line shows the movement (+bought +returned −sold … = net), plus an all-time line and stock per shop.
  - Dated tables with totals: **sales**, **purchases**, **returns & exchanges**, **damage** and **transfers**. Print button included.
- **Invoices → Returns & Exchanges** now has two tabs: **Records** (the list as before) and **History by date**.
  - Pick dates (or Today / Yesterday / Last 7 days / This month / Last 90 days) and Refunds, Exchanges or both.
  - Totals: number of returns (refunds · exchanges), units refunded and their value, **money refunded**, units exchanged back in, units given in exchange.
  - **Full history table**, one row per return with date and time: return no, refund/exchange, order and invoice (click to open), customer, every product returned (code × qty @ price), every product given in exchange, quantities and values, refund method, amount refunded, processed by, shop (when you have branches) and note. A box filters by customer, product, return or order number.
  - **Day by day**, **by product** and **refunds by method** summaries.
  - **CSV** (one line per product per return, opens in Excel) and **Print**.
- Both only show your own business's data (and your own shop's for branch staff).

## Earlier: pop-up keypad in the restaurant payment window, and a keypad button on the sale screen (no migration)

- **Restaurant → Pay:** the number pad no longer fills the payment window. Tap **Cash received** or **Discount** and the keypad pops up beside it (Exact / quick amounts, change shown live, Done). Quick cash buttons stay under the box.
- **Sale screen (shops, bakery):** with touch mode off, a keypad button next to **Amount paid** opens the same pop-up keypad. With touch mode on, tapping the amount box opens it, as before.

## Earlier: clean build — no warnings (no migration)

- `npm run build` now finishes with **no warnings**:
  - Product photo uploads: the file path is marked so Next.js doesn't scan the whole project.
  - The Prisma database client is generated to its standard place (`node_modules/.prisma/client`) and imported as `@prisma/client`, which Next.js keeps out of the bundle. Before, it was generated inside `src/generated` and bundled, which caused two warnings.
  - `src/middleware.ts` is now `src/proxy.ts` (the Next.js 16 name), so the "middleware is deprecated" notice is gone. Same checks: login, permissions, tenant.
- ⚠ When you copy the new files over your folder, **delete `src/middleware.ts` and the `src/generated` folder** first. Next.js refuses to start if both `middleware.ts` and `proxy.ts` exist.

## Earlier: weighing-scale labels on every sale screen (migration 20261127000000_weighing_scale)

Scan the label your weighing scale prints (bakeries, sweets, meat, vegetables) and the app adds the product with its **weight** and **price**, the way supermarkets and bakeries work.

- **Settings → Shop Details → Weighing Scale** (new tab):
  - Turn scale labels on and tell the app how your scale writes its barcode: prefix (e.g. `00`, `20-29`), item code (PLU) digits (4–6), and whether the barcode holds the **price** (weight is worked out) or the **weight in grams** (price is worked out), plus price decimals.
  - A drawing shows how a label is read (prefix · item code · price · check).
  - **Test a label:** scan one and see the item code, the price or weight, the product, and the line it will make. It also says what's wrong (wrong prefix, bad check digit, not linked).
  - **Scale item codes:** type each product's scale item number (PLU) next to it. Items sold by kg/gram are listed by default, and one code can belong to one product only.
- **Sale screen (shops, bakeries, sweet shops, grocery):** scan a scale label and the product is added with the label's weight and price. Example: `0013005001002` = item 13005, Rs 100 → Jaleebi at Rs 500/kg = 0.200 kg. More packets of the same item add up. The line always totals the printed prices (e.g. Rs 100 of Barfi at Rs 480/kg = 0.208 kg = Rs 100). Ordinary product barcodes work as before. Settings are kept for offline use.
- **Restaurant POS:** when scale labels are on, a scan box appears above the menu; each packet becomes its own line at its printed price.
- **Weights to the gram:** quantities for stock, sales, returns, batches and restaurant tickets are now kept to 0.001 (were 0.1), so 0.208 kg stays 0.208 kg. Existing figures don't change.

## Earlier: Payment Settings tab, pop-up keypad on touch screens, Pakistan time for reports (no migration)

- **Settings → Shop Details** now has two tabs: **Business Profile** and **Payment Settings** (`?tab=payment` opens it directly).
- Payment Settings shows cards for **Easypaisa**, **Bank accounts & Raast** and **JazzCash**. The default account has a ★ DEFAULT badge; others have **Make default**, edit and remove. Adding an account opens a small form inside its card, with "Make this the default". Every change saves at once.
- **Touch screen sale:** the number pad no longer sits under Amount Paid all the time. Tap the amount box and a keypad pops up beside it, with grand total, the amount, change / remaining, quick amounts (Exact, next 500 / 1,000 / 5,000), digits, 00 and ".", backspace, Clear and Done. Tap outside, Done, Enter or Esc to close. F4 opens it. A real keyboard still types into it.
- **Reports use Pakistan days.** The app now runs on Pakistan time by itself (and `ecosystem.config.js` sets `TZ=Asia/Karachi`). Before, a server left on UTC put sales made between midnight and 5 am on the previous day's report. Set `TZ` to use another timezone.

## Earlier: Easypaisa / Bank payment with account + notes on sales (migration 20261126000000_order_payment_note)

- Sale screen: new **Bank** payment method next to Cash, Card, Easypaisa, Cheque, Pending.
- Paying by **Easypaisa** or **Bank** shows which account it was paid into. The account marked **Default** is picked automatically, and you can choose another. Easypaisa shows your Easypaisa accounts; Bank shows bank accounts and Raast IDs.
- **Payment notes** box (e.g. transaction ID, sender name) for every payment method except Pending.
- Accounts are set in **Settings → Shop Details → Where customers can send money** (the same list riders use), now with a **Default** choice (one for Easypaisa, one for Bank).
- The account and note show on the **order / invoice screen** and under the payment method in the **invoice list**. They are **never printed**: not on the receipt, not on the printed invoice.
- The server only accepts one of the shop's own accounts. Bank sales count as electronic payments for FBR.

## Earlier: barcode & QR labels, every print through QZ Tray (no migration)

**Printer Settings**
- "Applies To": All documents · Choose documents · **Barcode Labels** · **QR Code Labels** · Barcode + QR Code Labels.
- Label printers show label settings instead of receipt options: label size (19 common sizes, 25×15 up to 100×150 mm, or Custom W × H), Show product name / price / code text, **Print upside down**, and a live preview of exactly one label.
- Defaults are per type: making the label printer default no longer takes the default away from the receipt printer.
- The page shows whether QZ Tray is running and lists this computer's printers to pick the exact name.

**Barcode page**
- Products grouped by category (expand / collapse), search, category filter. Barcode, QR, and SKU (when the product has one) buttons.
- Preview of the real label (name, barcode, code, price). Print asks "How many labels?" (1–1000, Enter prints) and sends them through QZ Tray to the label printer — one code per label, one job.
- Only a Barcode Labels printer? QR labels use it too. No label printer → the page says so, with a link to Printer Settings.
- Labels never use the browser print dialog. If QZ Tray is not running it says so and prints nothing.

**Every print through QZ Tray**
- The "Print window" option is gone; printers saved with it now print through QZ Tray.
- A document with no printer set up goes through QZ Tray to the computer's default printer.
- Only if QZ Tray is not running (or the printer name is wrong) does a document fall back to the print window, with a message, so a receipt is never lost.
- QZ Tray request signing (`/api/qz/certificate`, `/api/qz/sign`): set `QZ_CERTIFICATE_FILE` / `QZ_PRIVATE_KEY_FILE` (see SAAS_SETUP.md) and QZ Tray prints without asking "Allow?".

## Earlier: staff permissions, secure delete, rider transaction ID, no timers (migration 20261125000000_door_payment)

**Staff permissions (security fix)**
- Add / Edit staff shows only the permissions this business has (a restaurant never sees Tailor, Instalments, Warehouse, Franchises, shop New Order / Manage Purchase). The server drops anything else that is sent.
- **Bug fixed:** a staff account with no ticked permissions used to get full access to everything. Now it gets nothing (lands on "No access"). Staff must get at least one permission when saved.
- Only "Staff" or "Admin" can be saved as the user type.
- ⚠ After updating: any existing staff account with NO permissions ticked will lose access — open it in Employee Management and tick what they need.

**Secure delete everywhere**
- Every delete asks to type `delete` **and** write a reason. The server checks again: only the owner / shop admin, or staff given that exact delete permission (seeing a page is not enough).
- Every delete is in Reports → Activity Log with who, when, what and the reason.
- Staff can't delete in bulk (20 deletes in 10 minutes is stopped).
- Records with history are protected: customer with sales, supplier with purchases, category with products can't be deleted (clear message); a product with sales/purchases is deactivated instead of erased.
- New permissions: Money → "Delete Expense / Salary Entry"; Restaurant / Bakery → "Delete Purchase Invoice".
- Activity Log can only be cleared for entries older than 90 days (Head Office, with a reason) and the clearing is itself logged.
- Fixed: a ledger entry could be deleted through another ledger's address; photo delete now needs sign-in and is logged.

**Rider: paid online / card**
- Choices: Cash, Easypaisa, JazzCash, Bank / Raast, Card, Other app. For anything but cash the rider must write the **transaction ID** (or card slip number) and the **amount**.
- A transaction ID already used on another order is refused. A short amount is shown to the shop.
- Saved on the order (provider, TID, amount) and shown on the Delivery Dispatch board and the receipt reference.

**No timers**
- Leftover refresh timers removed from POS, Kitchen, Rider, Dispatch and live screens; the online/offline check no longer polls. Everything updates over the live connection (socket). Only on-screen clocks remain.

## Earlier: Purchases & Suppliers for restaurant and bakery (migration 20261124000000_supplier_payables)

- New screen **Purchases & Suppliers** (Restaurant → Stock → Purchases & Suppliers; Bakery → Stock → Purchases & Suppliers).
- **Purchase invoice**: supplier (or add new), supplier's bill no., date, many items (qty + unit kg/g, litre/ml, pcs/dozen + rate), discount, paid now + paid by, balance due, pay-by date, note. Saving adds stock and sets each item's buying price (weighted average, after discount).
- Invoice list with Paid / Part paid / Unpaid / overdue, filters by supplier and dates; invoice view, print (thermal or A4 per Settings → Printer), pay balance, delete a wrong bill (stock taken back out).
- **Suppliers**: phone, company, address; bills, bought, paid, **you owe**; Pay supplier (settles the oldest bills first, can't overpay); Statement with running balance (printable).
- Stock → "Bought" now opens a full purchase invoice for that item (last rate filled in).
- Profit & Loss: purchases use the amount after discount; shows "Still owed to suppliers".
- Shop purchases (Purchases module) are saved as paid.

## Earlier: restaurant & bakery — menu photos, ready-made items, real purchases, P&L purchases (no migration)

Organised like standard restaurant/bakery systems: **Menu** (items with photo, price, category, recipe) · **Stock & Purchases** (ingredients, ready-made items, purchases with supplier) · **Wastage** · **Money** (P&L).
- Menu items have photos (cropped), shown on the menu and on the order screen tiles.
- "What is it?": cooked here (recipe) / baked in batches / made to order / **ready-made** (Pepsi, water — bought and sold as is, own stock).
- Same name as something already in stock (e.g. Pepsi): it is put on the menu and sold from that stock — no duplicate, no error.
- "Bought" now saves a real purchase (supplier optional, default "Market (cash purchase)", paid by cash / wallet / bank / card / on credit) — same records as the Purchases module. Old kitchen bills are still read.
- Stock & Purchases has tabs: Ingredients · Ready-made items · Purchases (list by dates, with total).
- Profit & Loss: "Purchases (stock bought)" card and a "Purchases in this period" box (ingredients, ready-made, total, stock value now). Cost of sales still counts food when used/sold, so nothing is counted twice.
- Product photos are saved to ./uploads and served by /api/uploads (photos saved into public/ after a build were not shown).
- Auto-generated codes (ING-…, MENU-…) are hidden in search lists.
- Back up the ./uploads folder with your database.

## Earlier: Menu with ingredients (restaurant & bakery), shorter menus (no migration)

- New Menu screen (Restaurant → Menu, Bakery → Menu): add a dish/item with name, price, category and what goes into ONE serving (pick ingredients from Kitchen Stock, amount in g/kg, ml/litre, pcs/dozen; add a new ingredient right there). Live cost and profit.
- Restaurant: Ready on the Kitchen Screen takes the ingredients out (× quantity ordered). Bakery: baking a batch takes them out; "made to order" items take them out when sold.
- Ready-made items (drinks) show "sold from its own stock".
- Restaurant and bakery menus trimmed: Menu, Kitchen Stock, Buy Drinks & Ready Items, Wastage; Recipes, Add Item, Categories, Suppliers, Purchase History, Barcode, Stock Report moved to "More options". Old recipe pages still open.

## Earlier: offline bar fix, add a restaurant/business, clearer Kitchen Stock (no migration)

- "No internet connection" now only shows when the server really cannot be reached (it used to show whenever the live-update service was not running).
- Restaurant Settings has "Add a restaurant / business"; on a one-shop plan the page shows the plans that allow more places.
- Kitchen Stock: one table (stock, status, used today, buying price, worth, which dishes use it), a one-line "how it works", clearer New ingredient form with units, "Count my ingredient stock?" switch.
- Renamed KitchenStock files so Windows builds work.

## Earlier: all prints on the thermal printer, customisable printers (no migration)

- Every module prints through Settings → Printer: receipts, KOT, invoices, returns, purchase/GRN, transfers, tailor, bakery, instalments, warranty, payslips, reports, labels.
- Per printer: direct (QZ Tray) or print window, 58/80 mm or A4, which documents, copies, cut, cash drawer, label size, text size, font, spacing, margin, logo size, bold totals, header/footer, what shows. Live preview and test print.
- Wide tables are stacked on thermal paper; QZ Tray not running → print window, nothing lost.

## Earlier: live updates without polling, trial length, "Buy" goes to payment, ingredients on Ready (no migration)

- All polling removed; every screen updates over Socket.IO (session, billing, alerts, stock, sales, kitchen, riders). The realtime service is now needed by every account.
- Home page shows the trial length from Platform → Settings (not a fixed 14 days).
- Plan "Buy" buttons skip the demo: account on that plan, straight to payment.
- Restaurant ingredients leave stock when the kitchen presses Ready (or at billing), never twice; bakery batches as before.
- Head Office, branches and everything else unchanged.
- Deploy: `npm run build`, `pm2 restart all`.

## Earlier: simple Kitchen Stock, rider payments counted as income, shop payment accounts (migration 20261123000000_pay_accounts)

- Kitchen Stock screen: add ingredient, "Bought 10 kg for 1,200", count, used today, low/finished.
- Rider "Delivered" bills the order (cash / sent online / card); settling cash bills older unbilled deliveries.
- Shop payment accounts (Easypaisa / JazzCash / bank / Raast) shown in the rider app and sent on WhatsApp.
- P&L never counts ingredient bills twice when ingredients are kept as stock.
- Deploy: `npx prisma migrate deploy`, `npm run build`, `pm2 restart all`.

## Earlier: SECURITY — Head Office totals leaked other customers' figures (fixed); eCommerce removed

- Head Office dashboard, sales report, invoices, warranty search and top products now only use the account's own shops.
- Tenant layer filters child rows (sale lines, invoices…) through their parent on every read.
- eCommerce box and its platform-wide API key removed.
- Paying no longer forces the Head Office; owners use "Add a branch"; "Use my shop screens" undoes an unused Head Office.
- No migration. Deploy: `npm run build`, `pm2 restart all`.

## Earlier: kitchen stock on cooking, staff button, icons (migration 20261122000000_cook_stock)

- Restaurant ingredients come out of stock when the order is sent to the kitchen; void before Ready returns them.
- Settings → Staff has "Add staff login" and a link to Salaries.
- Two menu icons that did not exist in Font Awesome 4.3 (Counter Sale, Staff Salaries) replaced.

## Earlier: Money for every business, Bakery, email login address, photo cropper (migration 20261121000000_money_bakery)

- Signup: email first → login address from the email (`/login/<name-part>`); business names may repeat.
- Photo cropper for products (800×800) and staff (480×480); round photos in the header, sidebar and payroll.
- Money menu for all types: Expenses, Staff Salaries (advance / bonus / deduction / payslip), Profit & Loss.
- Bakery business type: Today's Baking, leftovers & wastage, Cake Orders with advance, Recipes & Cost, demo data and guide.
- Restaurants and bakeries choose "ingredients as expenses" (simple) or "ingredient stock" (full).
- Deploy: `npx prisma migrate deploy`, `npm install`, `npm run build`, `pm2 restart all`.

## Earlier: Look picker, floating dock menu and modern header (no migration)

- Header → **Look**: 6 colour themes and 3 menu styles (Dock / Auto-hide / Sidebar), saved per login on the device.
- New floating **dock** menu built from the same menu groups and permissions as the sidebar; Hide/Keep buttons,
  mini button on busy screens (sale, purchase, instalment, tables, kitchen), compact on phones, hidden when printing.
- Modern glass header: gradient shop badge, rounded buttons, user chip with initials, scrolling icon row on phones.
- Files: `src/lib/appearance.ts`, `src/components/LookPicker.tsx`, `src/components/Header.tsx`,
  `src/components/Navigation.tsx` (Dock), `src/app/(admin)/dashboard/layout.tsx`, tours updated.
- `REALTIME_PORT` / `REALTIME_HOST` are now listed as server-only settings (they are read by the realtime service).
- Deploy: `npm run build` then `pm2 restart all`.

## Earlier: Instalments (qist) module

- Optional per customer (`instalments_enabled`, migration `20261112000000_instalments`): instalment sales with down payment, markup, guarantor, weekly/2-weekly/monthly schedules, late fees, recovery lists, receipts, printable agreement, WhatsApp/email/SMS reminders and a daily job `/api/cron/instalments`. See SAAS_SETUP.md section 18.

## Earlier: FBR (Pakistan) POS integration and console fixes

- FBR Digital Invoicing (PRAL DI API v1.12) is the default FBR system (migration `20261109000000_fbr_digital_invoicing`); the older IMS/POS format stays selectable per shop.
- New optional module `fbr_enabled` per customer (migration `20261108000000_fbr_module`): per-shop settings, encrypted token, queue with retry, fiscal number + QR on receipts, returns as credit notes. See SAAS_SETUP.md section 14.
- Fixed: dashboard hydration warning and DataTables `_DT_CellIndex` console error.
- Fixed (existing bug): sales and purchases located their new row with `SELECT LAST_INSERT_ID()` as a separate query, which can be served by a different pooled connection under load and attach items to the wrong order. They now find the row by its unique number.

## 1. Setup — run these in order

```bash
npm install
npx prisma migrate deploy   # or `prisma migrate dev` in a dev environment
npx prisma generate
npm run dev
```

New migrations added this session (must run in this order, they're already
timestamped correctly so `migrate deploy` will apply them in sequence):

1. `20260905000000_add_measurement_printer_theme` — measurement units, printer settings, theme settings tables
2. `20260906000000_multi_shop_foundation` — the shop table + shop_id on every per-shop table
3. `20260907000000_add_product_sku` — optional SKU field on products
4. `20260908000000_purchase_batch_shop_fk` — fixes a missed foreign key from migration #2
5. `20260909000000_per_shop_uniqueness` — makes customer email / ledger phone unique per-shop instead of globally
6. `20260910000000_refund_method_and_audit_log` — refund method, activity log, full tailor module
7. `20260911000000_attribute_set_fields` — reusable attribute templates

**Important:** migration #2 assigns all your *existing* data to a
"Head Office" shop (`shop_id = 1`) automatically, and makes your current
user account a super admin. Nothing existing is deleted or reassigned
incorrectly — but back up your database before running it, as with any
migration.

## 2. What's fully built and working

- **Measurement units** — admin-managed (Settings → Measurement Units), used dynamically in Add/Edit Product
- **Printer settings** — name, paper width, layout options, wired into the thermal receipt print flow
- **Theme/colour customization** — admin-managed colours (Settings → Theme Settings), applied sitewide
- **Backup & restore** — full JSON export/import of the whole database (Settings → Backup & Restore)
- **Product attributes** shown on sale invoice, thermal receipt, purchase invoice, and return/exchange invoice
- **Multi-shop / franchise architecture**:
  - Register franchises (Settings → Manage Franchises) — CEO/super-admin only
  - New franchises automatically inherit the shared product catalog at zero stock/price
  - New products automatically propagate to every franchise
  - Every table that should be per-shop (inventory, pricing, purchases, sales, returns, damage, ledger, customers, suppliers) is scoped — audited for cross-tenant leaks and fixed
  - CEO/super-admin sees combined data everywhere; a shop-switcher lets them act as a specific franchise in POS/purchasing
  - Staff are assigned to a shop; only Head Office or a franchise admin can manage staff accounts
  - Cross-franchise report (Reports → All Franchises Report)
- **Barcode / QR / SKU** unified — POS search matches all three, label printing supports both barcode and QR with a toggle
- **Role hierarchy**: Head Office (super admin) → Franchise Admin (`flag = '1'`) → Staff, enforced server-side on user management
- **Activity log** (Reports → Activity Log) — records sales, refunds/exchanges, order cancellations, damage write-offs, ledger transactions, staff account changes, purchases, and price edits, each with who/what shop/what happened. Head Office sees everything; franchise admins see their own shop.
- **Refund types**: cash / card / bank transfer / Easypaisa / JazzCash / store credit, distinct from product exchange
- **Tailor module** (new "Tailor" nav section):
  - Customer intake with Pakistani tailoring measurements (length, chest, waist, hip, shoulder, sleeve length/round, neck, shalwar length, bottom)
  - Garment orders with fabric details, pricing, advance payment
  - Status workflow: Received → In Process → Ready → Delivered / Cancelled, with full history
  - Delivery tracking: pickup vs. home delivery, rider name, tracking notes
  - Auto-generated tracking codes (TLR-0001, TLR-0002...)
  - Printable customer tracking slip

## 3. Completed in the final pass (previously listed as gaps)

- **Attribute set templates** (Settings → Attribute Templates) — define reusable attribute groups (e.g. "Clothing" → Size, Color, Material). When adding a product, pick a template to instantly add those attribute rows; you just fill in the values. Wired into Add Product (not yet into Edit Product — a small follow-up if you want it there too).
- **CEO stock comparison** (Reports → Stock Comparison) — every product's stock level across every franchise, side by side, with low-stock cells highlighted. Head Office only.
- **Tailor reporting** (Tailor → Tailor Report) — orders due within 7 days that aren't delivered yet, a status breakdown, and revenue (order value, advance collected, balance due) for a chosen date range.

## 4. Known gaps / not yet built

- Attribute templates aren't wired into the Edit Product screen yet, only Add Product.
- A handful of lower-traffic read paths weren't individually audited for shop-scoping (e.g. tag management, category management — these are shared/global by design, which is probably correct, but wasn't explicitly re-verified).
- **I have not been able to run this code.** My sandbox can't reach the Prisma binary download host or a live MySQL server, so everything here is the result of careful manual writing and review, not an actual test run. Please treat the first real run as a testing pass, not a rollout.

## 5. Recommended first test pass

1. Run migrations against a **copy** of your database, not production.
2. Confirm your existing account still logs in and is marked super admin.
3. Register a test franchise, confirm it shows the existing product catalog at zero stock.
4. Add a product, confirm it appears in both franchises.
5. Make a sale as a shop user; check the receipt shows attributes and correct printer settings.
6. Log in as super admin, check the shop-switcher in POS/Purchasing, and the All Franchises Report.
7. Try measurement units, theme settings, backup/restore.
8. Create a tailor order, update its status, print the slip.
9. Check Reports → Activity Log shows the actions from steps 4-8.

## Refunds shown correctly (migration 20261113000000_refund_amounts)
- New columns `tbl_order.refunded_total` and `tbl_return.refund_amount`; the migration backfills old refunds and restores partly refunded sales that had been wrongly marked "returned".
- A refund is valued at what the customer actually paid (the sale's discount is spread across items) and can never exceed what is left on the sale. Only a full refund voids the sale/invoice.
- Order list, invoice list, order/invoice page, return invoice: net amounts, Partially Refunded / Refunded / Exchanged status, Refunded + Net Total lines, refund amount in history. Return form only offers quantities not yet returned.
- Sales Report: after-refund amounts, Refunded column, new Refunds tab (totals, per method, list with links, by franchise for Head Office); totals row aligned for Head Office. Sales Summary uses the same numbers.
- Dashboard, shop roll-up, customer report and customer profile use after-refund amounts.
- Order/invoice page: Print Receipt goes to the thermal printer; A4 is a small button.
- Tests: tests/refunds.test.ts, e2e/refunds.js (15 checks).

## Restaurant module (optional) + touch screen mode (migration 20261114000000_restaurant)
- Platform owner switches Restaurant on per customer (Platform → customer → "Restaurant"; also on the create form).
- Tables & Orders: areas and tables, dine-in / takeaway / delivery, items from big menu tiles, kitchen notes, move table, cancel, void (manager).
- KOT: "Send to kitchen" prints only new items to the printer set as "Kitchen (KOT)" in Printer Settings (falls back to the receipt printer, then a print window).
- Pay: number pad, cash change, discount; the order becomes a normal sale (stock, reports, FBR/PRA, receipt on the thermal printer). Delivery charge is added to the bill.
- Waiter App (phone browser): tables, order, send KOT — no payments.
- Kitchen & Delivery board (auto-refresh), rider and Preparing / Out / Delivered.
- Recipes & Food Cost: ingredients per serving; selling a dish takes ingredients out of stock (returns put them back); dish cost used as cost of sale; cost %/margin table.
- Expenses and Profit & Loss (sales after refunds − food cost − expenses, by category and order type).
- PRA (Punjab Revenue Authority e-IMS) as a third option in Settings → FBR (same PostData format; PRAL endpoints; "PRA Invoice No" on receipts).
- Touch mode (New Sale, New Purchase): "Touch ON/OFF" button; category tabs, product tiles, number pad; remembered per device.
- Tests: tests/restaurant.test.ts, e2e/restaurant.js (29 checks).

## Follow-ups
- Dashboard Profit fixed: was taking the discount off twice; now (sales after refunds − tax) − cost of goods sold + cost of refunded goods.
- Restaurant dishes (products with a recipe) are "Made to order" in New Sale — never blocked as out of stock.
- Restaurant staff permissions (Staff → Permissions → Restaurant), enforced on every action and in the menu.
- Restaurant: service charge % (with remove-at-payment), default delivery charge, merge orders/tables, kitchen "Ready" button (table shows 🔔 food ready).
- scripts/backup-db.sh: daily database + files backup with 14-day rotation and optional off-server copy.

## Business types + Platform Settings (migration 20261116000000_business_types)
- 8 business types per shop; chosen at signup, platform add-customer, branch creation; changeable in Shop Details / Billing / platform.
- Type switches on Restaurant/Tailor modules, adds starter categories and product options, and seeds a type-specific demo.
- Electronics: IMEI/serial per sale line, product warranty months, warranty date on receipt/invoice, Warranty Check page.
- Pharmacy: Expiry Report page (product and batch expiry). Tailor Orders hidden from the simple menu when Tailor is off.
- Platform → Settings: all .env settings (except DB URL / auth secret / auth URL) editable in the portal, encrypted secrets, test email,
  configurable platform login address, signups on/off, default trial days, product name, support phone; owner can change own email/password.
- Fixed: dashboard Profit query failed for single-shop accounts (SQL fragment); refund status update rewritten the same safe way.
- Tests: tests/business.test.ts, tests/platformSettings.test.ts, e2e/business.js (29 checks); signup-based suites updated.

## Security, more platform settings, guided tours (migration 20261117000000_security)
- Forgot password / forgot shop address, password rule, configurable lockout + platform unlock, two-step login with backup codes,
  required 2FA options, session time limit, log out everywhere (self / platform), login alerts, maintenance mode, announcement bar,
  signup limits and blocked domains, default modules, security headers, show-password + Caps Lock + strength meter.
- Login error messages no longer vanish after a second (the old admin script removed every `.alert`).
- Guided tours ("Help" button on Home, New Sale, New Purchase, Add Product, Products, Restaurant, Shop Details, Staff, Warranty Check);
  auto-start for demo accounts, "Show me" on every demo checklist step; demo checklist now 9 steps; "Don't show tips".
- Tests: tests/security.test.ts, e2e/security.js (29 checks); demo.js updated.

## Reports & printing audit (e2e/audit.js, 34 checks)
- Verified against the database: Sales Report (totals, refunds, profit), Refunds tab, Sales Summary, Purchase Report, Stock Report,
  invoice list, order list, dashboard revenue/profit/stock value; 14 other report/print screens open without errors.
- Fixed: "No open connection with QZ Tray" error after every receipt/KOT print attempt when QZ Tray is not running.
- Fixed: purchase invoice "Print" replaced the whole page and reloaded it; it now prints in its own window like sales invoices.
- Fixed: New Sale sent non-plain values (Decimal/Date) back to the browser (console warning on every sale).
- The announcement bar and tour no longer appear on printouts.

## Menu: Products group + icons
- New **Products** group in the simple menu: All Products, Add Product, Categories, Stock Report, Barcode Labels, Expiry Report (pharmacy), Damaged Stock. Purchase now has New Purchase, Purchase History, Suppliers.
- Fixed icons that did not exist in the app's icon font (Font Awesome 4.3): Suppliers, Expiry Report, touch button, ledger, loyalty card, receipts, takeaway, cash register.
- Fixed: the '.' key on the New Sale number pad (touch mode) was lost (29. became 29).
- Touch mode, simple/full menu and the guided tours are now remembered per login (on each device), not for the whole browser — a new account starts with its own defaults. Test: e2e/perlogin.js.

## Riders, customer location, void rule, signup instalments question (migration 20261118000000_riders)
- Items can no longer be voided once the kitchen pressed Ready or the delivery is out / delivered (button hidden + server check).
- Raw materials (no selling price, or "Raw Material" category) no longer appear on the restaurant menu.
- Riders: staff logins with "Rider App" permission. Assign a rider on the order (Delivery button) or on Kitchen & Delivery.
  Rider App (phone): my deliveries, Google Maps directions, call, WhatsApp, "Picked up", "Delivered" + cash collected,
  cash to hand in. Kitchen & Delivery: rider cash to receive + "Cash received".
- Customer location: "Ask for location on WhatsApp" opens WhatsApp with a message and a private link; the customer taps
  "Send my location" (phone GPS); the pin shows on the order, the kitchen board and the rider's map.
- Signup asks "Do you sell on instalments (qist)?" — Yes switches Instalments on for the demo.
- Fixed: the security headers blocked the browser location (needed for the location link).
- Test: e2e/riders.js (16 checks); signup tests updated.

## Restaurant made professional: restaurant menu, Kitchen Screen, Delivery dispatch, Rider App (migration 20261119000000_kitchen_dispatch)
- Restaurant-only accounts (every shop is a restaurant) get a restaurant menu: Restaurant (Tables & Orders, Kitchen Screen,
  Delivery & Riders, Waiter App, Bills, Refunds, Customers) · Menu & Recipes · Stock & Purchase · Money & Reports · Settings.
  The shop "New Sale", barcodes, warranty and instalments are gone from their menu; the old New Sale link opens Tables & Orders
  (still reachable with ?counter=1). Mixed accounts (restaurant + shop branches) keep both.
- Home shows "Restaurant right now": busy tables / food ready, kitchen tickets and late ones, deliveries, riders on duty, rider cash.
- Kitchen Screen (KDS), dark full-screen: New → Cooking → Ready columns, live timers (amber/red after the minutes set in
  Tables Setup), tap each dish when done (last dish = Ready by itself), Recall, Served / Handed over / Given to rider,
  ADD-ON / VOID / PAID / ORDER CANCELLED flags, beep on new orders, station filter by category, "All day" dish totals.
  Waiters see 🔔 and a "Served" button on the order. Paying a dine-in table clears it from the kitchen.
- Delivery & Riders board: In the kitchen → Ready (send out) → On the road → Delivered today; late warning; returned
  deliveries with the reason and "Send again"; rider choice shows who is free / busy / off duty; riders panel with duty,
  last seen location, deliveries today, average trip and cash in hand ("Cash received"). A delivery can only go out once cooked.
- Rider App: ON/OFF duty (location shared with the shop while on duty), sound + vibration for a new delivery, progress steps,
  "food ready / still preparing", Navigate / Call / WhatsApp ("on my way", "I've arrived"), items to check the bag,
  "Customer gave" note buttons with change to give back (records the bill, flags shortages), "Couldn't deliver" with a reason,
  today's deliveries, cash to hand in. Cannot go off duty with a delivery on the road.
- Permissions: "Kitchen Screen (cooks)" and the new "Delivery Dispatch" are separate — cooks no longer see deliveries.
- Restaurant demo checklist (10 steps: serve a table, kitchen screen, delivery with a rider, …) and tours for the new screens.
- Tests: tests/kitchen.test.ts (6), e2e/kitchen.js (47 checks); restaurant/riders/demo tests updated.

## Warranty / guarantee for every business type (migration 20261120000000_warranty)
- Every business type except restaurant-only accounts: products have Warranty or Guarantee, a period in days / months /
  years, and short terms (Add / Edit Product). Before, only electronics had "warranty months".
- Cash sales and instalment sales store the label ("1 year warranty", "6 months guarantee") and the end date on each line,
  with an optional serial box on any item that has a warranty (IMEI box as before for electronics).
- Printed on the thermal receipt, the A4 invoice (with terms), the instalment plan (Goods & warranty, days left) and the
  instalment agreement (goods table with IMEI / serial and warranty; warranty clause). Fixed: instalment sales had no serial
  and showed no warranty anywhere.
- Warranty Check: search by IMEI / serial, invoice number or customer phone; shows covered / days left / ended, the
  instalment plan, and any open claim.
- Warranty Claims (new): register a claim (problem, condition, repair / replace / refund / check), print the claim slip,
  Sent to company → Ready (WhatsApp the customer) → Given back (new serial; replacement can be taken out of stock) or
  Refused (reason). Works out of warranty (charges) and by hand for items sold before the system.
- New permission "Warranty Check & Claims" (existing staff with Manage Invoice keep access).
- Tests: tests/warranty.test.ts (5), e2e/warranty.js (28 checks); business/demo tests updated.

## Restaurant live updates (Socket.IO) + demo can try 2 shops and 4 staff
- New service `realtime/server.js` (pm2: `ecosystem.config.js`, nginx `/socket.io/`; SAAS_SETUP.md §28). Restaurant
  screens update instantly: waiter → kitchen, kitchen Ready → waiter's order and table bell, dispatch ↔ rider phone,
  customer's location pin, rider duty / location, Home "Restaurant right now". Measured in tests: under 1 second.
- Only restaurant accounts connect (shops never do). 10-minute signed passes per login, one room per shop (no shop can hear
  another), the app's key is needed to push, and only "what changed" travels — screens reload their data as before.
- Each screen shows ● Live / ○ Auto-refresh. If the service is down, screens fall back to refreshing every 5–15 s and
  reconnect by themselves. Super Admin → Settings → Restaurant live updates (on/off, addresses).
- Free demo: up to 4 staff logins and 2 shops (Super Admin → Settings → Demo & signup). "Try 2 shops (demo)" adds a Head
  Office and a second shop with the same products and prices, and shows a login for each shop. Demo limits replace the
  plan's limits only while the account is a demo.
- Shop creation moved to `src/lib/shops/createShop.ts` (used by Branches and the demo). New shop logins get stronger
  one-time passwords. Session claims refresh at once after `update({ … })`.
- Tests: tests/realtime.test.ts, e2e/realtime.js (25), e2e/demoshops.js (16).
