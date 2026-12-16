// Free demo: up to 4 staff logins and 2 shops (second shop adds a Head Office, logins for both shops, same prices).
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100'; const stamp = Date.now(); let pass = 0, fail = 0; const PASS = 'ShopPass12345';
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
async function login(ctx, slug, email, pw = PASS) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw); await p.click('button[type=submit]');
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 30000 }).catch(() => {}); await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
const menu = async (p) => (await p.locator('ul.sidebar-menu').first().textContent()) || '';

(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const plat = await br.newContext(); const pp = await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  const NAME = `Demo Mart ${stamp}`, EM = `dm${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: NAME, owner_name: 'Danish', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 1, business_type: 'superstore' } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${NAME}'`); const slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`); const shop1 = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`);
  sql(`UPDATE tbl_tenant SET is_demo=1, status='trial' WHERE tenant_id=${tid}`);
  sql(`SET FOREIGN_KEY_CHECKS=0; INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('RICE5','Basmati Rice 5kg','',(SELECT MIN(category_id) FROM tbl_category WHERE tenant_id=${tid}),'','RICE5',0,'pcs',${tid},1); SET @x=LAST_INSERT_ID(); INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@x,${shop1},1800,2150); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity) VALUES (@x,${shop1},40);`);
  const c = await br.newContext({ viewport: { width: 1440, height: 900 } }); await c.addInitScript(() => { try { localStorage.setItem('invexa:tour:off', '1') } catch {} });
  const p = await login(c, slug, EM);

  // ── 4 staff logins ──
  const addStaff = async (i) => {
    const r = await p.request.post(`${B}/api/create-user`, { multipart: { name: `Staff ${i}`, email: `st${i}.${stamp}@x.test`, password: 'StaffPass12345!', user_type: 'staff', menus: JSON.stringify(['/dashboard/order-process/new-order']) } });
    return { s: r.status(), j: await r.json().catch(() => ({})) };
  };
  const res = []; for (let i = 1; i <= 5; i++) res.push(await addStaff(i));
  ok('demo can add 4 staff logins', res.slice(0, 4).every(r => r.s === 200), res.map(r => r.s).join(','));
  ok('5th staff login refused with a clear message', res[4].s === 403 && /free demo plan allows 4 staff/.test(res[4].j.error || ''), res[4].j.error);

  // ── second shop ──
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle' });
  ok('menu offers “Try 2 shops (demo)”', /Try 2 shops \(demo\)/.test(await menu(p)));
  await p.goto(`${B}/dashboard/settings/shops`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=demo-second-shop]');
  ok('Shops page explains the demo second shop', /You become the Head Office/.test(await p.locator('[data-testid=demo-second-shop]').innerText()));
  await p.fill('[data-testid=demo-shop-name]', 'Saddar Branch'); await p.click('[data-testid=demo-shop-add]');
  await p.waitForSelector('[data-testid=demo-shop-done]', { timeout: 30000 }).catch(() => {});
  const logins = await p.locator('[data-testid=demo-shop-login]').allInnerTexts();
  ok('two shops with their own logins are shown', logins.length === 2 && /Saddar Branch/.test(logins[1]), logins.map(x => x.replace(/\s+/g, ' ').slice(0, 60)).join(' | '));
  ok('Head Office added, owner moved up to it', sql(`SELECT COUNT(*) FROM tbl_shop WHERE tenant_id=${tid} AND is_head_office=1`) === '1' && sql(`SELECT is_super_admin FROM User WHERE email='${EM}'`) === '1');
  ok('2 shops (Head Office not counted)', sql(`SELECT COUNT(*) FROM tbl_shop WHERE tenant_id=${tid} AND is_head_office=0`) === '2');
  const shop2 = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid} AND shop_name='Saddar Branch'`);
  ok('second shop has the same products and prices, stock 0', sql(`SELECT CONCAT(pp.selling_price,'|',i.product_quantity) FROM tbl_product_price pp JOIN tbl_inventory i ON i.product_id=pp.product_id AND i.shop_id=pp.shop_id JOIN tbl_product p ON p.product_id=pp.product_id WHERE pp.shop_id=${shop2} AND p.product_code='RICE5'`) .split('|').map(Number).join('|') === '2150|0');
  ok('first shop keeps its stock and data', sql(`SELECT product_quantity FROM tbl_inventory i JOIN tbl_product p USING(product_id) WHERE i.shop_id=${shop1} AND p.product_code='RICE5'`) == 40);
  await p.click('[data-testid=demo-shop-continue]');
  for (let i = 0; i < 20; i++) { await p.waitForTimeout(1000); if (/Branches/.test(await menu(p).catch(() => ''))) break } // page reloads as Head Office
  ok('owner menu now has Branches (Head Office) without logging out', /Branches/.test(await menu(p)), (await menu(p)).replace(/\s+/g, ' ').slice(0, 120));

  // both shop logins work
  const pw = await p.locator('[data-testid=demo-shop-password]').allInnerTexts().catch(() => []);
  const creds = logins.map(t => ({ slug: (t.match(/\/login\/([a-z0-9-]+)/) || [])[1], email: (t.match(/Email:\s*(\S+@\S+\.local)/) || [])[1], pw: (t.match(/Password:\s*(\S+)/) || [])[1] }));
  for (const [i, cr] of creds.entries()) {
    const sc = await br.newContext(); await sc.addInitScript(() => { try { localStorage.setItem('invexa:tour:off', '1') } catch {} });
    const sp = await login(sc, cr.slug, cr.email, cr.pw);
    ok(`shop ${i + 1} login works (${cr.slug})`, /\/dashboard/.test(sp.url()) && sql(`SELECT shop_id FROM User WHERE email='${cr.email}'`) === (i ? shop2 : shop1), sp.url());
    await sc.close();
  }
  // a third shop is refused; staff limit still applies
  const third = await p.request.post(`${B}/api/shops`, { data: { shop_name: 'Gulshan', shop_code: 'GULSHAN', business_type: 'superstore' } });
  const tj = await third.json();
  ok('3rd shop refused: “free demo plan allows 2 shops”', third.status() === 403 && /free demo plan allows 2 shops/.test(tj.error || ''), tj.error);
  const again = await p.request.post(`${B}/api/account/demo/second-shop`, { data: { shop_name: 'Again' } });
  ok('the demo button cannot be used twice', again.status() === 409);
  ok('automatic shop logins do not count as staff (still 4 of 4)', (await addStaff(9)).s === 403 && sql(`SELECT COUNT(*) FROM User WHERE tenant_id=${tid} AND email LIKE '%@shop.local'`) === '2');

  // non-demo customers are unaffected
  const PAID = `Paid Mart ${stamp}`, PEM = `pm${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: PAID, owner_name: 'P', owner_email: PEM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'superstore' } });
  const pc = await br.newContext(); const ppg = await login(pc, sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=(SELECT tenant_id FROM tbl_tenant WHERE business_name='${PAID}')`), PEM);
  ok('a normal (non-demo) account has no demo shop option', !/Try 2 shops/.test(await menu(ppg)) && (await ppg.request.post(`${B}/api/account/demo/second-shop`, { data: { shop_name: 'X' } })).status() === 403);

  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
