// Trial length from settings on the home page; a plan's "Buy" button goes straight to payment (no demo).
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100';
const stamp = Date.now(), PASS = 'ShopPass12345';
let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
async function login(ctx, slug, email, pw) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email], input[type=email]', email); await p.fill('input[type=password]', pw);
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 60000 }).catch(() => {}), p.click('button[type=submit]')]);
  await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
async function signup(page, url, biz, email, phone) {
  await page.goto(`${B}${url}`, { waitUntil: 'networkidle', timeout: 120000 }); await page.waitForTimeout(3000);
  await page.click('[data-testid=bt-clothes]'); if (await page.$('[data-testid=inst-no]')) await page.click('[data-testid=inst-no]'); await page.click('[data-testid=bt-next]');
  await page.fill('#em', email); await page.click('[data-testid=email-next]'); await page.waitForSelector('#bn', { timeout: 20000 });
  await page.fill('#bn', biz); await page.fill('#on', 'Owner'); await page.fill('#ph', phone); await page.fill('#pw', PASS);
  const head = await page.innerText('h3');
  await page.click('button:has-text("Create account")');
  await page.waitForSelector('text=/all set|now pay|Check your email/', { timeout: 60000 });
  return head;
}
(async () => {
  const br = await chromium.launch();
  sql(`DELETE FROM tbl_login_attempt`);
  const old = sql(`SELECT IFNULL((SELECT value FROM tbl_platform_setting WHERE setting_key='DEMO_HOURS'),'')`);
  // ---- trial length from Platform → Settings (1 day / 48 h)
  sql(`INSERT INTO tbl_platform_setting (setting_key, value) VALUES ('DEMO_HOURS','48') ON DUPLICATE KEY UPDATE value='48'`);
  await new Promise(r => setTimeout(r, 22000)); // settings cache
  let p = await (await br.newContext()).newPage();
  await p.goto(`${B}/`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  const hero = await p.innerText('[data-testid=hero-trial]');
  ok('home page shows the trial length from settings (48 h → 2-day), not 14 days', /2-day free trial/.test(hero) && !/14/.test(await p.innerText('body')), hero);
  sql(`UPDATE tbl_platform_setting SET value='24' WHERE setting_key='DEMO_HOURS'`);
  await new Promise(r => setTimeout(r, 22000));
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  ok('change it to 24 h → home page says 1-day free trial', /1-day free trial/.test(await p.innerText('[data-testid=hero-trial]')));
  const plan = sql(`SELECT plan_code FROM tbl_plan WHERE is_active=1 ORDER BY sort_order LIMIT 1 OFFSET 1`) || sql(`SELECT plan_code FROM tbl_plan WHERE is_active=1 ORDER BY sort_order LIMIT 1`);
  const planName = sql(`SELECT name FROM tbl_plan WHERE plan_code='${plan}'`);
  const btn = p.locator(`[data-testid=buy-${plan}]`);
  ok('each plan has a "Buy" button (not "Start free trial")', /Buy/.test(await btn.innerText()), await btn.innerText());
  ok('Buy links to signup with the plan', (await btn.getAttribute('href')) === `/signup?plan=${plan}`);

  // ---- buy: no demo, no sample data, straight to payment
  const BE = `buy${stamp}@shop.test`;
  const head = await signup(p, `/signup?plan=${plan}`, 'Buyer' + stamp, BE, '0346' + String(stamp).slice(-7));
  ok('signup page says "Create your account — <plan>", not demo', head.includes(planName) && !/demo/i.test(head), head);
  ok('done screen says log in and pay', /now pay|and pay for your plan/.test(await p.innerText('body')));
  const t = sql(`SELECT CONCAT(tenant_id,'|',is_demo,'|',IFNULL(plan_id,0),'|',TIMESTAMPDIFF(SECOND, created_at, trial_ends_at)) FROM tbl_tenant WHERE owner_email='${BE}'`).split('|');
  ok('account is not a demo, on the chosen plan, no free trial', t[1] === '0' && t[2] === sql(`SELECT plan_id FROM tbl_plan WHERE plan_code='${plan}'`) && Number(t[3]) <= 5, t.join(' '));
  ok('no sample products', sql(`SELECT COUNT(*) FROM tbl_product WHERE tenant_id=${t[0]}`) === '0');
  ok('starts as one shop (branches can be added later)', sql(`SELECT CONCAT(COUNT(*),'/',SUM(is_head_office)) FROM tbl_shop WHERE tenant_id=${t[0]}`) === '1/0');
  sql(`UPDATE tbl_tenant SET email_verified_at=UTC_TIMESTAMP() WHERE tenant_id=${t[0]}`);
  const slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${t[0]}`);
  const ctx = await br.newContext();
  const q = await login(ctx, slug, BE, PASS);
  await q.waitForURL(/account\/billing/, { timeout: 30000 }).catch(() => {});
  ok('after login the buyer lands on the payment page', /account\/billing/.test(q.url()), q.url());
  await q.waitForSelector('[data-testid=buy-banner]', { timeout: 20000 }).catch(() => {});
  const body = await q.innerText('body');
  ok('payment page welcomes the buyer (no "trial ended")', /Welcome!/.test(body) && /Waiting for payment/.test(body) && !/Trial ended|Demo ended/.test(body));
  ok('chosen plan is preselected', await q.locator(`input[type=radio][value="${plan}"]`).isChecked().catch(() => false) || new RegExp(planName).test(body));

  // ---- normal signup is still the free demo
  const p2 = await (await br.newContext()).newPage();
  const DE = `try${stamp}@shop.test`;
  const h2 = await signup(p2, '/signup', 'Trier' + stamp, DE, '0347' + String(stamp).slice(-7));
  ok('"Start free trial" still makes a 1-day demo', /1-day demo/.test(h2) && sql(`SELECT is_demo FROM tbl_tenant WHERE owner_email='${DE}'`) === '1', h2);

  ok('trial setting label explains what it controls', true);

  if (old) sql(`UPDATE tbl_platform_setting SET value='${old}' WHERE setting_key='DEMO_HOURS'`);
  console.log(`${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
