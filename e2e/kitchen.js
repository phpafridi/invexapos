// Restaurant-only menu, Kitchen Display, Delivery dispatch, Rider App (duty, alert, change, returned), Home live strip.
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
const sendKot = async (p) => { const pop = p.waitForEvent('popup', { timeout: 6000 }).catch(() => null); await p.click('[data-testid=send-kot]'); const x = await pop; if (x) await x.close().catch(() => {}); await p.waitForTimeout(800) };
const card = (p, kot) => p.locator(`[data-testid=kds-card][data-kot="${kot}"]`).first();

(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const plat = await br.newContext(); const pp = await login(plat, 'platform', 'owner@platform.test');
  const NAME = `Kitchen Grill ${stamp}`, EM = `kg${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: NAME, owner_name: 'Kamran', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'restaurant' } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${NAME}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  const RID = `kr${stamp}@x.test`, COOK = `kc${stamp}@x.test`;
  const prod = (code, name, cat, price) => `INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('${code}','${name}','',(SELECT category_id FROM tbl_category WHERE tenant_id=${tid} AND category_name='${cat}'),'','${code}',0,'pcs',${tid},1); SET @x=LAST_INSERT_ID(); INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@x,${shop},0,${price}); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity) VALUES (@x,${shop},100);`
  sql(`SET FOREIGN_KEY_CHECKS=0; ${prod('KRH', 'Chicken Karahi', 'Main Course', 1000)} ${prod('NAN', 'Naan', 'BBQ', 50)} ${prod('CLA', 'Cola', 'Drinks', 150)} ${prod('CAN', 'Cola Can', 'Drinks', 0)} INSERT INTO tbl_recipe(dish_id,ingredient_id,qty,tenant_id) SELECT a.product_id,b.product_id,1,${tid} FROM tbl_product a, tbl_product b WHERE a.tenant_id=${tid} AND b.tenant_id=${tid} AND a.product_code='CLA' AND b.product_code='CAN';
    INSERT INTO tbl_rest_table(shop_id,name,seats) VALUES (${shop},'T1',4),(${shop},'T2',4);
    INSERT INTO User (id,name,email,password,flag,is_active,shop_id,tenant_id) SELECT 'kr${stamp}','Rider Waqas','${RID}',password,'0',1,shop_id,tenant_id FROM User WHERE email='${EM}';
    INSERT INTO User (id,name,email,password,flag,is_active,shop_id,tenant_id) SELECT 'kc${stamp}','Cook Imran','${COOK}',password,'0',1,shop_id,tenant_id FROM User WHERE email='${EM}';
    INSERT INTO user_role(email,menu_name) VALUES ('${RID}','/dashboard/restaurant/rider'),('${COOK}','/dashboard/restaurant/kitchen');`);
  const c = await br.newContext({ viewport: { width: 1440, height: 900 } }); await c.addInitScript(() => { try { localStorage.setItem('invexa:tour:off', '1') } catch {} });
  await c.route(/wa\.me|whatsapp\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html>whatsapp</html>' }));
  const p = await login(c, slug, EM);

  // ── restaurant-only menu ──
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await p.waitForSelector('ul.sidebar-menu', { state: 'attached' });
  const menu = await p.locator('ul.sidebar-menu').first().textContent();
  ok('restaurant-only menu (no shop “New Sale”, barcodes, warranty, instalments)', (await p.locator('ul.sidebar-menu[data-food="1"]').count()) === 1 && !/New Sale|Barcode|Warranty|Instalments/.test(menu), menu.replace(/\s+/g, ' ').slice(0, 200));
  ok('menu has Tables & Orders, Kitchen Screen, Delivery & Riders, Menu, Stock & Purchases, Money & Reports', ['Tables & Orders', 'Kitchen Screen', 'Delivery & Riders', 'Menu', 'Stock (ingredients & items)', 'Purchases & Suppliers', 'Money & Reports', 'Bills & Receipts'].every(x => menu.includes(x)));
  await p.waitForSelector('[data-testid=restaurant-live]', { timeout: 15000 }).catch(() => {});
  ok('Home shows “Restaurant right now” (tables, kitchen, delivery, riders)', (await p.locator('[data-testid=restaurant-live] a').count()) === 4);
  await p.screenshot({ path: 'kds_00_home.png' });
  await p.goto(`${B}/dashboard/order-process/new-order`); await p.waitForURL(/\/dashboard\/restaurant$/, { timeout: 15000 }).catch(() => {});
  ok('the shop “New Sale” screen sends a restaurant to Tables & Orders', new URL(p.url()).pathname === '/dashboard/restaurant');
  await p.goto(`${B}/dashboard/order-process/new-order?counter=1`, { waitUntil: 'networkidle' });
  ok('…but still opens with ?counter=1', new URL(p.url()).pathname.endsWith('/new-order') && (await p.locator('.pos-search-wrap').count()) === 1);

  // ── order at T1, then the cook ──
  await p.goto(`${B}/dashboard/restaurant`, { waitUntil: 'networkidle' });
  await p.locator('[data-testid=rest-table]', { hasText: 'T1' }).first().click(); await p.waitForSelector('[data-testid=rest-ticket]');
  await tile(p, 'Chicken Karahi').click(); await p.waitForTimeout(500); await tile(p, 'Chicken Karahi').click(); await p.waitForTimeout(500);
  for (let i = 0; i < 3; i++) { await tile(p, 'Naan').click(); await p.waitForTimeout(400) }
  await sendKot(p);
  const kot1 = sql(`SELECT k.kot_no FROM tbl_rest_kot k JOIN tbl_rest_ticket t USING(ticket_id) WHERE t.shop_id=${shop} ORDER BY k.kot_id LIMIT 1`);

  const cc = await br.newContext({ viewport: { width: 1600, height: 900 } }); await cc.addInitScript(() => { try { localStorage.setItem('invexa:tour:off', '1') } catch {} });
  const k = await login(cc, slug, COOK);
  await k.goto(`${B}/dashboard/restaurant/kitchen`, { waitUntil: 'networkidle' }); await k.waitForSelector('[data-testid=kds-card]', { timeout: 20000 });
  ok('cook lands on the kitchen screen and sees only it in the menu', /Kitchen Screen/.test(await k.locator('ul.sidebar-menu').first().textContent()) && !/Tables & Orders|Profit/.test(await k.locator('ul.sidebar-menu').first().textContent()));
  const c1 = await card(k, kot1).innerText();
  ok('ticket in “New”: Table T1, 2× Chicken Karahi, 3× Naan, timer', (await k.locator(`[data-testid=kds-col-new] [data-kot="${kot1}"]`).count()) === 1 && /Table T1/.test(c1) && /2×\s*Chicken Karahi/.test(c1) && /3×\s*Naan/.test(c1) && /\d+:\d\d/.test(c1), c1.replace(/\s+/g, ' ').slice(0, 140));
  ok('“All day” totals: Naan 3, Karahi 2', /3\s*Naan/.test(await k.locator('[data-testid=kds-allday]').innerText()) && /2\s*Chicken Karahi/.test(await k.locator('[data-testid=kds-allday]').innerText()));
  await k.locator('[data-testid=kds-station]', { hasText: 'Main Course' }).click(); await k.waitForTimeout(300);
  ok('station filter “Main Course” hides the naan (BBQ)', !/Naan/.test(await card(k, kot1).innerText()) && /Karahi/.test(await card(k, kot1).innerText()));
  await k.locator('[data-testid=kds-station]', { hasText: 'All' }).click();

  // add-on + void, seen by the kitchen
  const cans = () => Number(sql(`SELECT product_quantity FROM tbl_inventory i JOIN tbl_product p USING(product_id) WHERE p.tenant_id=${tid} AND p.product_code='CAN'`));
  await tile(p, 'Cola').click(); await p.waitForTimeout(500); await sendKot(p); await p.waitForTimeout(500);
  ok('sending to the kitchen does not take stock yet — only Ready does (cans stay 100)', cans() === 100, String(cans()));
  p.once('dialog', d => d.accept()); await p.locator('.rp-it', { hasText: 'Cola' }).locator('button:text-is("Void")').click(); await p.waitForTimeout(1000);
  ok('voiding it before it is cooked: stock unchanged (100)', cans() === 100, String(cans()));
  const kot2 = sql(`SELECT MAX(k.kot_no) FROM tbl_rest_kot k JOIN tbl_rest_ticket t USING(ticket_id) WHERE t.shop_id=${shop}`);
  await k.waitForSelector(`[data-testid=kds-card][data-kot="${kot2}"]`, { timeout: 12000 }).catch(() => {});
  const c2 = await card(k, kot2).innerText().catch(() => '');
  ok('second ticket for the same table is flagged ADD-ON', /ADD-ON/.test(c2));
  ok('voided dish shows “VOID — DON’T MAKE”', /VOID/.test(c2), c2.replace(/\s+/g, ' ').slice(0, 120));

  // start → tick dishes → auto Ready → recall → Ready
  await card(k, kot1).locator('[data-testid=kds-start]').click(); await k.waitForTimeout(1200);
  ok('Start moves it to “Cooking”', (await k.locator(`[data-testid=kds-col-cooking] [data-kot="${kot1}"]`).count()) === 1 && sql(`SELECT started_at IS NOT NULL FROM tbl_rest_kot k JOIN tbl_rest_ticket t USING(ticket_id) WHERE t.shop_id=${shop} AND k.kot_no=${kot1}`) === '1');
  await card(k, kot1).locator('[data-testid=kds-item]', { hasText: 'Naan' }).click(); await k.waitForTimeout(1000);
  ok('tapping a dish ticks it (still cooking)', sql(`SELECT COUNT(*) FROM tbl_rest_ticket_item i JOIN tbl_rest_kot k USING(kot_id) JOIN tbl_rest_ticket t ON t.ticket_id=k.ticket_id WHERE t.shop_id=${shop} AND k.kot_no=${kot1} AND i.done_at IS NOT NULL`) === '1' && sql(`SELECT ready_at IS NULL FROM tbl_rest_kot k JOIN tbl_rest_ticket t USING(ticket_id) WHERE t.shop_id=${shop} AND k.kot_no=${kot1}`) === '1');
  await card(k, kot1).locator('[data-testid=kds-item]', { hasText: 'Karahi' }).click(); await k.waitForTimeout(1500);
  ok('last dish ticked → ticket Ready by itself', (await k.locator(`[data-testid=kds-col-ready] [data-kot="${kot1}"]`).count()) === 1);
  ok('“All day” no longer counts the cooked naan', !/Naan/.test(await k.locator('[data-testid=kds-allday]').innerText()));
  await card(k, kot1).locator('[data-testid=kds-recall]').click(); await k.waitForTimeout(1200);
  ok('Recall brings it back to Cooking', (await k.locator(`[data-testid=kds-col-cooking] [data-kot="${kot1}"]`).count()) === 1);
  await card(k, kot1).locator('[data-testid=kot-ready]').click(); await k.waitForTimeout(1200);
  ok('Ready (bump)', (await k.locator(`[data-testid=kds-col-ready] [data-kot="${kot1}"]`).count()) === 1);
  // a late ticket turns red
  sql(`UPDATE tbl_rest_kot k JOIN tbl_rest_ticket t USING(ticket_id) SET k.created_at=UTC_TIMESTAMP() - INTERVAL 25 MINUTE WHERE t.shop_id=${shop} AND k.kot_no=${kot2}`);
  await k.reload({ waitUntil: 'networkidle' }); await k.waitForSelector('[data-testid=kds-card]');
  ok('ticket older than 20 min is marked late (red)', /lvl-late/.test(await card(k, kot2).getAttribute('class')));
  await k.screenshot({ path: 'kds_01_kitchen.png' });

  // waiter sees ready → Served
  await p.click('[data-testid=back-to-floor]'); await p.waitForSelector('[data-testid=rest-floor]'); await p.waitForSelector('[data-testid=table-ready]', { timeout: 10000 }).catch(() => {});
  ok('floor shows 🔔 food ready on T1', (await p.locator('[data-testid=table-ready]').count()) === 1);
  await p.locator('[data-testid=rest-table]', { hasText: 'T1' }).first().click(); await p.waitForSelector('[data-testid=food-ready-bar]', { timeout: 10000 }).catch(() => {});
  await p.click('[data-testid=mark-served]'); await p.waitForTimeout(1000);
  ok('Served clears it from the kitchen Ready column and the floor bell', sql(`SELECT served_at IS NOT NULL FROM tbl_rest_kot k JOIN tbl_rest_ticket t USING(ticket_id) WHERE t.shop_id=${shop} AND k.kot_no=${kot1}`) === '1');
  await k.reload({ waitUntil: 'networkidle' }); await k.waitForTimeout(800);
  ok('kitchen no longer shows the served ticket', (await card(k, kot1).count()) === 0);

  // cancelled order warns the kitchen
  await p.click('[data-testid=back-to-floor]'); await p.waitForSelector('[data-testid=rest-floor]');
  await p.click('[data-testid=new-takeaway]'); await p.click('[data-testid=create-order]'); await p.waitForSelector('[data-testid=rest-ticket]');
  await tile(p, 'Naan').click(); await p.waitForTimeout(500); await sendKot(p);
  const kot3 = sql(`SELECT MAX(k.kot_no) FROM tbl_rest_kot k JOIN tbl_rest_ticket t USING(ticket_id) WHERE t.shop_id=${shop}`);
  await p.click('button:has-text("Cancel")'); await p.fill('[data-testid=cancel-reason]', 'customer left').catch(() => {}); await p.click('[data-testid=confirm-cancel]'); await p.waitForSelector('[data-testid=rest-floor]');
  await k.reload({ waitUntil: 'networkidle' }); await k.waitForSelector(`[data-testid=kds-card][data-kot="${kot3}"]`, { timeout: 10000 }).catch(() => {});
  ok('cancelled order shows “ORDER CANCELLED — STOP” in the kitchen', /ORDER CANCELLED/.test(await card(k, kot3).innerText().catch(() => '')));
  await card(k, kot3).locator('[data-testid=kds-clear]').click(); await k.waitForTimeout(1000);
  ok('Clear removes it', (await card(k, kot3).count()) === 0);

  // ── delivery + rider ──
  const rc = await br.newContext({ ...devices['Pixel 7'], geolocation: { latitude: 31.5204, longitude: 74.3587 }, permissions: ['geolocation'] });
  await rc.addInitScript(() => { try { localStorage.setItem('invexa:tour:off', '1') } catch {} });
  await rc.route(/wa\.me|whatsapp\.com|google\.com\/maps/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html>ext</html>' }));
  const r = await login(rc, slug, RID);
  await r.goto(`${B}/dashboard/restaurant/rider`, { waitUntil: 'networkidle' }); await r.waitForSelector('[data-testid=rider-duty]');
  ok('rider starts off duty', (await r.locator('[data-testid=rider-duty]').getAttribute('aria-pressed')) === 'false');
  await r.click('[data-testid=rider-duty]'); await r.waitForTimeout(1500);
  ok('rider goes on duty', sql(`SELECT on_duty FROM tbl_rest_rider WHERE shop_id=${shop} AND user_id='kr${stamp}'`) === '1');
  let lat = ''; for (let i = 0; i < 10 && !lat; i++) { await r.waitForTimeout(700); lat = sql(`SELECT IFNULL(ROUND(lat,4),'') FROM tbl_rest_rider WHERE shop_id=${shop} AND user_id='kr${stamp}'`) }
  ok('rider’s phone location reaches the shop while on duty', lat === '31.5204', lat);

  await p.click('[data-testid=new-delivery]'); await p.fill('[data-testid=cust-name]', 'Sana'); await p.fill('[data-testid=cust-phone]', '03334445556'); await p.fill('[data-testid=cust-address]', '22-B Gulberg III');
  await p.click('[data-testid=create-order]'); await p.waitForSelector('[data-testid=rest-ticket]');
  await tile(p, 'Chicken Karahi').click(); await p.waitForTimeout(500); await tile(p, 'Naan').click(); await p.waitForTimeout(500); await sendKot(p);
  const tk = sql(`SELECT ticket_id FROM tbl_rest_ticket WHERE shop_id=${shop} AND order_type='delivery' ORDER BY ticket_id DESC LIMIT 1`);
  const dkot = sql(`SELECT kot_no FROM tbl_rest_kot WHERE ticket_id=${tk}`);

  await p.goto(`${B}/dashboard/restaurant/delivery`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=dispatch]');
  ok('dispatch: new delivery is “In the kitchen”', (await p.locator(`[data-testid=disp-col-kitchen] [data-ticket]`).count()) === 1);
  ok('riders panel: Rider Waqas on duty, free, last seen with a map pin', /Rider Waqas[\s\S]*Free/.test(await p.locator('[data-testid=rider-panel]').innerText()) && (await p.locator('[data-testid=rider-panel] a[href*="maps?q=31.5204"]').count()) === 1);
  await k.reload({ waitUntil: 'networkidle' }); await card(k, dkot).locator('[data-testid=kot-ready]').click(); await k.waitForTimeout(1000);
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=dispatch]');
  ok('kitchen Ready → order moves to “Ready — send out”', (await p.locator(`[data-testid=disp-col-ready] [data-testid=disp-card]`).count()) === 1);
  ok('“Send out” is disabled until a rider is chosen', await p.locator('[data-testid=disp-out]').isDisabled());
  await p.selectOption('[data-testid=disp-rider]', { label: 'Rider Waqas — free' }); await p.waitForTimeout(1200);
  ok('rider assigned from the board', sql(`SELECT rider_user_id FROM tbl_rest_ticket WHERE ticket_id=${tk}`) === `kr${stamp}`);

  // rider gets an alert, picks up, delivers with change
  await r.waitForSelector('[data-testid=rider-job]', { timeout: 20000 }).catch(async () => { await r.reload({ waitUntil: 'networkidle' }); await r.waitForSelector('[data-testid=rider-job]', { timeout: 10000 }) });
  const job = await r.locator('[data-testid=rider-job]').first().innerText();
  ok('rider sees the job: food ready, collect Rs 1,050, items', /Food is ready/.test(job) && /COLLECT\s*Rs 1,050/i.test(job) && /Sana/.test(job), job.replace(/\s+/g, ' ').slice(0, 200));
  await r.click('[data-testid=rider-picked]'); await r.waitForTimeout(1500);
  ok('rider picked up → On the road; kitchen ticket handed over', sql(`SELECT CONCAT(delivery_status,'|',(SELECT COUNT(*) FROM tbl_rest_kot WHERE ticket_id=${tk} AND served_at IS NULL)) FROM tbl_rest_ticket WHERE ticket_id=${tk}`) === 'out|0');
  await r.click('[data-testid=rider-duty]'); await r.waitForTimeout(1200);
  ok('rider cannot go off duty with a delivery on the road', sql(`SELECT on_duty FROM tbl_rest_rider WHERE shop_id=${shop} AND user_id='kr${stamp}'`) === '1');
  await r.locator('[data-testid=rider-note-btn]', { hasText: '2,000' }).click();
  ok('customer gave 2,000 → “Give back Rs 950”', /Give back\s*Rs 950/.test(await r.locator('[data-testid=rider-change]').innerText().catch(() => '')));
  await r.screenshot({ path: 'kds_03_rider.png', fullPage: true });
  await r.click('[data-testid=rider-delivered]'); await r.waitForTimeout(1500);
  ok('delivered; cash collected = the bill (1,050), not the note', sql(`SELECT CONCAT(delivery_status,'|',cash_collected) FROM tbl_rest_ticket WHERE ticket_id=${tk}`) === 'delivered|1050.00');
  ok('rider’s today: 1 delivered, Rs 1,050 to hand in', (await r.locator('[data-testid=rider-today]').innerText()) === '1' && /1,050/.test(await r.locator('[data-testid=rider-cash]').innerText()));

  // second delivery comes back
  await p.goto(`${B}/dashboard/restaurant`, { waitUntil: 'networkidle' });
  await p.click('[data-testid=new-delivery]'); await p.fill('[data-testid=cust-name]', 'Usman'); await p.fill('[data-testid=cust-phone]', '03001112223'); await p.fill('[data-testid=cust-address]', 'Street 9, Johar Town');
  await p.click('[data-testid=create-order]'); await p.waitForSelector('[data-testid=rest-ticket]');
  await tile(p, 'Cola').click(); await p.waitForTimeout(500); await sendKot(p);
  const tk2 = sql(`SELECT ticket_id FROM tbl_rest_ticket WHERE shop_id=${shop} AND order_type='delivery' ORDER BY ticket_id DESC LIMIT 1`);
  sql(`UPDATE tbl_rest_kot SET ready_at=UTC_TIMESTAMP() WHERE ticket_id=${tk2}`);
  await p.goto(`${B}/dashboard/restaurant/delivery`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=dispatch]');
  await p.locator(`[data-testid=disp-card][data-ticket]`, { hasText: 'Usman' }).locator('[data-testid=disp-rider]').selectOption({ label: 'Rider Waqas — free' }); await p.waitForTimeout(1200);
  await p.locator(`[data-testid=disp-card]`, { hasText: 'Usman' }).locator('[data-testid=disp-out]').click(); await p.waitForTimeout(1200);
  ok('dispatcher sends it out', sql(`SELECT delivery_status FROM tbl_rest_ticket WHERE ticket_id=${tk2}`) === 'out');
  await r.reload({ waitUntil: 'networkidle' }); await r.waitForSelector('[data-testid=rider-return]');
  await r.click('[data-testid=rider-return]'); await r.locator('[data-testid=rider-reason]', { hasText: 'not answering' }).click(); await r.waitForTimeout(1500);
  ok('rider: “Couldn’t deliver” with a reason → returned', sql(`SELECT CONCAT(delivery_status,'|',delivery_issue) FROM tbl_rest_ticket WHERE ticket_id=${tk2}`) === 'returned|Customer not answering the phone');
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=dispatch]');
  ok('board shows it in “Ready” with the reason', /not answering/.test(await p.locator('[data-testid=disp-col-ready]').innerText()));
  await p.click('[data-testid=disp-retry]'); await p.waitForTimeout(1200);
  ok('“Send again” puts it back to send out', sql(`SELECT delivery_status FROM tbl_rest_ticket WHERE ticket_id=${tk2}`) === 'preparing' && (await p.locator('[data-testid=disp-col-ready] [data-testid=disp-out]').count()) === 1);
  ok('delivered column and rider cash on the board', (await p.locator('[data-testid=disp-col-delivered] [data-testid=disp-card]').count()) === 1 && /1,050/.test(await p.locator('[data-testid=rider-panel]').innerText()));
  await p.screenshot({ path: 'kds_02_dispatch.png' });
  p.once('dialog', d => d.accept()); await p.click('[data-testid=settle-rider]'); await p.waitForTimeout(1200);
  ok('Cash received settles the rider', sql(`SELECT cash_settled FROM tbl_rest_ticket WHERE ticket_id=${tk}`) === '1');

  // Home strip + timing settings
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=live-delivery]', { timeout: 15000 });
  ok('Home: 1 delivery waiting for a rider, 1/1 riders on duty', /1 waiting for rider/.test(await p.locator('[data-testid=live-delivery]').innerText()) && /1\s*\/\s*1 on duty/.test(await p.locator('[data-testid=live-riders]').innerText()));
  await p.goto(`${B}/dashboard/restaurant/setup`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=kds-late]');
  await p.fill('[data-testid=kds-warn]', '8'); await p.fill('[data-testid=kds-late]', '15'); await p.click('[data-testid=save-times]'); await p.waitForTimeout(1000);
  ok('kitchen timing saved', sql(`SELECT CONCAT(kds_warn_min,'|',kds_late_min) FROM tbl_rest_setting WHERE shop_id=${shop}`) === '8|15');

  // a cook has only the kitchen: no dispatch link, and the dispatch data is refused
  ok('cook’s menu has no Delivery & Riders', !/Delivery & Riders/.test(await k.locator('ul.sidebar-menu').first().textContent()));
  await k.goto(`${B}/dashboard/restaurant/delivery`, { waitUntil: 'networkidle' }); await k.waitForTimeout(1500);
  ok('cook opening the dispatch page gets no data', (await k.locator('[data-testid=dispatch]').count()) === 0);

  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
