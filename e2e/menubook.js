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
  const pp = await login(await br.newContext(), 'platform', 'owner@platform.test', 'PlatformPass123');
  // ───────── restaurant: Pizza = 250 g beef + 100 g tomato + 50 g cheese; Ready takes them out
  const EM = `mbr${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: 'Pizza Point', owner_name: 'Bilal', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'restaurant' } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='${EM}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  sql(`INSERT INTO tbl_rest_table(shop_id,name,seats) VALUES (${shop},'T1',4); UPDATE tbl_tax SET tax_rate=0 WHERE tenant_id=${tid};`);
  const c = await br.newContext({ viewport: { width: 1366, height: 900 } }); await c.addInitScript(init);
  const p = await login(c, slug, EM);
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await p.waitForSelector('ul.sidebar-menu', { state: 'attached' });
  const nav = (await p.locator('ul.sidebar-menu').first().textContent()) || '';
  ok('menu is short: one Menu entry, no Recipes / Add Item / Categories / Suppliers', /Menu \(dishes & ingredients\)/.test(nav) && /Stock \(ingredients & items\)/.test(nav) && /Purchases & Suppliers/.test(nav) && !/Recipes & Food Cost|Add Menu Item|Menu Categories|Purchase History|Buy Drinks/.test(nav));

  // ingredients in Kitchen Stock: beef and tomato bought
  await p.goto(`${B}/dashboard/restaurant/ingredients`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=kitchen-stock]');
  for (const [n, cost, have] of [['Beef', '2000', '20'], ['Tomato', '200', '10']]) {
    await p.click('[data-testid=ks-add]'); await p.fill('[data-testid=ks-name]', n); await p.click('[data-testid=ks-base-g]');
    await p.fill('[data-testid=ks-cost]', cost); await p.fill('[data-testid=ks-opening]', have); await p.click('[data-testid=ks-add-save]');
    await p.waitForSelector('[data-testid=ks-add-form]', { state: 'detached', timeout: 15000 }); await p.waitForTimeout(500);
  }
  const beef = sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${tid} AND product_name='Beef'`), tom = sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${tid} AND product_name='Tomato'`);
  ok('20 kg beef and 10 kg tomato in stock', Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${beef}`)) === 20000 && Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${tom}`)) === 10000);

  // Menu → New dish: Pizza with its ingredients, on one form
  await p.goto(`${B}/dashboard/restaurant/menu`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=menu-book]');
  ok('empty menu explains what to do', /Your menu is empty/.test(await p.innerText('[data-testid=menu-book]')));
  await p.click('[data-testid=mb-new]'); await p.fill('[data-testid=mb-name]', 'Beef Pizza'); await p.fill('[data-testid=mb-price]', '1500');
  await p.selectOption('[data-testid=mb-cat]', 'new'); await p.fill('[data-testid=mb-newcat]', 'Pizza');
  await p.selectOption('[data-testid=mb-ing-sel-0]', beef); await p.fill('[data-testid=mb-qty-0]', '250');
  ok('amount unit for beef is grams first (kg also offered)', (await p.locator('[data-testid=mb-unit-0] option').allTextContents()).join(',') === 'g,kg');
  await p.click('[data-testid=mb-addrow]'); await p.selectOption('[data-testid=mb-ing-sel-1]', tom); await p.fill('[data-testid=mb-qty-1]', '0.1'); await p.selectOption('[data-testid=mb-unit-1]', { label: 'kg' });
  // a new ingredient right from the dish form
  await p.click('[data-testid=mb-addrow]'); await p.selectOption('[data-testid=mb-ing-sel-2]', 'new');
  await p.fill('[data-testid=mb-ni-name]', 'Cheese'); await p.fill('[data-testid=mb-ni-cost]', '1600'); await p.click('[data-testid=mb-ni-save]');
  await p.waitForSelector('[data-testid=mb-newing]', { state: 'detached', timeout: 15000 });
  const cheese = sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${tid} AND product_name='Cheese'`);
  ok('new ingredient created from the dish form and picked', Boolean(cheese) && (await p.inputValue('[data-testid=mb-ing-sel-2]')) === cheese);
  await p.fill('[data-testid=mb-qty-2]', '50');
  await p.setInputFiles('[data-testid=mb-photo-file]', __dirname + '/wide_photo.jpg'); await p.waitForSelector('[data-testid=crop-dialog]', { timeout: 10000 });
  await p.click('[data-testid=crop-save]'); await p.waitForFunction(() => /url\(/.test(document.querySelector('[data-testid=mb-preview]')?.getAttribute('style') || ''), null, { timeout: 10000 }).catch(() => {});
  const sum = await p.innerText('[data-testid=mb-sum]');
  ok('live cost and profit: cost 500 + 20 + 80 = 600, profit 900', /Cost Rs 600/.test(sum) && /Profit Rs 900/.test(sum), sum.replace(/\s+/g, ' '));
  await p.click('[data-testid=mb-save]'); await p.waitForSelector('[data-testid=mb-form]', { state: 'detached', timeout: 15000 }); await p.waitForTimeout(600);
  const pizza = sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${tid} AND product_name='Beef Pizza'`);
  ok('dish saved with its recipe (grams)', sql(`SELECT GROUP_CONCAT(CONCAT(ingredient_id,':',qty) ORDER BY ingredient_id) FROM tbl_recipe WHERE dish_id=${pizza}`) === [[beef, '250.000'], [tom, '100.000'], [cheese, '50.000']].sort((a, b) => a[0] - b[0]).map(x => x.join(':')).join(','));
  const img = sql(`SELECT image_path FROM tbl_product_image WHERE product_id=${pizza}`);
  ok('photo saved and served through the app (/api/uploads)', /^\/api\/uploads\/menu_.*\.jpg$/.test(img) && require('fs').existsSync('/home/claude/e2e_app/uploads/' + img.split('/').pop()), img);
  ok('menu card shows the photo', /url\(/.test(await p.getAttribute(`[data-testid=mb-pic-${pizza}]`, 'style') || ''));
  ok('photo loads for a logged-in user', (await p.request.get(`${B}${img}`)).status() === 200);
  const card = await p.innerText(`[data-testid=mb-dish-${pizza}]`);
  ok('menu card shows price, “Made from” and profit', /Rs 1,500/.test(card) && /Made from: .*Beef 250 g.*Tomato 100 g.*Cheese 50 g/.test(card) && /Profit Rs 900/.test(card), card.replace(/\s+/g, ' '));

  // order 2 pizzas → kitchen Ready → 500 g beef + 200 g tomato out
  await p.goto(`${B}/dashboard/restaurant`, { waitUntil: 'networkidle' });
  await p.locator('[data-testid=rest-table]', { hasText: 'T1' }).first().click(); await p.waitForSelector('[data-testid=rest-ticket]');
  ok('the new dish is on the order screen, with its photo', (await tile(p, 'Beef Pizza').count()) === 1 && /url\(/.test(await tile(p, 'Beef Pizza').getAttribute('style') || ''));
  await tile(p, 'Beef Pizza').click(); await p.waitForTimeout(400); await tile(p, 'Beef Pizza').click(); await p.waitForTimeout(500);
  await p.click('[data-testid=send-kot]'); await p.waitForTimeout(1500);
  ok('sent to the kitchen: beef still 20 kg', Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${beef}`)) === 20000);
  await p.goto(`${B}/dashboard/restaurant/kitchen`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=kds-card]');
  await p.locator('[data-testid=kds-card]').first().locator('[data-testid=kot-ready]').click(); await p.waitForTimeout(1500);
  ok('pizza Ready ×2 → beef 20 → 19.5 kg', Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${beef}`)) === 19500);
  ok('tomato 10 → 9.8 kg', Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${tom}`)) === 9800);
  await p.goto(`${B}/dashboard/restaurant/ingredients`, { waitUntil: 'networkidle' }); await p.waitForSelector(`[data-testid=ks-stock-${beef}]`);
  ok('Kitchen Stock shows 19.5 kg beef, used today 500 g, used in Beef Pizza', (await p.innerText(`[data-testid=ks-stock-${beef}]`)).trim() === '19.5 kg' && (await p.innerText(`[data-testid=ks-used-${beef}]`)).trim() === '500 g' && /Used in: Beef Pizza/.test(await p.innerText(`[data-testid=ks-row-${beef}]`)));

  // ── Pepsi was bought into stock first; putting “Pepsi” on the menu uses that same item (no clash)
  await p.goto(`${B}/dashboard/restaurant/ingredients`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=kitchen-stock]');
  await p.click('[data-testid=ks-add]'); await p.fill('[data-testid=ks-name]', 'Pepsi'); await p.click('[data-testid=ks-base-pcs]');
  await p.fill('[data-testid=ks-cost]', '50'); await p.fill('[data-testid=ks-opening]', '10'); await p.click('[data-testid=ks-add-save]');
  await p.waitForSelector('[data-testid=ks-add-form]', { state: 'detached', timeout: 15000 });
  const pepsi = sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${tid} AND product_name='Pepsi'`);
  await p.goto(`${B}/dashboard/restaurant/menu`, { waitUntil: 'networkidle' }); await p.click('[data-testid=mb-new]');
  await p.fill('[data-testid=mb-name]', 'pepsi'); await p.fill('[data-testid=mb-price]', '100'); await p.selectOption('[data-testid=mb-cat]', 'new'); await p.fill('[data-testid=mb-newcat]', 'Drinks');
  ok('form says “pepsi” is already in stock and will be sold from it', /already in your stock/.test(await p.innerText('[data-testid=mb-same]')));
  await p.click('[data-testid=mb-ready]'); await p.click('[data-testid=mb-save]'); await p.waitForSelector('[data-testid=mb-form]', { state: 'detached', timeout: 15000 });
  ok('no duplicate: the same Pepsi is now on the menu at Rs 100, still 10 in stock', sql(`SELECT COUNT(*) FROM tbl_product WHERE tenant_id=${tid} AND LOWER(product_name)='pepsi' AND status=1`) === '1' && Number(sql(`SELECT selling_price FROM tbl_product_price WHERE product_id=${pepsi}`)) === 100 && Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${pepsi}`)) === 10);
  ok('menu card: ready-made, sold from its own stock', /Ready-made/.test(await p.innerText(`[data-testid=mb-dish-${pepsi}]`)));
  // a new ready-made item straight from the Stock screen button
  await p.goto(`${B}/dashboard/restaurant/ingredients`, { waitUntil: 'networkidle' }); await p.click('[data-testid=ks-add-ready]');
  await p.waitForSelector('[data-testid=mb-ready-fields]', { timeout: 15000 });
  await p.fill('[data-testid=mb-name]', 'Mineral Water'); await p.fill('[data-testid=mb-price]', '70'); await p.selectOption('[data-testid=mb-cat]', { label: 'Drinks' });
  await p.fill('[data-testid=mb-buyprice]', '40'); await p.fill('[data-testid=mb-opening]', '24'); await p.click('[data-testid=mb-save]');
  await p.waitForSelector('[data-testid=mb-form]', { state: 'detached', timeout: 15000 });
  const water = sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${tid} AND product_name='Mineral Water'`);
  ok('ready-made item saved: 24 in stock, buys at 40, sells at 70, no recipe', Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${water}`)) === 24 && Number(sql(`SELECT buying_price FROM tbl_product_price WHERE product_id=${water}`)) === 40 && Number(sql(`SELECT selling_price FROM tbl_product_price WHERE product_id=${water}`)) === 70 && sql(`SELECT COUNT(*) FROM tbl_recipe WHERE dish_id=${water}`) === '0');
  await p.goto(`${B}/dashboard/restaurant/ingredients`, { waitUntil: 'networkidle' }); await p.click('[data-testid=ks-tab-ready]'); await p.waitForSelector('[data-testid=ks-ready-table]');
  const rt = await p.innerText('[data-testid=ks-ready-table]');
  ok('Stock → Ready-made items lists Pepsi and Water (not under ingredients)', /Pepsi/.test(rt) && /Mineral Water/.test(rt));
  // Bought 12 water from a supplier → a real purchase
  await p.click(`[data-testid=ks-buy-${water}]`); await p.waitForSelector('[data-testid=pc-form]', { timeout: 15000 });
  await p.selectOption('[data-testid=pc-supplier]', 'new'); await p.fill('[data-testid=pc-newsup]', 'Nestle Dealer'); await p.fill('[data-testid=pc-qty-0]', '12'); await p.fill('[data-testid=pc-rate-0]', '40');
  await p.click('[data-testid=pc-save]'); await p.waitForSelector('[data-testid=pc-invoice]', { timeout: 15000 });
  ok('purchase saved with supplier, stock 24 → 36', sql(`SELECT CONCAT(supplier_name,'|',grand_total) FROM tbl_purchase WHERE shop_id=${shop} ORDER BY purchase_id DESC LIMIT 1`) === 'Nestle Dealer|480.00' && Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${water}`)) === 36);
  await p.keyboard.press('Escape'); await p.waitForSelector('[data-testid=pc-inv-table]');
  const pt = await p.innerText('[data-testid=pc-inv-table]');
  ok('Purchases lists it (Nestle Dealer, Mineral Water 12 pcs, Rs 480, Paid)', /Nestle Dealer/.test(pt) && /Mineral Water 12 pcs/.test(pt) && /480/.test(pt) && /Paid/.test(pt), pt.replace(/\s+/g, ' ').slice(0, 200));
  await p.goto(`${B}/dashboard/money/profit-loss`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=pl-purchases]');
  ok('Profit & Loss shows purchases this period (ready-made 480) and stock value', num(await p.innerText('[data-testid=pl-pur-other]')) === 480 && num(await p.innerText('[data-testid=pl-pur-total]')) >= 480 && num(await p.innerText('[data-testid=pl-stock-value]')) > 0);

  // edit: price change keeps the recipe; remove takes it off the order screen
  await p.goto(`${B}/dashboard/restaurant/menu`, { waitUntil: 'networkidle' }); await p.click(`[data-testid=mb-edit-${pizza}]`);
  ok('edit shows the saved amounts', (await p.inputValue('[data-testid=mb-qty-0]')) !== '' && (await p.locator('[data-testid=mb-rows] select[data-testid^=mb-ing-sel]').count()) === 3);
  await p.fill('[data-testid=mb-price]', '1600'); await p.click('[data-testid=mb-save]'); await p.waitForSelector('[data-testid=mb-form]', { state: 'detached', timeout: 15000 });
  ok('price updated, recipe kept', Number(sql(`SELECT selling_price FROM tbl_product_price WHERE product_id=${pizza}`)) === 1600 && sql(`SELECT COUNT(*) FROM tbl_recipe WHERE dish_id=${pizza}`) === '3');
  p.once('dialog', d => d.accept()); await p.click(`[data-testid=mb-hide-${pizza}]`); await p.waitForTimeout(1200);
  ok('removed from the menu', sql(`SELECT status FROM tbl_product WHERE product_id=${pizza}`) === '0' && (await p.locator(`[data-testid=mb-dish-${pizza}]`).count()) === 0);

  // ───────── bakery: Naan = 120 g flour, baked in batches → baking 50 takes 6 kg flour
  const BE = `mbb${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: 'Naan House', owner_name: 'Rauf', owner_email: BE, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'bakery' } });
  const btid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='${BE}'`), bslug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${btid}`), bshop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${btid}`);
  const bc = await br.newContext({ viewport: { width: 1366, height: 900 } }); await bc.addInitScript(init);
  const q = await login(bc, bslug, BE);
  await q.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await q.waitForSelector('ul.sidebar-menu', { state: 'attached' });
  const bnav = (await q.locator('ul.sidebar-menu').first().textContent()) || '';
  ok('bakery menu is short: Menu entry, no All Items / Recipes / Categories / Barcode', /Menu \(items & ingredients\)/.test(bnav) && /Stock \(ingredients & items\)/.test(bnav) && /Purchases & Suppliers/.test(bnav) && !/All Items|Recipes & Cost|Categories|Barcode Labels|Stock Report|Buy Drinks/.test(bnav), bnav.slice(0, 300));
  await q.goto(`${B}/dashboard/bakery/menu`, { waitUntil: 'networkidle' }); await q.waitForSelector('[data-testid=menu-book]');
  await q.click('[data-testid=mb-new]'); await q.fill('[data-testid=mb-name]', 'Roghni Naan'); await q.fill('[data-testid=mb-price]', '40');
  await q.selectOption('[data-testid=mb-cat]', 'new'); await q.fill('[data-testid=mb-newcat]', 'Breads');
  ok('bakery item defaults to “baked in batches”', (await q.getAttribute('[data-testid=mb-batch]', 'class')).includes('on'));
  await q.selectOption('[data-testid=mb-ing-sel-0]', 'new'); await q.fill('[data-testid=mb-ni-name]', 'Flour'); await q.fill('[data-testid=mb-ni-cost]', '150'); await q.click('[data-testid=mb-ni-save]');
  await q.waitForSelector('[data-testid=mb-newing]', { state: 'detached', timeout: 15000 }); await q.fill('[data-testid=mb-qty-0]', '120');
  await q.click('[data-testid=mb-save]'); await q.waitForSelector('[data-testid=mb-form]', { state: 'detached', timeout: 15000 });
  const naan = sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${btid} AND product_name='Roghni Naan'`), flour = sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${btid} AND product_name='Flour'`);
  ok('naan saved: made here, 120 g flour', sql(`SELECT made_here FROM tbl_product WHERE product_id=${naan}`) === '1' && sql(`SELECT qty FROM tbl_recipe WHERE dish_id=${naan}`) === '120.000');
  sql(`UPDATE tbl_inventory SET product_quantity=10000 WHERE product_id=${flour}`);
  // bake 50 in Today's Baking
  await q.goto(`${B}/dashboard/bakery`, { waitUntil: 'networkidle' }); await q.waitForTimeout(1500);
  await q.waitForSelector(`[data-testid=bake-${naan}]`); await q.click(`[data-testid=bake-${naan}]`);
  await q.fill('#bk-qty', '50'); await q.waitForTimeout(800); await q.locator('[data-testid=batch-form] button[type=submit], [data-testid=batch-form] button:not([type=button])').last().click(); await q.waitForTimeout(1500);
  ok('baking 50 naan takes 6 kg flour (10 → 4 kg) and puts 50 on the shelf', Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${flour} AND shop_id=${bshop}`)) === 4000 && Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${naan} AND shop_id=${bshop}`)) === 50,
     sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${flour}`) + ' / ' + sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${naan}`));

  console.log(`${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
