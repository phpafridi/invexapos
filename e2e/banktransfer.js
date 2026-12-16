// Bank transfer: owner adds accounts → customer pays, uploads screenshot → owner confirms / rejects → customer emailed.
// Needs the fake mail server (smtp_sink.py) and two images next to this script: proof.png (a real PNG) and fake.png (text).
const { chromium } = require('playwright'); const { execSync } = require('child_process'); const fs = require('fs');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q}"`).toString().trim();
const mails = () => (fs.existsSync('mail') ? fs.readdirSync('mail').sort().map((f) => execSync(`python3 -c "import quopri,sys;sys.stdout.write(quopri.decodestring(open(sys.argv[1],'rb').read()).decode('utf8','replace'))" mail/${f}`).toString()) : []);
const B = process.env.BASE_URL || 'http://localhost:3100';
const stamp = Date.now(); let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
async function login(ctx, slug, email, pw) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email], input[type=email]', email); await p.fill('input[type=password]', pw);
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 60000 }).catch(() => {}), p.click('button[type=submit]')]);
  await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
(async () => {
  const br = await chromium.launch(); const plat = await br.newContext({ viewport: { width: 1280, height: 900 } });
  const pp = await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  sql(`DELETE FROM tbl_payment_account`);

  // ---- owner adds accounts (real form)
  await pp.click('button[role=tab]:has-text("Bank accounts")'); await pp.waitForSelector('text=+ Add account');
  ok('Bank accounts tab says nothing is set up yet', /No accounts yet/.test(await pp.innerText('body')));
  await pp.click('text=+ Add account');
  await pp.fill('#pa2', 'Meezan Bank'); await pp.fill('#pa3', 'Invexa Technologies'); await pp.fill('#pa4', '0101-0123456789'); await pp.fill('#pa5', 'PK36 MEZN 0001 0101 2345 6789'); await pp.fill('#pa6', 'Gulberg Branch, Lahore');
  await Promise.all([pp.waitForResponse((r) => r.url().includes('/payment-accounts') && r.request().method() === 'POST'), pp.click('button:has-text("Save account")')]);
  await pp.waitForTimeout(500);
  ok('bank account saved from the form (IBAN tidied)', sql(`SELECT iban FROM tbl_payment_account WHERE provider='Meezan Bank'`) === 'PK36MEZN0001010123456789');
  const bad = await (await plat.request.post(`${B}/api/platform/payment-accounts`, { data: { kind: 'bank', provider: 'X', account_title: 'Y', account_number: '1', iban: 'PK12' } })).json();
  ok('a wrong IBAN is refused', bad.success === false && /IBAN/.test(bad.error));
  await plat.request.post(`${B}/api/platform/payment-accounts`, { data: { kind: 'easypaisa', account_title: 'Imran Khan', account_number: '0345-1234567' } });
  await plat.request.post(`${B}/api/platform/payment-accounts`, { data: { kind: 'jazzcash', account_title: 'Old', account_number: '0300-0000000', is_active: false } });
  await pp.reload({ waitUntil: 'networkidle' }); await pp.click('button[role=tab]:has-text("Bank accounts")'); await pp.waitForTimeout(500);
  await pp.screenshot({ path: 'bank_01_accounts.png' });

  // ---- customer pays by transfer
  const NAME = `Hamza Shoes ${stamp}`, EM = `hz${stamp}@x.test`;
  await plat.request.post(`${B}/api/platform/tenants`, { data: { business_name: NAME, owner_name: 'Hamza', owner_email: EM, owner_phone: '0300', password: 'ShopPass12345', plan_code: 'starter', trial_days: 14 } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${NAME}'`); const slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  const cc = await br.newContext({ viewport: { width: 1280, height: 900 } }); let p = await login(cc, slug, EM, 'ShopPass12345');
  await p.goto(`${B}/account/billing`, { waitUntil: 'networkidle' });
  await p.click('label:has-text("Bank transfer")'); await p.click('button:has-text("Pay PKR")');
  await p.waitForSelector('[data-testid=transfer-card]');
  const cards = await p.locator('[data-testid=pay-account]').allInnerTexts();
  ok('customer sees the 2 active accounts (hidden one not shown)', cards.length === 2 && cards.some((c) => /Meezan Bank/.test(c) && /PK36MEZN/.test(c)) && cards.some((c) => /Easypaisa/.test(c)) && !cards.some((c) => /0300-0000000/.test(c)), cards.join(' | ').replace(/\s+/g, ' ').slice(0, 200));
  ok('copy buttons for account number, IBAN and reference', (await p.locator('[data-testid=transfer-card] button:has-text("Copy")').count()) >= 4);
  await p.screenshot({ path: 'bank_02_customer_pay.png', fullPage: true });
  const ref = sql(`SELECT reference FROM tbl_payment WHERE tenant_id=${tid} ORDER BY payment_id DESC LIMIT 1`);
  // a fake "image" is refused
  await p.setInputFiles('#proof', 'fake.png'); await p.click('button:has-text("Send screenshot")');
  await p.waitForSelector('text=/upload a screenshot \\(JPG, PNG/', { timeout: 15000 }).catch(() => {});
  ok('a text file named .png is refused', /upload a screenshot \(JPG, PNG/.test(await p.innerText('body')));
  fs.mkdirSync('mail', { recursive: true }); for (const f of fs.readdirSync('mail')) fs.unlinkSync('mail/' + f);
  await p.click('[data-testid=pay-account]:has-text("Easypaisa") input');
  await p.setInputFiles('#proof', 'proof.png'); await p.fill('#txn', 'TID ' + stamp);
  await p.click('button:has-text("Send screenshot")'); await p.waitForSelector('text=/screenshot was sent/', { timeout: 20000 }).catch(() => {});
  ok('customer is told it was sent and an email will follow', /screenshot was sent.*email you/.test(await p.innerText('body')));
  await p.locator(`[data-testid=pay-status-${ref}]:has-text("Waiting for confirmation")`).waitFor({ timeout: 15000 }).catch(() => {});
  ok('history shows "Waiting for confirmation"', /Waiting for confirmation/.test(await p.locator(`[data-testid=pay-status-${ref}]`).innerText()));
  ok('screenshot stored privately (not under /public)', !fs.existsSync('/home/claude/e2e_app/public/' + sql(`SELECT proof_file FROM tbl_payment WHERE reference='${ref}'`)) && sql(`SELECT proof_file FROM tbl_payment WHERE reference='${ref}'`).endsWith('.png'));
  ok('payment remembers the account they paid into', sql(`SELECT a.kind FROM tbl_payment p JOIN tbl_payment_account a ON a.payment_account_id=p.payment_account_id WHERE p.reference='${ref}'`) === 'easypaisa');
  await p.waitForTimeout(1500);
  const alert = mails().find((m) => /says they paid/.test(m));
  ok('you get an email "Payment screenshot to check"', Boolean(alert) && alert.includes('TID ' + stamp) && /Easypaisa/.test(alert));
  await p.screenshot({ path: 'bank_03_waiting.png', fullPage: true });

  // ---- who can see the screenshot
  const mine = await cc.request.get(`${B}/api/billing/proof/${ref}`); ok('customer can open their own screenshot', mine.status() === 200);
  const pv = await plat.request.get(`${B}/api/billing/proof/${ref}`); ok('you can open it (real PNG)', pv.status() === 200 && pv.headers()['content-type'] === 'image/png');
  const other = await br.newContext(); const OT = `Other Co ${stamp}`, OE = `oc${stamp}@x.test`;
  await plat.request.post(`${B}/api/platform/tenants`, { data: { business_name: OT, owner_name: 'O', owner_email: OE, owner_phone: '0300', password: 'ShopPass12345', plan_code: 'starter', trial_days: 14 } });
  await login(other, sql(`SELECT s.login_slug FROM tbl_shop s JOIN tbl_tenant t ON t.tenant_id=s.tenant_id WHERE t.business_name='${OT}'`), OE, 'ShopPass12345');
  ok('another customer cannot open it', (await other.request.get(`${B}/api/billing/proof/${ref}`)).status() === 404);
  ok('nobody logged out can open it', (await (await br.newContext()).request.get(`${B}/api/billing/proof/${ref}`)).status() === 401);

  // ---- owner confirms
  await pp.goto(`${B}/platform`, { waitUntil: 'networkidle' }); await pp.click('button[role=tab]:has-text("Payments")'); await pp.waitForTimeout(800);
  const row = pp.locator('tr', { hasText: ref });
  ok('Payments shows it as "to check" with a View screenshot button', /to check/.test(await row.innerText()) && (await row.locator('[data-testid=view-proof]').count()) === 1);
  await pp.screenshot({ path: 'bank_04_platform_payments.png' });
  for (const f of fs.readdirSync('mail')) fs.unlinkSync('mail/' + f);
  pp.once('dialog', (d) => d.accept());
  await Promise.all([pp.waitForResponse((r) => r.url().includes('/api/platform/payments') && r.request().method() === 'POST'), row.locator('button:has-text("Confirm")').click()]);
  await pp.waitForTimeout(1500);
  ok('confirm → payment paid and account active', sql(`SELECT status FROM tbl_payment WHERE reference='${ref}'`) === 'paid' && sql(`SELECT status FROM tbl_tenant WHERE tenant_id=${tid}`) === 'active');
  const conf = mails().find((m) => /We have received your payment/.test(m));
  ok('customer gets the "Payment received" email with receipt link', Boolean(conf) && conf.includes(EM) && /receipt\/I/.test(conf) && /active until/.test(conf), (conf || '').slice(0, 80));
  await p.reload({ waitUntil: 'networkidle' });
  ok('customer page now shows it paid with a receipt', /paid/.test(await p.locator(`[data-testid=pay-status-${ref}]`).innerText()) && /receipt/.test(await p.locator(`[data-testid=pay-status-${ref}]`).innerText()));

  // ---- the same transaction ID cannot be used again
  await p.click('label:has-text("Bank transfer")'); await p.click('button:has-text("Pay PKR")'); await p.waitForSelector('[data-testid=transfer-card]');
  await p.setInputFiles('#proof', 'proof.png'); await p.fill('#txn', 'TID ' + stamp); await p.click('button:has-text("Send screenshot")');
  await p.waitForSelector('text=/already used for payment/', { timeout: 15000 }).catch(() => {});
  ok('reusing a transaction ID is refused', /already used for payment/.test(await p.innerText('body')));
  await p.fill('#txn', ''); await p.click('button:has-text("Later")');

  // ---- second payment, rejected with a reason
  await p.click('label:has-text("Bank transfer")'); await p.click('button:has-text("Pay PKR")'); await p.waitForSelector('[data-testid=transfer-card]');
  const ref2 = sql(`SELECT reference FROM tbl_payment WHERE tenant_id=${tid} ORDER BY payment_id DESC LIMIT 1`);
  await p.setInputFiles('#proof', 'proof.png'); await p.click('button:has-text("Send screenshot")'); await p.waitForSelector('text=/screenshot was sent/');
  for (const f of fs.readdirSync('mail')) fs.unlinkSync('mail/' + f);
  await pp.reload({ waitUntil: 'networkidle' }); await pp.click('button[role=tab]:has-text("Payments")'); await pp.waitForTimeout(800);
  pp.once('dialog', (d) => d.accept('Amount not received in Easypaisa'));
  await Promise.all([pp.waitForResponse((r) => r.url().includes('/api/platform/payments') && r.request().method() === 'POST'), pp.locator('tr', { hasText: ref2 }).locator('button:has-text("Reject")').click()]);
  await pp.waitForTimeout(1500);
  ok('reject → status "rejected" with the reason saved', sql(`SELECT CONCAT(status,'|',reject_reason) FROM tbl_payment WHERE reference='${ref2}'`) === 'rejected|Amount not received in Easypaisa');
  const rej = mails().find((m) => /could not confirm your payment/i.test(m));
  ok('customer gets an email with the reason', Boolean(rej) && /Amount not received in Easypaisa/.test(rej));
  const noReason = await (await plat.request.post(`${B}/api/platform/payments`, { data: { action: 'reject', reference: ref2 } })).json();
  ok('rejecting needs a reason', noReason.success === false);
  await p.reload({ waitUntil: 'networkidle' });
  const st2 = await p.locator(`[data-testid=pay-status-${ref2}]`).innerText();
  ok('customer sees "not confirmed" and the reason', /not confirmed/.test(st2) && /Amount not received/.test(st2), st2.replace(/\s+/g, ' '));
  ok('account stays active from the first payment', sql(`SELECT status FROM tbl_tenant WHERE tenant_id=${tid}`) === 'active');

  // ---- come back later to upload
  await p.click('label:has-text("Bank transfer")'); await p.click('button:has-text("Pay PKR")'); await p.waitForSelector('[data-testid=transfer-card]');
  await p.click('button:has-text("Later")');
  const ref3 = sql(`SELECT reference FROM tbl_payment WHERE tenant_id=${tid} ORDER BY payment_id DESC LIMIT 1`);
  await p.reload({ waitUntil: 'networkidle' });
  await p.locator(`[data-testid=pay-status-${ref3}] button:has-text("Upload screenshot")`).click();
  await p.waitForSelector('[data-testid=transfer-card]');
  await p.setInputFiles('#proof', 'proof.png'); await p.click('button:has-text("Send screenshot")'); await p.waitForSelector('text=/screenshot was sent/');
  ok('"Upload screenshot" later on a pending transfer works', sql(`SELECT proof_file IS NOT NULL FROM tbl_payment WHERE reference='${ref3}'`) === '1');
  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
