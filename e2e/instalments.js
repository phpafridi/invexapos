// Instalments end to end: switch on → sell on qist → receive → overdue + late fee + reminders → settings → switch off.
const { chromium } = require('playwright'); const { execSync } = require('child_process'); const fs = require('fs');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const mails = () => (fs.existsSync('mail') ? fs.readdirSync('mail').sort().map((f) => execSync(`python3 -c "import quopri,sys;sys.stdout.write(quopri.decodestring(open(sys.argv[1],'rb').read()).decode('utf8','replace'))" mail/${f}`).toString()) : []);
const B = process.env.BASE_URL || 'http://localhost:3100';
const CRON = process.env.CRON_SECRET || '';
const stamp = Date.now(); let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
const pk = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(d);
const today = pk(new Date()), plus = (n) => pk(new Date(Date.now() + n * 86400000));
async function login(ctx, slug, email, pw) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email], input[type=email]', email); await p.fill('input[type=password]', pw);
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 60000 }).catch(() => {}), p.click('button[type=submit]')]);
  await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
const menuText = (p) => p.locator('.sidebar-menu').first().textContent().catch(() => '');
(async () => {
  const br = await chromium.launch(); const plat = await br.newContext(); await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  const NAME = `Qist Electronics ${stamp}`, EM = `qe${stamp}@x.test`;
  await plat.request.post(`${B}/api/platform/tenants`, { data: { business_name: NAME, owner_name: 'Asif', owner_email: EM, owner_phone: '0300', password: 'ShopPass12345', plan_code: 'starter', trial_days: 14 } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${NAME}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  ok('new customers start with Instalments off', sql(`SELECT instalments_enabled FROM tbl_tenant WHERE tenant_id=${tid}`) === '0');
  let c = await br.newContext({ viewport: { width: 1300, height: 900 } }); let p = await login(c, slug, EM, 'ShopPass12345');
  ok('menu has no Instalments while off', !/Instalments/.test(await menuText(p)));
  await p.goto(`${B}/dashboard/instalments`, { waitUntil: 'networkidle' }); ok('instalment pages are closed while off', !/instalments/.test(p.url()), p.url());

  await plat.request.patch(`${B}/api/platform/tenants/${tid}`, { data: { action: 'update', instalments_enabled: true } });
  ok('switch-on is in the history', sql(`SELECT COUNT(*) FROM tbl_subscription_event WHERE tenant_id=${tid} AND message='Instalments module enabled'`) === '1');
  sql(`SET FOREIGN_KEY_CHECKS=0; INSERT INTO tbl_tax(tax_title,tax_rate,tax_type,tenant_id) VALUES ('GST18',18,1,${tid}); SET @t=LAST_INSERT_ID(); INSERT INTO tbl_category(category_name,tenant_id) VALUES ('TV',${tid}); SET @c=LAST_INSERT_ID(); INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('LED32','LED TV 32 inch','',@c,'','LED32',@t,'pcs',${tid},1); SET @p=LAST_INSERT_ID(); INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@p,${shop},8000,10000); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity) VALUES (@p,${shop},5);`);
  c = await br.newContext({ viewport: { width: 1300, height: 900 } }); p = await login(c, slug, EM, 'ShopPass12345');
  ok('menu shows Sales → Instalments once on', /Instalments/.test(await menuText(p)));

  // ---- new instalment sale
  await p.goto(`${B}/dashboard/instalments/new`, { waitUntil: 'networkidle' });
  await p.fill('[data-testid=ins-product-search]', 'LED'); await p.click('[data-testid=ins-product-option]');
  ok('cash price includes tax (10,000 + 18%)', /11,800/.test(await p.locator('[data-testid=cash-price]').innerText()));
  await p.fill('#b-name', 'Bilal Ahmed'); await p.fill('#b-phone', '0300 1234567'); await p.fill('#b-cnic', '35202-1234567-1'); await p.fill('#b-email', `bilal${stamp}@buyer.test`); await p.fill('#b-address', 'Gulberg, Lahore');
  await p.fill('#g-name', 'Usman Ali'); await p.fill('#g-phone', '0321 7654321'); await p.fill('#g-cnic', '35202-7654321-9');
  await p.fill('#t-down', '1800'); await p.fill('#t-markup', '10'); await p.fill('#t-count', '3'); await p.fill('#t-first', plus(1)); await p.fill('#t-late', '200');
  await p.waitForFunction(() => /12,800/.test(document.querySelector('[data-testid=total-payable]')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
  ok('preview: total payable 12,800 (10% markup on the 10,000 balance)', /12,800/.test(await p.locator('[data-testid=total-payable]').innerText()));
  ok('preview: 3 monthly instalments of 3,666', /3,666/.test(await p.locator('[data-testid=per-instalment]').innerText()) && (await p.locator('[data-testid=ins-preview] tbody tr').count()) === 3);
  await p.screenshot({ path: 'ins_01_new_sale.png', fullPage: true });
  await Promise.all([p.waitForURL(/\/dashboard\/instalments\/\d+/, { timeout: 30000 }), p.click('[data-testid=ins-save]')]);
  const planId = Number(p.url().match(/instalments\/(\d+)/)[1]);
  ok('saved and opened the plan page', planId > 0);
  const row = sql(`SELECT CONCAT(plan_no,'|',total_payable,'|',down_payment,'|',status,'|',order_id) FROM tbl_instalment_plan WHERE plan_id=${planId}`).split('|');
  ok('plan saved: INS-0001, 12,800 payable, 1,800 down, active', row[0] === 'INS-0001' && Number(row[1]) === 12800 && Number(row[2]) === 1800 && row[3] === 'active', row.join(' | '));
  ok('it is a real sale: order with payment method "instalment", stock went down', sql(`SELECT payment_method FROM tbl_order WHERE order_id=${row[4]}`) === 'instalment' && Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE shop_id=${shop} LIMIT 1`)) === 4);
  ok('schedule 3,666 / 3,666 / 3,668 with monthly dates', sql(`SELECT GROUP_CONCAT(CONCAT(amount,'@',due_date) ORDER BY seq) FROM tbl_instalment WHERE plan_id=${planId}`) === `3666.00@${plus(1)},3666.00@${sql(`SELECT DATE_ADD('${plus(1)}', INTERVAL 1 MONTH)`)},3668.00@${sql(`SELECT DATE_ADD('${plus(1)}', INTERVAL 2 MONTH)`)}`);
  ok('down payment receipt R0 recorded', sql(`SELECT CONCAT(receipt_no,'|',amount) FROM tbl_instalment_payment WHERE plan_id=${planId}`) === 'INS-0001-R0|1800.00');
  await p.waitForSelector('[data-testid=plan-balance]');
  ok('plan page shows balance 11,000', /11,000/.test(await p.locator('[data-testid=plan-balance]').innerText()));
  const wa = await p.locator('[data-testid=schedule] a[href^="https://wa.me/923001234567"]').first().getAttribute('href').catch(() => null);
  ok('WhatsApp reminder link goes to the buyer with the message', Boolean(wa) && decodeURIComponent(wa).includes('INS-0001') && decodeURIComponent(wa).includes('3,666'), (wa || '').slice(0, 80));
  ok('agreement and receipts can be printed', (await p.locator('[data-testid=print-agreement]').count()) === 1);
  await p.screenshot({ path: 'ins_02_plan.png', fullPage: true });

  // ---- overdue → recovery list → receive
  sql(`UPDATE tbl_instalment SET due_date='${plus(-5)}' WHERE plan_id=${planId} AND seq=1`);
  await p.goto(`${B}/dashboard/instalments`, { waitUntil: 'networkidle' }); await p.click('[data-testid=view-overdue]'); await p.waitForTimeout(800);
  const od = await p.locator('[data-testid=due-row]').allInnerTexts();
  ok('Overdue tab lists Bilal, 5 days late', od.length === 1 && /Bilal Ahmed/.test(od[0]) && /5 days late/.test(od[0]), od.join(' | ').replace(/\s+/g, ' '));
  await p.screenshot({ path: 'ins_03_recovery.png', fullPage: true });

  // daily job: late fee + reminder email
  fs.mkdirSync('mail', { recursive: true }); for (const f of fs.readdirSync('mail')) fs.unlinkSync('mail/' + f);
  const job = await (await c.request.post(`${B}/api/cron/instalments`, { headers: { Authorization: `Bearer ${CRON}` } })).json();
  ok('daily job adds the late fee (5 days late > 3 days grace)', job.success && job.lateFees >= 1 && sql(`SELECT late_fee FROM tbl_instalment WHERE plan_id=${planId} AND seq=1`) === '200.00', JSON.stringify(job));
  await p.waitForTimeout(1500);
  const rm = mails().find((m) => m.includes(`bilal${stamp}@buyer.test`));
  ok('buyer got an automatic overdue reminder email', Boolean(rm) && /INS-0001/.test(rm) && /3,866/.test(rm), (rm || '').slice(0, 60));
  const again = await (await c.request.post(`${B}/api/cron/instalments`, { headers: { Authorization: `Bearer ${CRON}` } })).json();
  ok('running the job again sends nothing twice', again.lateFees === 0 && sql(`SELECT last_reminder FROM tbl_instalment WHERE plan_id=${planId} AND seq=1`).startsWith('overdue'), JSON.stringify(again.reminders));
  ok('job refuses callers without the secret', (await c.request.post(`${B}/api/cron/instalments`)).status() === 401);

  await p.reload({ waitUntil: 'networkidle' }); await p.click('[data-testid=view-overdue]'); await p.waitForTimeout(800);
  ok('overdue amount now includes the late fee (3,866)', /3,866/.test(await p.locator('[data-testid=due-row]').first().innerText()));
  await p.click('[data-testid=receive-btn]'); await p.fill('[data-testid=receive-amount]', '5000');
  await p.click('[data-testid=receive-confirm]'); await p.waitForSelector('text=/Payment received/', { timeout: 15000 });
  ok('receive 5,000: #1 (with late fee) fully paid, rest to #2', sql(`SELECT GROUP_CONCAT(CONCAT(status,':',paid_amount) ORDER BY seq) FROM tbl_instalment WHERE plan_id=${planId}`) === 'paid:3866.00,partial:1134.00,due:0.00');
  ok('receipt R1 saved', sql(`SELECT receipt_no FROM tbl_instalment_payment WHERE plan_id=${planId} ORDER BY payment_id DESC LIMIT 1`) === 'INS-0001-R1');
  await p.reload({ waitUntil: 'networkidle' }); await p.click('[data-testid=view-overdue]'); await p.waitForTimeout(600);
  ok('nothing overdue any more', (await p.locator('[data-testid=due-row]').count()) === 0);

  // overpay refused, then pay off
  await p.goto(`${B}/dashboard/instalments/${planId}`, { waitUntil: 'networkidle' }); await p.click('[data-testid=plan-receive]');
  await p.fill('[data-testid=receive-amount]', '99999'); await p.click('[data-testid=receive-confirm]');
  await p.waitForSelector('text=/more than the remaining balance/', { timeout: 10000 }).catch(() => {});
  ok('cannot receive more than the balance', /more than the remaining balance \(PKR 6,200\)/.test(await p.innerText('body')));
  p.once('dialog', (d) => d.dismiss());
  await p.fill('[data-testid=receive-amount]', '6200'); await p.click('[data-testid=receive-confirm]'); await p.waitForTimeout(2000);
  ok('paid in full → plan Completed', sql(`SELECT status FROM tbl_instalment_plan WHERE plan_id=${planId}`) === 'completed');

  // ---- settings
  await p.goto(`${B}/dashboard/instalments/settings`, { waitUntil: 'networkidle' });
  await p.fill('input[placeholder^="https://your-sms"]', 'http://insecure.example/send?to={phone}&msg={message}'); await p.click('[data-testid=ins-settings-save]');
  await p.waitForSelector('text=/must start with https/', { timeout: 10000 }).catch(() => {});
  ok('SMS address must be https with {phone} and {message}', /must start with https|must contain \{phone\}/.test(await p.innerText('body')));
  await p.fill('input[placeholder^="https://your-sms"]', 'https://sms.example.pk/api/send?key=SECRETKEY123&to={phone}&msg={message}'); await p.click('[data-testid=ins-settings-save]');
  await p.waitForTimeout(1500);
  const enc = sql(`SELECT sms_url_enc FROM tbl_instalment_setting WHERE tenant_id=${tid}`);
  ok('SMS address saved encrypted (API key not stored readable)', enc.startsWith('v1.') && !enc.includes('SECRETKEY'));
  ok('settings page hides the API key', /key=••••/.test(await p.innerText('body')) && !(await p.innerText('body')).includes('SECRETKEY123'));
  await p.screenshot({ path: 'ins_04_settings.png', fullPage: true });

  // ---- another customer sees nothing
  const ON = `Other Qist ${stamp}`, OE = `oq${stamp}@x.test`;
  await plat.request.post(`${B}/api/platform/tenants`, { data: { business_name: ON, owner_name: 'O', owner_email: OE, owner_phone: '0300', password: 'ShopPass12345', plan_code: 'starter', trial_days: 14, instalments_enabled: true } });
  const oc = await br.newContext(); const op = await login(oc, sql(`SELECT s.login_slug FROM tbl_shop s JOIN tbl_tenant t ON t.tenant_id=s.tenant_id WHERE t.business_name='${ON}'`), OE, 'ShopPass12345');
  await op.goto(`${B}/dashboard/instalments/${planId}`, { waitUntil: 'networkidle' }); await op.waitForTimeout(1500);
  ok("another customer cannot open this plan", /Plan not found/.test(await op.innerText('body')) && !/Bilal/.test(await op.innerText('body')));

  // ---- switch off again
  await plat.request.patch(`${B}/api/platform/tenants/${tid}`, { data: { action: 'update', instalments_enabled: false } });
  c = await br.newContext(); p = await login(c, slug, EM, 'ShopPass12345');
  await p.goto(`${B}/dashboard/instalments`, { waitUntil: 'networkidle' });
  ok('switched off → closed again (data kept)', !/instalments/.test(p.url()) && sql(`SELECT COUNT(*) FROM tbl_instalment_plan WHERE plan_id=${planId}`) === '1');
  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
