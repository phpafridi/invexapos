// Subscription expiry is visible to the shop owner: top-bar chip + menu link to the Billing page.
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100';
const stamp = Date.now(), BIZ = 'Exp' + stamp, EMAIL = `exp${stamp}@shop.test`, PASS = 'ShopPass12345';
let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
async function login(ctx, slug, email, pw) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email], input[type=email]', email); await p.fill('input[type=password]', pw);
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 60000 }).catch(() => {}), p.click('button[type=submit]')]);
  await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
(async () => {
  const br = await chromium.launch();
  const plat = await br.newContext(); await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  await plat.request.post(`${B}/api/platform/tenants`, { data: { business_name: BIZ, owner_name: 'T', owner_email: EMAIL, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14 } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${BIZ}'`); const slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid} LIMIT 1`);

  let p = await login(await br.newContext(), slug, EMAIL, PASS);
  const chip = p.locator('[data-testid=subscription-chip]');
  await chip.waitFor({ timeout: 20000 });
  const t1 = await chip.innerText();
  ok('owner sees when the trial ends, with days left', /Trial ends \d{1,2} \w{3} \d{4} · 1[34] days left/.test(t1), t1);
  ok('menu has Subscription', /Subscription/.test(await p.locator('.sidebar-menu').first().textContent()));
  await p.screenshot({ path: 'expiry_01_trial.png' });
  await Promise.all([p.waitForURL(/account\/billing/), chip.click()]);
  ok('clicking it opens the Billing page', /account\/billing/.test(p.url()));

  // paid, 5 days left → amber
  sql(`UPDATE tbl_tenant SET status='active', current_period_end=UTC_TIMESTAMP() + INTERVAL 5 DAY + INTERVAL 2 HOUR WHERE tenant_id=${tid}`);
  p = await login(await br.newContext(), slug, EMAIL, PASS);
  const t2 = await p.locator('[data-testid=subscription-chip]').innerText();
  ok('paid customer sees "Paid until … · 5 days left"', /Paid until .* · [56] days left/.test(t2), t2);
  const amber = await p.locator('[data-testid=subscription-chip] span').evaluate(e => getComputedStyle(e).backgroundColor);
  ok('last week is highlighted', amber === 'rgb(245, 158, 11)', amber);
  await p.screenshot({ path: 'expiry_02_soon.png' });

  // expired but in grace → red
  sql(`UPDATE tbl_tenant SET current_period_end=UTC_TIMESTAMP() - INTERVAL 1 DAY, grace_days=3, auto_block=1 WHERE tenant_id=${tid}`);
  p = await login(await br.newContext(), slug, EMAIL, PASS);
  const t3 = await p.locator('[data-testid=subscription-chip]').innerText();
  ok('expired (grace) shows a renew warning', /Expired — renew within \d day/.test(t3), t3);
  await p.screenshot({ path: 'expiry_03_grace.png' });

  // staff do not see it
  const staffEmail = `staff${stamp}@shop.test`;
  const shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid} LIMIT 1`);
  sql(`INSERT INTO user (id,name,email,password,flag,shop_id,tenant_id,is_super_admin,is_active) SELECT UUID(),'Staff','${staffEmail}',password,'0',${shop},${tid},0,1 FROM user WHERE email='${EMAIL}'`); // same password as the owner
  sql(`INSERT INTO user_role (email, menu_name) VALUES ('${staffEmail}','/dashboard/order-process/new-order')`);
  p = await login(await br.newContext(), slug, staffEmail, PASS);
  ok('staff login works (so the next check means something)', /\/dashboard/.test(p.url()), p.url());
  await p.waitForTimeout(1500);
  ok('staff (non-admin) do not see billing info', (await p.locator('[data-testid=subscription-chip]').count()) === 0 && !/Subscription/.test(await p.locator('.sidebar-menu').first().textContent().catch(() => '')));
  // a staff login with NO pages assigned gets a clear page instead of an endless redirect
  const none = `none${stamp}@shop.test`;
  sql(`INSERT INTO user (id,name,email,password,flag,shop_id,tenant_id,is_super_admin,is_active) SELECT UUID(),'NoRole','${none}',password,'0',${shop},${tid},0,1 FROM user WHERE email='${EMAIL}'`);
  p = await login(await br.newContext(), slug, none, PASS);
  ok('staff with no permissions lands on a "no pages assigned" page', /\/no-access/.test(p.url()) && /No pages assigned/.test(await p.innerText('body').catch(() => '')), p.url());
  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
