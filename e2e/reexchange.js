// Exchanging an item that came from an earlier exchange, again and again, then refunding it.
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "SET FOREIGN_KEY_CHECKS=0; ${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100'; const stamp = Date.now(); let pass = 0, fail = 0; const PASS = 'ShopPass12345';
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
async function login(ctx, slug, email, pw = PASS) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw); await p.click('button[type=submit]');
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 30000 }).catch(() => {}); await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
const toasts = (p) => p.locator('[data-sonner-toast]').allInnerTexts().then(a => a.join(' | ')).catch(() => '');
const init = () => { try { localStorage.setItem('invexa:tour:off', '1'); localStorage.setItem('invexa:look', JSON.stringify({ theme: 'aurora', nav: 'sidebar' })) } catch {} };
async function tenant(pp, name, type) {
  const EM = `${name.toLowerCase().replace(/\W/g, '')}${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: `${name} ${stamp}`, owner_name: 'Owner', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: type } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='${EM}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  return { EM, tid, shop, slug };
}
function product(t, code, barcode, name, buy, price, stock, cat) {
  sql(`SET FOREIGN_KEY_CHECKS=0; INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('${code}','${name}','Cotton, machine wash',${cat},'','${barcode}',0,'pcs',${t.tid},1); SET @a=LAST_INSERT_ID();
    INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@a,${t.shop},${buy},${price}); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity,notify_quantity) VALUES (@a,${t.shop},${stock},0);`);
  return sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${t.tid} AND product_code='${code}'`);
}
const NOW = 'UTC_TIMESTAMP()', OLD = 'UTC_TIMESTAMP() - INTERVAL 40 DAY';
let ordNo = 0;
function order(t, when, lines /* [pid, code, name, qty, price, buy] */, customer) {
  const total = lines.reduce((s, l) => s + l[3] * l[4], 0); ordNo++;
  sql(`INSERT INTO tbl_order(order_no,order_number,customer_id,customer_name,customer_email,customer_phone,customer_address,shipping_address,sub_total,discount,discount_amount,total_tax,grand_total,payment_method,payment_ref,note,sales_person,order_status,order_date,shop_id)
       VALUES (${stamp % 100000 + ordNo},'ORD-RX${stamp % 100000}-${ordNo}',0,'${customer}','','','','',${total},0,0,0,${total},'cash','','','Owner',2,${when},${t.shop})`);
  const id = sql(`SELECT order_id FROM tbl_order WHERE shop_id=${t.shop} AND order_number='ORD-RX${stamp % 100000}-${ordNo}'`);
  for (const l of lines) sql(`INSERT INTO tbl_order_details(order_id,product_id,product_code,product_name,product_quantity,buying_price,selling_price,product_tax,sub_total,price_option) VALUES (${id},${l[0]},'${l[1]}','${l[2]}',${l[3]},${l[5]},${l[4]},0,${l[3] * l[4]},'retail')`);
  return id;
}
let retNo = 0;
function ret(t, when, orderId, type, method, amount, items /* [pid, code, name, qty, price, 'returned'|'exchange'] */, note) {
  retNo++;
  sql(`INSERT INTO tbl_return(return_no,order_id,return_type,refund_method,refund_amount,note,processed_by,return_date,shop_id) VALUES (${stamp % 100000 + retNo},${orderId},'${type}',${method ? `'${method}'` : 'NULL'},${amount},'${note}','Cashier Ali',${when},${t.shop})`);
  const id = sql(`SELECT return_id FROM tbl_return WHERE shop_id=${t.shop} AND return_no=${stamp % 100000 + retNo}`);
  for (const i of items) sql(`INSERT INTO tbl_return_item(return_id,product_id,product_name,product_code,qty,unit_price,sub_total,item_type) VALUES (${id},${i[0]},'${i[2]}','${i[1]}',${i[3]},${i[4]},${i[3] * i[4]},'${i[5]}')`);
  return stamp % 100000 + retNo;
}


// order with a % discount, plus its invoice row (so it's in the Sales Report)
function discOrder(t, lines, pct, customer) {
  const sub = lines.reduce((s, l) => s + l[3] * l[4], 0), dAmt = Math.round(sub * pct) / 100, grand = sub - dAmt; ordNo++;
  const num = `ORD-RX${stamp % 100000}-${ordNo}`;
  sql(`INSERT INTO tbl_order(order_no,order_number,customer_id,customer_name,customer_email,customer_phone,customer_address,shipping_address,sub_total,discount,discount_amount,total_tax,grand_total,payment_method,payment_ref,note,sales_person,order_status,order_date,shop_id)
       VALUES (${stamp % 100000 + ordNo},'${num}',0,'${customer}','','','','',${sub},${pct},${dAmt},0,${grand},'cash','','','Owner',2,UTC_TIMESTAMP(),${t.shop})`);
  const id = sql(`SELECT order_id FROM tbl_order WHERE order_number='${num}'`);
  for (const l of lines) sql(`INSERT INTO tbl_order_details(order_id,product_id,product_code,product_name,product_quantity,buying_price,selling_price,product_tax,sub_total,price_option) VALUES (${id},${l[0]},'${l[1]}','${l[2]}',${l[3]},${l[5]},${l[4]},0,${l[3] * l[4]},'retail')`);
  sql(`INSERT INTO tbl_invoice(invoice_no,order_id,invoice_date,invoice_number) VALUES (${stamp % 100000 + ordNo},${id},UTC_TIMESTAMP(),'INV-RX${stamp % 100000}-${ordNo}')`);
  return { id, num };
}
const ymdToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` };

async function openRefund(p, orderId) {
  await p.goto(`${B}/dashboard/order-process/invoice/${orderId}?isOrder=false`, { waitUntil: 'networkidle' }); await p.waitForTimeout(800);
  await p.locator('button', { hasText: 'Return / Exchange' }).first().click(); await p.waitForTimeout(500);
}


(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const pp = await login(await br.newContext(), 'platform', 'owner@platform.test', 'PlatformPass123');
  const t = await tenant(pp, 'Re Exchange', 'general');
  sql(`INSERT INTO tbl_category(category_name,tenant_id) VALUES ('Gifts',${t.tid})`);
  const cat = sql(`SELECT category_id FROM tbl_category WHERE tenant_id=${t.tid} AND category_name='Gifts'`);
  const PF = `PERF${stamp % 10000}`, WT = `WATCH${stamp % 10000}`, BG = `BAG${stamp % 10000}`;
  const perfume = product(t, PF, `BCP${stamp % 100000}`, 'Perfume', 1800, 3000, 5, cat);
  const watch = product(t, WT, `BCW${stamp % 100000}`, 'Watch', 3200, 5000, 5, cat);
  const bag = product(t, BG, `BCB${stamp % 100000}`, 'Leather Bag', 1500, 3000, 5, cat);
  const o = discOrder(t, [[perfume, PF, 'Perfume', 1, 3000, 1800]], 10, 'Ayesha');   // 3000 − 10% = 2700
  const stock = () => sql(`SELECT GROUP_CONCAT(CAST(product_quantity AS SIGNED) ORDER BY product_id) FROM tbl_inventory WHERE product_id IN (${perfume},${watch},${bag})`);

  const c = await br.newContext({ viewport: { width: 1440, height: 950 } }); await c.addInitScript(init);
  const p = await login(c, t.slug, t.EM);
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const rowsInModal = async () => (await p.locator('.modal-body table').first().locator('tbody tr').allInnerTexts()).map(x => x.replace(/\s+/g, ' '));
  const pickExchange = async (name) => { await p.fill('input[placeholder="Search product to exchange with..."]', name); await p.waitForTimeout(300); await p.locator('.list-group-item', { hasText: name }).first().click(); await p.waitForTimeout(300); };

  // 1) perfume → watch, with the 2,000 discount that evens it out
  await openRefund(p, o.id);
  await p.check('input[type=radio][value=exchange]');
  await p.locator('.modal-body table tbody tr', { hasText: 'Perfume' }).locator('input[type=number]').fill('1');
  await pickExchange('Watch'); await p.click('[data-testid=ex-disc-even]'); await p.waitForTimeout(200);
  await p.locator('.modal-footer .btn-danger').click(); await p.waitForTimeout(2500);
  ok('first exchange (perfume → watch, 2,000 discount) saved', sql(`SELECT COUNT(*) FROM tbl_return WHERE order_id=${o.id} AND return_type='exchange' AND exchange_discount=2000`) === '1');
  const ret1 = sql(`SELECT return_no FROM tbl_return WHERE order_id=${o.id} ORDER BY return_id LIMIT 1`);

  // 2) the same customer comes back: the watch is now returnable/exchangeable
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(1000);
  ok('Return / Exchange button still there after an exchange', await p.locator('button', { hasText: 'Return / Exchange' }).count() > 0);
  await p.locator('button', { hasText: 'Return / Exchange' }).first().click(); await p.waitForTimeout(500);
  let rows = await rowsInModal();
  ok('return window now lists the Watch (from the exchange), not the Perfume', rows.length === 1 && /Watch/.test(rows[0]) && !/Perfume/.test(rows.join()), rows.join(' | '));
  ok('it is marked "from exchange RET-…" and valued at 3000.00 (5,000 − 2,000 discount)', (await p.locator('[data-testid=rm-from-exchange]').innerText().catch(() => '')).includes(`RET-${ret1}`) && /3000\.00/.test(rows[0]), rows[0]);

  // two cashiers at once: a second tab opens the same window before the first one finishes
  const p2 = await c.newPage(); await openRefund(p2, o.id);
  await p2.check('input[type=radio][value=exchange]');
  await p2.locator('.modal-body table tbody tr', { hasText: 'Watch' }).locator('input[type=number]').fill('1');
  await p2.fill('input[placeholder="Search product to exchange with..."]', 'Leather'); await p2.waitForTimeout(300); await p2.locator('.list-group-item', { hasText: 'Leather Bag' }).first().click(); await p2.waitForTimeout(300);

  // 3) watch → leather bag (3,000 vs 3,000, no discount needed) in the first tab
  await p.bringToFront();
  await p.check('input[type=radio][value=exchange]');
  await p.locator('.modal-body table tbody tr', { hasText: 'Watch' }).locator('input[type=number]').fill('1');
  await pickExchange('Leather Bag');
  ok('watch (3000) for bag (3000): net matches with no discount', /3000\.00/.test(await p.locator('[data-testid=ex-net]').innerText()));
  await p.locator('.modal-footer .btn-danger').click(); await p.waitForTimeout(2500);
  ok('second exchange (watch → bag) saved', sql(`SELECT COUNT(*) FROM tbl_return WHERE order_id=${o.id} AND return_type='exchange'`) === '2');
  ok('stock: perfume back (6), watch out and back (5), bag out (4)', stock() === '6,5,4', stock());

  // the second tab now tries to exchange the same watch again — the server must refuse
  await p2.bringToFront();
  await p2.locator('.modal-footer .btn-danger').click(); await p2.waitForTimeout(2000);
  const t2 = await toasts(p2);
  ok('server refuses exchanging the watch twice (two tabs)', /isn't part of this sale|can be returned/i.test(t2) && sql(`SELECT COUNT(*) FROM tbl_return WHERE order_id=${o.id}`) === '2' && stock() === '6,5,4', t2);
  await p2.close(); await p.bringToFront();

  // 4) the bag has a problem too: now a refund (with a 700 deduction)
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(1000);
  await p.locator('button', { hasText: 'Return / Exchange' }).first().click(); await p.waitForTimeout(500);
  rows = await rowsInModal();
  ok('return window now lists only the Leather Bag (from the second exchange)', rows.length === 1 && /Leather Bag/.test(rows[0]), rows.join(' | '));
  await p.locator('.modal-body table tbody tr', { hasText: 'Leather Bag' }).locator('input[type=number]').fill('1'); await p.waitForTimeout(200);
  ok('refund value 2,700 (the 10% sale discount still applies)', /2700\.00/.test(await p.locator('[data-testid=refund-to-customer]').innerText()), await p.locator('[data-testid=refund-to-customer]').innerText());
  await p.fill('[data-testid=ref-deduction]', '700'); await p.waitForTimeout(200);
  await p.locator('.modal-footer .btn-danger').click(); await p.waitForTimeout(2500);
  ok('refund saved: 2,000 back, 700 kept', sql(`SELECT CONCAT(refund_amount,'/',refund_deduction) FROM tbl_return WHERE order_id=${o.id} AND return_type='payment'`) === '2000.00/700.00');
  ok('stock: bag back (5)', stock() === '6,5,5', stock());
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(1000);
  const hist = await p.locator('body').innerText();
  ok('invoice history shows all three: two exchanges and the refund', (hist.match(/RET-\d+/g) || []).length >= 3);
  if (await p.locator('button', { hasText: 'Return / Exchange' }).count()) {
    await p.locator('button', { hasText: 'Return / Exchange' }).first().click(); await p.waitForTimeout(500);
    rows = await rowsInModal();
    ok('nothing left to return', rows.length === 0 || rows.every(r => !/Perfume|Watch|Leather/.test(r)), rows.join(' | '));
    await p.keyboard.press('Escape');
  } else ok('nothing left to return (button hidden)', true);
  await p.screenshot({ path: 'reexchange_01_invoice.png', fullPage: true });

  // 5) the sale in the report: money kept 700, all goods back → profit 700
  await p.goto(`${B}/dashboard/reports/sales-report`, { waitUntil: 'networkidle' }); await p.waitForTimeout(800);
  const dd = p.locator('input[type=date]'); await dd.nth(0).fill(ymdToday()); await dd.nth(1).fill(ymdToday());
  await p.locator('button', { hasText: /Generate|Show|Run/ }).first().click(); await p.waitForTimeout(3000);
  const r = ((await p.locator('.rpt-table tbody tr').allInnerTexts()).find(x => x.includes(`INV-RX${stamp % 100000}-1`)) || '').split('\t').map(x => x.trim());
  // # | Invoice | Date | Cost | Selling | Tax | Discount | Exch. Discount | Refunded | Grand Total | Profit
  ok('sales report: Grand Total 700.00 and profit 700.00 (all goods back in stock, 700 kept)', r[9] === '700.00' && r[10] === '700.00', r.join(' | '));
  // regression: an old script deleted every ".alert" 3 s after page load, then React crashed when it changed that box
  const o9 = discOrder(t, [[perfume, PF, 'Perfume', 1, 3000, 1800]], 0, 'Quick Cashier');
  await p.goto(`${B}/dashboard/order-process/invoice/${o9.id}?isOrder=false`, { waitUntil: 'domcontentloaded' });
  await p.locator('button', { hasText: 'Return / Exchange' }).first().click({ timeout: 15000 });
  await p.waitForTimeout(4500);
  ok('the refund notice in the window is still there 4 s after page load', await p.locator('.modal .alert-warning').count() === 1);
  await p.check('input[type=radio][value=exchange]', { timeout: 5000 }).catch(() => {});
  ok('switching to Exchange right after opening works (no crash)', await p.locator('.modal .alert-info').count() === 1 && !(await p.locator('text=This page couldn').count()));
  ok('no page errors', errs.length === 0, errs.join(' | '));
  await br.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
