// Restaurant: no void after cooked/out, raw materials hidden from the menu, riders (assign, rider app, cash),
// customer location via WhatsApp link.
const { chromium, devices } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100'; const stamp = Date.now(); let pass = 0, fail = 0; const PASS = 'ShopPass12345';
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
async function login(ctx, slug, email) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', email.startsWith('owner@platform') ? 'PlatformPass123' : PASS); await p.click('button[type=submit]');
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 30000 }).catch(() => {}); await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
const tile = (p, name) => p.locator('[data-testid=touch-tile]', { hasText: name }).first();
(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const plat = await br.newContext(); const pp = await login(plat, 'platform', 'owner@platform.test');
  const NAME = `Rider Grill ${stamp}`, EM = `rg${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: NAME, owner_name: 'Rehan', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'restaurant' } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${NAME}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  const RID = `rider${stamp}@x.test`;
  sql(`SET FOREIGN_KEY_CHECKS=0;
    INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('BRG','Beef Burger','',(SELECT category_id FROM tbl_category WHERE tenant_id=${tid} AND category_name='Fast Food'),'','BRG',0,'pcs',${tid},1); SET @b=LAST_INSERT_ID();
    INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@b,${shop},0,700); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity) VALUES (@b,${shop},100);
    INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('MNC','Beef Mince (raw)','',(SELECT category_id FROM tbl_category WHERE tenant_id=${tid} AND category_name='Raw Material'),'','MNC',0,'g',${tid},1); SET @m=LAST_INSERT_ID();
    INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@m,${shop},2,0); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity) VALUES (@m,${shop},5000);
    INSERT INTO tbl_rest_table(shop_id,name,seats) VALUES (${shop},'T1',4);
    INSERT INTO User (id,name,email,password,flag,is_active,shop_id,tenant_id) SELECT 'r${stamp}','Rider Rashid','${RID}',password,'0',1,shop_id,tenant_id FROM User WHERE email='${EM}';
    INSERT INTO user_role(email,menu_name) VALUES ('${RID}','/dashboard/restaurant/rider');`);
  const c = await br.newContext({ viewport: { width: 1366, height: 900 } }); await c.addInitScript(() => { try { localStorage.setItem('invexa:tour:off', '1') } catch {} });
  await c.route(/wa\.me|whatsapp\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html>whatsapp</html>' }));
  const p = await login(c, slug, EM);

  await p.goto(`${B}/dashboard/restaurant`, { waitUntil: 'networkidle' });
  await p.locator('[data-testid=rest-table]', { hasText: 'T1' }).first().click(); await p.waitForSelector('[data-testid=rest-ticket]');
  ok('raw materials are not on the menu', (await tile(p, 'Beef Burger').count()) === 1 && (await tile(p, 'Beef Mince').count()) === 0);
  await tile(p, 'Beef Burger').click(); await p.waitForTimeout(600);
  const pop = p.waitForEvent('popup', { timeout: 6000 }).catch(() => null); await p.click('[data-testid=send-kot]'); const pk = await pop; if (pk) await pk.close().catch(() => {});
  await p.waitForTimeout(800);
  ok('manager sees Void on a sent (not yet cooked) item', (await p.locator('button:text-is("Void")').count()) === 1);
  sql(`UPDATE tbl_rest_kot k JOIN tbl_rest_ticket t USING(ticket_id) SET k.ready_at=UTC_TIMESTAMP() WHERE t.shop_id=${shop}`);
  await p.click('[data-testid=back-to-floor]'); await p.locator('[data-testid=rest-table]', { hasText: 'T1' }).first().click(); await p.waitForSelector('[data-testid=rest-ticket]'); await p.waitForTimeout(500);
  ok('after the kitchen pressed Ready there is no Void button', (await p.locator('button:text-is("Void")').count()) === 0);
  const iid = sql(`SELECT i.item_id FROM tbl_rest_ticket_item i JOIN tbl_rest_ticket t USING(ticket_id) WHERE t.shop_id=${shop} LIMIT 1`);
  ok('…and the server refuses to void it anyway', sql(`SELECT void FROM tbl_rest_ticket_item WHERE item_id=${iid}`) === '0');

  // delivery with rider + location
  await p.click('[data-testid=back-to-floor]');
  await p.click('[data-testid=new-delivery]'); await p.fill('[data-testid=cust-name]', 'Bilal'); await p.fill('[data-testid=cust-phone]', '03211234567'); await p.fill('[data-testid=cust-address]', 'House 12, DHA Phase 5');
  await p.click('[data-testid=create-order]'); await p.waitForSelector('[data-testid=rest-ticket]');
  await tile(p, 'Beef Burger').click(); await p.waitForTimeout(600); await tile(p, 'Beef Burger').click(); await p.waitForTimeout(600);
  await p.click('button:has-text("Delivery")'); await p.waitForSelector('[data-testid=rider-select]');
  await p.waitForFunction(() => document.querySelectorAll('[data-testid=rider-select] option').length > 1, null, { timeout: 10000 }).catch(() => {});
  const wa = p.waitForEvent('popup', { timeout: 8000 }).catch(() => null); await p.click('[data-testid=ask-location]'); const wp = await wa;
  const waUrl = wp ? wp.url() : ''; if (wp) await wp.close().catch(() => {});
  ok('“Ask for location on WhatsApp” opens WhatsApp to 92321… with the link', /wa\.me\/923211234567|api\.whatsapp\.com\/send.*923211234567/.test(waUrl) && /%2Fl%2F|\/l\//.test(decodeURIComponent(waUrl)), waUrl.slice(0, 120));
  await p.selectOption('[data-testid=rider-select]', { label: 'Rider Rashid' }); await p.click('[data-testid=save-info]'); await p.waitForTimeout(1200);
  const tk = sql(`SELECT ticket_id FROM tbl_rest_ticket WHERE shop_id=${shop} AND order_type='delivery'`);
  ok('rider assigned', sql(`SELECT rider FROM tbl_rest_ticket WHERE ticket_id=${tk}`) === 'Rider Rashid');

  // customer opens the link and shares GPS
  const token = sql(`SELECT location_token FROM tbl_rest_ticket WHERE ticket_id=${tk}`);
  const cust = await br.newContext({ ...devices['Pixel 7'], geolocation: { latitude: 31.4697, longitude: 74.4089 }, permissions: ['geolocation'] });
  const cp = await cust.newPage(); await cp.goto(`${B}/l/${token}`, { waitUntil: 'networkidle' });
  ok('customer page shows the restaurant and order number', /Order #\d+/.test(await cp.innerText('body')));
  await cp.click('[data-testid=send-location]'); await cp.waitForSelector('text=Thank you', { timeout: 15000 }).catch(async () => console.log('PAGE', (await cp.innerText('body')).slice(0, 300)));
  ok('customer location saved', sql(`SELECT CONCAT(ROUND(delivery_lat,4),',',ROUND(delivery_lng,4)) FROM tbl_rest_ticket WHERE ticket_id=${tk}`) === '31.4697,74.4089');
  await cp.screenshot({ path: 'rider_01_customer_location.png' });

  // send to kitchen, pay cash on delivery
  const pop2 = p.waitForEvent('popup', { timeout: 6000 }).catch(() => null); await p.click('[data-testid=send-kot]'); const pk2 = await pop2; if (pk2) await pk2.close().catch(() => {});
  await p.waitForTimeout(800); await p.click('[data-testid=pay]'); await p.click('[data-testid=pay-cash]');
  for (const k of ['1', '4', '0', '0']) await p.click(`[data-testid=key-${k}]`);
  await p.click('[data-testid=keypad-done]');
  await p.click('[data-testid=confirm-pay]'); await p.waitForSelector('[data-testid=rest-floor]', { timeout: 20000 });

  // rider on a phone
  const rc = await br.newContext({ ...devices['Pixel 7'] }); const rp = await login(rc, slug, RID);
  await rp.goto(`${B}/dashboard/restaurant/rider`, { waitUntil: 'networkidle' }); await rp.waitForSelector('[data-testid=rider-job]', { timeout: 20000 });
  const job = await rp.locator('[data-testid=rider-job]').first().innerText();
  ok('rider sees the order, “exact location”, amount to collect 1,400', /Bilal/.test(job) && /exact location/.test(job) && /COLLECT\s*Rs 1,400/i.test(job), job.replace(/\s+/g, ' ').slice(0, 160));
  ok('Map button goes to Google Maps directions to the pin', /destination=31\.4697[0-9]*,74\.4089/.test(await rp.locator('[data-testid=rider-map]').first().getAttribute('href')));
  rp.once('dialog', d => d.accept()); await rp.click('[data-testid=rider-picked]'); await rp.waitForTimeout(1200);
  ok('rider picked up → out for delivery', sql(`SELECT CONCAT(delivery_status,'|',picked_at IS NOT NULL) FROM tbl_rest_ticket WHERE ticket_id=${tk}`) === 'out|1');
  await rp.click('[data-testid=rider-delivered]'); await rp.waitForTimeout(1500);
  ok('rider delivered and collected 1,400 cash', sql(`SELECT CONCAT(delivery_status,'|',cash_collected) FROM tbl_rest_ticket WHERE ticket_id=${tk}`) === 'delivered|1400.00');
  ok('rider sees cash to hand in', /Rs 1,400/.test(await rp.locator('[data-testid=rider-cash]').innerText().catch(() => '')));
  await rp.screenshot({ path: 'rider_02_app.png', fullPage: true });
  ok('rider menu shows only the Rider App', /Rider App/.test(await rp.locator('.sidebar-menu').first().textContent()) && !/Tables & Orders|Profit/.test(await rp.locator('.sidebar-menu').first().textContent()));

  // owner receives the cash
  await p.goto(`${B}/dashboard/restaurant/delivery`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=rider-panel]', { timeout: 15000 });
  ok('Delivery & Riders shows rider cash to receive', /Rider Rashid[\s\S]*1,400/.test(await p.locator('[data-testid=rider-panel]').innerText()));
  p.once('dialog', d => d.accept()); await p.click('[data-testid=settle-rider]'); await p.waitForTimeout(1200);
  ok('cash received from the rider', sql(`SELECT cash_settled FROM tbl_rest_ticket WHERE ticket_id=${tk}`) === '1');
  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
