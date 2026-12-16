// Weighing-scale labels: Settings → Shop Details → Weighing Scale (layout, test a label, link scale codes), then
// scanning labels on the sale screen and the restaurant POS adds the product with the label's weight and price.
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100'; const stamp = Date.now(); let pass = 0, fail = 0; const PASS = 'ShopPass12345';
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
const check = (d12) => { let s = 0; for (let i = 0; i < 12; i++) s += Number(d12[i]) * (i % 2 ? 3 : 1); return (10 - (s % 10)) % 10; };
const label = (code, price) => { const d = '00' + String(code).padStart(5, '0') + String(price).padStart(5, '0'); return d + check(d); };
async function login(ctx, slug, email, pw = PASS) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw); await p.click('button[type=submit]');
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 30000 }).catch(() => {}); await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
const init = () => { try { localStorage.setItem('invexa:tour:off', '1'); localStorage.setItem('invexa:look', JSON.stringify({ theme: 'aurora', nav: 'sidebar' })) } catch {} };
const toasts = (p) => p.locator('[data-sonner-toast]').allInnerTexts().then(a => a.join(' | ')).catch(() => '');
async function tenant(pp, name, type) {
  const EM = `${name.toLowerCase().replace(/\W/g, '')}${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: `${name} ${stamp}`, owner_name: 'Owner', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: type } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='${EM}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  return { EM, tid, shop, slug };
}
function product(t, code, name, unit, price, stock, cat) {
  sql(`SET FOREIGN_KEY_CHECKS=0; INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('${code}','${name}','',${cat},'','${code}',0,'${unit}',${t.tid},1); SET @a=LAST_INSERT_ID();
    INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@a,${t.shop},0,${price}); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity,notify_quantity) VALUES (@a,${t.shop},${stock},0);`);
  return sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${t.tid} AND product_code='${code}'`);
}
(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const pp = await login(await br.newContext(), 'platform', 'owner@platform.test', 'PlatformPass123');

  // ── a sweets shop (bakery)
  const t = await tenant(pp, 'Mithai Ghar', 'bakery');
  sql(`INSERT INTO tbl_category(category_name,tenant_id) VALUES ('Sweets',${t.tid})`); const cat = sql(`SELECT category_id FROM tbl_category WHERE tenant_id=${t.tid} AND category_name='Sweets'`);
  const jal = product(t, `JAL${stamp % 10000}`, 'Jaleebi', 'kg', 500, 10, cat);
  const bar = product(t, `BAR${stamp % 10000}`, 'Barfi', 'kg', 480, 5, cat);
  const sam = product(t, `SAM${stamp % 10000}`, 'Samosa', 'pcs', 40, 100, cat);
  const pep = product(t, `8961014${String(stamp).slice(-6)}`, 'Pepsi', 'pcs', 120, 50, cat);

  const c = await br.newContext({ viewport: { width: 1400, height: 950 } }); await c.addInitScript(init);
  const p = await login(c, t.slug, t.EM);
  await p.goto(`${B}/dashboard/settings/business-profile?tab=scale`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=scale-settings]');
  ok('Shop Details has a Weighing Scale tab', (await p.locator('[data-testid=tab-scale]').getAttribute('aria-selected')) === 'true');
  const layout = await p.locator('[data-testid=scale-layout]').innerText();
  ok('the label layout is drawn: prefix · item code · price · check', /prefix/.test(layout) && /item code/.test(layout) && /price/.test(layout) && /check/.test(layout));
  await p.check('[data-testid=scale-enabled]'); await p.fill('[data-testid=scale-prefixes]', '00, 20-29');
  await p.selectOption('[data-testid=scale-codelen]', '5'); await p.selectOption('[data-testid=scale-value]', 'price'); await p.selectOption('[data-testid=scale-decimals]', '0');
  await p.click('[data-testid=scale-save]'); await p.waitForTimeout(1200);
  const saved = JSON.parse(sql(`SELECT scale_barcode FROM tbl_business_profile WHERE shop_id=${t.shop}`) || '{}');
  ok('settings saved', saved.enabled === true && saved.prefixes === '00, 20-29' && saved.codeLength === 5 && saved.value === 'price', JSON.stringify(saved));

  // test box with the real bakery label
  await p.fill('[data-testid=scale-test]', '0013005001002'); await p.waitForTimeout(200);
  ok('test: the bakery label reads item 13005, price Rs 100, not linked yet', (await p.locator('[data-testid=scale-test-code]').innerText()) === '13005' && (await p.locator('[data-testid=scale-test-nolink]').count()) === 1);
  await p.fill('[data-testid=scale-test]', '0013005001003'); await p.waitForTimeout(200);
  ok('test: a wrong check digit is caught', /check digit/.test(await p.locator('[data-testid=scale-settings]').innerText()));
  // link codes in the list (only kg items by default)
  const rows = await p.locator('[data-testid=scale-row]').allInnerTexts();
  ok('the list shows items sold by kg (not Samosa / Pepsi)', rows.some(r => /Jaleebi/.test(r)) && rows.some(r => /Barfi/.test(r)) && !rows.some(r => /Samosa|Pepsi/.test(r)), rows.length + '');
  const codeBox = (name) => p.locator('[data-testid=scale-row]', { hasText: name }).locator('[data-testid=scale-code]');
  await codeBox('Jaleebi').fill('13005'); await codeBox('Jaleebi').press('Enter'); await p.waitForTimeout(1000);
  await codeBox('Barfi').fill('13006'); await codeBox('Barfi').press('Enter'); await p.waitForTimeout(1000);
  ok('scale codes saved on the products', sql(`SELECT GROUP_CONCAT(scale_code ORDER BY product_id) FROM tbl_product WHERE product_id IN (${jal},${bar})`) === '13005,13006');
  await codeBox('Barfi').fill('013005'); await codeBox('Barfi').press('Enter'); await p.waitForTimeout(1000);
  ok('the same code can\'t be given to two products', /already Jaleebi/.test(await toasts(p)) && sql(`SELECT scale_code FROM tbl_product WHERE product_id=${bar}`) === '13006');
  await p.fill('[data-testid=scale-test]', '0013005001002'); await p.waitForTimeout(200);
  ok('test: now it reads "Jaleebi 0.2 kg × Rs 500 = Rs 100"', /Jaleebi: 0\.2 kg × Rs 500 = Rs 100/.test(await p.locator('[data-testid=scale-test-line]').innerText()));

  // ── sale screen: scan labels
  await p.goto(`${B}/dashboard/order-process/new-order`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  const scan = async (code) => { await p.fill('.pos-search', code); await p.press('.pos-search', 'Enter'); await p.waitForTimeout(700); };
  await scan('0013005001002');
  const line = () => p.locator('.pos-cart-row, [data-testid=cart-row]').first().innerText().catch(() => '');
  let cartText = await p.locator('body').innerText();
  ok('scanning the bakery label adds Jaleebi 0.2 kg for Rs 100', /Jaleebi/.test(cartText) && /Jaleebi: 0\.2 kg · \S+ 100/.test(await toasts(p)), await toasts(p));
  await scan(label(13005, 75));
  ok('a second packet adds its weight (0.35 kg)', /Jaleebi: 0\.15 kg/.test(await toasts(p)));
  await scan(label(13006, 100));
  ok('Barfi Rs 100 at Rs 480/kg = 0.208 kg', /Barfi: 0\.208 kg · \S+ 100/.test(await toasts(p)), await toasts(p));
  await scan(label(99999, 50));
  ok('a label for an item that is not linked says so', /Scale item 99999 is not linked/.test(await toasts(p)));
  await scan(`8961014${String(stamp).slice(-6)}`);
  ok('an ordinary product barcode still works (Pepsi)', /Pepsi/.test(await p.locator('body').innerText()));
  const gt = await p.locator('body').innerText();
  ok('grand total = 100 + 75 + 100 + 120 = 395', /395\.00/.test(gt));
  await p.locator('.pos-paid-big').fill('400');
  await p.keyboard.press('F12'); await p.waitForTimeout(3000);
  const ord = sql(`SELECT order_id FROM tbl_order WHERE shop_id=${t.shop} ORDER BY order_id DESC LIMIT 1`);
  const lines = sql(`SELECT GROUP_CONCAT(CONCAT(product_id,'=',product_quantity,'@',selling_price) ORDER BY product_id) FROM tbl_order_details WHERE order_id=${ord}`);
  ok('sale saved with weights to the gram: Jaleebi 0.350, Barfi 0.208', lines.includes(`${jal}=0.350@500.00`) && new RegExp(`${bar}=0\\.208@480\\.7[67]`).test(lines), lines);
  ok('sale total 395', Number(sql(`SELECT grand_total FROM tbl_order WHERE order_id=${ord}`)) === 395);
  ok('stock goes down by the exact weight (10 → 9.650 kg, 5 → 4.792 kg)', sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${jal} AND shop_id=${t.shop}`) === '9.650' && sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${bar} AND shop_id=${t.shop}`) === '4.792');

  // scale labels off → the code is not read as a scale label
  sql(`UPDATE tbl_business_profile SET scale_barcode='{"enabled":false}' WHERE shop_id=${t.shop}`);
  await p.goto(`${B}/dashboard/order-process/new-order`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  await scan('0013005001002');
  ok('switched off: scale labels are not read', !/Jaleebi: /.test(await toasts(p)) && !/Jaleebi/.test(await p.locator('.pos-cart, [class*=cart]').first().innerText().catch(() => '')));

  // ── restaurant POS
  const r = await tenant(pp, 'Sweet Corner', 'restaurant');
  sql(`INSERT INTO tbl_category(category_name,tenant_id) VALUES ('Sweets',${r.tid})`); const rc = sql(`SELECT category_id FROM tbl_category WHERE tenant_id=${r.tid} AND category_name='Sweets'`);
  const gul = product(r, `GUL${stamp % 10000}`, 'Gulab Jamun', 'kg', 800, 20, rc);
  sql(`UPDATE tbl_product SET scale_code='21001' WHERE product_id=${gul}; UPDATE tbl_tenant SET restaurant_enabled=1 WHERE tenant_id=${r.tid}`);
  const rcx = await br.newContext({ viewport: { width: 1400, height: 950 } }); await rcx.addInitScript(init);
  const rp = await login(rcx, r.slug, r.EM);
  await rp.goto(`${B}/dashboard/restaurant`, { waitUntil: 'networkidle' }); await rp.waitForTimeout(1200);
  await rp.click('[data-testid=new-takeaway]'); await rp.click('[data-testid=create-order]'); await rp.waitForSelector('[data-testid=rest-ticket]');
  ok('restaurant: no scan box while scale labels are off', (await rp.locator('[data-testid=rp-scale-scan]').count()) === 0);
  sql(`UPDATE tbl_business_profile SET scale_barcode='{"enabled":true,"prefixes":"00","codeLength":5,"value":"price","priceDecimals":0}' WHERE shop_id=${r.shop}`);
  await rp.reload({ waitUntil: 'networkidle' }); await rp.waitForTimeout(1200);
  const tk = sql(`SELECT ticket_id FROM tbl_rest_ticket WHERE shop_id=${r.shop} ORDER BY ticket_id DESC LIMIT 1`);
  if (!(await rp.locator('[data-testid=rest-ticket]').count())) { await rp.locator('[data-testid^=open-ticket], [data-testid=ticket-card]').first().click().catch(() => {}); await rp.waitForTimeout(800); }
  if (!(await rp.locator('[data-testid=rest-ticket]').count())) { await rp.click('[data-testid=new-takeaway]'); await rp.click('[data-testid=create-order]'); await rp.waitForSelector('[data-testid=rest-ticket]'); }
  await rp.fill('[data-testid=rp-scale-scan]', label(21001, 200)); await rp.press('[data-testid=rp-scale-scan]', 'Enter'); await rp.waitForTimeout(1500);
  const item = sql(`SELECT CONCAT(i.product_name,'|',i.qty,'|',i.price) FROM tbl_rest_ticket_item i JOIN tbl_rest_ticket t ON t.ticket_id=i.ticket_id WHERE t.shop_id=${r.shop} ORDER BY i.item_id DESC LIMIT 1`);
  ok('restaurant: scanning a label adds Gulab Jamun 0.25 kg at Rs 800/kg (Rs 200)', item === 'Gulab Jamun|0.250|800.00', item);
  ok('restaurant: a toast says what was added', /Gulab Jamun: 0\.25 kg · Rs 200/.test(await toasts(rp)), await toasts(rp));
  await rp.fill('[data-testid=rp-scale-scan]', '1234567890128'); await rp.press('[data-testid=rp-scale-scan]', 'Enter'); await rp.waitForTimeout(1000);
  ok('restaurant: a non-scale code is refused with a reason', /not a scale label/.test(await toasts(rp)));

  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
