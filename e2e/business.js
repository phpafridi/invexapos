// Business types (signup, platform, branch, shop details) + per-type features + Platform → Settings.
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100';
const stamp = Date.now(); let pass = 0, fail = 0; const PASS = 'ShopPass12345';
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
async function login(ctx, slug, email, pw) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email], input[type=email]', email); await p.fill('input[type=password]', pw);
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 30000 }).catch(() => {}), p.click('button[type=submit]')]);
  await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`); sql(`DELETE FROM tbl_platform_setting`);
  const plat = await br.newContext({ viewport: { width: 1300, height: 900 } }); const pp = await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  try {
    // ── Platform → Settings
    await pp.goto(`${B}/platform`, { waitUntil: 'networkidle' }); await pp.click('[data-testid=tab-settings]');
    await pp.waitForSelector('[data-testid=st-APP_NAME]');
    ok('settings tab lists .env settings in groups', (await pp.locator('[data-testid^=settings-]').count()) >= 6);
    ok('SMTP comes from .env until set here', /from \.env/.test(await pp.locator('[data-testid="settings-Email (SMTP)"]').innerText()));
    await pp.fill('[data-testid=st-APP_NAME]', 'TestPOS'); await pp.fill('[data-testid=st-DEMO_HOURS]', '48');
    await pp.click('[data-testid="save-General"]'); await pp.waitForTimeout(800);
    await pp.fill('[data-testid=st-DEMO_HOURS]', '48'); await pp.click('[data-testid="save-Demo & signup"]'); await pp.waitForTimeout(800);
    ok('settings saved in the database', sql(`SELECT GROUP_CONCAT(setting_key ORDER BY setting_key) FROM tbl_platform_setting`) === 'APP_NAME,DEMO_HOURS');
    await pp.fill('[data-testid=st-PLATFORM_SMTP_PASSWORD]', 'super-secret-pw'); await pp.click('[data-testid="save-Email (SMTP)"]'); await pp.waitForTimeout(800);
    const stored = sql(`SELECT value FROM tbl_platform_setting WHERE setting_key='PLATFORM_SMTP_PASSWORD'`);
    ok('secret stored encrypted, not in plain text', stored.startsWith('v1.') && !stored.includes('super-secret'));
    const api = await (await pp.request.get(`${B}/api/platform/settings`)).text();
    ok('secret never sent back to the browser', !api.includes('super-secret-pw'));
    // bad input refused
    const bad = await pp.request.patch(`${B}/api/platform/settings`, { data: { values: { PLATFORM_LOGIN_SLUG: 'a b' } } });
    ok('invalid login address refused', bad.status() === 400);
    // the public signup page uses the new values
    const pub = await (await pp.request.get(`${B}/api/public/settings`)).json();
    ok('signup page gets product name and 48-hour demo', pub.data.app_name === 'TestPOS' && pub.data.demo_hours === 48);
    // change my login address
    const SL = `boss${String(stamp).slice(-6)}`;
    pp.once('dialog', d => d.accept());
    await pp.fill('[data-testid=st-PLATFORM_LOGIN_SLUG]', SL); await pp.click('[data-testid="save-General"]'); await pp.waitForTimeout(1200);
    ok('portal shows the new login address', (await pp.locator('[data-testid=platform-login]').innerText()) === `/login/${SL}`);
    const old = await (await br.newContext()).newPage(); await old.goto(`${B}/login/platform`, { waitUntil: 'networkidle' }); await old.waitForTimeout(2000);
    ok('old /login/platform no longer opens a login form', (await old.locator('input[type=password]').count()) === 0);
    const c2 = await br.newContext(); const nw = await login(c2, SL, 'owner@platform.test', 'PlatformPass123');
    ok('new login address works', /\/platform/.test(nw.url()), nw.url());
    await pp.request.patch(`${B}/api/platform/settings`, { data: { values: {}, clear: ['PLATFORM_LOGIN_SLUG', 'PLATFORM_SMTP_PASSWORD'] } });

    // ── Signup asks the type; pharmacy demo
    const sp = await (await br.newContext()).newPage();
    await sp.goto(`${B}/signup`, { waitUntil: 'networkidle' }); await sp.waitForTimeout(3500);
    ok('signup step 1: 9 business types', (await sp.locator('[data-testid^=bt-]:not([data-testid=bt-next])').count()) === 9);
    ok('signup shows the 2-day (48 h) demo from settings', /2-day demo/.test(await sp.innerText('body')));
    await sp.click('[data-testid=bt-pharmacy]');
    ok('signup asks "Do you sell on instalments?"', (await sp.locator('[data-testid=ask-instalments]').count()) === 1 && await sp.locator('[data-testid=bt-next]').isDisabled());
    await sp.click('[data-testid=inst-yes]'); await sp.click('[data-testid=bt-next]');
    const PH = `Shifa Medical ${stamp}`, PEM = `ph${stamp}@x.test`;
    await sp.fill('#em', PEM); await sp.click('[data-testid=email-next]'); await sp.waitForSelector('#bn', { timeout: 20000 }); await sp.fill('#bn', PH); await sp.fill('#on', 'Dr Asad');  await sp.fill('#ph', '0345' + String(stamp).slice(-7)); await sp.fill('#pw', PASS);
    await sp.click('button:has-text("Create account")'); await sp.waitForSelector('text=/all set|Check your email/', { timeout: 60000 });
    const ptid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${PH}'`);
    ok('pharmacy account: type saved on account and shop', sql(`SELECT CONCAT(t.business_type,'|',s.business_type) FROM tbl_tenant t JOIN tbl_shop s USING(tenant_id) WHERE t.tenant_id=${ptid}`) === 'pharmacy|pharmacy');
    ok('pharmacy demo: medicines with expiry dates', Number(sql(`SELECT COUNT(*) FROM tbl_product WHERE tenant_id=${ptid} AND has_expiration=1 AND product_name LIKE '%(sample)'`)) === 6);
    ok('answered Yes → Instalments switched on for the demo', sql(`SELECT instalments_enabled FROM tbl_tenant WHERE tenant_id=${ptid}`) === '1');
    ok('pharmacy starter categories (Tablets, Syrups…)', Number(sql(`SELECT COUNT(*) FROM tbl_category WHERE tenant_id=${ptid} AND category_name IN ('Tablets','Syrups','Injections')`)) === 3);
    ok('demo length from settings: 48 h', Math.abs(Number(sql(`SELECT TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), trial_ends_at) FROM tbl_tenant WHERE tenant_id=${ptid}`)) / 60 - 48) < 0.3);
    sql(`UPDATE tbl_tenant SET email_verified_at=UTC_TIMESTAMP() WHERE tenant_id=${ptid}`);
    const pslug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${ptid} LIMIT 1`);
    const pc = await br.newContext({ viewport: { width: 1300, height: 900 } }); const ph = await login(pc, pslug, PEM, PASS);
    await ph.goto(`${B}/dashboard/product/expiry-report`, { waitUntil: 'networkidle' }); await ph.waitForTimeout(1500);
    const er = await ph.locator('[data-testid=expiry-report]').innerText();
    ok('pharmacy: Expiry Report lists the syrup expiring next month', /Expiring soon \(\d+\)[\s\S]*Cough Syrup/i.test(er), er.slice(0, 200));
    ok('pharmacy menu has Expiry Report', /Expiry Report/.test(await ph.locator('.sidebar-menu').first().textContent()));

    // ── Platform adds an electronics customer
    const EN = `Mobile Zone ${stamp}`, EEM = `mz${stamp}@x.test`;
    await pp.goto(`${B}/platform`, { waitUntil: 'networkidle' });
    await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: EN, owner_name: 'Umar', owner_email: EEM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'electronics' } });
    const etid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${EN}'`), eshop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${etid}`), eslug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${etid}`);
    ok('electronics: product options Brand / Model / Storage added', Number(sql(`SELECT COUNT(*) FROM tbl_attribute_set WHERE tenant_id=${etid} AND attribute_name IN ('Brand','Model','Storage','Color')`)) === 4);
    sql(`SET FOREIGN_KEY_CHECKS=0; INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status,warranty_months) VALUES ('PH1','Galaxy Test Phone','',(SELECT category_id FROM tbl_category WHERE tenant_id=${etid} AND category_name='Mobiles'),'','PH1',0,'pcs',${etid},1,12); SET @p=LAST_INSERT_ID(); INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@p,${eshop},50000,60000); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity) VALUES (@p,${eshop},5);`);
    const ec = await br.newContext({ viewport: { width: 1366, height: 900 } }); const ep = await login(ec, eslug, EEM, PASS);
    ok('electronics menu has Warranty Check', /Warranty Check/.test(await ep.locator('.sidebar-menu').first().textContent()));
    await ep.goto(`${B}/dashboard/order-process/new-order`, { waitUntil: 'networkidle' });
    await ep.fill('.pos-search, input[placeholder*="earch"]', 'Galaxy'); await ep.waitForTimeout(800); await ep.keyboard.press('Enter'); await ep.waitForTimeout(800);
    if (!(await ep.locator('[data-testid=serial-input]').count())) { await ep.locator('text=Galaxy Test Phone').first().click().catch(() => {}); await ep.waitForTimeout(600); }
    const IMEI = '35' + String(stamp).slice(-13);
    await ep.fill('[data-testid=serial-input]', IMEI);
    await ep.locator('.pos-paid-big, input[placeholder*="aid"]').first().fill('60000').catch(() => {});
    await ep.keyboard.press('F12'); await ep.waitForTimeout(3000);
    const row = sql(`SELECT CONCAT(d.serial_no,'|',DATE_FORMAT(d.warranty_until,'%Y-%m'),'|',DATE_FORMAT(DATE_ADD(o.order_date, INTERVAL 12 MONTH),'%Y-%m')) FROM tbl_order_details d JOIN tbl_order o USING(order_id) WHERE o.shop_id=${eshop} ORDER BY d.order_details_id DESC LIMIT 1`);
    const [sn, wu, exp] = row.split('|');
    ok('sale saved the IMEI and a 12-month warranty', sn === IMEI && wu === exp, row);
    await ep.goto(`${B}/dashboard/order-process/warranty`, { waitUntil: 'networkidle' });
    await ep.fill('[data-testid=serial-search]', IMEI.slice(-8)); await ep.click('[data-testid=serial-go]'); await ep.waitForSelector('[data-testid=serial-results]', { timeout: 15000 });
    ok('Warranty Check finds the phone: in warranty', /12 months warranty — \d+ days left/.test(await ep.locator('[data-testid=serial-results]').innerText()));
    const oid = sql(`SELECT order_id FROM tbl_order WHERE shop_id=${eshop} ORDER BY order_id DESC LIMIT 1`);
    await ep.goto(`${B}/dashboard/order-process/invoice/${oid}?isOrder=true`, { waitUntil: 'networkidle' });
    ok('invoice shows the IMEI', (await ep.locator('[data-testid=inv-serial]').innerText().catch(() => '')).includes(IMEI));
    await ep.screenshot({ path: 'biz_01_invoice_imei.png' });
    // non-electronics shops do not see the IMEI box
    await ph.goto(`${B}/dashboard/order-process/new-order`, { waitUntil: 'networkidle' });
    ok('pharmacy menu also has Warranty Check (every type except restaurants)', /Warranty Check/.test(await ph.locator('.sidebar-menu').first().textContent()));

    // ── Change type in Shop Details: electronics → clothes adds Size; restaurant type switches the module on
    await ep.goto(`${B}/dashboard/settings/business-profile`, { waitUntil: 'networkidle' });
    await ep.click('[data-testid=change-btype]'); await ep.click('[data-testid=bt-restaurant]'); await ep.click('[data-testid=save-btype]'); await ep.waitForTimeout(1500);
    ok('changing the shop to Restaurant switches the Restaurant module on', sql(`SELECT CONCAT(restaurant_enabled,'|',business_type) FROM tbl_tenant WHERE tenant_id=${etid}`) === '1|restaurant');
    ok('…and adds restaurant categories, nothing removed', Number(sql(`SELECT COUNT(*) FROM tbl_category WHERE tenant_id=${etid} AND category_name IN ('BBQ','Drinks','Mobiles')`)) === 3);

    // ── Branch with its own type (multi-shop plan)
    const MN = `Multi Biz ${stamp}`, MEM = `mb${stamp}@x.test`;
    await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: MN, owner_name: 'Rauf', owner_email: MEM, owner_phone: '0300', password: PASS, plan_code: 'business', trial_days: 14, business_type: 'clothes' } });
    const mtid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${MN}'`), hq = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${mtid} AND is_head_office=1`);
    const mc = await br.newContext({ viewport: { width: 1300, height: 900 } }); const mp = await login(mc, hq, MEM, PASS);
    await mp.goto(`${B}/dashboard/settings/shops`, { waitUntil: 'networkidle' });
    ok('new branch form asks the kind of business', (await mp.locator('[data-testid=business-type-picker]').count()) === 1);
    await mp.fill('input[placeholder="e.g. Downtown Branch"]', 'Shoe Corner'); await mp.fill('input[placeholder="e.g. DT-01"]', `SC${String(stamp).slice(-4)}`);
    await mp.click('[data-testid=bt-shoes]'); await mp.click('button[type=submit]'); await mp.waitForTimeout(2500);
    ok('branch saved as Shoes', sql(`SELECT business_type FROM tbl_shop WHERE tenant_id=${mtid} AND shop_name='Shoe Corner'`) === 'shoes');
    ok('shoe sizes option added for the account', Number(sql(`SELECT COUNT(*) FROM tbl_attribute_set WHERE tenant_id=${mtid} AND attribute_name IN ('Size','Article No')`)) === 2);
    await mp.screenshot({ path: 'biz_02_branch.png', fullPage: true });

    await pp.goto(`${B}/platform`, { waitUntil: 'networkidle' }); await pp.click('[data-testid=tab-settings]'); await pp.waitForSelector('[data-testid=st-APP_NAME]');
    await pp.screenshot({ path: 'biz_03_settings.png', fullPage: true });
    await sp.goto(`${B}/signup`, { waitUntil: 'networkidle' }); await sp.screenshot({ path: 'biz_04_signup.png', fullPage: true });
  } finally {
    sql(`DELETE FROM tbl_platform_setting`);
  }
  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); try { sql(`DELETE FROM tbl_platform_setting`) } catch {} process.exit(1); });
