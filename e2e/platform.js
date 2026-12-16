// Platform owner fixes: duplicate shop names refused, access can be shortened / set to a date, plans can be deleted.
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
const day = (q) => sql(q).slice(0, 10);
(async () => {
  const br = await chromium.launch(); const plat = await br.newContext();
  const pp = await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  const NAME = `Star Mart ${stamp}`;
  const mk = (name, email) => plat.request.post(`${B}/api/platform/tenants`, { data: { business_name: name, owner_name: 'T', owner_email: email, owner_phone: '0300', password: 'ShopPass12345', plan_code: 'starter', trial_days: 14 } });
  const a = await (await mk(NAME, `a${stamp}@x.test`)).json(); ok('first "Star Mart" is created', a.success === true);
  // Shop names may repeat — the login address comes from the email instead.
  const twin = await (await mk(NAME.toUpperCase(), `b${stamp}@x.test`)).json();
  ok('a second shop with the same name is allowed', twin.success === true, twin.error);
  ok('first shop login address comes from its email', sql(`SELECT login_slug FROM tbl_shop s JOIN tbl_tenant t ON t.tenant_id=s.tenant_id WHERE t.owner_email='a${stamp}@x.test'`) === `a${stamp}`);
  ok('second shop gets its own address from its email', sql(`SELECT login_slug FROM tbl_shop s JOIN tbl_tenant t ON t.tenant_id=s.tenant_id WHERE t.owner_email='b${stamp}@x.test'`) === `b${stamp}`);
  const same = await (await mk('Other Name', `a${stamp}@y.test`)).json();
  ok('same email name at another domain gets a different address', same.success === true && sql(`SELECT login_slug FROM tbl_shop s JOIN tbl_tenant t ON t.tenant_id=s.tenant_id WHERE t.owner_email='a${stamp}@y.test'`) === `a${stamp}y`);
  const res = await (await mk('Shop', `platform+${stamp}@x.test`)).json(); ok('reserved address "platform" is not given out', res.success === true && sql(`SELECT login_slug FROM tbl_shop s JOIN tbl_tenant t ON t.tenant_id=s.tenant_id WHERE t.owner_email='platform+${stamp}@x.test'`) !== 'platform');
  const dup = await (await mk('Any', `a${stamp}@x.test`)).json(); ok('an email can only be used once', dup.success === false);
  // public signup: email first
  const sp = await (await br.newContext()).newPage(); await sp.goto(`${B}/signup`, { waitUntil: 'networkidle' }); await sp.waitForTimeout(3500);
  if (await sp.$('[data-testid=bt-next]')) { await sp.click('[data-testid=bt-clothes]'); if (await sp.$('[data-testid=inst-no]')) await sp.click('[data-testid=inst-no]'); await sp.click('[data-testid=bt-next]'); }
  ok('signup asks only for the email first', (await sp.$('#em')) !== null && (await sp.$('#bn')) === null);
  await sp.fill('#em', `a${stamp}@x.test`); await sp.click('[data-testid=email-next]'); await sp.waitForSelector('text=/already has an account/', { timeout: 20000 }).catch(() => {});
  ok('a used email is stopped at once, with a log-in button', /already has an account/.test(await sp.innerText('body')) && (await sp.$('#bn')) === null);
  await sp.fill('#em', `Shop.Owner${stamp}@x.test`); await sp.click('[data-testid=email-next]'); await sp.waitForSelector('[data-testid=login-preview]', { timeout: 20000 }).catch(() => {});
  ok('a new email shows the login address before the other fields', (await sp.innerText('[data-testid=login-preview]').catch(() => '')).includes(`/login/shopowner${stamp}`) && (await sp.$('#bn')) !== null);
  await sp.fill('#bn', NAME); await sp.fill('#on', 'X'); await sp.fill('#ph', '0302' + String(stamp).slice(-7)); await sp.fill('#pw', 'ShopPass12345');
  await sp.click('button:has-text("Create account")'); await sp.waitForSelector('text=/all set|Check your email/', { timeout: 40000 }).catch(() => {});
  ok('signup with a name another shop uses works', /all set|Check your email/.test(await sp.innerText('body')));

  // access: add, remove, set date
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='a${stamp}@x.test'`);
  sql(`UPDATE tbl_tenant SET status='active', current_period_end='2026-12-01 12:00:00' WHERE tenant_id=${tid}`);
  const patch = (d) => plat.request.patch(`${B}/api/platform/tenants/${tid}`, { data: d }).then((r) => r.json());
  await patch({ action: 'extend', days: 10 }); ok('+10 days → 11 Dec', day(`SELECT current_period_end FROM tbl_tenant WHERE tenant_id=${tid}`) === '2026-12-11');
  await patch({ action: 'extend', days: -10 }); ok('− 10 days undoes it → back to 1 Dec', day(`SELECT current_period_end FROM tbl_tenant WHERE tenant_id=${tid}`) === '2026-12-01');
  await patch({ action: 'extend', months: 1 }); await patch({ action: 'extend', months: -1 }); ok('+1 month then −1 month → 1 Dec', day(`SELECT current_period_end FROM tbl_tenant WHERE tenant_id=${tid}`) === '2026-12-01');
  await patch({ action: 'set_end_date', date: '2027-01-15' }); ok('set exact date → 15 Jan 2027', /2027-01-15/.test(sql(`SELECT CONVERT_TZ(current_period_end,'+00:00','+05:00') FROM tbl_tenant WHERE tenant_id=${tid}`)));
  ok('each change is in the history', Number(sql(`SELECT COUNT(*) FROM tbl_subscription_event WHERE tenant_id=${tid} AND type IN ('extended','shortened','end_date_set')`)) >= 5);
  // trial: adding counts from the trial end, not from today
  sql(`UPDATE tbl_tenant SET status='trial', trial_ends_at=UTC_TIMESTAMP() + INTERVAL 5 DAY WHERE tenant_id=${tid}`);
  await patch({ action: 'extend', days: 7 });
  const left = Number(sql(`SELECT TIMESTAMPDIFF(HOUR, UTC_TIMESTAMP(), trial_ends_at) FROM tbl_tenant WHERE tenant_id=${tid}`));
  ok('extending a trial adds to the remaining trial (5 + 7 = 12 days)', left > 11 * 24 && left <= 12 * 24, left + ' h');

  // UI: the Remove button and the date field exist
  await pp.goto(`${B}/platform`, { waitUntil: 'networkidle' }); await pp.locator('tr', { hasText: NAME }).first().locator('button:has-text("Manage")').click();
  await pp.waitForSelector('text=Record a payment');
  ok('Manage shows + Add, − Remove and an end-date field', (await pp.locator('button:has-text("− Remove")').count()) === 1 && (await pp.locator('input[aria-label="Access end date"]').count()) === 1);
  await pp.screenshot({ path: 'platform_access.png' });

  // plans
  const code = `tmp${stamp}`.slice(0, 20);
  await plat.request.post(`${B}/api/platform/plans`, { data: { plan_code: code, name: 'Temp', price_monthly: 1, price_semiannual: 1, price_yearly: 1, max_shops: 2, max_users: 2 } });
  const used = await (await plat.request.delete(`${B}/api/platform/plans?code=starter`)).json();
  ok('a plan customers are on cannot be deleted (clear message)', used.success === false && /Move them to another plan/.test(used.error), used.error);
  const del = await (await plat.request.delete(`${B}/api/platform/plans?code=${code}`)).json();
  ok('an unused plan can be deleted', del.success === true && sql(`SELECT COUNT(*) FROM tbl_plan WHERE plan_code='${code}'`) === '0');
  await pp.goto(`${B}/platform`, { waitUntil: 'networkidle' }); await pp.click('button[role=tab]:has-text("lans")'); await pp.waitForTimeout(500);
  ok('plans page explains what "Shops" means', /how many branches a customer may run/.test(await pp.innerText('body')));
  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
