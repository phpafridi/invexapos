// FBR module, end to end in a real browser, against a fake FBR server (never touches FBR).
//   BASE_URL=http://localhost:3000 CRON_SECRET=... node e2e/fbr.js
const { chromium } = require('playwright');
const http = require('http'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100';
const CRON = process.env.CRON_SECRET || 'e2e-cron-secret-0123456789';
const stamp = Date.now(); const BIZ = 'Fbr' + stamp, EMAIL = `fbr${stamp}@shop.test`, PASS = 'ShopPass12345';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };

// fake FBR
let mode = 'ok', hits = [], seq = 0;
const fake = http.createServer((req, res) => { let raw = ''; req.on('data', c => raw += c); req.on('end', () => {
  hits.push({ auth: req.headers.authorization, body: JSON.parse(raw || '{}') });
  if (mode === 'down') { res.statusCode = 503; return res.end('busy'); }
  res.setHeader('content-type', 'application/json');
  const b = hits[hits.length - 1].body;
  if (typeof b.invoiceType === 'string') { // Digital Invoicing answer, as in PRAL spec 4.1.3
    const n = `0786909DI${1793000000000 + ++seq}`;
    return res.end(JSON.stringify({ invoiceNumber: n, dated: '2026-11-05 12:01:41', validationResponse: { statusCode: '00', status: 'Valid', error: '', invoiceStatuses: (b.items || []).map((_, i) => ({ itemSNo: String(i + 1), statusCode: '00', status: 'Valid', invoiceNo: `${n}-${i + 1}`, errorCode: '', error: '' })) } }));
  }
  res.end(JSON.stringify({ InvoiceNumber: `E2E-FBR-${900000 + ++seq}`, Code: '100', Response: 'ok' }));
}); });

async function login(ctx, slug, email, pass) {
  const p = await ctx.newPage();
  await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email], input[type=email]', email); await p.fill('input[type=password]', pass);
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 60000 }).catch(() => {}), p.click('button[type=submit]')]);
  await p.waitForLoadState('networkidle').catch(() => {});
  return p;
}

(async () => {
  await new Promise(r => fake.listen(9911, '127.0.0.1', r));
  const browser = await chromium.launch();
  const plat = await browser.newContext(); const pp = await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  const cr = await plat.request.post(`${B}/api/platform/tenants`, { data: { business_name: BIZ, owner_name: 'T', owner_email: EMAIL, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14 } });
  const crj = await cr.json(); ok('platform creates a customer (FBR off by default)', crj.success === true && crj.data?.fbr_enabled !== true, JSON.stringify(crj).slice(0, 100));
  const tid = Number(sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${BIZ}'`));
  ok('new customer has fbr_enabled = 0', sql(`SELECT fbr_enabled FROM tbl_tenant WHERE tenant_id=${tid}`) === '0');
  const slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid} LIMIT 1`); const shopId = Number(sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid} LIMIT 1`));

  // ---- off: closed
  const c1 = await browser.newContext(); let p = await login(c1, slug, EMAIL, PASS);
  const side0 = await p.innerText('.sidebar-menu').catch(() => '');
  ok('menu has no FBR item while off', !/FBR/i.test(await p.locator('.sidebar-menu').first().textContent().catch(() => '')) && !/FBR/i.test(side0));
  await p.goto(`${B}/dashboard/settings/fbr`, { waitUntil: 'networkidle' });
  ok('FBR page redirects away while off', !/settings\/fbr/.test(p.url()), p.url());
  const off = await c1.request.get(`${B}/api/fbr/settings`); ok('FBR settings API refuses while off', off.status() === 403, String(off.status()));

  // ---- the owner switches it on from the platform screen (real checkbox)
  await pp.goto(`${B}/platform`, { waitUntil: 'networkidle' });
  await pp.locator('tr', { hasText: BIZ }).locator('button:has-text("Manage")').click();
  await pp.waitForSelector('text=FBR (tax POS)');
  await Promise.all([pp.waitForResponse(r => r.request().method() === 'PATCH'), pp.locator('label:has-text("FBR (tax POS)") input').click()]);
  ok('platform checkbox saved fbr_enabled=1', sql(`SELECT fbr_enabled FROM tbl_tenant WHERE tenant_id=${tid}`) === '1');
  ok('the switch is written to the history', Number(sql(`SELECT COUNT(*) FROM tbl_subscription_event WHERE tenant_id=${tid} AND message LIKE 'FBR integration enabled'`)) === 1);

  // ---- customer: fresh login picks it up
  const c2 = await browser.newContext(); p = await login(c2, slug, EMAIL, PASS);
  ok('menu shows FBR (Tax POS) once on', /FBR/i.test(await p.locator('.sidebar-menu').first().textContent().catch(() => '')));
  await p.goto(`${B}/dashboard/settings/fbr`, { waitUntil: 'networkidle' }); await p.waitForSelector('text=FBR connection');
  ok('FBR settings page opens', /settings\/fbr/.test(p.url()));
  const field = (label) => p.locator(`.form-group:has(label:has-text("${label}")) input, .form-group:has(label:has-text("${label}")) select`).first();
  ok('Digital Invoicing is the default system', (await field('FBR system').inputValue()) === 'di');
  ok('no POS ID field for Digital Invoicing', (await p.locator('label:has-text("POS ID")').count()) === 0);
  await field('Security token').fill('tok-e2e-SECRET-1234');
  await field('Business name').fill('Fbr Test Traders');
  await field('NTN').fill('0786909');
  await field('Province').selectOption('Punjab');
  await field('Business address').fill('Mall Road, Lahore');
  await field('FBR address').fill('http://127.0.0.1:9911/di_data/v1/di/postinvoicedata_sb');
  await p.locator('label:has-text("Report this shop") input').check();
  await Promise.all([p.waitForResponse(r => r.url().includes('/api/fbr/settings') && r.request().method() === 'PUT'), p.click('button:has-text("Save settings")')]);
  await p.waitForSelector('text=/saved \\(/', { timeout: 15000 }).catch(() => {});
  const stored = sql(`SELECT token_enc FROM tbl_fbr_setting WHERE shop_id=${shopId}`);
  ok('token is stored encrypted, not as typed', stored.startsWith('v1.') && !stored.includes('SECRET'));
  const got = await (await c2.request.get(`${B}/api/fbr/settings`)).text();
  ok('settings API never returns the token', !got.includes('SECRET') && got.includes('1234'));
  ok('page shows only the last 4 characters', /••••••••1234/.test(await p.innerText('body')));
  const prod = await c2.request.put(`${B}/api/fbr/settings`, { data: { active: true, environment: 'production', seller_ntn: '0786909', seller_name: 'x', seller_province: 'Punjab', seller_address: 'y', token: '' } });
  const badNtn = await c2.request.put(`${B}/api/fbr/settings`, { data: { active: true, environment: 'sandbox', seller_ntn: '123', seller_name: 'x', seller_province: 'Punjab', seller_address: 'y' } });
  ok('an invalid NTN is refused', badNtn.status() === 400, (await badNtn.json()).error);
  ok('switching to live needs an explicit confirmation', prod.status() === 400, (await prod.json()).error?.slice(0, 60));
  const badUrl = await c2.request.put(`${B}/api/fbr/settings`, { data: { active: true, environment: 'sandbox', seller_ntn: '0786909', seller_name: 'x', seller_province: 'Punjab', seller_address: 'y', endpoint_url: 'http://evil.example/x' } });
  ok('a plain-http internet address is refused', badUrl.status() === 400);

  // ---- a real sale in the POS
  sql(`SET FOREIGN_KEY_CHECKS=0; INSERT INTO tbl_tax(tax_title,tax_rate,tax_type,tenant_id) VALUES ('GST18',18,1,${tid}); SET @t=LAST_INSERT_ID(); INSERT INTO tbl_category(category_name,tenant_id) VALUES ('Cat',${tid}); SET @c=LAST_INSERT_ID(); INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('FBRK1','FBR Kurta','',@c,'','FBRK1',@t,'pcs',${tid},1); SET @p=LAST_INSERT_ID(); INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@p,${shopId},300,500); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity) VALUES (@p,${shopId},50);`);
  async function sell() {
    await p.goto(`${B}/dashboard/order-process/new-order`, { waitUntil: 'networkidle' });
    await p.fill('input.pos-search', 'FBRK1'); await p.waitForSelector('.pos-dropdown-item', { timeout: 20000 });
    await p.click('.pos-dropdown-item'); await p.waitForTimeout(500);
    await p.fill('input.pos-paid-big', '1000'); await p.waitForTimeout(300);
    await p.click('button.pos-submit');
    await p.waitForSelector('text=/Sale completed/', { timeout: 30000 });
  }
  hits = []; await sell();
  await p.waitForTimeout(1500);
  let row = sql(`SELECT status, fbr_invoice_number, kind FROM tbl_fbr_invoice WHERE shop_id=${shopId} ORDER BY fbr_invoice_id DESC LIMIT 1`).split('\t');
  ok('sale was sent to FBR and accepted', row[0] === 'submitted' && /^0786909DI\d{13}$/.test(row[1]), row.join(' | '));
  const sent = hits[0]?.body || {};
  ok('FBR got the DI format with the shop token and seller profile', hits[0]?.auth === 'Bearer tok-e2e-SECRET-1234' && sent.invoiceType === 'Sale Invoice' && sent.sellerNTNCNIC === '0786909' && sent.sellerProvince === 'Punjab' && sent.scenarioId === 'SN002' && sent.items?.[0]?.rate === '18%' && sent.items?.[0]?.salesTaxApplicable === 90 && sent.items?.[0]?.totalValues === 590, JSON.stringify(sent).slice(0, 160));
  const orderId = Number(sql(`SELECT order_id FROM tbl_fbr_invoice WHERE shop_id=${shopId} ORDER BY fbr_invoice_id DESC LIMIT 1`));
  await p.screenshot({ path: 'fbr_01_after_sale.png' });

  // ---- invoice screen shows the fiscal number + QR
  await p.goto(`${B}/dashboard/order-process/invoice/${orderId}`, { waitUntil: 'networkidle' });
  await p.waitForSelector('text=/FBR Invoice No/', { timeout: 20000 }).catch(() => {});
  ok('invoice shows the FBR invoice number', new RegExp(row[1]).test(await p.innerText('body')));
  ok('invoice shows the FBR QR code', (await p.locator('img[alt="FBR invoice QR code"]').count()) === 1);
  ok('invoice shows the FBR Digital Invoicing logo', (await p.locator('img[alt="FBR Digital Invoicing System"]').count()) === 1);
  const qrBox = await p.locator('img[alt="FBR invoice QR code"]').boundingBox();
  ok('QR is printed 1 x 1 inch (96 css px)', qrBox && Math.round(qrBox.width) === 96 && Math.round(qrBox.height) === 96, JSON.stringify(qrBox));
  const logoRes = await c2.request.get(`${B}/fbr/di-logo.png`); ok('logo file is served', logoRes.status() === 200);
  await p.screenshot({ path: 'fbr_02_invoice.png' });

  // ---- FBR down: the sale still completes, then the cron job delivers it
  mode = 'down'; hits = []; await sell(); await p.waitForTimeout(1500);
  row = sql(`SELECT status, attempts FROM tbl_fbr_invoice WHERE shop_id=${shopId} ORDER BY fbr_invoice_id DESC LIMIT 1`).split('\t');
  ok('with FBR down the sale completes and waits in the queue', row[0] === 'pending' && row[1] === '1', row.join(' | '));
  const early = await (await c2.request.post(`${B}/api/cron/fbr`, { headers: { Authorization: `Bearer ${CRON}` } })).json();
  // (other test customers' invoices may be due in a shared test DB, so check THIS invoice, not the global count)
  const still = sql(`SELECT status, attempts FROM tbl_fbr_invoice WHERE shop_id=${shopId} ORDER BY fbr_invoice_id DESC LIMIT 1`).split('\t');
  ok('cron does not retry before the wait is over', early.success && still[0] === 'pending' && still[1] === '1', JSON.stringify(early) + ' ' + still.join('|'));
  mode = 'ok'; sql(`UPDATE tbl_fbr_invoice SET next_attempt_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE shop_id=${shopId} AND status='pending'`);
  const run = await (await c2.request.post(`${B}/api/cron/fbr`, { headers: { Authorization: `Bearer ${CRON}` } })).json();
  ok('cron delivers the waiting invoice', run.submitted >= 1 && sql(`SELECT status FROM tbl_fbr_invoice WHERE shop_id=${shopId} ORDER BY fbr_invoice_id DESC LIMIT 1`) === 'submitted', JSON.stringify(run));
  const noAuth = await c2.request.post(`${B}/api/cron/fbr`); ok('cron refuses callers without the secret', noAuth.status() === 401);

  // ---- the queue screen
  await p.goto(`${B}/dashboard/settings/fbr`, { waitUntil: 'networkidle' }); await p.waitForSelector('text=FBR invoices');
  await p.waitForSelector('text=Accepted', { timeout: 15000 });
  ok('queue screen lists both accepted invoices', (await p.locator('tbody tr').count()) >= 2);
  await p.screenshot({ path: 'fbr_03_settings.png', fullPage: true });

  // ---- another customer cannot see or touch it
  const other = await plat.request.post(`${B}/api/platform/tenants`, { data: { business_name: 'Other' + stamp, owner_name: 'T', owner_email: `other${stamp}@shop.test`, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, fbr_enabled: true } });
  const oslug = sql(`SELECT s.login_slug FROM tbl_shop s JOIN tbl_tenant t ON t.tenant_id=s.tenant_id WHERE t.business_name='Other${stamp}' LIMIT 1`);
  const c3 = await browser.newContext(); await login(c3, oslug, `other${stamp}@shop.test`, PASS);
  const list = await (await c3.request.get(`${B}/api/fbr/invoices`)).json();
  ok('another customer sees none of these invoices', list.success && list.data.length === 0, JSON.stringify(list).slice(0, 80));
  const theirs = sql(`SELECT fbr_invoice_id FROM tbl_fbr_invoice WHERE shop_id=${shopId} LIMIT 1`);
  const steal = await c3.request.post(`${B}/api/fbr/invoices`, { data: { id: Number(theirs) } });
  ok('another customer cannot retry someone else\'s invoice', steal.status() === 404, String(steal.status()));

  // ---- switched off again → closed again, and pending invoices keep waiting
  await pp.goto(`${B}/platform`, { waitUntil: 'networkidle' });
  await pp.locator('tr', { hasText: BIZ }).first().locator('button:has-text("Manage")').click();
  await pp.waitForSelector('text=FBR (tax POS)');
  await Promise.all([pp.waitForResponse(r => r.request().method() === 'PATCH'), pp.locator('label:has-text("FBR (tax POS)") input').click()]);
  ok('switching off is saved', sql(`SELECT fbr_enabled FROM tbl_tenant WHERE tenant_id=${tid}`) === '0');
  const after = await c2.request.get(`${B}/api/fbr/invoices`);
  await new Promise(r => setTimeout(r, 100));
  hits = []; mode = 'ok'; await sell().catch(() => {});
  ok('after switching off, new sales are no longer sent to FBR', hits.length === 0, `hits=${hits.length}`);

  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); fake.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
