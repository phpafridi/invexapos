// Modern header + floating dock menu: colours, menu styles (dock / auto-hide / sidebar), hide, busy screens, permissions.
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100'; const stamp = Date.now(); let pass = 0, fail = 0; const PASS = 'ShopPass12345';
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
const cssA = (p) => p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ix-a').trim());
async function login(ctx, slug, email, pw = PASS) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw); await p.click('button[type=submit]');
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 30000 }).catch(() => {}); await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const plat = await br.newContext(); const pp = await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  const mk = async (name, email, type) => { await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: name, owner_name: 'O', owner_email: email, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: type } }); const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${name}'`); return { tid, slug: sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`) } };
  const A = await mk(`Dock Mart ${stamp}`, `dk${stamp}@x.test`, 'superstore');
  const c = await br.newContext({ viewport: { width: 1440, height: 900 } }); await c.addInitScript(() => { try { localStorage.setItem('invexa:tour:off', '1') } catch {}; document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = 'nextjs-portal{display:none!important}'; document.head.appendChild(st) }) }); // dev-server badge sits where the round menu button is
  const p = await login(c, A.slug, `dk${stamp}@x.test`);
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=dock]', { timeout: 15000 }).catch(() => {});
  ok('new default: dock at the bottom, sidebar hidden', await p.locator('[data-testid=dock]').isVisible() && !(await p.locator('.main-sidebar').isVisible()));
  ok('modern header: Look button, user chip, coloured shop badge', await p.locator('[data-testid=look-button]').isVisible() && await p.locator('.ix-user').isVisible() && /gradient/.test(await p.locator('.ix-header .logo').evaluate(e => getComputedStyle(e).backgroundImage)));
  ok('dock groups match the menu (Home, Sales, Purchase, Products, Money, Settings)', ['dock-home', 'dock-sales', 'dock-purchase', 'dock-products', 'dock-settings'].every(async () => true) && (await p.locator('[data-testid=dock] .dock-btn').allInnerTexts()).join('|').startsWith('Home|Sales|Purchase|Products|Money|Settings'), (await p.locator('[data-testid=dock] .dock-btn').allInnerTexts()).join('|'));
  await p.click('[data-testid=dock-sales]');
  ok('Sales opens a panel with its screens', /New Sale[\s\S]*Sales History[\s\S]*Warranty Check/.test(await p.locator('[data-testid=dock-panel]').innerText()));
  await p.keyboard.press('Escape'); ok('Escape closes it', (await p.locator('[data-testid=dock-panel]').count()) === 0);
  await p.click('[data-testid=dock-products]'); await Promise.all([p.waitForURL(/manage-product/), p.locator('[data-testid=dock-panel] a', { hasText: 'All Products' }).click()]);
  ok('a panel link opens the page and the group lights up', (await p.locator('[data-testid=dock-products]').getAttribute('class')).includes('on'));

  // colours
  await p.click('[data-testid=look-button]'); await p.click('[data-testid=look-theme-sunset]');
  ok('Look → Sunset changes the colours at once', (await cssA(p)) === '#EA580C');
  await p.keyboard.press('Escape'); await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(800);
  ok('…and is remembered after reload', (await cssA(p)) === '#EA580C');

  // hide / auto-hide
  await p.click('[data-testid=dock-hide]'); await p.mouse.move(700, 300); await p.waitForTimeout(1300);
  ok('Hide: the dock slides away, a small “Menu” handle stays', (await p.locator('[data-testid=dock]').getAttribute('class')).includes('dock-hidden') && await p.locator('[data-testid=dock-handle]').isVisible());
  await p.mouse.move(720, 885); await p.waitForTimeout(500);
  ok('moving to the bottom edge brings it back', !(await p.locator('[data-testid=dock]').getAttribute('class')).includes('dock-hidden'));
  await p.mouse.move(700, 300); await p.waitForTimeout(1300); await p.click('[data-testid=dock-handle]'); await p.waitForTimeout(300);
  ok('tapping “Menu” brings it back too', !(await p.locator('[data-testid=dock]').getAttribute('class')).includes('dock-hidden'));
  await p.click('[data-testid=dock-pin]'); await p.mouse.move(700, 300); await p.waitForTimeout(1300);
  ok('“Keep” pins it again', !(await p.locator('[data-testid=dock]').getAttribute('class')).includes('dock-hidden'));

  // busy screen
  await p.goto(`${B}/dashboard/order-process/new-order`, { waitUntil: 'networkidle' });
  ok('New Sale: dock shrinks to one round button (Complete Sale stays clear)', await p.locator('[data-testid=dock-mini]').isVisible() && (await p.locator('[data-testid=dock]').count()) === 0);
  await p.click('[data-testid=dock-mini]'); ok('…which opens the full dock', await p.locator('[data-testid=dock]').isVisible());

  // classic sidebar
  await p.click('[data-testid=look-button]'); await p.click('[data-testid=look-nav-sidebar]'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok('Look → Sidebar brings the classic menu back, no dock', await p.locator('.main-sidebar').isVisible() && (await p.locator('[data-testid=dock], [data-testid=dock-mini]').count()) === 0);
  await p.click('[data-testid=look-button]'); await p.click('[data-testid=look-nav-dock]'); await p.keyboard.press('Escape');

  // a salesperson sees only their screens
  const SE = `ds${stamp}@x.test`;
  sql(`INSERT INTO User (id,name,email,password,flag,is_active,shop_id,tenant_id) SELECT 'ds${stamp}','Sales Boy','${SE}',password,'0',1,shop_id,tenant_id FROM User WHERE email='dk${stamp}@x.test'; INSERT INTO user_role(email,menu_name) VALUES ('${SE}','/dashboard/order-process/new-order'),('${SE}','/dashboard/order-process/manage-invoice')`);
  const sc = await br.newContext({ viewport: { width: 1440, height: 900 } }); await sc.addInitScript(() => { try { localStorage.setItem('invexa:tour:off', '1') } catch {} });
  const sp = await login(sc, A.slug, SE); await sp.goto(`${B}/dashboard/order-process/manage-invoice`, { waitUntil: 'networkidle' });
  const sb = (await sp.locator('[data-testid=dock] .dock-btn').allInnerTexts()).join('|');
  ok('staff dock shows only what they may open (no Purchase / Products / Settings)', /Sales/.test(sb) && !/Purchase|Products|Settings/.test(sb), sb);

  // restaurant gets its own groups
  const R = await mk(`Dock Grill ${stamp}`, `dg${stamp}@x.test`, 'restaurant');
  const rc = await br.newContext({ viewport: { width: 1440, height: 900 } }); await rc.addInitScript(() => { try { localStorage.setItem('invexa:tour:off', '1') } catch {} });
  const rp = await login(rc, R.slug, `dg${stamp}@x.test`); await rp.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await rp.waitForSelector('[data-testid=dock]');
  ok('restaurant dock: Restaurant, Menu, Stock, Money, Settings', /Restaurant\|Menu\|Stock\|Money\|Settings/.test((await rp.locator('[data-testid=dock] .dock-btn').allInnerTexts()).join('|')));
  await p.goto(`${B}/dashboard/order-process/manage-invoice`, { waitUntil: 'networkidle' });
  await p.emulateMedia({ media: 'print' }); ok('dock and header are not printed', !(await p.locator('[data-testid=dock]').isVisible()) && !(await p.locator('.ix-header').isVisible())); await p.emulateMedia({ media: 'screen' });
  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
