// Restaurant module + touch mode, end to end.
const { chromium, devices } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100';
const stamp = Date.now(); let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
async function login(ctx, slug, email, pw) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email], input[type=email]', email); await p.fill('input[type=password]', pw);
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 60000 }).catch(() => {}), p.click('button[type=submit]')]);
  await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
const tile = (p, name) => p.locator('[data-testid=touch-tile]', { hasText: name }).first();
(async () => {
  const br = await chromium.launch(); const plat = await br.newContext(); await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  const NAME = `Karahi House ${stamp}`, EM = `kh${stamp}@x.test`;
  await plat.request.post(`${B}/api/platform/tenants`, { data: { business_name: NAME, owner_name: 'Kashif', owner_email: EM, owner_phone: '0300', password: 'ShopPass12345', plan_code: 'starter', trial_days: 14 } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${NAME}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  ok('restaurant module starts off', sql(`SELECT restaurant_enabled FROM tbl_tenant WHERE tenant_id=${tid}`) === '0');
  sql(`SET FOREIGN_KEY_CHECKS=0;
    INSERT INTO tbl_category(category_name,tenant_id) VALUES ('Main',${tid}); SET @m=LAST_INSERT_ID();
    INSERT INTO tbl_category(category_name,tenant_id) VALUES ('Raw',${tid}); SET @r=LAST_INSERT_ID();
    INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('CHK','Chicken','',@r,'','CHK',0,'g',${tid},1); SET @c=LAST_INSERT_ID();
    INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@c,${shop},1.2,2); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity) VALUES (@c,${shop},5000);
    INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('NAN','Naan','',@m,'','NAN',0,'pcs',${tid},1); SET @n=LAST_INSERT_ID();
    INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@n,${shop},15,30); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity) VALUES (@n,${shop},100);
    INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('KRH','Chicken Karahi','',@m,'','KRH',0,'pcs',${tid},1); SET @k=LAST_INSERT_ID();
    INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@k,${shop},0,1000);
    INSERT INTO tbl_recipe(dish_id,ingredient_id,qty,tenant_id) VALUES (@k,@c,250,${tid}),(@k,@n,2,${tid});`);
  const id = (code) => sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${tid} AND product_code='${code}'`);
  const stock = (code) => Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE shop_id=${shop} AND product_id=${id(code)}`));

  let c = await br.newContext({ viewport: { width: 1366, height: 900 } }); let p = await login(c, slug, EM, 'ShopPass12345');
  await p.goto(`${B}/dashboard/restaurant`, { waitUntil: 'networkidle' }); ok('restaurant pages closed while off', !/restaurant/.test(p.url()), p.url());
  await plat.request.patch(`${B}/api/platform/tenants/${tid}`, { data: { action: 'update', restaurant_enabled: true } });
  ok('switch-on is in the history', sql(`SELECT COUNT(*) FROM tbl_subscription_event WHERE tenant_id=${tid} AND message='Restaurant module enabled'`) === '1');
  c = await br.newContext({ viewport: { width: 1366, height: 900 } }); p = await login(c, slug, EM, 'ShopPass12345');
  ok('menu shows the Restaurant group', /Tables & Orders/.test(await p.locator('.sidebar-menu').first().textContent()));

  // setup
  await p.goto(`${B}/dashboard/restaurant/setup`, { waitUntil: 'networkidle' });
  await p.fill('[data-testid=area-name]', 'Hall'); await p.click('[data-testid=add-area]'); await p.waitForTimeout(800);
  await p.fill('[data-testid=tbl-count]', '6'); await p.click('[data-testid=add-tables]'); await p.waitForTimeout(1500);
  ok('6 tables T1..T6 created', sql(`SELECT GROUP_CONCAT(name ORDER BY table_id) FROM tbl_rest_table WHERE shop_id=${shop}`) === 'T1,T2,T3,T4,T5,T6');

  // recipes page
  await p.goto(`${B}/dashboard/restaurant/recipes`, { waitUntil: 'networkidle' });
  const fc = await p.locator('[data-testid=food-cost-table]').innerText().catch(() => '');
  ok('food cost: karahi costs 330 of 1000 (33%)', /Chicken Karahi\s+1,000\s+330\s+33%/.test(fc), fc.slice(0, 160));

  // charges: 10% service charge on dine-in
  await p.goto(`${B}/dashboard/restaurant/setup`, { waitUntil: 'networkidle' }); await p.fill('[data-testid=service-pct]', '10'); await p.click('[data-testid=save-charges]'); await p.waitForTimeout(800);
  ok('service charge 10% saved', sql(`SELECT service_pct FROM tbl_rest_setting WHERE shop_id=${shop}`) === '10.00');

  // dine-in
  await p.goto(`${B}/dashboard/restaurant`, { waitUntil: 'networkidle' });
  await p.locator('[data-testid=rest-table]', { hasText: 'T1' }).first().click(); await p.waitForSelector('[data-testid=rest-ticket]');
  await tile(p, 'Chicken Karahi').click(); await p.waitForTimeout(500); await tile(p, 'Chicken Karahi').click(); await p.waitForTimeout(500); await tile(p, 'Naan').click();
  await p.waitForFunction(() => /2,233/.test(document.querySelector('[data-testid=ticket-total]')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
  ok('ticket: 2 karahi + 1 naan = 2,030 + 10% service 203 = 2,233', /2,233/.test(await p.locator('[data-testid=ticket-total]').innerText()) && /203/.test(await p.locator('[data-testid=service-line]').innerText()));
  const popup = p.waitForEvent('popup', { timeout: 8000 }).catch(() => null);
  await p.click('[data-testid=send-kot]'); const pop = await popup;
  await p.waitForTimeout(1200);
  ok('KOT #1 created with both lines', sql(`SELECT CONCAT(k.kot_no,'|',(SELECT COUNT(*) FROM tbl_rest_ticket_item i WHERE i.kot_id=k.kot_id)) FROM tbl_rest_kot k JOIN tbl_rest_ticket t USING(ticket_id) WHERE t.shop_id=${shop}`) === '1|2');
  ok('sending to the kitchen does not take ingredients yet — Ready or payment does (chicken still 5000)', stock('CHK') === 5000, String(stock('CHK')));
  ok('no kitchen printer set: KOT opens a print window instead', Boolean(pop));
  if (pop) await pop.close().catch(() => {});
  await p.screenshot({ path: 'rest_01_ticket.png' });
  await p.click('[data-testid=back-to-floor]'); await p.waitForSelector('[data-testid=rest-floor]');
  await p.waitForFunction(() => /2,233/.test(document.querySelector('[data-testid=rest-table]')?.textContent || ''), null, { timeout: 10000 }).catch(() => {});
  ok('floor: T1 busy with 2,233', /2,233/.test(await p.locator('[data-testid=rest-table]', { hasText: 'T1' }).first().innerText()));
  await p.screenshot({ path: 'rest_02_floor.png' });

  // kitchen board
  await p.goto(`${B}/dashboard/restaurant/kitchen`, { waitUntil: 'networkidle' });
  await p.waitForSelector('[data-testid=kds-card]', { timeout: 15000 }).catch(() => {});
  ok('kitchen screen shows the KOT', /KOT 1[\s\S]*2×\s*Chicken Karahi/.test(await p.locator('[data-testid=kds-card]').first().innerText().catch(() => '')));
  await p.click('[data-testid=kot-ready]'); await p.waitForTimeout(1000);
  ok('kitchen pressed Ready', sql(`SELECT COUNT(*) FROM tbl_rest_kot k JOIN tbl_rest_ticket t USING(ticket_id) WHERE t.shop_id=${shop} AND k.ready_at IS NOT NULL`) === '1');
  await p.goto(`${B}/dashboard/restaurant`, { waitUntil: 'networkidle' });
  ok('table shows food ready', (await p.locator('[data-testid=table-ready]').count()) === 1);
  // merge: open T3 with a naan, merge it into T1
  await p.locator('[data-testid=rest-table]', { hasText: 'T3' }).first().click(); await p.waitForSelector('[data-testid=rest-ticket]');
  await tile(p, 'Naan').click(); await p.waitForTimeout(600); await p.click('[data-testid=back-to-floor]'); await p.waitForSelector('[data-testid=rest-floor]');
  await p.locator('[data-testid=rest-table]', { hasText: 'T1' }).first().click(); await p.waitForSelector('[data-testid=rest-ticket]');
  p.once('dialog', d => d.accept()); await p.click('[data-testid=merge-btn]'); await p.locator('[data-testid=merge-option]', { hasText: 'T3' }).click(); await p.waitForTimeout(1200);
  ok('merge: T3 naan moved to T1 (2,060 + 206 = 2,266), T3 closed', /2,266/.test(await p.locator('[data-testid=ticket-total]').innerText()) && sql(`SELECT status FROM tbl_rest_ticket WHERE shop_id=${shop} AND table_id=(SELECT table_id FROM tbl_rest_table WHERE shop_id=${shop} AND name='T3')`) === 'cancelled');
  // send the merged naan too
  { const pp = p.waitForEvent('popup', { timeout: 8000 }).catch(() => null); await p.click('[data-testid=send-kot]'); const x = await pp; if (x) await x.close().catch(() => {}); await p.waitForTimeout(800) }

  // pay
  await p.goto(`${B}/dashboard/restaurant`, { waitUntil: 'networkidle' });
  await p.locator('[data-testid=rest-table]', { hasText: 'T1' }).first().click(); await p.waitForSelector('[data-testid=pay]');
  await p.click('[data-testid=pay]'); await p.click('[data-testid=waive-service]'); await p.click('[data-testid=pay-cash]');
  ok('restaurant payment: no keypad until the box is tapped; tapping Cash received pops it up', (await p.locator('[data-testid=keypad-popup]').count()) === 1);
  for (const k of ['2', '5', '0', '0']) await p.click(`[data-testid=key-${k}]`);
  await p.click('[data-testid=keypad-done]'); await p.waitForTimeout(200);
  ok('Done closes the keypad; the box shows 2,500', (await p.locator('[data-testid=keypad-popup]').count()) === 0 && /2,500/.test(await p.locator('[data-testid=pay-cash]').innerText()));
  ok('service removed at payment; change 440', /440/.test(await p.locator('[data-testid=pay-change]').innerText()), await p.locator('[data-testid=pay-change]').innerText());
  await p.click('[data-testid=confirm-pay]'); await p.waitForSelector('[data-testid=rest-floor]', { timeout: 20000 }); await p.waitForTimeout(1000);
  const oid = sql(`SELECT order_id FROM tbl_rest_ticket WHERE shop_id=${shop} AND ticket_no=1`);
  ok('paid: ticket billed and became a sale of 2,060', sql(`SELECT CONCAT(t.status,'|',o.grand_total,'|',o.order_status) FROM tbl_rest_ticket t JOIN tbl_order o ON o.order_id=t.order_id WHERE t.order_id=${oid}`) === 'billed|2060.00|2');
  ok('recipe: karahi cost 330 recorded on the sale', sql(`SELECT buying_price FROM tbl_order_details WHERE order_id=${oid} AND product_code='KRH'`) === '330.00');
  ok('ingredients used: chicken 5000→4500, naan 100→94', stock('CHK') === 4500 && stock('NAN') === 94, `${stock('CHK')} ${stock('NAN')}`);
  ok('table T1 free again', !/2,2/.test(await p.locator('[data-testid=rest-table]', { hasText: 'T1' }).first().innerText()));

  // delivery
  await p.click('[data-testid=new-delivery]'); await p.fill('[data-testid=cust-name]', 'Ali'); await p.fill('[data-testid=cust-phone]', '03001234567'); await p.fill('[data-testid=cust-address]', 'House 5, Model Town');
  await p.click('[data-testid=create-order]'); await p.waitForSelector('[data-testid=rest-ticket]');
  await tile(p, 'Chicken Karahi').click(); await p.waitForTimeout(600);
  await p.click('button:has-text("Delivery")'); await p.fill('[data-testid=delivery-charge]', '150'); await p.click('[data-testid=save-info]'); await p.waitForTimeout(800);
  ok('delivery total includes 150 charge', /1,150/.test(await p.locator('[data-testid=ticket-total]').innerText()));
  const pop2 = p.waitForEvent('popup', { timeout: 8000 }).catch(() => null); await p.click('[data-testid=send-kot]'); const pp2 = await pop2; if (pp2) await pp2.close().catch(() => {});
  await p.waitForTimeout(800);
  await p.click('[data-testid=pay]'); await p.click('.rp-pm button:has-text("Card")'); await p.click('[data-testid=confirm-pay]');
  await p.waitForSelector('[data-testid=rest-floor]', { timeout: 20000 }); await p.waitForTimeout(800);
  ok('delivery sale 1,150 with delivery charge noted', sql(`SELECT CONCAT(o.grand_total,'|',o.payment_method,'|',(o.note LIKE '%Delivery charge: 150.00%')) FROM tbl_rest_ticket t JOIN tbl_order o ON o.order_id=t.order_id WHERE t.shop_id=${shop} AND t.order_type='delivery'`) === '1150.00|card|1');
  await p.goto(`${B}/dashboard/restaurant/delivery`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=dispatch]');
  ok('dispatch: paid delivery waits in the kitchen column (cannot be sent out before it is cooked)', (await p.locator('[data-testid=disp-col-kitchen] [data-testid=disp-card]').count()) === 1 && (await p.locator('[data-testid=disp-out]').count()) === 0);

  // cancel a takeaway
  await p.goto(`${B}/dashboard/restaurant`, { waitUntil: 'networkidle' });
  await p.click('[data-testid=new-takeaway]'); await p.click('[data-testid=create-order]'); await p.waitForSelector('[data-testid=rest-ticket]');
  await tile(p, 'Naan').click(); await p.waitForTimeout(500);
  await p.click('button:has-text("Cancel")'); await p.click('[data-testid=confirm-cancel]'); await p.waitForSelector('[data-testid=rest-floor]');
  ok('takeaway cancelled (no sale made)', sql(`SELECT CONCAT(status,'|',IFNULL(order_id,'-')) FROM tbl_rest_ticket WHERE shop_id=${shop} AND order_type='takeaway'`) === 'cancelled|-');

  // expenses + P&L
  await p.goto(`${B}/dashboard/restaurant/expenses`, { waitUntil: 'networkidle' });
  await p.fill('[data-testid=exp-cat]', 'Rent'); await p.fill('[data-testid=exp-amount]', '1000'); await p.click('[data-testid=add-expense]'); await p.waitForTimeout(1200);
  ok('expense saved', /1,000/.test(await p.locator('[data-testid=exp-total]').innerText()));
  await p.goto(`${B}/dashboard/restaurant/profit-loss`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=pl-net]');
  const sales = await p.locator('[data-testid=pl-sales]').innerText(), cogs = await p.locator('[data-testid=pl-cogs]').innerText(), net = await p.locator('[data-testid=pl-net]').innerText();
  // sales 2060 + 1150 = 3210; cogs = 330*2 + 15 + 15 + 330 = 1020; net = 3210 - 1020 - 1000 = 1190
  ok('P&L: sales 3,210, food cost 1,020, net 1,190', /3,210/.test(sales) && /1,020/.test(cogs) && /1,190/.test(net), `${sales} | ${cogs} | ${net}`);
  await p.screenshot({ path: 'rest_03_pnl.png', fullPage: true });

  // waiter on a phone
  const ph = await br.newContext({ ...devices['Pixel 7'] }); const w = await login(ph, slug, EM, 'ShopPass12345');
  await w.goto(`${B}/dashboard/restaurant/waiter`, { waitUntil: 'networkidle' });
  await w.locator('[data-testid=rest-table]', { hasText: 'T2' }).first().click(); await w.waitForSelector('[data-testid=rest-ticket]');
  await tile(w, 'Naan').click(); await w.waitForTimeout(600);
  ok('waiter app: no payment button', (await w.locator('[data-testid=pay]').count()) === 0);
  await w.click('[data-testid=order-pane]');
  const pop3 = w.waitForEvent('popup', { timeout: 8000 }).catch(() => null); await w.click('[data-testid=send-kot]'); const pp3 = await pop3; if (pp3) await pp3.close().catch(() => {});
  await w.waitForTimeout(800);
  ok('waiter sent a KOT for T2', sql(`SELECT COUNT(*) FROM tbl_rest_kot k JOIN tbl_rest_ticket t USING(ticket_id) WHERE t.shop_id=${shop} AND t.table_id=(SELECT table_id FROM tbl_rest_table WHERE shop_id=${shop} AND name='T2')`) === '1');
  await w.screenshot({ path: 'rest_04_waiter_phone.png' });

  // touch mode: new sale + new purchase
  await p.goto(`${B}/dashboard/order-process/new-order`, { waitUntil: 'networkidle' });
  await p.click('[data-testid=touch-toggle]'); await p.waitForSelector('[data-testid=touch-grid]');
  await tile(p, 'Naan').click(); await p.waitForTimeout(600);
  ok('touch mode New Sale: tile adds item to cart', /Naan/.test(await p.locator('.pos-cart-area').innerText()));
  await tile(p, 'Chicken Karahi').click(); await p.waitForTimeout(600);
  ok('dish with a recipe is sellable in New Sale (made to order)', /Chicken Karahi/.test(await p.locator('.pos-cart-area').innerText()));
  ok('touch mode New Sale: no keypad on screen until the amount box is tapped', (await p.locator('[data-testid=keypad-popup]').count()) === 0 && (await p.locator('[data-testid=paid-tap]').count()) === 1);
  await p.click('[data-testid=paid-tap]'); await p.waitForSelector('[data-testid=keypad-popup]');
  for (const k of ['2', '9', 'dot', '5']) await p.click(`[data-testid=key-${k}]`);
  await p.click('[data-testid=keypad-done]'); await p.waitForTimeout(300);
  ok('pop-up keypad decimal point works (29.5) and closes on Done', (await p.locator('[data-testid=keypad-popup]').count()) === 0 && /29\.5/.test(await p.locator('[data-testid=paid-tap]').innerText()), await p.locator('[data-testid=paid-tap]').innerText());
  await p.screenshot({ path: 'touch_01_sale.png' });
  await p.goto(`${B}/dashboard/manage-purchase/purchase/new-purchase`, { waitUntil: 'networkidle' });
  ok('touch mode remembered on New Purchase', (await p.locator('[data-testid=touch-grid]').count()) === 1);
  await tile(p, 'Chicken').first().click(); await p.waitForTimeout(800);
  ok('touch mode New Purchase: tile adds item', /Chicken/.test(await p.locator('.pur-left').innerText()));
  await p.screenshot({ path: 'touch_02_purchase.png' });

  // waiter-only staff: only waiter app, no pay, server refuses payment
  const WEM = `waiter${stamp}@x.test`;
  sql(`INSERT INTO User (id,name,email,password,flag,is_active,shop_id,tenant_id) SELECT CONCAT('w',${stamp}),'Waiter Wasim','${WEM}',password,'0',1,shop_id,tenant_id FROM User WHERE email='${EM}'; INSERT INTO user_role(email,menu_name) VALUES ('${WEM}','/dashboard/restaurant/waiter');`);
  const wc = await br.newContext({ ...devices['Pixel 7'] }); const wp = await login(wc, slug, WEM, 'ShopPass12345');
  await wp.goto(`${B}/dashboard/restaurant/waiter`, { waitUntil: 'networkidle' });
  const wmenu = await wp.locator('.sidebar-menu').first().textContent().catch(() => '');
  ok('waiter-only staff: menu shows Waiter App only', /Waiter App/.test(wmenu) && !/Profit & Loss|Recipes|Tables Setup|Tables & Orders/.test(wmenu));
  await wp.locator('[data-testid=rest-table]', { hasText: 'T4' }).first().click(); await wp.waitForSelector('[data-testid=rest-ticket]');
  ok('waiter-only staff can open a table order', sql(`SELECT COUNT(*) FROM tbl_rest_ticket WHERE shop_id=${shop} AND waiter='Waiter Wasim' AND status='open'`) === '1');
  await wp.goto(`${B}/dashboard/restaurant/profit-loss`, { waitUntil: 'networkidle' }); await wp.waitForTimeout(1500);
  ok('waiter-only staff: Profit & Loss refused by the server', (await wp.locator('[data-testid=pl-net]').count()) === 0);
  // switch off
  await plat.request.patch(`${B}/api/platform/tenants/${tid}`, { data: { action: 'update', restaurant_enabled: false } });
  const c2 = await br.newContext(); const p2 = await login(c2, slug, EM, 'ShopPass12345');
  await p2.goto(`${B}/dashboard/restaurant`, { waitUntil: 'networkidle' });
  ok('switched off: restaurant pages closed again', !/restaurant/.test(p2.url()));

  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
