// Simple Kitchen Stock (add / bought / count, used today), shop payment accounts in the rider app,
// and rider payments → sales (income): cash, paid online, and older unbilled deliveries settled.
const { chromium, devices } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100'; const stamp = Date.now(); let pass = 0, fail = 0; const PASS = 'ShopPass12345';
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
const num = (s) => Number(String(s).replace(/[^0-9.\-]/g, ''));
async function login(ctx, slug, email, pw = PASS) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw); await p.click('button[type=submit]');
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 30000 }).catch(() => {}); await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
const init = () => { try { localStorage.setItem('invexa:tour:off', '1'); localStorage.setItem('invexa:look', JSON.stringify({ theme: 'aurora', nav: 'sidebar' })) } catch {} };
(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const pp = await login(await br.newContext(), 'platform', 'owner@platform.test', 'PlatformPass123');
  const EM = `pur${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: 'Karahi House', owner_name: 'Zahid', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'restaurant' } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='${EM}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  const c = await br.newContext({ viewport: { width: 1400, height: 950 } }); await c.addInitScript(init);
  await c.addInitScript(() => { window.__printed = []; window.open = function () { const b = []; return { document: { write: (h) => b.push(h), close: () => window.__printed.push(b.join('')) }, focus() {}, print() {}, close() {} } } });
  const p = await login(c, slug, EM);
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await p.waitForSelector('ul.sidebar-menu', { state: 'attached' });
  ok('menu has Purchases & Suppliers', /Purchases & Suppliers/.test((await p.locator('ul.sidebar-menu').first().textContent()) || ''));
  // stock items: beef, tomato (ingredients), Pepsi (ready-made)
  await p.goto(`${B}/dashboard/restaurant/ingredients`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=kitchen-stock]');
  for (const n of ['Beef', 'Tomato']) { await p.click('[data-testid=ks-add]'); await p.fill('[data-testid=ks-name]', n); await p.click('[data-testid=ks-base-g]'); await p.click('[data-testid=ks-add-save]'); await p.waitForSelector('[data-testid=ks-add-form]', { state: 'detached', timeout: 15000 }); }
  await p.goto(`${B}/dashboard/restaurant/menu?new=ready`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=mb-ready-fields]');
  await p.fill('[data-testid=mb-name]', 'Pepsi'); await p.fill('[data-testid=mb-price]', '100'); await p.selectOption('[data-testid=mb-cat]', 'new'); await p.fill('[data-testid=mb-newcat]', 'Drinks');
  await p.click('[data-testid=mb-save]'); await p.waitForSelector('[data-testid=mb-form]', { state: 'detached', timeout: 15000 });
  const id = (n) => sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${tid} AND product_name='${n}'`);
  const beef = id('Beef'), tom = id('Tomato'), pepsi = id('Pepsi');

  // supplier
  await p.goto(`${B}/dashboard/restaurant/purchases`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=purchasing]');
  await p.click('[data-testid=pc-add-supplier]'); await p.fill('[data-testid=pc-sup-name]', 'Ali Meat Shop'); await p.fill('[data-testid=pc-sup-phone]', '0301 1234567'); await p.click('[data-testid=pc-sup-save]');
  await p.waitForSelector('[data-testid=pc-sup-form]', { state: 'detached', timeout: 15000 });
  const ali = sql(`SELECT supplier_id FROM tbl_supplier WHERE tenant_id=${tid} AND supplier_name='Ali Meat Shop'`);
  ok('supplier added with phone', Boolean(ali) && sql(`SELECT phone FROM tbl_supplier WHERE supplier_id=${ali}`) === '0301 1234567');

  // purchase invoice: 3 lines, discount, part paid
  await p.click('[data-testid=pc-new]'); await p.waitForSelector('[data-testid=pc-form]');
  await p.selectOption('[data-testid=pc-supplier]', ali); await p.fill('[data-testid=pc-billno]', 'A-1023');
  await p.selectOption('[data-testid=pc-item-0]', beef); await p.fill('[data-testid=pc-qty-0]', '10'); await p.fill('[data-testid=pc-rate-0]', '1800');
  ok('beef is bought in kg (or g)', (await p.locator('[data-testid=pc-unit-0] option').allTextContents()).join(',') === 'kg,g');
  await p.click('[data-testid=pc-addline]'); await p.selectOption('[data-testid=pc-item-1]', tom); await p.fill('[data-testid=pc-qty-1]', '5'); await p.fill('[data-testid=pc-rate-1]', '120');
  await p.click('[data-testid=pc-addline]'); await p.selectOption('[data-testid=pc-item-2]', pepsi); await p.selectOption('[data-testid=pc-unit-2]', { label: 'dozen' }); await p.fill('[data-testid=pc-qty-2]', '2'); await p.fill('[data-testid=pc-rate-2]', '1100');
  await p.fill('[data-testid=pc-discount]', '300');
  ok('totals: subtotal 20,800, total 20,500', num(await p.innerText('[data-testid=pc-subtotal]')) === 20800 && num(await p.innerText('[data-testid=pc-total]')) === 20500);
  await p.fill('[data-testid=pc-paid]', '10000');
  ok('balance due 10,500', num(await p.innerText('[data-testid=pc-balance]')) === 10500);
  await p.fill('[data-testid=pc-duedate]', new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10));
  await p.click('[data-testid=pc-save]'); await p.waitForSelector('[data-testid=pc-invoice]', { timeout: 15000 });
  const pur = sql(`SELECT purchase_id FROM tbl_purchase WHERE shop_id=${shop} ORDER BY purchase_id DESC LIMIT 1`);
  ok('invoice saved: bill A-1023, total 20,500, discount 300, paid 10,000', sql(`SELECT CONCAT(purchase_ref,'|',grand_total,'|',discount,'|',amount_paid,'|',supplier_name) FROM tbl_purchase WHERE purchase_id=${pur}`) === 'A-1023|20500.00|300.00|10000.00|Ali Meat Shop');
  ok('3 lines saved', sql(`SELECT COUNT(*) FROM tbl_purchase_product WHERE purchase_id=${pur}`) === '3');
  ok('stock in: beef 10 kg, tomato 5 kg, Pepsi 24', Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${beef}`)) === 10000 && Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${tom}`)) === 5000 && Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${pepsi}`)) === 24);
  const bc = Number(sql(`SELECT buying_price FROM tbl_product_price WHERE product_id=${beef}`));
  ok('beef buying price after the discount (≈ Rs 1,774 / kg)', Math.abs(bc * 1000 - 1800 * 20500 / 20800) < 1, String(bc * 1000));
  ok('payment made with the bill recorded', sql(`SELECT CONCAT(amount,'|',method) FROM tbl_supplier_payment WHERE purchase_id=${pur}`) === '10000.00|cash');
  const inv = await p.innerText('[data-testid=pc-invoice]');
  ok('invoice view: supplier, bill, items, due 10,500, Part paid', /Ali Meat Shop/.test(inv) && /A-1023/.test(inv) && /Beef/.test(inv) && /Pepsi/.test(inv) && /Part paid/.test(inv) && num(await p.innerText('[data-testid=pc-view-due]')) === 10500);
  await p.click('[data-testid=pc-print]'); await p.waitForFunction(() => (window.__printed || []).length > 0, null, { timeout: 10000 }).catch(() => {});
  const pr = (await p.evaluate(() => window.__printed)).pop() || '';
  ok('purchase invoice prints (thermal slip) with balance due', /PURCHASE INVOICE/.test(pr) && /A-1023/.test(pr) && /10,500/.test(pr) && /size: 80mm auto/.test(pr));
  await p.keyboard.press('Escape');

  // list + supplier owes; pay part
  await p.waitForSelector(`[data-testid=pc-inv-${pur}]`);
  ok('invoice list shows it as Part paid with Rs 10,500 due', /Part paid/.test(await p.innerText(`[data-testid=pc-inv-${pur}]`)) && num(await p.innerText('[data-testid=pc-owed]')) === 10500);
  await p.click('[data-testid=pc-tab-sup]'); await p.waitForSelector(`[data-testid=pc-sup-${ali}]`);
  ok('supplier list: you owe Ali Rs 10,500', num(await p.innerText(`[data-testid=pc-sup-due-${ali}]`)) === 10500);
  await p.click(`[data-testid=pc-pay-${ali}]`); await p.fill('[data-testid=pc-pay-amount]', '4000'); await p.click('[data-testid=pc-pay-save]');
  await p.waitForSelector('[data-testid=pc-pay-form]', { state: 'detached', timeout: 15000 }); await p.waitForTimeout(800);
  ok('after paying 4,000 you owe 6,500', num(await p.innerText(`[data-testid=pc-sup-due-${ali}]`)) === 6500 && Number(sql(`SELECT amount_paid FROM tbl_purchase WHERE purchase_id=${pur}`)) === 14000);
  await p.click('[data-testid=pc-tab-inv]'); await p.click(`[data-testid=pc-view-${pur}]`); await p.waitForSelector('[data-testid=pc-invoice]');
  ok('the invoice lists both payments (10,000 with the bill + 4,000 later)', /10,000/.test(await p.innerText('[data-testid=pc-invoice]')) && /4,000/.test(await p.innerText('[data-testid=pc-invoice]')) && num(await p.innerText('[data-testid=pc-view-due]')) === 6500);
  await p.keyboard.press('Escape'); await p.click('[data-testid=pc-tab-sup]'); await p.waitForSelector(`[data-testid=pc-sup-${ali}]`);
  await p.click('[data-testid=pc-pay-' + ali + ']'); await p.fill('[data-testid=pc-pay-amount]', '99999'); await p.click('[data-testid=pc-pay-save]'); await p.waitForTimeout(1000);
  ok('cannot pay more than owed', Number(sql(`SELECT amount_paid FROM tbl_purchase WHERE purchase_id=${pur}`)) === 14000 && (await p.locator('[data-testid=pc-pay-form]').count()) === 1);
  await p.keyboard.press('Escape');
  await p.click(`[data-testid=pc-stmt-${ali}]`); await p.waitForSelector('[data-testid=pc-statement]');
  const st = await p.innerText('[data-testid=pc-statement]');
  ok('statement: purchase 20,500, payments 10,000 and 4,000, owe 6,500', /Purchase/.test(st) && /A-1023/.test(st) && /10,000/.test(st) && /4,000/.test(st) && num(await p.innerText('[data-testid=pc-stmt-owed]')) === 6500);
  await p.keyboard.press('Escape');

  // "Bought" on Stock opens a full invoice with that item
  await p.goto(`${B}/dashboard/restaurant/ingredients`, { waitUntil: 'networkidle' }); await p.click(`[data-testid=ks-buy-${tom}]`);
  await p.waitForSelector('[data-testid=pc-form]', { timeout: 15000 });
  ok('Stock → Bought opens a purchase invoice with Tomato and its last rate (≈118.3/kg after discount)', (await p.inputValue('[data-testid=pc-item-0]')) === tom && Math.abs(Number(await p.inputValue('[data-testid=pc-rate-0]')) - 120 * 20500 / 20800) < 0.05);
  await p.selectOption('[data-testid=pc-supplier]', 'new'); await p.fill('[data-testid=pc-newsup]', 'Sabzi Mandi'); await p.fill('[data-testid=pc-qty-0]', '3');
  await p.click('[data-testid=pc-save]'); await p.waitForSelector('[data-testid=pc-invoice]', { timeout: 15000 });
  const pur2 = sql(`SELECT purchase_id FROM tbl_purchase WHERE shop_id=${shop} ORDER BY purchase_id DESC LIMIT 1`);
  ok('new supplier created from the invoice, paid in full', /^Sabzi Mandi\|(35[0-9]\.\d\d)\|\1$/.test(sql(`SELECT CONCAT(supplier_name,'|',grand_total,'|',amount_paid) FROM tbl_purchase WHERE purchase_id=${pur2}`)) && Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${tom}`)) === 8000);
  await p.click('[data-testid=pc-delete]'); await p.waitForSelector('[data-testid=delete-reason]'); await p.fill('[data-testid=delete-reason]', 'wrong bill'); await p.fill('[data-testid=delete-confirm-word]', 'delete'); await p.click('[data-testid=delete-confirm-btn]'); await p.waitForTimeout(1500);
  ok('deleting a wrong bill takes its stock back out (tomato 8 → 5 kg)', sql(`SELECT COUNT(*) FROM tbl_purchase WHERE purchase_id=${pur2}`) === '0' && Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${tom}`)) === 5000);

  // Profit & Loss
  await p.goto(`${B}/dashboard/money/profit-loss`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=pl-purchases]');
  ok('P&L: purchases 20,500 this period, owed to suppliers 6,500', num(await p.innerText('[data-testid=pl-pur-total]')) === 20500 && num(await p.innerText('[data-testid=pl-owed]')) === 6500);
  ok('P&L: ready-made 2,200 less discount share, ingredients the rest', Math.abs(num(await p.innerText('[data-testid=pl-pur-other]')) - 2200 * 20500 / 20800) < 1);

  // bakery has the same purchasing
  const BE = `purb${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: 'Bun House', owner_name: 'Rauf', owner_email: BE, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'bakery' } });
  const bslug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=(SELECT tenant_id FROM tbl_tenant WHERE owner_email='${BE}')`);
  const q = await login(await br.newContext({ viewport: { width: 1400, height: 950 } }), bslug, BE);
  await q.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await q.waitForSelector('ul.sidebar-menu', { state: 'attached' });
  ok('bakery menu has Purchases & Suppliers', /Purchases & Suppliers/.test((await q.locator('ul.sidebar-menu').first().textContent()) || ''));
  await q.goto(`${B}/dashboard/bakery/purchases`, { waitUntil: 'networkidle' });
  ok('bakery purchases page opens', (await q.locator('[data-testid=purchasing]').count()) === 1 && (await q.locator('[data-testid=pc-new]').count()) === 1);

  console.log(`${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
