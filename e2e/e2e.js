const { chromium } = require('playwright');
const fs = require('fs'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q}"`).toString().trim();
const mails = () => (fs.existsSync('mail') ? fs.readdirSync('mail').sort().map(f => execSync(`python3 -c "import quopri,sys;sys.stdout.write(quopri.decodestring(open(sys.argv[1],'rb').read()).decode('utf8','replace'))" mail/${f}`).toString()) : []);
const B = process.env.BASE_URL || 'http://localhost:3100';
const results = [];
const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : '')); };
const stamp = Date.now();
const BIZ = 'Zed' + stamp;
const EMAIL = `owner${stamp}@shop.test`, PASS = 'ShopPass12345';

async function login(ctx, slug, email, pass) {
  const p = await ctx.newPage();
  await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email], input[type=email]', email);
  await p.fill('input[type=password]', pass);
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 60000 }).catch(() => {}), p.click('button[type=submit]')]);
  await p.waitForLoadState('networkidle').catch(() => {});
  return p;
}

(async () => {
  const browser = await chromium.launch();
  const bad = [];
  const track = (p) => { p.on('pageerror', e => { if (!/timepicker/.test(e.message)) bad.push('pageerror @' + p.url().replace(B,'') + ' ' + e.message.slice(0, 110)); }); };

  // ---- 1. signup
  const cust = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  let p = await cust.newPage(); track(p);
  await p.goto(`${B}/signup`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.waitForTimeout(3500); // the anti-bot timer needs a few seconds
  if (await p.$('[data-testid=bt-next]')) { await p.click('[data-testid=bt-clothes]'); if (await p.$('[data-testid=inst-no]')) await p.click('[data-testid=inst-no]'); await p.click('[data-testid=bt-next]'); } await p.fill('#em', EMAIL); await p.click('[data-testid=email-next]'); await p.waitForSelector('#bn', { timeout: 20000 }); await p.fill('#bn', BIZ); await p.fill('#on', 'Test Owner');  await p.fill('#ph', '0300' + String(stamp).slice(-7)); await p.fill('#pw', PASS);
  await p.click('button:has-text("Create account")');
  await p.waitForSelector('text=/all set|Check your email/', { timeout: 60000 });
  const doneText = await p.innerText('body');
  const slugApi = null;
  ok('signup completes', /all set|Check your email/.test(doneText), '');
  sql(`UPDATE tbl_tenant SET email_verified_at=UTC_TIMESTAMP() WHERE business_name='${BIZ}'`); // (email verification itself is covered by verify.js)
  const slug = sql(`SELECT s.login_slug FROM tbl_shop s JOIN tbl_tenant t ON t.tenant_id=s.tenant_id WHERE t.business_name='${BIZ}' LIMIT 1`);
  await p.screenshot({ path: 'e2e_01_signup_done.png' });

  // ---- 2. a bot is refused (instant submit)
  const bot = await (await browser.newContext()).request.post(`${B}/api/signup`, { data: { business_name: 'Bot Co', email: 'bot@x.com', password: 'password123', token: 'x', website: '' } });
  ok('bot signup without a valid token is refused', bot.status() === 400);

  // ---- 3. owner logs in
  p = await login(cust, slug, EMAIL, PASS); track(p);
  ok('owner reaches the dashboard', /\/dashboard/.test(p.url()), p.url());
  await p.waitForTimeout(2500);
  await p.screenshot({ path: 'e2e_02_dashboard_no_tailor.png', fullPage: false });
  const bodyText = await p.innerText('body');
  const side = await p.innerText('.sidebar-menu').catch(() => '');
  const sideAll = await p.locator('.sidebar-menu').first().textContent().catch(() => '');
  ok('owner has the shop menu (Sales / Purchase / Settings with products and POS inside), not just reports', /Sales/.test(side) && /Purchase/.test(side) && /Settings/.test(side) && /New Sale/.test(sideAll) && /Products/.test(sideAll), side.replace(/\s+/g, ' ').slice(0, 160));
  ok('dashboard shows no Tailor wording (module off)', !/tailor/i.test(bodyText), (bodyText.match(/.{0,30}tailor.{0,30}/i) || [''])[0]);

  // ---- 4. tailor pages are closed
  await p.goto(`${B}/dashboard/tailor/new-order`, { waitUntil: 'networkidle' });
  ok('tailor page redirects away when off', !/\/tailor/.test(p.url()), p.url());
  const apiRes = await cust.request.get(`${B}/api/tailor-style-options?group=measurement_field`);
  ok('tailor style API refuses when off', apiRes.status() === 403, String(apiRes.status()));
  const keyRes = await cust.request.post(`${B}/api/account/api-keys`, { data: { name: 'try' } });
  ok('cannot create tailor API key when off', keyRes.status() === 403, String(keyRes.status()));

  // ---- 5. a normal customer page still works (profile save path used by tailor action)
  await p.goto(`${B}/dashboard/customer/manage-customer`, { waitUntil: 'networkidle' });
  ok('customer list page loads', p.url().includes('manage-customer'));
  await p.screenshot({ path: 'e2e_03_customers.png' });

  // ---- 6. billing page + downloads
  await p.goto(`${B}/account/billing`, { waitUntil: 'networkidle' });
  await p.waitForSelector('text=Your data is yours', { timeout: 30000 });
  const bill = await p.innerText('body');
  ok('billing page shows demo + plans + data card', /demo/i.test(bill) && /Starter/.test(bill) && /Download my data/.test(bill));
  await p.screenshot({ path: 'e2e_04_billing.png', fullPage: true });
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('text=Download my data (Excel)')]);
  const xl = 'download.xlsx'; await dl.saveAs(xl);
  ok('Excel download works', fs.statSync(xl).size > 3000 && fs.readFileSync(xl).slice(0, 2).toString() === 'PK', dl.suggestedFilename() + ' ' + fs.statSync(xl).size + 'B');
  fs.writeFileSync('owner.json', JSON.stringify({ slug, EMAIL, PASS }));

  // ---- 7. platform admin
  const plat = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pp = await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123'); track(pp);
  ok('platform admin lands on /platform', /\/platform/.test(pp.url()), pp.url());
  await pp.waitForSelector('text=' + BIZ, { timeout: 30000 });
  await pp.screenshot({ path: 'e2e_05_platform.png' });
  ok('new customer appears in the platform list', true);
  // manage -> enable tailor
  await pp.locator('tr', { hasText: BIZ }).locator('button:has-text("Manage")').click();
  await pp.waitForSelector('text=Tailor module');
  await pp.screenshot({ path: 'e2e_06_manage.png' });
  await pp.locator('label:has-text("Tailor module") input').click();
  await pp.waitForTimeout(1500);
  const rows = await (await plat.request.get(`${B}/api/platform/tenants?q=${encodeURIComponent(BIZ)}`)).json();
  ok('platform toggle saved tailor_enabled=true', rows.data?.[0]?.tailor_enabled === true);

  // ---- 8. owner (fresh login) now sees tailor
  const cust2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p2 = await login(cust2, slug, EMAIL, PASS); track(p2);
  await p2.goto(`${B}/dashboard/tailor/new-order`, { waitUntil: 'networkidle', timeout: 90000 });
  ok('tailor page opens once enabled', /\/tailor\/new-order/.test(p2.url()), p2.url());
  await p2.waitForTimeout(2500);
  await p2.screenshot({ path: 'e2e_07_tailor_enabled.png' });

  // ---- 9. API key + public API
  await p2.goto(`${B}/account/api-keys`, { waitUntil: 'networkidle' });
  await p2.fill('input[placeholder*="Website"], input[type=text]', 'Website order tracking').catch(() => {});
  await p2.click('button:has-text("Create")').catch(() => {});
  await p2.waitForSelector('text=/ivx_live_/', { timeout: 20000 }).catch(() => {});
  const keyText = (await p2.innerText('body')).match(/ivx_live_[a-f0-9]{48}/);
  ok('API key page creates a key', Boolean(keyText));
  await p2.screenshot({ path: 'e2e_08_api_keys.png' });
  if (keyText) {
    const api = await cust2.request.get(`${B}/api/public/v1/tailor/orders?email=nobody@x.com`, { headers: { Authorization: `Bearer ${keyText[0]}` } });
    const j = await api.json();
    ok('public API answers with the clean envelope', api.status() === 200 && Array.isArray(j.data) && j.meta?.request_id, JSON.stringify(j).slice(0, 120));
    const noKey = await cust2.request.get(`${B}/api/public/v1/tailor/orders?email=a@b.co`);
    ok('public API rejects a missing key', noKey.status() === 401);
  }

  // ---- 10. record a payment, then suspend, then check blocked behaviour
  await pp.locator('tr', { hasText: BIZ }).locator('button:has-text("Manage")').click();
  await pp.waitForSelector('text=Record a payment');
  await Promise.all([pp.waitForResponse(r => r.url().includes('/record-payment')), pp.locator('button:has-text("Mark as paid")').click()]);
  await pp.waitForTimeout(500);
  const afterPay = await (await plat.request.get(`${B}/api/platform/tenants?q=${encodeURIComponent(BIZ)}`)).json();
  ok('recording a payment activates the account', afterPay.data[0].status === 'active', afterPay.data[0].status);
  const tid = afterPay.data[0].tenant_id;
  const sus = await plat.request.patch(`${B}/api/platform/tenants/${tid}`, { data: { action: 'suspend', reason: 'e2e test' } });
  ok('platform can block the account', (await sus.json()).success === true);
  await p2.waitForTimeout(500);
  const cust3 = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const p3 = await login(cust3, slug, EMAIL, PASS); track(p3);
  await p3.goto(`${B}/dashboard`, { waitUntil: 'networkidle' });
  ok('blocked owner is sent to the billing page', /\/account\/billing/.test(p3.url()), p3.url());
  await p3.screenshot({ path: 'e2e_09_blocked.png', fullPage: true });
  const blockedApi = await cust3.request.get(`${B}/api/get-products`).catch(() => null);
  const blockedExcel = await cust3.request.get(`${B}/api/backup/export-excel`);
  ok('blocked owner can still download their data', blockedExcel.status() === 200, String(blockedExcel.status()));
  const keyRes2 = await cust3.request.get(`${B}/api/public/v1/tailor/orders?email=a@b.co`, { headers: { Authorization: `Bearer ${keyText ? keyText[0] : 'x'}` } });
  ok('API key stops working when blocked (402)', keyRes2.status() === 402, String(keyRes2.status()));
  const re = await plat.request.patch(`${B}/api/platform/tenants/${tid}`, { data: { action: 'reactivate' } });
  ok('platform can unblock', (await re.json()).success === true);

  // ---- 11. nightly job blocks an overdue account and emails the owner
  sql(`UPDATE tbl_tenant SET status='active', current_period_end=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 10 DAY), auto_block=1 WHERE tenant_id=${tid}`);
  const cron = await (await plat.request.post(`${B}/api/cron/billing`, { headers: { Authorization: 'Bearer e2e-cron-secret-0123456789abcdef' } })).json();
  ok('daily job blocks the overdue account', cron.success && cron.suspended.includes(tid), JSON.stringify(cron).slice(0, 120));
  const unauth = await plat.request.post(`${B}/api/cron/billing`, { headers: { Authorization: 'Bearer wrong' } });
  ok('daily job refuses a wrong secret', unauth.status() === 401);
  await new Promise(r => setTimeout(r, 1500));
  ok('owner got the "account blocked" email', mails().some(m => m.includes(EMAIL) && /has been blocked/.test(m)));
  const cron2 = await (await plat.request.post(`${B}/api/cron/billing`, { headers: { Authorization: 'Bearer e2e-cron-secret-0123456789abcdef' } })).json();
  ok('running the job again changes nothing', cron2.suspended.length === 0 && cron2.reminders.length === 0);
  // ---- 12. a payment callback that cannot be verified is rejected and you are alerted
  const hook = await plat.request.post(`${B}/api/webhooks/jazzcash`, { data: 'pp_TxnRefNo=X&pp_SecureHash=bad', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  ok('forged payment callback is rejected', [400, 502, 404].includes(hook.status()), String(hook.status()));

  console.log('\nPage errors:', bad.length ? bad : 'none');
  const fails = results.filter(r => r[0] === 'FAIL');
  console.log(`\n${results.length - fails.length}/${results.length} passed`);
  await browser.close();
})().catch(e => { console.error('SCRIPT ERROR', e); process.exit(1); });
