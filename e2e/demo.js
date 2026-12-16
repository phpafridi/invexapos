// 1-day demo signup, guide, simple menu, start fresh, one-demo-only, demo-ended and renew screens.
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100';
const stamp = Date.now(), BIZ = 'Demo' + stamp, EMAIL = `demo${stamp}@shop.test`, PASS = 'ShopPass12345', PHONE = '0345' + String(stamp).slice(-7);
let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
async function login(ctx, slug, email, pw) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email], input[type=email]', email); await p.fill('input[type=password]', pw);
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 60000 }).catch(() => {}), p.click('button[type=submit]')]);
  await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
async function signup(page, biz, email, phone) {
  await page.goto(`${B}/signup`, { waitUntil: 'networkidle', timeout: 120000 }); await page.waitForTimeout(3500);
  if (await page.$('[data-testid=bt-next]')) { await page.click('[data-testid=bt-clothes]'); if (await page.$('[data-testid=inst-no]')) await page.click('[data-testid=inst-no]'); await page.click('[data-testid=bt-next]'); }
  await page.fill('#em', email); await page.click('[data-testid=email-next]'); await page.locator('#bn').or(page.locator('text=/already has an account/')).first().waitFor({ timeout: 20000 }); if (!(await page.$('#bn'))) return; await page.fill('#bn', biz); await page.fill('#on', 'Owner');  await page.fill('#ph', phone); await page.fill('#pw', PASS);
  await page.click('button:has-text("Create account")');
  await page.waitForSelector('text=/all set|Check your email|already has an account/', { timeout: 60000 });
}
const topMenu = (p) => p.$$eval('ul.sidebar-menu > li', (lis) => lis.map((li) => (li.querySelector(':scope > a span, :scope > a')?.textContent || '').trim()).filter(Boolean));

(async () => {
  const br0 = await chromium.launch(); const br = { newContext: async (o) => { const c = await br0.newContext(o); await c.addInitScript(() => { try { localStorage.setItem('invexa:tour:off', '1'); localStorage.setItem('invexa:look', '{"nav":"sidebar"}') } catch {} }); return c }, close: () => br0.close() };
  sql(`DELETE FROM tbl_login_attempt`);
  // ---- signup = demo
  let p = await (await br.newContext()).newPage();
  await p.goto(`${B}/signup`, { waitUntil: 'networkidle' });
  ok('signup page offers a free 1-day demo', /1-day demo/.test(await p.innerText('body')));
  ok('signup asks the kind of business first', (await p.$$('[data-testid^=bt-]')).length >= 8);
  await signup(p, BIZ, EMAIL, PHONE);
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${BIZ}'`);
  sql(`UPDATE tbl_tenant SET email_verified_at=UTC_TIMESTAMP() WHERE tenant_id=${tid}`);
  const hours = Number(sql(`SELECT TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), trial_ends_at) FROM tbl_tenant WHERE tenant_id=${tid}`)) / 60;
  ok('account is a demo that ends in about 24 hours', sql(`SELECT is_demo FROM tbl_tenant WHERE tenant_id=${tid}`) === '1' && hours > 23 && hours <= 24.1, hours.toFixed(2) + ' h');
  ok('demo comes with 6 sample products, 2 customers, 1 supplier', sql(`SELECT COUNT(*) FROM tbl_product WHERE tenant_id=${tid} AND product_code LIKE 'DEMO-%'`) === '6'
    && sql(`SELECT COUNT(*) FROM tbl_customer WHERE tenant_id=${tid} AND customer_name LIKE '%(sample)'`) === '2' && sql(`SELECT COUNT(*) FROM tbl_supplier WHERE tenant_id=${tid} AND company_name LIKE '%(sample)'`) === '1');
  const slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid} LIMIT 1`);

  // ---- owner: simple menu + guide + demo chip
  const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } });
  p = await login(ctx, slug, EMAIL, PASS);
  await p.waitForSelector('[data-testid=demo-guide]', { timeout: 30000 });
  const menu = await topMenu(p);
  ok('admin sees a simple menu: Home, Sales, Purchase, Products, Money, Settings', JSON.stringify(menu.slice(0, 6)) === JSON.stringify(['Home', 'Sales', 'Purchase', 'Products', 'Money', 'Settings']), menu.join(' | '));
  ok('guide shows 0 of 9 steps done', /0 of 9 done/.test(await p.locator('[data-testid=demo-guide]').innerText()));
  const chip = await p.locator('[data-testid=subscription-chip]').innerText();
  ok('top bar says "Free demo · ends … (24 h left)"', /Free demo · ends .* \(2[34] h left\)/.test(chip), chip);
  await p.screenshot({ path: 'demo_01_dashboard.png' });
  await p.click('ul.sidebar-menu > li:has-text("Sales") > a');
  await p.waitForTimeout(400);
  const salesItems = await p.locator('ul.sidebar-menu > li:has-text("Sales") .treeview-menu a').allInnerTexts();
  ok('Sales has only the everyday screens', ['New Sale', 'Sales History', 'Returns', 'Warranty Check', 'Warranty Claims', 'Customers', 'Sales Report'].every((x) => salesItems.some((s) => s.includes(x))) && salesItems.length <= 8, salesItems.join(', '));
  await p.click('ul.sidebar-menu > li:has-text("Purchase") > a'); await p.waitForTimeout(400);
  const purItems = await p.locator('ul.sidebar-menu > li:has-text("Purchase") .treeview-menu a').allInnerTexts();
  ok('Purchase has only the everyday screens', ['New Purchase', 'Purchase History', 'Suppliers'].every((x) => purItems.some((s) => s.includes(x))) && purItems.length <= 3, purItems.join(', '));
  await p.click('ul.sidebar-menu > li:has-text("Products") > a'); await p.waitForTimeout(400);
  const prodItems = await p.locator('ul.sidebar-menu > li:has-text("Products") .treeview-menu a').allInnerTexts();
  ok('Products has its own menu: All Products, Add Product, Categories, Stock Report, Barcode Labels', ['All Products', 'Add Product', 'Categories', 'Stock Report', 'Barcode Labels'].every((x) => prodItems.some((s) => s.includes(x))), prodItems.join(', '));
  const iconsOk = await p.$$eval('ul.sidebar-menu i.fa', (is) => is.filter((i) => (i.offsetParent !== null) && getComputedStyle(i, '::before').content === 'none').map((i) => i.className));
  ok('every menu icon exists in the icon font', iconsOk.length === 0, iconsOk.join(', '));
  await p.click('ul.sidebar-menu > li:has-text("Settings") > a'); await p.waitForTimeout(400);
  const setItems = await p.locator('ul.sidebar-menu > li:has-text("Settings") .treeview-menu a').allInnerTexts();
  ok('Settings: Shop Details, Try 2 shops (demo), Staff, Printer, Subscription', ['Shop Details', 'Try 2 shops (demo)', 'Staff', 'Printer', 'Subscription'].every((x) => setItems.some((s) => s.includes(x))) && setItems.length <= 7, setItems.join(', '));
  const iconsShown = await p.$$eval('.navbar-custom-menu > ul > li', (lis) => lis.filter((li) => getComputedStyle(li).display !== 'none').length);
  const noisy = await p.$$eval('.navbar-custom-menu > ul > li', (lis) => lis.filter((li) => getComputedStyle(li).display !== 'none' && li.querySelector('.fa-expand, .fa-compress, .fa-refresh, .fa-exclamation-triangle, .fa-flag-o, .fa-bell-o')).length);
  ok('top bar is simple too (no full-screen/refresh buttons, alerts only when there are some)', noisy === 0 && iconsShown <= 6, `${iconsShown} items, ${noisy} noisy`);
  ok('Tailor items hidden in simple menu when the module is off', !salesItems.some((s) => /Tailor/.test(s)));
  await p.screenshot({ path: 'demo_02_simple_menu.png' });

  // full menu toggle and back (remembered)
  await p.click('[data-testid=menu-mode-toggle]'); await p.waitForTimeout(300);
  ok('"Show full menu" brings back the original menu', (await topMenu(p)).some((m) => /Order Process/.test(m)));
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(800);
  ok('the choice is remembered after reload', (await topMenu(p)).some((m) => /Order Process/.test(m)));
  await p.click('[data-testid=menu-mode-toggle]'); await p.waitForTimeout(300);
  ok('can switch back to the simple menu', JSON.stringify((await topMenu(p)).slice(0, 6)) === JSON.stringify(['Home', 'Sales', 'Purchase', 'Products', 'Money', 'Settings']));

  // follow the guide: make a sale with a sample product
  await p.click('[data-testid=demo-next]'); await p.waitForURL(/new-order/);
  ok('"Next" button opens New Sale', /new-order/.test(p.url()));
  await p.waitForSelector('[data-testid=tour-skip]', { timeout: 6000 }).then(() => p.click('[data-testid=tour-skip]')).catch(() => {}); // "Next" opens the screen's tour on purpose
  await p.fill('input.pos-search', 'DEMO-001'); await p.waitForSelector('.pos-dropdown-item', { timeout: 20000 });
  await p.click('.pos-dropdown-item'); await p.waitForTimeout(400); await p.fill('input.pos-paid-big', '5000'); await p.waitForTimeout(300);
  await p.click('button.pos-submit'); await p.waitForSelector('text=/Sale completed/', { timeout: 30000 });
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=demo-guide]');
  ok('guide ticks "Make a sale" by itself', (await p.locator('[data-step=sale]').getAttribute('data-done')) === '1');
  ok('guide now shows 1 of 9', /1 of 9 done/.test(await p.locator('[data-testid=demo-guide]').innerText()));
  await p.screenshot({ path: 'demo_03_after_sale.png' });

  // start fresh
  p.once('dialog', (d) => d.accept('START FRESH'));
  await Promise.all([p.waitForResponse((r) => r.url().includes('/api/account/demo') && r.request().method() === 'POST'), p.click('[data-testid=start-fresh]')]);
  await p.waitForTimeout(800);
  ok('start fresh removes sample products and test sales', sql(`SELECT COUNT(*) FROM tbl_product WHERE tenant_id=${tid} AND product_code LIKE 'DEMO-%'`) === '0'
    && sql(`SELECT COUNT(*) FROM tbl_order o JOIN tbl_shop s ON s.shop_id=o.shop_id WHERE s.tenant_id=${tid}`) === '0');
  ok('walk-in customer and settings are kept', Number(sql(`SELECT COUNT(*) FROM tbl_customer WHERE tenant_id=${tid}`)) >= 1 && Number(sql(`SELECT COUNT(*) FROM tbl_theme_setting WHERE tenant_id=${tid}`)) > 0);
  const refused = await ctx.request.post(`${B}/api/account/demo`, { data: { confirm: 'nope' } });
  ok('start fresh needs the typed confirmation', refused.status() === 400);

  // one demo per person
  sql(`DELETE FROM tbl_login_attempt`);
  let q = await (await br.newContext()).newPage();
  await signup(q, BIZ + 'x', EMAIL, '0300' + String(stamp).slice(-7));
  ok('same email again → "already has an account" + Log in button', /already has an account/.test(await q.innerText('body')) && (await q.locator('a:has-text("Log in to my account")').count()) === 1);
  q = await (await br.newContext()).newPage();
  await signup(q, BIZ + 'y', `other${stamp}@shop.test`, PHONE.replace(/^0/, '+92 '));
  ok('same mobile number (any format) → refused', /mobile number already has an account/.test(await q.innerText('body')));

  // demo ends → choose a plan
  sql(`UPDATE tbl_tenant SET trial_ends_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE tenant_id=${tid}`);
  p = await login(await br.newContext(), slug, EMAIL, PASS);
  await p.waitForURL(/account\/billing/, { timeout: 30000 }).catch(() => {});
  await p.waitForSelector('text=/demo has ended/', { timeout: 20000 }).catch(() => {});
  const b1 = await p.innerText('body');
  ok('after the demo: billing page says "demo has ended — choose a plan"', /account\/billing/.test(p.url()) && /free demo has ended\. Choose a plan/.test(b1), p.url());
  ok('plans are shown to buy', /Monthly|6 months|Yearly/i.test(b1));
  await p.screenshot({ path: 'demo_04_demo_ended.png', fullPage: true });
  const blocked = await p.context().request.get(`${B}/dashboard`, { maxRedirects: 0 });
  ok('dashboard is locked after the demo', [302, 307, 308].includes(blocked.status()), String(blocked.status()));

  // paid customer who expired → please renew
  sql(`UPDATE tbl_tenant SET status='active', is_demo=0, current_period_end = UTC_TIMESTAMP() - INTERVAL 10 DAY, grace_days=3 WHERE tenant_id=${tid}`);
  p = await login(await br.newContext(), slug, EMAIL, PASS);
  await p.waitForSelector('text=/expired/', { timeout: 20000 }).catch(() => {});
  ok('expired paid subscription says "Please renew"', /Please renew to continue/.test(await p.innerText('body')));
  await p.screenshot({ path: 'demo_05_renew.png', fullPage: true });

  // staff with a single permission: simple menu shows only that
  sql(`UPDATE tbl_tenant SET current_period_end = UTC_TIMESTAMP() + INTERVAL 30 DAY WHERE tenant_id=${tid}`);
  const staff = `cashier${stamp}@shop.test`;
  sql(`INSERT INTO user (id,name,email,password,flag,shop_id,tenant_id,is_super_admin,is_active) SELECT UUID(),'Cashier','${staff}',password,'0',shop_id,tenant_id,0,1 FROM user WHERE email='${EMAIL}'`);
  sql(`INSERT INTO user_role (email, menu_name) VALUES ('${staff}','Order Process'),('${staff}','/dashboard/order-process/new-order')`);
  p = await login(await br.newContext(), slug, staff, PASS);
  await p.waitForTimeout(1500);
  const sm = await topMenu(p);
  ok('cashier sees only Sales (no Purchase / Settings)', sm.includes('Sales') && !sm.includes('Purchase') && !sm.includes('Settings') && !sm.includes('Products'), sm.join(' | '));
  await p.click('ul.sidebar-menu > li:has-text("Sales") > a'); await p.waitForTimeout(300);
  const cs = await p.locator('ul.sidebar-menu > li:has-text("Sales") .treeview-menu a').allInnerTexts();
  ok('…and inside Sales only New Sale', cs.length === 1 && /New Sale/.test(cs[0]), cs.join(', '));
  ok('cashier sees no demo guide', (await p.locator('[data-testid=demo-guide]').count()) === 0);

  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
