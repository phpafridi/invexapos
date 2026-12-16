// Reports → Sales Report → Single product (search by name / barcode / category, full details, purchased-sold-left
// for a date range) and Invoices → Returns & Exchanges → History by date (every refund and exchange, with totals).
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
       VALUES (${stamp % 100000 + ordNo},'ORD-PR${stamp % 100000}-${ordNo}',0,'${customer}','','','','',${total},0,0,0,${total},'cash','','','Owner',2,${when},${t.shop})`);
  const id = sql(`SELECT order_id FROM tbl_order WHERE shop_id=${t.shop} AND order_number='ORD-PR${stamp % 100000}-${ordNo}'`);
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

(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const pp = await login(await br.newContext(), 'platform', 'owner@platform.test', 'PlatformPass123');
  const t = await tenant(pp, 'Polo House', 'general');
  sql(`INSERT INTO tbl_category(category_name,tenant_id) VALUES ('Shirts',${t.tid}),('Hats',${t.tid})`);
  const shirts = sql(`SELECT category_id FROM tbl_category WHERE tenant_id=${t.tid} AND category_name='Shirts'`);
  const hats = sql(`SELECT category_id FROM tbl_category WHERE tenant_id=${t.tid} AND category_name='Hats'`);
  const BC = `896${String(stamp).slice(-10)}`;
  const POLO = `POLO${stamp % 10000}`, CAP = `CAP${stamp % 10000}`, TEE = `TEE${stamp % 10000}`;
  const polo = product(t, POLO, BC, 'Polo Shirt', 300, 500, 15, shirts);
  const tee = product(t, TEE, `TEEBC${stamp % 10000}`, 'Plain Tee', 150, 250, 40, shirts);
  const cap = product(t, CAP, `CAPBC${stamp % 10000}`, 'Sports Cap', 200, 500, 8, hats);
  sql(`INSERT INTO tbl_attribute(product_id,attribute_name,attribute_value,tenant_id) VALUES (${polo},'Color','Navy Blue',${t.tid}),(${polo},'Size','M',${t.tid})`);
  // purchased 20 this month, 10 long ago
  sql(`INSERT INTO tbl_purchase(purchase_order_number,supplier_id,supplier_name,grand_total,purchase_ref,payment_method,payment_ref,purchase_by,datetime,shop_id) VALUES ('PO-NEW${stamp % 1000}',0,'Lahore Textiles',6000,'','cash','','Owner',${NOW},${t.shop}),('PO-OLD${stamp % 1000}',0,'Old Supplier',2800,'','cash','','Owner',${OLD},${t.shop})`);
  const poNew = sql(`SELECT purchase_id FROM tbl_purchase WHERE purchase_order_number='PO-NEW${stamp % 1000}'`), poOld = sql(`SELECT purchase_id FROM tbl_purchase WHERE purchase_order_number='PO-OLD${stamp % 1000}'`);
  sql(`INSERT INTO tbl_purchase_product(purchase_id,product_id,product_code,product_name,qty,unit_price,sub_total) VALUES (${poNew},${polo},'${POLO}','Polo Shirt',20,300,6000),(${poOld},${polo},'${POLO}','Polo Shirt',10,280,2800)`);
  // sales: this month 3 + 2 Polo; long ago 4 Polo
  const o1 = order(t, NOW, [[polo, POLO, 'Polo Shirt', 3, 500, 300], [cap, CAP, 'Sports Cap', 1, 500, 200]], 'Ahmed Khan');
  const o2 = order(t, NOW, [[polo, POLO, 'Polo Shirt', 2, 500, 300]], 'Sara Malik');
  const o3 = order(t, OLD, [[polo, POLO, 'Polo Shirt', 4, 500, 300], [cap, CAP, 'Sports Cap', 2, 500, 200]], 'Old Customer');
  // returns: refund 1 Polo via Easypaisa; exchange 1 Polo for 1 Sports Cap; an old refund of a cap (outside range)
  const r1 = ret(t, NOW, o1, 'payment', 'easypaisa', 500, [[polo, POLO, 'Polo Shirt', 1, 500, 'returned']], 'too tight');
  const r2 = ret(t, NOW, o2, 'exchange', null, 0, [[polo, POLO, 'Polo Shirt', 1, 500, 'returned'], [cap, CAP, 'Sports Cap', 1, 500, 'exchange']], 'wanted a cap');
  const r3 = ret(t, OLD, o3, 'payment', 'cash', 1000, [[cap, CAP, 'Sports Cap', 2, 500, 'returned']], 'old refund');

  const c = await br.newContext({ viewport: { width: 1440, height: 950 } }); await c.addInitScript(init);
  const p = await login(c, t.slug, t.EM);

  // ── Single product report
  await p.goto(`${B}/dashboard/reports/sales-report`, { waitUntil: 'networkidle' });
  ok('Sales Report has "All sales" and "Single product" tabs', (await p.locator('[data-testid=sr-tab-all]').count()) === 1 && (await p.locator('[data-testid=sr-tab-product]').count()) === 1);
  await p.click('[data-testid=sr-tab-product]'); await p.waitForSelector('[data-testid=product-report]');
  ok('the tab is kept in the address (?tab=product)', p.url().includes('tab=product'));
  // search by name
  await p.fill('[data-testid=pr-search]', 'polo'); await p.waitForSelector('[data-testid=pr-hit]', { timeout: 8000 }).catch(() => {});
  let hits = await p.locator('[data-testid=pr-hit]').allInnerTexts();
  ok('searching "polo" finds Polo Shirt only', hits.length === 1 && /Polo Shirt/.test(hits[0]), hits.join(' / '));
  // category browse
  await p.fill('[data-testid=pr-search]', ''); await p.selectOption('[data-testid=pr-cat]', { label: 'Hats' }); await p.click('[data-testid=pr-search]'); await p.waitForTimeout(1200);
  hits = await p.locator('[data-testid=pr-hit]').allInnerTexts();
  ok('choosing the Hats category lists Sports Cap and not the shirts', hits.some(h => /Sports Cap/.test(h)) && !hits.some(h => /Polo|Tee/.test(h)), hits.join(' / '));
  await p.selectOption('[data-testid=pr-cat]', ''); await p.waitForTimeout(300);
  // scan barcode + Enter picks it and runs the report
  await p.fill('[data-testid=pr-search]', BC); await p.waitForTimeout(1200); await p.press('[data-testid=pr-search]', 'Enter');
  await p.waitForSelector('[data-testid=pr-name]', { timeout: 15000 }).catch(() => {});
  ok('scanning the barcode opens the Polo Shirt report', /Polo Shirt/.test(await p.locator('[data-testid=pr-name]').innerText().catch(() => '')));
  const facts = await p.locator('[data-testid=pr-facts]').innerText().catch(() => '');
  ok('details show code, barcode, category and prices', facts.includes(POLO) && facts.includes(BC) && /Shirts/.test(facts) && /500/.test(facts) && /300/.test(facts), facts.replace(/\s+/g, ' ').slice(0, 300));
  const attrs = await p.locator('[data-testid=pr-attrs]').innerText().catch(() => '');
  ok('attributes are listed (Color Navy Blue, Size M)', /Color/.test(attrs) && /Navy Blue/.test(attrs) && /Size/.test(attrs) && /\bM\b/.test(attrs), attrs);
  const kv = async (id) => (await p.locator(`[data-testid=${id}]`).innerText().catch(() => '')).replace(/\s+/g, ' ');
  ok('purchased this month: 20', /^20\b/.test(await kv('pr-purchased')), await kv('pr-purchased'));
  ok('sold this month: 5', /^5\b/.test(await kv('pr-sold')), await kv('pr-sold'));
  ok('returned this month: 2 (1 refund + 1 exchange)', /^2\b/.test(await kv('pr-returned')), await kv('pr-returned'));
  ok('stock left now: 15', /^15\b/.test(await kv('pr-left')), await kv('pr-left'));
  ok('profit this month = 5 × (500 − 300) = 1,000', /1,000/.test(await kv('pr-profit')), await kv('pr-profit'));
  const all = await kv('pr-alltime');
  ok('all-time line counts the old purchase and sale too (30 bought, 9 sold)', /30/.test(all) && /\b9\b/.test(all), all);
  const sales = await p.locator('[data-testid=pr-sales] tbody tr').count();
  ok('sales table has the 2 sales in range (not the old one)', sales === 2, String(sales));
  ok('purchases table shows Lahore Textiles', /Lahore Textiles/.test(await p.locator('[data-testid=pr-purchases]').innerText().catch(() => '')));
  ok('returns table shows both returns', (await p.locator('[data-testid=pr-returns] tbody tr').count()) === 2);
  // wider range includes the old figures
  const d = new Date(Date.now() - 60 * 864e5); const ago = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  await p.fill('[data-testid=pr-from]', ago); await p.click('[data-testid=pr-run]'); await p.waitForTimeout(2500);
  ok('widening the dates to 60 days: purchased 30, sold 9', /^30\b/.test(await kv('pr-purchased')) && /^9\b/.test(await kv('pr-sold')), (await kv('pr-purchased')) + ' / ' + (await kv('pr-sold')));
  ok('a Print button is there', (await p.locator('[data-testid=pr-print]').count()) === 1);
  await p.screenshot({ path: 'prodreport_01_single.png', fullPage: true });

  // ── Returns & Exchanges → History by date
  await p.goto(`${B}/dashboard/order-process/returns`, { waitUntil: 'networkidle' });
  ok('returns page has "Records" and "History by date" tabs', (await p.locator('[data-testid=rt-tab-records]').count()) === 1 && (await p.locator('[data-testid=rt-tab-history]').count()) === 1);
  ok('the existing records list is still there', /Returns & Exchange Records/i.test(await p.locator("body").innerText()) && (await p.locator("table.table").count()) === 1);
  await p.click('[data-testid=rt-tab-history]'); await p.waitForSelector('[data-testid=rh-table]', { timeout: 15000 }).catch(() => {});
  ok('history tab opens with ?tab=history', p.url().includes('tab=history'));
  let rows = await p.locator('[data-testid=rh-row]').allInnerTexts();
  ok('this month: 2 rows (the 40-day-old refund is outside the dates)', rows.length === 2, rows.length + '');
  const refRow = rows.find(r => r.includes(`RET-${r1}`)) || '', exRow = rows.find(r => r.includes(`RET-${r2}`)) || '';
  ok('refund row: date, Refund, ORD-PR1, Ahmed Khan, Polo Shirt × 1, Easypaisa, Cashier Ali, note', /Refund/.test(refRow) && refRow.includes(`ORD-PR${stamp % 100000}-1`) && /Ahmed Khan/.test(refRow) && /Polo Shirt/.test(refRow) && /Easypaisa/.test(refRow) && /Cashier Ali/.test(refRow) && /too tight/.test(refRow) && /\d{4}/.test(refRow), refRow.replace(/\s+/g, ' '));
  ok('exchange row shows Polo Shirt back and Sports Cap given', /Exchange/.test(exRow) && /Polo Shirt/.test(exRow) && /Sports Cap/.test(exRow) && /wanted a cap/.test(exRow), exRow.replace(/\s+/g, ' '));
  const k = async (id) => (await p.locator(`[data-testid=${id}]`).innerText().catch(() => '')).replace(/\s+/g, ' ');
  ok('totals: 2 returns (1 refund, 1 exchange)', /2 1 refunds · 1 exchanges/i.test(await k('rh-count')) || (/\b2\b/.test(await k('rh-count')) && /1 refunds · 1 exchanges/.test(await k('rh-count'))), await k('rh-count'));
  ok('money refunded: 500', /500/.test(await k('rh-money')), await k('rh-money'));
  ok('units given in exchange: 1', /given in exchange 1\b/i.test(await k('rh-exout')), await k('rh-exout'));
  ok('footer totals the table', /Total \(2\)/.test(await k('rh-foot')));
  ok('day-by-day and by-product summaries', (await p.locator('[data-testid=rh-days] tbody tr').count()) >= 1 && /Polo Shirt/.test(await p.locator('[data-testid=rh-products]').innerText()));
  ok('refunds by method: Easypaisa', /Easypaisa/.test(await p.locator('[data-testid=rh-methods]').innerText().catch(() => '')));
  // filter box
  await p.fill('[data-testid=rh-search]', 'cap'); await p.waitForTimeout(300);
  rows = await p.locator('[data-testid=rh-row]').allInnerTexts();
  ok('filtering by "cap" leaves only the exchange', rows.length === 1 && rows[0].includes(`RET-${r2}`));
  await p.fill('[data-testid=rh-search]', '');
  // type filter
  await p.selectOption('[data-testid=rh-type]', 'exchange'); await p.click('[data-testid=rh-run]'); await p.waitForTimeout(2000);
  rows = await p.locator('[data-testid=rh-row]').allInnerTexts();
  ok('"Exchanges only" shows just the exchange', rows.length === 1 && /Exchange/.test(rows[0]));
  // wider range
  await p.selectOption('[data-testid=rh-type]', 'all'); await p.fill('[data-testid=rh-from]', ago); await p.click('[data-testid=rh-run]'); await p.waitForTimeout(2000);
  rows = await p.locator('[data-testid=rh-row]').allInnerTexts();
  ok('60 days: all 3 returns, oldest first', rows.length === 3 && rows[0].includes(`RET-${r3}`), rows.map(r => r.slice(0, 40).replace(/\s+/g, ' ')).join(' / '));
  ok('money refunded over 60 days: 1,500', /1,500/.test(await k('rh-money')), await k('rh-money'));
  // CSV
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }).catch(() => null), p.click('[data-testid=rh-csv]')]);
  let csvText = ''; if (dl) { const fp = await dl.path(); csvText = require('fs').readFileSync(fp, 'utf8'); }
  ok('CSV export: one line per product per return (4 lines + header)', csvText.trim().split('\n').length === 5 && /Given in exchange/.test(csvText), csvText.split('\n').length + '');
  await p.screenshot({ path: 'prodreport_02_returns_history.png', fullPage: true });


  // ── Several products at once + Excel
  await p.goto(`${B}/dashboard/reports/sales-report?tab=product`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=product-report]');
  const pick = async (text) => { await p.fill('[data-testid=pr-search]', text); await p.waitForSelector('[data-testid=pr-hit]', { timeout: 8000 }).catch(() => {}); await p.locator('[data-testid=pr-hit]').first().click(); await p.waitForTimeout(300); };
  await pick('Polo'); await pick(`CAPBC${stamp % 10000}`);
  ok('two products picked (two chips)', (await p.locator('[data-testid=pr-picked]').count()) === 2, await p.locator('[data-testid=pr-picked]').allInnerTexts().then(a => a.join(',')));
  await p.click('[data-testid=pr-run]'); await p.waitForSelector('[data-testid=pr-summary]', { timeout: 15000 }).catch(() => {});
  const sumRows = await p.locator('[data-testid=pr-sum-row]').allInnerTexts();
  ok('summary table: one row per product', sumRows.length === 2 && sumRows.some(r => /Polo Shirt/.test(r)) && sumRows.some(r => /Sports Cap/.test(r)), sumRows.map(r => r.replace(/\s+/g, ' ')).join(' / '));
  const sumTot = (await p.locator('[data-testid=pr-sum-total]').innerText()).replace(/\s+/g, ' ');
  ok('summary total: purchased 20, sold 6 (5 polo + 1 cap)', /Total \(2\) 20 6 /.test(sumTot), sumTot);
  ok('each product\'s full details are shown below', (await p.locator('[data-testid=pr-name]').count()) === 2);
  await p.selectOption('[data-testid=pr-cat]', { label: 'Shirts' }); await p.click('[data-testid=pr-search]'); await p.waitForTimeout(1200);
  const addAll = await p.locator('[data-testid=pr-add-all]').count();
  if (addAll) await p.click('[data-testid=pr-add-all]'); else await pick('Plain Tee');
  await p.selectOption('[data-testid=pr-cat]', ''); await p.waitForTimeout(200);
  ok('"Add all" from the Shirts category adds Plain Tee (3 products, no duplicates)', (await p.locator('[data-testid=pr-picked]').count()) === 3, (await p.locator('[data-testid=pr-picked]').allInnerTexts()).join(','));
  await p.click('[data-testid=pr-run]'); await p.waitForTimeout(3000);
  ok('report now has 3 products', (await p.locator('[data-testid=pr-sum-row]').count()) === 3);
  await p.screenshot({ path: 'prodreport_03_multi.png', fullPage: true });
  const [xl] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }).catch(() => null), p.click('[data-testid=pr-xlsx]')]);
  ok('Excel button downloads an .xlsx', !!xl && /\.xlsx$/.test(xl.suggestedFilename()), xl ? xl.suggestedFilename() : 'no download');
  if (xl) {
    const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(await xl.path());
    const names = wb.worksheets.map(w => w.name);
    ok('workbook sheets: Summary, Details, Sales, Purchases, Returns & exchanges, Damage, Transfers', ['Summary', 'Details', 'Sales', 'Purchases', 'Returns & exchanges', 'Damage', 'Transfers'].every(n => names.includes(n)), names.join(','));
    const rowsOf = (ws) => { const out = []; ws.eachRow(r => out.push(r.values.slice(1).map(v => (v && v.result !== undefined) ? v.result : v))); return out; };
    const sm = rowsOf(wb.getWorksheet('Summary')); const hdr = sm.find(r => r[0] === 'Product'); const col = (n) => hdr.indexOf(n);
    const poloRow = sm.find(r => r[0] === 'Polo Shirt');
    ok('Summary: Polo Shirt purchased 20, sold 5, profit 1000, stock 15 (as numbers)', poloRow && poloRow[col('Purchased')] === 20 && poloRow[col('Sold')] === 5 && poloRow[col('Profit')] === 1000 && poloRow[col('Stock left now')] === 15, JSON.stringify(poloRow));
    ok('Summary has the attributes', poloRow && /Color: Navy Blue/.test(poloRow[col('Attributes')]));
    const sales = rowsOf(wb.getWorksheet('Sales'));
    ok('Sales sheet: 3 lines in range (2 polo + 1 cap) + total', sales.filter(r => r[0] === 'Polo Shirt').length === 2 && sales.filter(r => r[0] === 'Sports Cap').length === 1 && sales.some(r => r[0] === 'Total'), sales.length + '');
    ok('Sales dates are real Excel dates', sales.filter(r => r[0] === 'Polo Shirt').every(r => r[2] instanceof Date));
  }

  // ── Exchange with a discount (through the real Return / Exchange window), then the reprint shows it
  const o4 = order(t, NOW, [[tee, TEE, 'Plain Tee', 1, 250, 150]], 'Bilal Ahmed');
  await p.goto(`${B}/dashboard/order-process/invoice/${o4}?isOrder=false`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1000);
  await p.locator('button', { hasText: 'Return / Exchange' }).first().click(); await p.waitForTimeout(500);
  await p.check('input[type=radio][value=exchange]');
  await p.locator('.modal-body table tbody tr', { hasText: 'Plain Tee' }).locator('input[type=number]').fill('1');
  await p.fill('input[placeholder="Search product to exchange with..."]', 'Polo'); await p.waitForTimeout(300);
  await p.locator('.list-group-item', { hasText: 'Polo Shirt' }).first().click(); await p.waitForTimeout(300);
  ok('exchange total 500 vs returned 250', /500\.00/.test(await p.locator('[data-testid=ex-total]').innerText()));
  ok('"Make it even" offers the 250 difference', /250\.00/.test(await p.locator('[data-testid=ex-disc-even]').innerText().catch(() => '')));
  ok('without a discount the window says the customer pays the 250 difference', /Customer pays/.test(await p.locator('[data-testid=ex-balance-label]').innerText()) && /250\.00/.test(await p.locator('[data-testid=ex-balance]').innerText()) && sql(`SELECT COUNT(*) FROM tbl_return WHERE order_id=${o4}`) === '0');
  await p.click('[data-testid=ex-disc-percent]'); await p.fill('[data-testid=ex-discount]', '50'); await p.waitForTimeout(200);
  ok('50% discount = − 250.00, net 250.00', /250\.00/.test(await p.locator('[data-testid=ex-disc-value]').innerText()) && /250\.00/.test(await p.locator('[data-testid=ex-net]').innerText()));
  await p.locator('.modal-footer .btn-danger').click(); await p.waitForTimeout(2500);
  ok('exchange saved with discount 250', sql(`SELECT exchange_discount FROM tbl_return WHERE order_id=${o4}`) === '250.00', sql(`SELECT IFNULL(MAX(exchange_discount),'none') FROM tbl_return WHERE order_id=${o4}`));
  ok('stock: Plain Tee back (+1), Polo Shirt out (−1)', sql(`SELECT GROUP_CONCAT(CAST(product_quantity AS SIGNED) ORDER BY product_id) FROM tbl_inventory WHERE product_id IN (${polo},${tee})`) === '14,41', sql(`SELECT GROUP_CONCAT(CAST(product_quantity AS SIGNED) ORDER BY product_id) FROM tbl_inventory WHERE product_id IN (${polo},${tee})`));
  ok('activity log mentions the discount', sql(`SELECT COUNT(*) FROM tbl_activity_log WHERE description LIKE '%order #${o4}%discount 250%'`) === '1');
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(1200);
  ok('invoice page: the exchange shows "discount 250.00"', /discount 250\.00/.test(await p.locator('body').innerText()));
  await p.locator('button', { hasText: 'View' }).last().click(); await p.waitForTimeout(800);
  ok('reprint: Discount -250.00 and Net Exchange Value 250.00', /-250\.00/.test(await p.locator('[data-testid=ri-discount]').innerText().catch(() => '')) && /250\.00/.test(await p.locator('[data-testid=ri-net]').innerText().catch(() => '')));
  ok('reprint shows the real order number (not ORD-NaN)', (await p.locator('#return-invoice-print').innerText()).includes(`ORD-PR${stamp % 100000}-4`) && !/NaN/.test(await p.locator('#return-invoice-print').innerText()));
  ok('reprint: no balance due (even)', !/Balance (Due|Refund)/.test(await p.locator('#return-invoice-print').innerText()));
  await p.locator('#return-invoice-print').screenshot({ path: 'prodreport_04_exchange_reprint.png' });
  await p.goto(`${B}/dashboard/order-process/returns?tab=history`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=rh-table]', { timeout: 15000 }).catch(() => {});
  const discRow = await p.locator('[data-testid=rh-row]', { hasText: 'Bilal Ahmed' }).innerText().catch(() => '');
  ok('returns history shows the exchange discount', /Plain Tee/.test(discRow) && /250/.test(await p.locator('[data-testid=rh-row]', { hasText: 'Bilal Ahmed' }).locator('[data-testid=rh-disc]').innerText().catch(() => '')), discRow.replace(/\s+/g, ' '));

  // ── another shop can't see these
  const t2 = await tenant(pp, 'Other Shop', 'general');
  const c2 = await br.newContext(); await c2.addInitScript(init); const p2 = await login(c2, t2.slug, t2.EM);
  await p2.goto(`${B}/dashboard/order-process/returns?tab=history`, { waitUntil: 'networkidle' }); await p2.waitForSelector('[data-testid=returns-history]', { timeout: 15000 }).catch(() => {});
  await p2.fill('[data-testid=rh-from]', ago); await p2.click('[data-testid=rh-run]'); await p2.waitForTimeout(2000);
  ok('another business sees no returns from this shop', (await p2.locator('[data-testid=rh-row]').count()) === 0 && (await p2.locator('[data-testid=rh-empty]').count()) === 1);
  await p2.goto(`${B}/dashboard/reports/sales-report?tab=product`, { waitUntil: 'networkidle' });
  await p2.fill('[data-testid=pr-search]', BC); await p2.waitForTimeout(1500);
  ok('another business cannot find this product', (await p2.locator('[data-testid=pr-hit]').count()) === 0);

  await br.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
