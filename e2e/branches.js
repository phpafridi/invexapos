// One shop → upgrade to a multi-shop plan → Head Office added automatically → owner adds branches up to the plan limit.
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100';
const stamp = Date.now(); let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
async function login(ctx, slug, email, pw) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email], input[type=email]', email); await p.fill('input[type=password]', pw);
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 60000 }).catch(() => {}), p.click('button[type=submit]')]);
  await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
const menu = (p) => p.locator('.sidebar-menu').first().textContent().catch(() => '');
(async () => {
  const br = await chromium.launch(); const plat = await br.newContext(); await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  const mk = (name, email) => plat.request.post(`${B}/api/platform/tenants`, { data: { business_name: name, owner_name: 'T', owner_email: email, owner_phone: '0300', password: 'ShopPass12345', plan_code: 'starter', trial_days: 14 } }).then((r) => r.json());
  const A = `Rehman Store ${stamp}`, EA = `ra${stamp}@x.test`; await mk(A, EA);
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${A}'`);
  const slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);

  let c = await br.newContext(); let p = await login(c, slug, EA, 'ShopPass12345');
  ok('Starter (1 shop): no "Branches" in the menu', !/Branches/.test(await menu(p)));
  const denied = await c.request.post(`${B}/api/shops`, { data: { shop_name: 'X', shop_code: 'X1' } });
  ok('Starter cannot add a shop', denied.status() === 403, String(denied.status()));

  // upgrade (platform changes plan — same thing happens when the customer pays for Business)
  const r = await plat.request.patch(`${B}/api/platform/tenants/${tid}`, { data: { action: 'set_plan', plan_code: 'business' } });
  ok('plan changed to Business', (await r.json()).success === true);
  ok('Head Office was added automatically', sql(`SELECT COUNT(*) FROM tbl_shop WHERE tenant_id=${tid} AND is_head_office=1`) === '1');
  ok('owner moved up to Head Office', sql(`SELECT is_super_admin FROM user WHERE email='${EA}'`) === '1');

  c = await br.newContext(); p = await login(c, slug, EA, 'ShopPass12345');
  ok('owner still logs in with the same link', /\/dashboard/.test(p.url()), p.url());
  ok('menu now shows Settings → Branches', /Branches/.test(await menu(p)));
  await p.goto(`${B}/dashboard/settings/shops`, { waitUntil: 'networkidle' });
  ok('Branches page opens', /settings\/shops/.test(p.url()));
  await p.screenshot({ path: 'branches_page.png' });

  const add = (name, code) => c.request.post(`${B}/api/shops`, { data: { shop_name: name, shop_code: code } }).then(async (x) => ({ s: x.status(), j: await x.json() }));
  const b1 = await add('Saddar', 'SADDAR');
  ok('branch 2 added (Saddar)', b1.j.success === true, JSON.stringify(b1.j).slice(0, 120));
  const s1 = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid} AND shop_name='Saddar'`);
  ok('branch login address includes the business name', s1.startsWith(slug.replace(/hq$/, '')) && s1.endsWith('-saddar'), s1);
  const dup = await add('Saddar again', 'SADDAR'); ok('same code twice in one business is refused', dup.s === 409, dup.j.error);
  const b2 = await add('Gulshan', 'GULSHAN'); ok('branch 3 added (Gulshan)', b2.j.success === true);
  const lim = await add('Clifton', 'CLIFTON');
  ok('4th branch refused by the Business plan limit (3 shops)', lim.j.success === false, lim.j.error);
  ok('Head Office is not counted against the limit', sql(`SELECT COUNT(*) FROM tbl_shop WHERE tenant_id=${tid} AND is_head_office=0`) === '3');

  // another business can use the same branch code
  const Bn = `Kashif Traders ${stamp}`, EB = `kb${stamp}@x.test`; await mk(Bn, EB);
  const tb = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${Bn}'`);
  await plat.request.patch(`${B}/api/platform/tenants/${tb}`, { data: { action: 'set_plan', plan_code: 'business' } });
  const c2 = await br.newContext(); await login(c2, sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tb} LIMIT 1`), EB, 'ShopPass12345');
  const other = await (await c2.request.post(`${B}/api/shops`, { data: { shop_name: 'Saddar', shop_code: 'SADDAR' } })).json();
  const s2 = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tb} AND shop_name='Saddar'`);
  ok('another business can also have a "SADDAR" branch, with its own address', other.success === true && s2 !== s1 && s2.endsWith('-saddar') && !/\d$/.test(s2), `${s1} vs ${s2}`);

  // the branch's own login page works for its staff
  ok('branch login page exists', (await c.request.get(`${B}/api/shops/by-slug/${s1}`)).status() === 200);

  // paying for Business does NOT change the layout — the owner adds a branch when they want
  const Cn = `Ali Mobiles ${stamp}`, EC = `am${stamp}@x.test`; await mk(Cn, EC);
  const tc = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${Cn}'`);
  const pay = await (await plat.request.post(`${B}/api/platform/record-payment`, { data: { tenant_id: Number(tc), plan_code: 'business', cycle: 'monthly', channel: 'cash', txn_id: 'T' + stamp } })).json();
  ok('recording a Business payment keeps the owner on their shop (no Head Office forced)', pay.success === true && sql(`SELECT COUNT(*) FROM tbl_shop WHERE tenant_id=${tc} AND is_head_office=1`) === '0', JSON.stringify(pay).slice(0, 100));
  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
