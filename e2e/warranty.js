// Warranty / guarantee for every business type (not restaurants): product settings, cash sale, instalment sale,
// invoice + agreement, Warranty Check (serial / invoice / phone), claims flow with slip, WhatsApp and replacement from stock.
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100'; const stamp = Date.now(); let pass = 0, fail = 0; const PASS = 'ShopPass12345';
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
async function login(ctx, slug, email) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', email.startsWith('owner@platform') ? 'PlatformPass123' : PASS); await p.click('button[type=submit]');
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 30000 }).catch(() => {}); await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
const pkToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
const addMonths = (ymd, m) => { const d = new Date(ymd + 'T00:00:00Z'); const day = d.getUTCDate(); d.setUTCMonth(d.getUTCMonth() + m); if (d.getUTCDate() < day) d.setUTCDate(0); return d.toISOString().slice(0, 10) };
const addDays = (ymd, n) => { const d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) };

(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const plat = await br.newContext(); const pp = await login(plat, 'platform', 'owner@platform.test');
  const NAME = `Shoe Palace ${stamp}`, EM = `sp${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: NAME, owner_name: 'Saad', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'shoes' } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${NAME}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  sql(`UPDATE tbl_tenant SET instalments_enabled=1 WHERE tenant_id=${tid}`);
  const prod = (code, name, price, qty) => `INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('${code}','${name}','',(SELECT MIN(category_id) FROM tbl_category WHERE tenant_id=${tid}),'','${code}',0,'pcs',${tid},1); SET @x=LAST_INSERT_ID(); INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@x,${shop},1000,${price}); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity) VALUES (@x,${shop},${qty});`
  sql(`SET FOREIGN_KEY_CHECKS=0; ${prod('LSH', 'Leather Shoe', 4500, 10)} ${prod('JKT', 'Joggers', 3000, 10)} ${prod('SOX', 'Socks', 200, 50)}`);
  sql(`INSERT INTO tbl_tax(tax_title,tax_rate,tax_type,shop_id,tenant_id) SELECT 'No tax',0,1,${shop},${tid} FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM tbl_tax WHERE tenant_id=${tid}); UPDATE tbl_product SET tax_id=(SELECT MIN(tax_id) FROM tbl_tax WHERE tenant_id=${tid}) WHERE tenant_id=${tid}`);
  const shoe = sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${tid} AND product_code='LSH'`), jog = sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${tid} AND product_code='JKT'`);
  const c = await br.newContext({ viewport: { width: 1440, height: 900 } }); await c.addInitScript(() => { try { localStorage.setItem('invexa:tour:off', '1') } catch {} });
  await c.route(/wa\.me/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html>whatsapp</html>' }));
  const p = await login(c, slug, EM);

  // ── product settings (a shoe shop, not electronics) ──
  await p.goto(`${B}/dashboard/product/add-product`, { waitUntil: 'networkidle' });
  ok('Add Product shows Warranty / guarantee for a shoe shop', (await p.locator('[data-testid=warranty-fields]').count()) === 1);
  await p.goto(`${B}/dashboard/product/edit-product/${shoe}`, { waitUntil: 'networkidle' }); await p.click('a[href="#inventory"]');
  await p.selectOption('[data-testid=warranty-type]', 'guarantee'); await p.fill('[data-testid=warranty-months]', '6'); await p.selectOption('[data-testid=warranty-unit]', 'months');
  await p.fill('[data-testid=warranty-terms]', 'Sole and stitching. Not for wear and tear.');
  ok('form previews “6 months guarantee”', /6 months guarantee/.test(await p.locator('[data-testid=warranty-fields]').innerText()));
  await Promise.all([p.waitForURL(/manage-product/, { timeout: 20000 }).catch(() => {}), p.click('#editProductForm button[type=submit]')]);
  ok('product saved: guarantee, 6 months, terms', sql(`SELECT CONCAT(warranty_type,'|',warranty_months,'|',warranty_unit,'|',warranty_terms) FROM tbl_product WHERE product_id=${shoe}`) === 'guarantee|6|months|Sole and stitching. Not for wear and tear.');
  sql(`UPDATE tbl_product SET warranty_type='warranty', warranty_months=1, warranty_unit='years' WHERE product_id=${jog}`);

  // ── cash sale ──
  await p.goto(`${B}/dashboard/order-process/new-order`, { waitUntil: 'networkidle' });
  await p.fill('input.pos-search', 'LSH'); await p.waitForSelector('.pos-dropdown-item', { timeout: 20000 }); await p.click('.pos-dropdown-item'); await p.waitForTimeout(400);
  ok('POS line offers a serial box with “6 months guarantee” (not only electronics)', /6 months guarantee/.test(await p.locator('[data-testid=serial-input]').first().getAttribute('placeholder')));
  await p.fill('input.pos-paid-big', '5000'); await p.click('button.pos-submit'); await p.waitForSelector('text=/Sale completed/', { timeout: 30000 });
  const cash = sql(`SELECT CONCAT(o.order_id,'|',o.order_number,'|',d.warranty_label,'|',d.warranty_until) FROM tbl_order_details d JOIN tbl_order o USING(order_id) WHERE o.shop_id=${shop} ORDER BY d.order_details_id DESC LIMIT 1`).split('|');
  ok('cash sale line: “6 months guarantee” till +6 months', cash[2] === '6 months guarantee' && cash[3] === addMonths(pkToday(), 6), cash.join('|'));
  await p.goto(`${B}/dashboard/order-process/invoice/${cash[0]}?isOrder=true`, { waitUntil: 'networkidle' });
  const inv = await p.locator('[data-testid=inv-warranty]').first().innerText().catch(() => '');
  ok('invoice prints the guarantee, end date and terms', /6 months guarantee/.test(inv) && /Sole and stitching/.test(inv), inv);

  // ── instalment sale with serial ──
  await p.goto(`${B}/dashboard/instalments/new`, { waitUntil: 'networkidle' });
  await p.fill('[data-testid=ins-product-search]', 'Joggers'); await p.click('[data-testid=ins-product-option]');
  ok('instalment line shows “1 year warranty”', /1 year warranty/.test(await p.locator('[data-testid=ins-line-warranty]').innerText()));
  await p.fill('[data-testid=ins-serial]', 'JG-778899');
  await p.fill('#b-name', 'Hamza Tariq'); await p.fill('#b-phone', '0321 7654321'); await p.fill('#t-down', '1000'); await p.fill('#t-count', '4');
  await p.waitForSelector('[data-testid=per-instalment]', { timeout: 10000 });
  await Promise.all([p.waitForURL(/\/dashboard\/instalments\/\d+/, { timeout: 30000 }), p.click('[data-testid=ins-save]')]);
  const ins = sql(`SELECT CONCAT(d.order_details_id,'|',d.serial_no,'|',d.warranty_label,'|',d.warranty_until) FROM tbl_order_details d JOIN tbl_order o USING(order_id) WHERE o.shop_id=${shop} AND o.payment_method='instalment' ORDER BY d.order_details_id DESC LIMIT 1`).split('|');
  ok('instalment sale saved serial + “1 year warranty” till +1 year', ins[1] === 'JG-778899' && ins[2] === '1 year warranty' && ins[3] === addMonths(pkToday(), 12), ins.join('|'));
  await p.waitForSelector('[data-testid=plan-items]', { timeout: 15000 }).catch(() => {});
  const items = await p.locator('[data-testid=plan-items]').innerText().catch(() => '');
  ok('instalment plan shows goods with serial and warranty days left', /JG-778899/.test(items) && /1 year warranty/i.test(items) && (await p.locator('[data-testid=plan-warranty-ok]').count()) === 1, items.replace(/\s+/g, ' ').slice(0, 160));
  ok('plan item summary includes the serial', /SN JG-778899/.test(sql(`SELECT item_summary FROM tbl_instalment_plan WHERE shop_id=${shop} ORDER BY plan_id DESC LIMIT 1`)));
  // the agreement goes to the instalment printer (print window here): read what was sent
  await p.evaluate(() => { window.__agr = ''; window.open = () => { const b = []; return { document: { write: (h) => b.push(h), close: () => { const d = new DOMParser().parseFromString(b.join(''), 'text/html'); const t = d.querySelector('[data-testid=agreement-goods]'); window.__agr = t ? t.textContent : d.body.textContent } }, focus() {}, print() {}, close() {} } } });
  await p.click('[data-testid=print-agreement]'); await p.waitForFunction(() => window.__agr, null, { timeout: 10000 }).catch(() => {});
  const agr = await p.evaluate(() => window.__agr || '');
  ok('agreement prints goods with serial and warranty end date', /JG-778899/.test(agr) && /1 year warranty/.test(agr), agr.replace(/\s+/g, ' ').slice(0, 160));

  // ── Warranty Check: serial, invoice no., phone ──
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle' });
  const menu = await p.locator('ul.sidebar-menu').first().textContent();
  ok('menu has Warranty Check and Warranty Claims for a shoe shop', /Warranty Check/.test(menu) && /Warranty Claims/.test(menu));
  const check = async (q) => { await p.goto(`${B}/dashboard/order-process/warranty`, { waitUntil: 'networkidle' }); await p.fill('[data-testid=serial-search]', q); await p.click('[data-testid=serial-go]'); await p.locator('[data-testid=serial-results]').or(p.getByText('Nothing found')).first().waitFor({ timeout: 15000 }); return p.locator('[data-testid=serial-results]').innerText().catch(() => '') };
  let t = await check('778899');
  ok('find by serial: instalment item, 1 year warranty, plan shown', /Joggers/.test(t) && /1 year warranty — \d+ days left/.test(t) && /instalment INS-/.test(t), t.replace(/\s+/g, ' ').slice(0, 200));
  t = await check(cash[1]);
  ok('find by invoice number: the guaranteed shoe', /Leather Shoe/.test(t) && /6 months guarantee/.test(t));
  t = await check('03217654321');
  ok('find by customer phone', /Joggers/.test(t) && /Hamza/.test(t));

  // ── claim: register → sent → ready (WhatsApp) → returned with replacement from stock ──
  await check('778899');
  await p.click('[data-testid=wc-claim]'); await p.fill('[data-testid=claim-problem]', 'Sole came off'); await p.fill('[data-testid=claim-condition]', 'In box, used 1 month');
  await p.click('[data-testid=claim-action-replace]');
  await Promise.all([p.waitForURL(/warranty\/claims/, { timeout: 20000 }), p.click('[data-testid=claim-save]')]);
  const claim = sql(`SELECT CONCAT(claim_id,'|',claim_no,'|',status,'|',in_warranty,'|',serial_no,'|',action) FROM tbl_warranty_claim WHERE shop_id=${shop} ORDER BY claim_id DESC LIMIT 1`).split('|');
  ok('claim WC-0001 registered: received, covered, serial, replace', claim[1] === 'WC-0001' && claim[2] === 'received' && claim[3] === '1' && claim[4] === 'JG-778899' && claim[5] === 'replace', claim.join('|'));
  await p.waitForSelector('#claim-slip', { state: 'attached', timeout: 10000 }).catch(() => {});
  ok('claim slip is produced for printing', /WARRANTY CLAIM SLIP — WC-0001/.test(await p.locator('#claim-slip').innerText().catch(() => '')) && /COVERED/.test(await p.locator('#claim-slip').innerText().catch(() => '')));
  await check('778899');
  ok('Warranty Check shows the open claim instead of a new one', (await p.locator('text=Claim WC-0001 open').count()) === 1 && (await p.locator('[data-testid=wc-claim]').count()) === 0);

  await p.goto(`${B}/dashboard/order-process/warranty/claims`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=claim-row]');
  await p.click('[data-testid=claim-to-sent]'); await p.click('[data-testid=claim-move-save]'); await p.waitForTimeout(600);
  ok('“Sent to company” needs the place', sql(`SELECT status FROM tbl_warranty_claim WHERE claim_id=${claim[0]}`) === 'received');
  await p.fill('[data-testid=claim-sent-to]', 'Bata service, Mall Road'); await p.click('[data-testid=claim-move-save]'); await p.waitForTimeout(1000);
  ok('claim sent to company', sql(`SELECT CONCAT(status,'|',sent_to) FROM tbl_warranty_claim WHERE claim_id=${claim[0]}`) === 'sent|Bata service, Mall Road');
  p.once('dialog', d => d.accept()); const pop = p.waitForEvent('popup', { timeout: 8000 }).catch(() => null);
  await p.click('[data-testid=claim-to-ready]'); await p.fill('[data-testid=claim-resolution]', 'Company replaced the pair'); await p.click('[data-testid=claim-move-save]');
  const wa = await pop; const waUrl = wa ? wa.url() : ''; if (wa) await wa.close();
  ok('ready → WhatsApp to the customer (923…) saying it is ready', sql(`SELECT status FROM tbl_warranty_claim WHERE claim_id=${claim[0]}`) === 'ready' && /wa\.me\/923217654321/.test(waUrl) && /is%20ready/.test(waUrl), waUrl.slice(0, 80));
  const before = sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${jog} AND shop_id=${shop}`);
  await p.click('[data-testid=claim-to-returned]'); await p.fill('[data-testid=claim-new-serial]', 'JG-990011'); await p.check('[data-testid=claim-from-stock]'); await p.click('[data-testid=claim-move-save]'); await p.waitForTimeout(1200);
  const after = sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${jog} AND shop_id=${shop}`);
  ok('given back with the new serial; replacement taken out of stock', sql(`SELECT CONCAT(status,'|',replacement_serial,'|',from_stock) FROM tbl_warranty_claim WHERE claim_id=${claim[0]}`) === 'returned|JG-990011|1' && Number(before) - Number(after) === 1, `${before}→${after}`);
  await p.click('[data-testid=claims-tab-returned]'); await p.waitForTimeout(800);
  ok('claim listed under “Given back”', (await p.locator('[data-testid=claim-row][data-status=returned]').count()) === 1);

  // out of warranty + refused claim
  sql(`UPDATE tbl_order_details SET warranty_until='${addDays(pkToday(), -1)}' WHERE order_details_id=(SELECT d FROM (SELECT MAX(d.order_details_id) d FROM tbl_order_details d JOIN tbl_order o USING(order_id) WHERE o.shop_id=${shop} AND d.product_name='Leather Shoe') x)`);
  t = await check(cash[1]);
  ok('expired guarantee shows “ended on”', /6 months guarantee ended on/.test(t), t.replace(/\s+/g, ' ').slice(0, 160));
  await p.click('[data-testid=wc-claim]');
  ok('claim form warns it is out of guarantee (can be charged)', /Out of 6 months guarantee/.test(await p.locator('[role=dialog][aria-label="Register warranty claim"]').innerText()));
  await p.fill('[data-testid=claim-problem]', 'Torn upper'); await Promise.all([p.waitForURL(/warranty\/claims/, { timeout: 20000 }), p.click('[data-testid=claim-save]')]);
  await p.waitForSelector('[data-testid=claim-row]');
  await p.click('[data-testid=claim-to-rejected]'); await p.click('[data-testid=claim-move-save]'); await p.waitForTimeout(600);
  ok('refusing needs a reason', sql(`SELECT status FROM tbl_warranty_claim WHERE shop_id=${shop} ORDER BY claim_id DESC LIMIT 1`) === 'received');
  await p.fill('[data-testid=claim-resolution]', 'Out of guarantee, wear and tear'); await p.click('[data-testid=claim-move-save]'); await p.waitForTimeout(1000);
  ok('claim refused with reason, not covered', sql(`SELECT CONCAT(claim_no,'|',status,'|',in_warranty) FROM tbl_warranty_claim WHERE shop_id=${shop} ORDER BY claim_id DESC LIMIT 1`) === 'WC-0002|rejected|0');

  // restaurant-only accounts don't get warranty
  const RN = `Grill W ${stamp}`, REM = `gw${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: RN, owner_name: 'R', owner_email: REM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'restaurant' } });
  const rslug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=(SELECT tenant_id FROM tbl_tenant WHERE business_name='${RN}')`);
  const rc = await br.newContext({ viewport: { width: 1440, height: 900 } }); await rc.addInitScript(() => { try { localStorage.setItem('invexa:tour:off', '1') } catch {} });
  const r = await login(rc, rslug, REM);
  await r.goto(`${B}/dashboard/product/add-product`, { waitUntil: 'networkidle' });
  ok('restaurant: no warranty in menu or product form', !/Warranty/.test(await r.locator('ul.sidebar-menu').first().textContent()) && (await r.locator('[data-testid=warranty-fields]').count()) === 0);

  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
