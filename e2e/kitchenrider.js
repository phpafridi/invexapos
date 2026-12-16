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
const tile = (p, name) => p.locator('[data-testid=touch-tile]', { hasText: name }).first();
(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const plat = await br.newContext(); const pp = await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  const EM = `kr${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: 'Burger Hub', owner_name: 'Hamza', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'restaurant' } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='${EM}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  const RID = `rd${stamp}@x.test`;
  sql(`SET FOREIGN_KEY_CHECKS=0;
    INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('FRY','Fries','',(SELECT category_id FROM tbl_category WHERE tenant_id=${tid} AND category_name<>'Raw Material' LIMIT 1),'','FRY',(SELECT tax_id FROM tbl_tax WHERE tenant_id=${tid} LIMIT 1),'pcs',${tid},1); SET @f=LAST_INSERT_ID();
    INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@f,${shop},0,300);
    INSERT INTO tbl_rest_table(shop_id,name,seats) VALUES (${shop},'T1',4);
    INSERT INTO User (id,name,email,password,flag,is_active,shop_id,tenant_id) SELECT 'k${stamp}','Rider Rashid','${RID}',password,'0',1,shop_id,tenant_id FROM User WHERE email='${EM}';
    INSERT INTO user_role(email,menu_name) VALUES ('${RID}','/dashboard/restaurant/rider');
    UPDATE tbl_tax SET tax_rate=0 WHERE tenant_id=${tid};`);
  const fries = sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${tid} AND product_code='FRY'`);
  const c = await br.newContext({ viewport: { width: 1366, height: 900 } }); await c.addInitScript(init);
  await c.route(/wa\.me|whatsapp\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html>whatsapp</html>' }));
  const p = await login(c, slug, EM);
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await p.waitForSelector('ul.sidebar-menu', { state: 'attached' });
  const m = (await p.locator('ul.sidebar-menu').first().textContent()) || '';
  ok('restaurant menu has Kitchen Stock and Menu', /Stock \(ingredients & items\)/.test(m) && /Purchases & Suppliers/.test(m) && /Menu \(dishes & ingredients\)/.test(m));

  // ── Kitchen Stock
  await p.goto(`${B}/dashboard/restaurant/ingredients`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=kitchen-stock]');
  ok('how it works is explained in one line (add → recipes → bought → taken out by itself)', /Add each ingredient once[\s\S]*Menu[\s\S]*Bought[\s\S]*takes its ingredients out by itself/.test(await p.innerText('[data-testid=ks-how]')));
  await p.click('[data-testid=ks-add]'); await p.fill('[data-testid=ks-name]', 'Potato'); await p.click('[data-testid=ks-base-g]');
  await p.fill('[data-testid=ks-cost]', '100'); await p.fill('[data-testid=ks-opening]', '0'); await p.click('[data-testid=ks-add-save]');
  await p.waitForSelector('[data-testid=ks-add-form]', { state: 'detached', timeout: 15000 }).catch(() => {}); await p.waitForTimeout(800);
  const potato = sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${tid} AND product_name='Potato'`);
  ok('ingredient added in one form (kept in grams)', Boolean(potato) && sql(`SELECT measurement_units FROM tbl_product WHERE product_id=${potato}`) === 'g');
  // Bought → a purchase invoice for potato (market, cash): 10 kg at 120 = 1,200
  await p.click(`[data-testid=ks-buy-${potato}]`); await p.waitForSelector('[data-testid=pc-form]', { timeout: 15000 });
  await p.selectOption('[data-testid=pc-supplier]', 'new'); await p.fill('[data-testid=pc-newsup]', 'Market (cash purchase)');
  await p.fill('[data-testid=pc-qty-0]', '10'); await p.fill('[data-testid=pc-rate-0]', '120'); await p.click('[data-testid=pc-save]');
  await p.waitForSelector('[data-testid=pc-invoice]', { timeout: 15000 });
  await p.goto(`${B}/dashboard/restaurant/ingredients`, { waitUntil: 'networkidle' }); await p.waitForSelector(`[data-testid=ks-stock-${potato}]`);
  ok('“Bought 10 kg for 1,200” → 10 kg in stock', (await p.innerText(`[data-testid=ks-stock-${potato}]`)).trim() === '10 kg');
  ok('cost per kg becomes 120', Number(sql(`SELECT buying_price FROM tbl_product_price WHERE product_id=${potato} AND shop_id=${shop}`)) === 0.12);
  ok('the money is saved as a purchase from “Market (cash purchase)”, not an expense', sql(`SELECT CONCAT(p.supplier_name,'|',p.grand_total,'|',d.qty) FROM tbl_purchase p JOIN tbl_purchase_product d USING(purchase_id) WHERE p.shop_id=${shop}`) === 'Market (cash purchase)|1200.00|10000.0' && sql(`SELECT COUNT(*) FROM tbl_expense WHERE shop_id=${shop}`) === '0');
  sql(`INSERT INTO tbl_recipe(dish_id,ingredient_id,qty,tenant_id) VALUES (${fries},${potato},200,${tid})`);

  // cook: dine-in Fries sent to the kitchen → 200 g potato out
  await p.goto(`${B}/dashboard/restaurant`, { waitUntil: 'networkidle' });
  await p.locator('[data-testid=rest-table]', { hasText: 'T1' }).first().click(); await p.waitForSelector('[data-testid=rest-ticket]');
  await tile(p, 'Fries').click(); await p.waitForTimeout(500);
  const pop = p.waitForEvent('popup', { timeout: 6000 }).catch(() => null); await p.click('[data-testid=send-kot]'); const pk = await pop; if (pk) await pk.close().catch(() => {});
  await p.waitForTimeout(1200);
  await p.goto(`${B}/dashboard/restaurant/ingredients`, { waitUntil: 'networkidle' }); await p.waitForSelector(`[data-testid=ks-stock-${potato}]`);
  ok('each ingredient says which dishes use it (Fries)', /Used in: .*Fries/.test(await p.innerText(`[data-testid=ks-row-${potato}]`)));
  ok('sent to the kitchen: nothing taken yet (10 kg)', (await p.innerText(`[data-testid=ks-stock-${potato}]`)).trim() === '10 kg');
  // the kitchen presses Ready → the dish is made → its recipe comes out of stock
  await p.goto(`${B}/dashboard/restaurant/kitchen`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=kds-card]');
  await p.locator('[data-testid=kds-card]').first().locator('[data-testid=kot-ready]').click();
  await p.waitForTimeout(1200);
  await p.goto(`${B}/dashboard/restaurant/ingredients`, { waitUntil: 'networkidle' }); await p.waitForSelector(`[data-testid=ks-stock-${potato}]`);
  ok('kitchen Ready on Fries takes 200 g potato out (9.8 kg left)', (await p.innerText(`[data-testid=ks-stock-${potato}]`)).trim() === '9.8 kg');
  ok('“Used today” shows 200 g', (await p.innerText(`[data-testid=ks-used-${potato}]`)).trim() === '200 g');
  await p.click(`[data-testid=ks-count-${potato}]`); await p.fill('[data-testid=ks-count-qty]', '9.5'); await p.click('[data-testid=ks-count-save]');
  await p.waitForSelector('[data-testid=ks-count-form]', { state: 'detached', timeout: 15000 }).catch(() => {}); await p.waitForTimeout(800);
  ok('counting corrects the stock (9.5 kg)', (await p.innerText(`[data-testid=ks-stock-${potato}]`)).trim() === '9.5 kg');

  // ── shop payment accounts
  await p.goto(`${B}/dashboard/settings/business-profile?tab=payment`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=pay-accounts]');
  await p.click('[data-testid=pay-add-jazzcash]'); await p.fill('[data-testid=pay-f-number]', '03211234567'); await p.fill('[data-testid=pay-f-title]', 'Burger Hub');
  await p.click('[data-testid=pay-f-save]'); await p.waitForTimeout(1200);
  ok('shop saves where customers can send money', /jazzcash.*03211234567/.test(sql(`SELECT pay_accounts FROM tbl_business_profile WHERE shop_id=${shop}`)));

  // ── deliveries (not billed at the shop: cash on delivery)
  const mk = (no) => { sql(`SET FOREIGN_KEY_CHECKS=0; INSERT INTO tbl_rest_ticket(shop_id,ticket_no,order_type,customer_name,customer_phone,delivery_address,rider,rider_user_id,delivery_charge,status,delivery_status,picked_at,created_at,updated_at) VALUES (${shop},${no},'delivery','Ayesha','03001112233','House 5','Rider Rashid','k${stamp}',100,'open','out',UTC_TIMESTAMP(),UTC_TIMESTAMP(),UTC_TIMESTAMP()); SET @t=LAST_INSERT_ID(); INSERT INTO tbl_rest_ticket_item(ticket_id,product_id,product_name,qty,price,stock_used) VALUES (@t,${fries},'Fries',2,300,1);`); return sql(`SELECT ticket_id FROM tbl_rest_ticket WHERE shop_id=${shop} AND ticket_no=${no}`) };
  const t1 = mk(901), t2 = mk(902), t3 = mk(903), t4 = mk(904);
  const rc = await br.newContext({ ...devices['Pixel 7'] }); await rc.addInitScript(init);
  await rc.route(/wa\.me|whatsapp\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html>whatsapp</html>' }));
  const rp = await login(rc, slug, RID);
  await rp.goto(`${B}/dashboard/restaurant/rider`, { waitUntil: 'networkidle' }); await rp.waitForSelector('[data-testid=rider-job]', { timeout: 20000 });
  const job = (no) => rp.locator('[data-testid=rider-job]', { hasText: `#${no}` }).first();
  ok('rider can open the shop’s accounts on a cash-on-delivery job', /03211234567/.test(await job(901).locator('[data-testid=rider-accounts]').innerText().catch(() => '')) || (await job(901).locator('[data-testid=rider-accounts]').count()) === 1);
  await job(901).locator('[data-testid=rider-accounts] summary').click();
  ok('…with the JazzCash number and a WhatsApp button to send it', /03211234567/.test(await job(901).locator('[data-testid=rider-accounts]').innerText()) && (await job(901).locator('[data-testid=rider-send-accounts]').count()) === 1);
  const href = await job(901).locator('[data-testid=rider-send-accounts]').getAttribute('href');
  ok('WhatsApp message carries the amount and account', /wa\.me\/923001112233/.test(href) && /700/.test(decodeURIComponent(href)) && /03211234567/.test(decodeURIComponent(href)));
  // #901 paid online
  await job(901).locator('[data-testid=rider-paid-easypaisa]').click();
  ok('“Sent online” says nothing to hand in', /Nothing to hand in/.test(await job(901).locator('[data-testid=rider-online-note]').innerText()));
  ok('online payment asks for the transaction ID and the amount', (await job(901).locator('[data-testid=rider-tid]').count()) === 1 && (await job(901).locator('[data-testid=rider-online-amount]').count()) === 1);
  await job(901).locator('[data-testid=rider-delivered]').click(); await rp.waitForTimeout(1500);
  ok('without a transaction ID it is NOT marked delivered', sql(`SELECT delivery_status FROM tbl_rest_ticket WHERE ticket_id=${t1}`) === 'out');
  await job(901).locator('[data-testid=rider-tid]').fill('41850032761'); await job(901).locator('[data-testid=rider-online-amount]').fill('700');
  await job(901).locator('[data-testid=rider-delivered]').click(); await rp.waitForTimeout(2500);
  const o1 = sql(`SELECT CONCAT(o.payment_method,'|',o.grand_total,'|',o.order_status,'|',t.status,'|',t.cash_collected) FROM tbl_rest_ticket t JOIN tbl_order o ON o.order_id=t.order_id WHERE t.ticket_id=${t1}`);
  ok('paid online → a sale of 700 (Fries 600 + delivery 100), no cash with the rider', o1 === 'easypaisa|700.00|2|billed|0.00', o1);
  const d1 = sql(`SELECT CONCAT(t.door_method,'|',t.door_ref,'|',t.door_amount,'|',o.payment_ref) FROM tbl_rest_ticket t JOIN tbl_order o ON o.order_id=t.order_id WHERE t.ticket_id=${t1}`);
  ok('provider, TID and amount are saved on the order (Easypaisa TID 41850032761, Rs 700)', /^easypaisa\|41850032761\|700\.00\|.*41850032761/i.test(d1), d1);
  // #904: the same TID again is refused (a screenshot can't be reused)
  await rp.goto(`${B}/dashboard/restaurant/rider`, { waitUntil: 'networkidle' }); await rp.waitForSelector('[data-testid=rider-job]');
  await job(904).locator('[data-testid=rider-paid-jazzcash]').click();
  await job(904).locator('[data-testid=rider-tid]').fill('41850032761'); await job(904).locator('[data-testid=rider-online-amount]').fill('700');
  await job(904).locator('[data-testid=rider-delivered]').click(); await rp.waitForTimeout(2000);
  ok('a transaction ID already used is refused', sql(`SELECT delivery_status FROM tbl_rest_ticket WHERE ticket_id=${t4}`) === 'out' && /already|used/i.test(await rp.locator('[data-sonner-toast]').allInnerTexts().then(a => a.join(' ')).catch(() => '')));
  // #902 cash
  await job(902).locator('[data-testid=rider-delivered]').click(); await rp.waitForTimeout(2500);
  const o2 = sql(`SELECT CONCAT(o.payment_method,'|',o.grand_total,'|',o.order_status,'|',t.cash_collected) FROM tbl_rest_ticket t JOIN tbl_order o ON o.order_id=t.order_id WHERE t.ticket_id=${t2}`);
  ok('cash on delivery → a cash sale of 700 and Rs 700 with the rider', o2 === 'cash|700.00|2|700.00', o2);
  // #903: an older delivery marked delivered before this fix (never billed) → billed when the cash is handed in
  sql(`UPDATE tbl_rest_ticket SET delivery_status='delivered', delivered_at=UTC_TIMESTAMP(), cash_collected=700 WHERE ticket_id=${t3}`);
  await p.goto(`${B}/dashboard/restaurant/delivery`, { waitUntil: 'networkidle' }); p.on('dialog', (d) => d.accept());
  await p.waitForSelector('[data-testid=settle-rider]', { timeout: 20000 }); await p.click('[data-testid=settle-rider]'); await p.waitForTimeout(2500);
  ok('handing in the cash turns an old unbilled delivery into a sale', sql(`SELECT CONCAT(t.status,'|',o.grand_total) FROM tbl_rest_ticket t JOIN tbl_order o ON o.order_id=t.order_id WHERE t.ticket_id=${t3}`) === 'billed|700.00');
  await p.goto(`${B}/dashboard/restaurant/delivery`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  ok('dispatch board shows how #901 was paid (Easypaisa, amount, TID)', /easypaisa[\s\S]*700[\s\S]*41850032761/i.test(await p.locator('[data-testid=disp-door]').allInnerTexts().then(a => a.join(' '))));
  // income
  await p.goto(`${B}/dashboard/money/profit-loss`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=pl-sales]');
  ok('all three deliveries are in Profit & Loss sales (2,100)', num(await p.locator('[data-testid=pl-sales]').innerText()) === 2100, await p.locator('[data-testid=pl-sales]').innerText());
  ok('the 1,200 potato purchase shows under “Purchases in this period” and is not counted twice', num(await p.locator('[data-testid=pl-exp]').innerText()) === 0 && num(await p.locator('[data-testid=pl-pur-ing]').innerText()) === 1200 && num(await p.locator('[data-testid=pl-pur-total]').innerText()) === 1200);
  ok('cost of goods = potato used by the 6 fries sold (6 × 200 g × 0.12 = 144)', num(await p.locator('[data-testid=pl-cogs]').innerText()) === 144, await p.locator('[data-testid=pl-cogs]').innerText());
  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
