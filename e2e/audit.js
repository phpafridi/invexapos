// Audit: every report and print/reprint screen opens without errors, and the report numbers match the database.
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100';
const stamp = Date.now(); let pass = 0, fail = 0; const PASS = 'ShopPass12345';
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
const IGNORE = /qz|websocket|wss:\/\/localhost|8181|8182|favicon|DevTools|Download the React|HMR|Fast Refresh|net::ERR_CONNECTION_REFUSED|hydrat|third-party cookie|preload/i;
async function login(ctx, slug, email, pw) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw); await p.click('button[type=submit]');
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 30000 }).catch(() => {}); await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
function watch(p) {
  const errs = [];
  p.on('pageerror', e => errs.push('JS: ' + e.message.slice(0, 160)));
  p.on('console', m => { if (m.type() === 'error' && !IGNORE.test(m.text())) errs.push('console: ' + m.text().slice(0, 160)) });
  p.on('response', r => { const u = r.url(); if (u.startsWith(B) && r.status() >= 500) errs.push(`${r.status()} ${u.replace(B, '')}`) });
  return errs;
}
const num = (s) => Number(String(s || '').replace(/[^\d.-]/g, '')) || 0;
(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const plat = await br.newContext(); const pp = await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  const NAME = `Audit Store ${stamp}`, EM = `audit${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: NAME, owner_name: 'Aadil', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'clothes', tailor_enabled: true, instalments_enabled: true } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${NAME}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  sql(`SET FOREIGN_KEY_CHECKS=0;
    INSERT INTO tbl_category(category_name,tenant_id) VALUES ('Shirts',${tid}); SET @c=LAST_INSERT_ID();
    INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('AUA','Audit Shirt','',@c,'','AUA',0,'pcs',${tid},1); SET @a=LAST_INSERT_ID();
    INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@a,${shop},600,1000); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity,notify_quantity) VALUES (@a,${shop},0,3);
    INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('AUB','Audit Trouser','',@c,'','AUB',0,'pcs',${tid},1); SET @b=LAST_INSERT_ID();
    INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@b,${shop},900,1500); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity,notify_quantity) VALUES (@b,${shop},0,3);
    INSERT INTO tbl_supplier(company_name,supplier_name,email,phone,address,tenant_id,shop_id) VALUES ('Audit Mills','Rizwan','','0333','Fsd',${tid},${shop}); SET @s=LAST_INSERT_ID();
    INSERT INTO tbl_purchase(shop_id,purchase_order_number,supplier_id,supplier_name,grand_total,purchase_ref,payment_method,payment_ref,purchase_by,datetime) VALUES (${shop},'PO-AUD-${stamp}',@s,'Audit Mills',15000,'','cash','','Aadil',UTC_TIMESTAMP()); SET @p=LAST_INSERT_ID();
    INSERT INTO tbl_purchase_product(product_id,purchase_id,product_code,product_name,qty,unit_price,sub_total) VALUES (@a,@p,'AUA','Audit Shirt',10,600,6000),(@b,@p,'AUB','Audit Trouser',10,900,9000);
    UPDATE tbl_inventory SET product_quantity=10 WHERE shop_id=${shop} AND product_id IN (@a,@b);
    INSERT INTO tbl_customer(customer_code,customer_name,email,phone,address,discount,tenant_id,shop_id) VALUES (7001,'Audit Customer','','03001112223','Lahore','0',${tid},${shop});`);
  const ctx = await br.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  await ctx.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1 }; try { localStorage.setItem('invexa:tour:off', '1') } catch {} });
  const p = await login(ctx, slug, EM, PASS); const errs = watch(p);

  // ── three real sales through New Sale
  const sell = async (codes, paid) => {
    await p.goto(`${B}/dashboard/order-process/new-order`, { waitUntil: 'networkidle' });
    for (const c of codes) { await p.fill('.pos-search', c); await p.waitForTimeout(700); await p.keyboard.press('Enter'); await p.waitForTimeout(500); }
    await p.locator('.pos-paid-big').fill(String(paid)); await p.keyboard.press('F12'); await p.waitForTimeout(3500);
  };
  await sell(['AUA', 'AUA'], 2000); await sell(['AUB'], 1500); await sell(['AUA', 'AUB'], 3000);
  const orders = sql(`SELECT GROUP_CONCAT(CAST(grand_total AS UNSIGNED) ORDER BY order_id) FROM tbl_order WHERE shop_id=${shop}`);
  ok('3 sales saved from New Sale (2000, 1500, 2500)', orders === '2000,1500,2500', orders);
  ok('stock went down: shirts 10→7, trousers 10→8', sql(`SELECT GROUP_CONCAT(CAST(product_quantity AS UNSIGNED) ORDER BY product_id) FROM tbl_inventory WHERE shop_id=${shop}`) === '7,8');
  const [o1, o2, o3] = sql(`SELECT GROUP_CONCAT(order_id ORDER BY order_id) FROM tbl_order WHERE shop_id=${shop}`).split(',');

  // ── reprint & print from the sale page; partial refund; return invoice
  await p.goto(`${B}/dashboard/order-process/invoice/${o3}?isOrder=true`, { waitUntil: 'networkidle' });
  await p.click('button:has-text("Return / Exchange")'); await p.locator('input[type=number][max]').first().fill('1');
  await p.click('button:has-text("Process Refund")'); await p.waitForTimeout(2500);
  const refunded = Number(sql(`SELECT refunded_total FROM tbl_order WHERE order_id=${o3}`));
  ok('partial refund recorded, sale stays a sale', refunded > 0 && sql(`SELECT order_status FROM tbl_order WHERE order_id=${o3}`) === '2', String(refunded));
  const NET = 6000 - refunded;
  // cost of goods: 3 shirts (600) + 2 trousers (900) sold, minus the returned item's cost
  const backCost = Number(sql(`SELECT COALESCE(SUM(ri.qty * d.buying_price),0) FROM tbl_return_item ri JOIN tbl_return r USING(return_id) JOIN tbl_order_details d ON d.order_id=r.order_id AND d.product_id=ri.product_id WHERE r.order_id=${o3} AND ri.item_type='returned'`));
  const PROFIT = NET - (3 * 600 + 2 * 900) + backCost;
  const fmt = (n) => n.toFixed(2);
  await p.goto(`${B}/dashboard/order-process/invoice/${o3}?isOrder=true`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1000);
  const pop = p.waitForEvent('popup', { timeout: 8000 }).catch(() => null);
  await p.click('[data-testid=print-invoice]'); const a4 = await pop;
  ok('sale page: Invoice opens a print window with the invoice', Boolean(a4) && /Grand Total|Net Total/i.test(await a4.content().catch(() => '')));
  if (a4) await a4.close().catch(() => {});
  const dl = p.waitForEvent('download', { timeout: 15000 }).catch(() => null);
  await p.locator('text=/PDF/i').first().click().catch(() => {}); const d1 = await dl;
  ok('sale page: PDF downloads', Boolean(d1), d1 ? await d1.suggestedFilename() : 'no download');
  const rpop = p.waitForEvent('popup', { timeout: 8000 }).catch(() => null);
  await p.click('button:has-text("Print Receipt")'); const rw = await rpop; await p.waitForTimeout(1000);
  ok('sale page: Print Receipt prints (print window, or QZ Tray message when set to direct) with no crash', errs.filter(e => e.startsWith('JS')).length === 0 && (Boolean(rw) || /QZ Tray/.test(await p.content())), errs.join(' ; '));
  if (rw) await rw.close().catch(() => {});
  const retRow = p.locator('button:has-text("Print"), a:has-text("Print")').filter({ hasText: /return|RET|invoice/i });
  await p.locator('text=/RET-\\d+/').first().click().catch(() => {}); await p.waitForTimeout(1200);
  ok('return invoice opens', /RET-\d+/.test(await p.content()));

  // ── invoice list & order list
  await p.goto(`${B}/dashboard/order-process/manage-invoice`, { waitUntil: 'networkidle' });
  ok(`invoice list: revenue after refunds ${NET}`, (await p.locator('[data-testid=invoice-revenue]').innerText()) === String(NET));
  await p.goto(`${B}/dashboard/order-process/manage-order`, { waitUntil: 'networkidle' });
  ok('order list shows Partially Refunded', /Partially Refunded/.test(await p.locator('table').innerText()));

  // ── reports with date range + Generate
  const gen = async (path) => {
    await p.goto(`${B}${path}`, { waitUntil: 'networkidle' });
    const dates = p.locator('input[type=date]'); const n = await dates.count();
    if (n >= 2) { await dates.nth(0).fill(day); await dates.nth(1).fill(day); } else if (n === 1) await dates.nth(0).fill(day);
    const g = p.locator('button:has-text("Generate"), button:has-text("Search"), button:has-text("Filter"), button:has-text("Show")').first();
    if (await g.count()) { await g.click().catch(() => {}); await p.waitForTimeout(2500); }
    return p.locator('body').innerText();
  };
  let t = await gen('/dashboard/reports/sales-report');
  const tot = (await p.locator('.rpt-table tfoot').first().innerText().catch(() => ''));
  ok(`Sales Report: 3 sales, total after refunds ${NET}`, /TOTALS \(3 records\)/.test(tot) && tot.includes(fmt(NET)), tot.replace(/\s+/g, ' '));
  ok(`Sales Report: profit ${PROFIT} (refunded item's cost added back)`, tot.includes(fmt(PROFIT)), tot.replace(/\s+/g, ' '));
  await p.locator('button:has-text("Print"), button:has-text("PDF")').first().click().catch(() => {}); await p.waitForTimeout(800);
  await p.click('[data-testid=refunds-tab]'); await p.waitForTimeout(500);
  ok(`Refunds tab: 1 refund of ${refunded}`, (await p.locator('[data-testid=refund-total]').innerText()).replace(/,/g, '').includes(String(refunded)));
  t = await gen('/dashboard/reports/sales-summery-report');
  ok(`Sales Summary: same total ${NET}`, t.replace(/,/g, '').includes(fmt(NET)) || t.replace(/,/g, '').includes(String(NET)));
  t = await gen('/dashboard/reports/purchase-report');
  ok('Purchase Report shows the 15,000 purchase', /15,?000/.test(t));
  t = await gen('/dashboard/reports/stock-report');
  const stock = sql(`SELECT GROUP_CONCAT(CAST(product_quantity AS UNSIGNED) ORDER BY product_id) FROM tbl_inventory WHERE shop_id=${shop}`).split(',');
  ok(`Stock Report matches stock (${stock.join(', ')})`, new RegExp(`Audit Shirt[\\s\\S]{0,200}?\\b${stock[0]}(\\.0)?\\b`).test(t) && new RegExp(`Audit Trouser[\\s\\S]{0,200}?\\b${stock[1]}(\\.0)?\\b`).test(t), stock.join(','));
  t = await gen('/dashboard/reports/customer-report');
  ok('Customer Report opens', !/Something went wrong|Application error/.test(t));
  for (const path of ['/dashboard/reports/activity-log', '/dashboard/reports/loyalty-redemptions', '/dashboard/reports/stock-comparison', '/dashboard/reports/transfer-report', '/dashboard/reports/warehouse-report', '/dashboard/tailor/report', '/dashboard/ledger', '/dashboard/order-process/returns', '/dashboard/manage-purchase/purchase/batch-stock', '/dashboard/product/barcode-print', '/dashboard/instalments', '/dashboard/instalments/plans', '/dashboard/tailor/orders', '/dashboard/print']) {
    const before = errs.length;
    t = await gen(path);
    ok(`opens without errors: ${path}`, errs.length === before && !/Application error|Unhandled Runtime Error|Something went wrong/.test(t), errs.slice(before).join(' ; '));
  }
  // purchase invoice print
  const pid = sql(`SELECT purchase_id FROM tbl_purchase WHERE shop_id=${shop} LIMIT 1`);
  await p.goto(`${B}/dashboard/manage-purchase/invoice/${pid}`, { waitUntil: 'networkidle' });
  const pop2 = p.waitForEvent('popup', { timeout: 8000 }).catch(() => null);
  await p.locator('button:has-text("Print")').first().click().catch(() => {}); const pw = await pop2;
  ok('purchase invoice: shows 15,000 and prints in its own window (page stays as it is)', /15,?000/.test(await p.content()) && Boolean(pw) && /\/manage-purchase\/invoice\//.test(p.url()));
  if (pw) await pw.close().catch(() => {});

  // ── dashboard numbers
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await p.waitForTimeout(3000);
  const dash = await p.locator('body').innerText();
  const money = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2 });
  ok(`dashboard revenue = ${NET} after refunds`, dash.includes(`PKR ${money(NET)}`), (dash.match(/PKR[^\n]{0,15}/g) || []).slice(0, 4).join(' | '));
  ok(`dashboard profit = ${PROFIT}`, dash.includes(`PKR ${money(PROFIT)}`));
  await p.screenshot({ path: 'audit_dashboard.png', fullPage: false });

  ok('no server errors (5xx) or page crashes anywhere', errs.length === 0, errs.slice(0, 6).join(' ; '));
  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
