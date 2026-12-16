// Exchanges with a money difference: cheaper item → money back; dearer item → customer pays.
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
       VALUES (${stamp % 100000 + ordNo},'ORD-XB${stamp % 100000}-${ordNo}',0,'${customer}','','','','',${total},0,0,0,${total},'cash','','','Owner',2,${when},${t.shop})`);
  const id = sql(`SELECT order_id FROM tbl_order WHERE shop_id=${t.shop} AND order_number='ORD-XB${stamp % 100000}-${ordNo}'`);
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
  const num = `ORD-XB${stamp % 100000}-${ordNo}`;
  sql(`INSERT INTO tbl_order(order_no,order_number,customer_id,customer_name,customer_email,customer_phone,customer_address,shipping_address,sub_total,discount,discount_amount,total_tax,grand_total,payment_method,payment_ref,note,sales_person,order_status,order_date,shop_id)
       VALUES (${stamp % 100000 + ordNo},'${num}',0,'${customer}','','','','',${sub},${pct},${dAmt},0,${grand},'cash','','','Owner',2,UTC_TIMESTAMP(),${t.shop})`);
  const id = sql(`SELECT order_id FROM tbl_order WHERE order_number='${num}'`);
  for (const l of lines) sql(`INSERT INTO tbl_order_details(order_id,product_id,product_code,product_name,product_quantity,buying_price,selling_price,product_tax,sub_total,price_option) VALUES (${id},${l[0]},'${l[1]}','${l[2]}',${l[3]},${l[5]},${l[4]},0,${l[3] * l[4]},'retail')`);
  sql(`INSERT INTO tbl_invoice(invoice_no,order_id,invoice_date,invoice_number) VALUES (${stamp % 100000 + ordNo},${id},UTC_TIMESTAMP(),'INV-XB${stamp % 100000}-${ordNo}')`);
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
  const t = await tenant(pp, 'Exchange Balance', 'general');
  sql(`INSERT INTO tbl_category(category_name,tenant_id) VALUES ('Grocery',${t.tid})`);
  const cat = sql(`SELECT category_id FROM tbl_category WHERE tenant_id=${t.tid} AND category_name='Grocery'`);
  const OIL = `OIL${stamp % 10000}`, MLK = `MILK${stamp % 10000}`, GHE = `GHEE${stamp % 10000}`;
  const oil = product(t, OIL, `BCO${stamp % 100000}`, 'Cooking Oil 1L', 300, 420, 10, cat);
  const milk = product(t, MLK, `BCM${stamp % 100000}`, 'Milk Pack 1L', 200, 280, 10, cat);
  const ghee = product(t, GHE, `BCG${stamp % 100000}`, 'Desi Ghee 1kg', 450, 600, 10, cat);
  const o = discOrder(t, [[oil, OIL, 'Cooking Oil 1L', 1, 420, 300]], 0, 'Rashid');
  const stock = () => sql(`SELECT GROUP_CONCAT(CAST(product_quantity AS SIGNED) ORDER BY product_id) FROM tbl_inventory WHERE product_id IN (${oil},${milk},${ghee})`);
  const order = () => sql(`SELECT CONCAT(order_status,'/',refunded_total) FROM tbl_order WHERE order_id=${o.id}`);

  const c = await br.newContext({ viewport: { width: 1440, height: 950 } }); await c.addInitScript(init);
  const p = await login(c, t.slug, t.EM);
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const txt = async (id) => (await p.locator(`[data-testid=${id}]`).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
  const pickExchange = async (name) => { await p.fill('input[placeholder="Search product to exchange with..."]', name); await p.waitForTimeout(300); await p.locator('.list-group-item', { hasText: name }).first().click(); await p.waitForTimeout(300); };
  const openWin = async () => { await p.goto(`${B}/dashboard/order-process/invoice/${o.id}?isOrder=false`, { waitUntil: 'networkidle' }); await p.waitForTimeout(800); await p.locator('button', { hasText: 'Return / Exchange' }).first().click(); await p.waitForTimeout(500); await p.check('input[type=radio][value=exchange]'); };

  // 1) your case: Cooking Oil 420 → Milk 280: the customer gets 140 back
  await openWin();
  await p.locator('.modal-body table tbody tr', { hasText: 'Cooking Oil' }).locator('input[type=number]').fill('1');
  await pickExchange('Milk Pack');
  ok('cheaper item: window says "Give back to customer 140.00"', /Give back to customer/.test(await txt('ex-balance-label')) && /140\.00/.test(await txt('ex-balance')), `${await txt('ex-balance-label')} ${await txt('ex-balance')}`);
  ok('no "Make it even" button when the new item is cheaper', await p.locator('[data-testid=ex-disc-even]').count() === 0);
  await p.selectOption('[data-testid=ex-balance-method]', 'cash');
  await p.locator('.modal-footer .btn-danger').click(); await p.waitForTimeout(2500);
  ok('exchange saved with 140 given back in cash', sql(`SELECT CONCAT(exchange_balance,'/',refund_method) FROM tbl_return WHERE order_id=${o.id}`) === '-140.00/cash', sql(`SELECT CONCAT(IFNULL(exchange_balance,'x'),'/',IFNULL(refund_method,'x')) FROM tbl_return WHERE order_id=${o.id}`));
  ok('sale money: 140 back → refunded total 140 (the sale is now worth 280)', order().endsWith('/140.00'), order());
  ok('stock: oil back (11), milk out (9)', stock() === '11,9,10', stock());
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(1200);
  ok('invoice: "Given back on exchange -140.00" and Net Total 280.00', /-140\.00/.test(await txt('exchange-money-line')) && /280\.00/.test(await txt('net-total')) && (await p.locator('[data-testid=refunded-line]').count()) === 0, `${await txt('exchange-money-line')} / ${await txt('net-total')}`);
  ok('invoice history: "given back 140.00 (Cash)"', /given back 140\.00 \(Cash\)/.test(await p.locator('body').innerText()));
  await p.locator('button', { hasText: 'View' }).last().click(); await p.waitForTimeout(800);
  ok('exchange slip: "Given Back to Customer (Cash): 140.00"', /Given Back to Customer \(Cash\): 140\.00/.test(await txt('ri-balance')), await txt('ri-balance'));
  await p.locator('#return-invoice-print').screenshot({ path: 'exbalance_01_slip.png' });

  // 2) Milk 280 → Desi Ghee 600: the customer pays 320 by Easypaisa
  await openWin();
  let rows = (await p.locator('.modal-body table').first().locator('tbody tr').allInnerTexts()).map(x => x.replace(/\s+/g, ' '));
  ok('window lists the Milk Pack from the first exchange at 280.00', rows.length === 1 && /Milk Pack/.test(rows[0]) && /280\.00/.test(rows[0]), rows.join(' | '));
  await p.locator('.modal-body table tbody tr', { hasText: 'Milk Pack' }).locator('input[type=number]').fill('1');
  await pickExchange('Desi Ghee');
  ok('dearer item: "Customer pays 320.00"', /Customer pays/.test(await txt('ex-balance-label')) && /320\.00/.test(await txt('ex-balance')));
  ok('Store Credit isn\'t offered when the customer pays', !(await p.locator('[data-testid=ex-balance-method] option[value=store_credit]').count()));
  await p.selectOption('[data-testid=ex-balance-method]', 'easypaisa');
  await p.locator('.modal-footer .btn-danger').click(); await p.waitForTimeout(2500);
  ok('second exchange saved: +320 by Easypaisa', sql(`SELECT CONCAT(exchange_balance,'/',refund_method) FROM tbl_return WHERE order_id=${o.id} ORDER BY return_id DESC LIMIT 1`) === '320.00/easypaisa');
  ok('sale money: 140 out, 320 in → refunded total −180 (sale worth 600)', order().endsWith('/-180.00'), order());
  ok('stock: milk back (10), ghee out (9)', stock() === '11,10,9', stock());
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(1200);
  ok('invoice: "Paid on exchange +180.00" overall and Net Total 600.00', /\+180\.00/.test(await txt('exchange-money-line')) && /600\.00/.test(await txt('net-total')), `${await txt('exchange-money-line')} / ${await txt('net-total')}`);
  await p.screenshot({ path: 'exbalance_02_invoice.png', fullPage: true });

  // 3) the sales report: sale now worth 600, nothing shown as "refunded", profit 600 − 450 = 150
  await p.goto(`${B}/dashboard/reports/sales-report`, { waitUntil: 'networkidle' }); await p.waitForTimeout(800);
  const dd = p.locator('input[type=date]'); await dd.nth(0).fill(ymdToday()); await dd.nth(1).fill(ymdToday());
  await p.locator('button', { hasText: /Generate|Show|Run/ }).first().click(); await p.waitForTimeout(3000);
  const r = ((await p.locator('.rpt-table tbody tr').allInnerTexts()).find(x => x.includes(`INV-XB${stamp % 100000}-1`)) || '').split('\t').map(x => x.trim());
  // # | Invoice | Date | Cost | Selling | Tax | Discount | Exch. Discount | Refunded | Grand Total | Profit
  ok('sales report: Selling 600, Refunded none, Grand Total 600.00, Profit 150.00', r[4] === '600.00' && ['0.00', '—'].includes(r[8]) && r[9] === '600.00' && r[10] === '150.00', r.join(' | '));

  // 4) returns history
  await p.goto(`${B}/dashboard/order-process/returns?tab=history`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=rh-table]', { timeout: 15000 }).catch(() => {});
  const cells = (await p.locator('[data-testid=rh-money-cell]').allInnerTexts()).map(x => x.replace(/\s+/g, ' '));
  ok('history: one exchange "given back 140", the other "+320 customer paid"', cells.some(x => /140/.test(x) && /given back/.test(x)) && cells.some(x => /\+.*320/.test(x) && /customer paid/.test(x)), cells.join(' | '));
  ok('history card: exchanges 140 given back · 320 paid in', /140.*given back.*320.*paid in/.test(await txt('rh-exchange-money')), await txt('rh-exchange-money'));

  // 5) finally the ghee is refunded: 600 back, the sale is fully refunded
  await p.goto(`${B}/dashboard/order-process/invoice/${o.id}?isOrder=false`, { waitUntil: 'networkidle' }); await p.waitForTimeout(800);
  await p.locator('button', { hasText: 'Return / Exchange' }).first().click(); await p.waitForTimeout(500);
  await p.locator('.modal-body table tbody tr', { hasText: 'Desi Ghee' }).locator('input[type=number]').fill('1'); await p.waitForTimeout(200);
  ok('refund of the ghee: 600.00 (what the customer paid in total)', /600\.00/.test(await txt('refund-to-customer')), await txt('refund-to-customer'));
  await p.locator('.modal-footer .btn-danger').click(); await p.waitForTimeout(2500);
  ok('sale fully refunded: status 3, refunded total 420 (= what was paid 420 + 320 − 140 − … all back)', order() === '3/420.00', order());
  ok('stock all back: 11, 10, 10', stock() === '11,10,10', stock());
  ok('no page errors', errs.length === 0, errs.join(' | '));
  await br.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
