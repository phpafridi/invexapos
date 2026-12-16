// Security: headers, forgot/reset password, password rules, lockout + unlock, two-step login, log out everywhere,
// session limit, maintenance mode, announcement, guided tours.
const { chromium } = require('playwright'); const { execSync } = require('child_process'); const fs = require('fs'); const crypto = require('crypto');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const mails = () => (fs.existsSync('mail') ? fs.readdirSync('mail').sort().map((f) => execSync(`python3 -c "import quopri,sys;sys.stdout.write(quopri.decodestring(open(sys.argv[1],'rb').read()).decode('utf8','replace'))" mail/${f}`).toString()) : []);
const B = process.env.BASE_URL || 'http://localhost:3100';
const stamp = Date.now(); let pass = 0, fail = 0; const PASS = 'ShopPass12345';
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32d = (s) => { let bits = 0, v = 0; const o = []; for (const c of s) { v = (v << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { o.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(o); };
const totp = (secret) => { const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = crypto.createHmac('sha1', b32d(secret)).update(m).digest(); const o = h[h.length - 1] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0'); };
async function login(ctx, slug, email, pw, otp) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw);
  await p.click('button[type=submit]');
  if (otp !== undefined) { await p.waitForSelector('[data-testid=otp-input]', { timeout: 20000 }); await p.fill('[data-testid=otp-input]', otp()); await p.click('button[type=submit]'); }
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 20000 }).catch(() => {});
  await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_platform_setting`);
  const plat = await br.newContext({ viewport: { width: 1300, height: 900 } }); const pp = await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  const setS = (values) => pp.request.patch(`${B}/api/platform/settings`, { data: { values } });
  try {
    // headers
    const r = await pp.request.get(`${B}/signup`);
    ok('security headers: no framing, no sniffing, referrer policy', r.headers()['x-frame-options'] === 'DENY' && r.headers()['x-content-type-options'] === 'nosniff' && /strict-origin/.test(r.headers()['referrer-policy'] || '') && !r.headers()['x-powered-by']);

    // a customer
    const NAME = `Safe Shop ${stamp}`, EM = `safe${stamp}@x.test`;
    await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: NAME, owner_name: 'Saad', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'superstore' } });
    const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${NAME}'`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);

    // password rule
    const weak = await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: `Weak ${stamp}`, owner_email: `weak${stamp}@x.test`, password: 'password123', plan_code: 'starter' } });
    ok('common password refused when creating an account', weak.status() >= 400 && /common|letters|characters/i.test(await weak.text()));

    // lockout + unlock
    await setS({ LOGIN_MAX_FAILURES_EMAIL: '3' });
    const lp = await (await br.newContext()).newPage();
    for (let k = 0; k < 3; k++) { await lp.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle' }); await lp.fill('input[name=email]', EM); await lp.fill('input[name=password]', 'WrongPass999'); await lp.click('button[type=submit]'); await lp.waitForTimeout(1200); }
    await lp.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle' }); await lp.fill('input[name=email]', EM); await lp.fill('input[name=password]', PASS); await lp.click('button[type=submit]'); await lp.waitForTimeout(1500);
    ok('after 3 wrong passwords (setting) even the right one is locked', /Too many failed login attempts/.test(await lp.content()));
    await pp.goto(`${B}/platform`, { waitUntil: 'networkidle' }); await pp.click('[data-testid=tab-security]');
    await pp.waitForSelector('[data-testid=unlock-email]', { timeout: 15000 }); await pp.click('[data-testid=unlock-email]'); await pp.waitForTimeout(800);
    ok('platform owner unlocked the account', sql(`SELECT COUNT(*) FROM tbl_login_attempt WHERE email='${EM}' AND success=0`) === '0');
    await pp.screenshot({ path: 'sec_01_platform_security.png', fullPage: true });

    // forgot / reset
    execSync('rm -f mail/*');
    const fp = await (await br.newContext()).newPage();
    await fp.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle' }); await fp.click('[data-testid=forgot-link]'); await fp.waitForURL(/forgot-password/);
    await fp.fill('#fe', EM); await fp.click('[data-testid=forgot-send]'); await fp.waitForSelector('[data-testid=forgot-msg]');
    const generic = await fp.locator('[data-testid=forgot-msg]').innerText();
    await fp.fill('#fe', `nobody${stamp}@x.test`); await fp.click('[data-testid=forgot-send]'); await fp.waitForTimeout(1200);
    ok('same answer for real and unknown emails (no account guessing)', (await fp.locator('[data-testid=forgot-msg]').innerText()) === generic);
    await fp.waitForTimeout(1500);
    const m = mails().find((x) => x.includes('reset-password?token='));
    const link = m && (m.match(/https?:\/\/\S+reset-password\?token=[A-Za-z0-9_-]+/) || [])[0];
    ok('reset link emailed', Boolean(link));
    ok('only a hash of the token is stored', link && !sql(`SELECT token_hash FROM tbl_password_reset ORDER BY created_at DESC LIMIT 1`).includes(link.split('token=')[1]));
    const owner = await br.newContext(); const op = await login(owner, slug, EM, PASS); // a session that must be logged out by the reset
    await fp.goto(link.replace(/^https?:\/\/[^/]+/, B), { waitUntil: 'networkidle' }); await fp.waitForSelector('#np');
    await fp.fill('#np', 'abc'); await fp.fill('#np2', 'abc');
    ok('weak new password: save button stays off', await fp.locator('[data-testid=reset-save]').isDisabled());
    const NEWPW = 'Karachi2026Safe';
    await fp.fill('#np', NEWPW); await fp.fill('#np2', NEWPW); await fp.click('[data-testid=reset-save]'); await fp.waitForSelector('text=Password changed');
    ok('password changed', sql(`SELECT password_changed_at IS NOT NULL FROM user WHERE email='${EM}'`) === '1');
    await fp.goto(link.replace(/^https?:\/\/[^/]+/, B), { waitUntil: 'networkidle' }); await fp.waitForTimeout(1500);
    ok('the link works only once', /no longer works/.test(await fp.content()));
    sql(`UPDATE user SET email='${EM}' WHERE email='${EM}'`);
    await op.waitForTimeout(61000); await op.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await op.waitForTimeout(4000);
    ok('old session logged out after the reset', !/\/dashboard/.test(op.url()), op.url());

    // two-step login
    const c2 = await br.newContext({ viewport: { width: 1300, height: 900 } }); const p2 = await login(c2, slug, EM, NEWPW);
    await p2.goto(`${B}/account/security`, { waitUntil: 'networkidle' });
    await p2.click('[data-testid=start-2fa]'); await p2.waitForSelector('[data-testid=totp-secret]');
    const secret = (await p2.locator('[data-testid=totp-secret]').innerText()).trim();
    await p2.fill('[data-testid=enable-code]', '000001'); await p2.click('[data-testid=enable-2fa]'); await p2.waitForSelector('[data-testid=sec-err]');
    ok('wrong code does not turn it on', sql(`SELECT two_factor_enabled FROM user WHERE email='${EM}'`) === '0');
    await p2.fill('[data-testid=enable-code]', totp(secret)); await p2.click('[data-testid=enable-2fa]'); await p2.waitForSelector('[data-testid=backup-codes]');
    const backup = (await p2.locator('[data-testid=backup-codes] span').first().innerText()).trim();
    ok('two-step login ON, secret stored encrypted', sql(`SELECT CONCAT(two_factor_enabled, LEFT(two_factor_secret,3)) FROM user WHERE email='${EM}'`) === '1v1.');
    await p2.screenshot({ path: 'sec_02_two_step.png', fullPage: true });
    const c3 = await br.newContext(); const p3 = await login(c3, slug, EM, NEWPW, () => '123456');
    await p3.waitForTimeout(1000);
    ok('login asks for the code; a wrong code is refused', /\/login\//.test(p3.url()) && /not right/.test(await p3.content()), p3.url());
    const c4 = await br.newContext(); const p4 = await login(c4, slug, EM, NEWPW, () => totp(secret));
    ok('login with the authenticator code works', /\/dashboard/.test(p4.url()), p4.url());
    const c5 = await br.newContext(); const p5 = await login(c5, slug, EM, NEWPW, () => backup);
    ok('backup code works once', /\/dashboard/.test(p5.url()));
    const c6 = await br.newContext(); const p6 = await login(c6, slug, EM, NEWPW, () => backup);
    ok('…and not twice', /\/login\//.test(p6.url()));
    sql(`DELETE FROM tbl_login_attempt WHERE email='${EM}' AND success=0`);

    // platform: log out all users of the customer
    await pp.request.patch(`${B}/api/platform/tenants/${tid}`, { data: { action: 'update', logout_all: true } });
    await p4.waitForTimeout(61000); await p4.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await p4.waitForTimeout(4000);
    ok('platform “Log out all users” logs the customer out', !/\/dashboard/.test(p4.url()));
    await pp.request.patch(`${B}/api/platform/tenants/${tid}`, { data: { action: 'update', reset_owner_2fa: true } });
    ok('platform reset the owner’s two-step login (lost phone)', sql(`SELECT two_factor_enabled FROM user WHERE email='${EM}'`) === '0');

    // required 2FA for owners
    await setS({ REQUIRE_2FA_OWNERS: 'true' });
    const c7 = await br.newContext(); const p7 = await login(c7, slug, EM, NEWPW);
    await p7.goto(`${B}/dashboard/order-process/new-order`, { waitUntil: 'networkidle' });
    ok('owners must set up two-step login first when required', /\/account\/security\?required=1/.test(p7.url()), p7.url());
    await setS({ REQUIRE_2FA_OWNERS: '' });

    // maintenance + announcement
    await setS({ MAINTENANCE_MODE: 'true', MAINTENANCE_MESSAGE: 'Upgrading — back at 3 pm', ANNOUNCEMENT: `Eid sale tips ${stamp}` });
    const c8 = await br.newContext(); const p8 = await (await c8.newPage()); await p8.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle' });
    await p8.fill('input[name=email]', EM); await p8.fill('input[name=password]', NEWPW); await p8.click('button[type=submit]'); await p8.waitForTimeout(3000);
    ok('maintenance: customers cannot log in, see the message', /Upgrading — back at 3 pm/.test(await p8.content()));
    const c9 = await br.newContext(); const p9 = await login(c9, 'platform', 'owner@platform.test', 'PlatformPass123');
    ok('maintenance: platform owner still works', /\/platform/.test(p9.url()));
    await setS({ MAINTENANCE_MODE: 'false' });
    const c10 = await br.newContext({ viewport: { width: 1300, height: 900 } }); const p10 = await login(c10, slug, EM, NEWPW);
    await p10.waitForSelector('[data-testid=announcement]', { timeout: 15000 }).catch(() => {});
    ok('announcement bar shown to customers', (await p10.locator('[data-testid=announcement]').innerText().catch(() => '')).includes(`Eid sale tips ${stamp}`));

    // session limit
    await setS({ SESSION_HOURS: '1' });
    sql(`UPDATE user SET session_version=session_version WHERE email='${EM}'`);
    // (time travel is not possible here; check the rule is read) 
    const sv = await (await pp.request.get(`${B}/api/platform/settings`)).json();
    ok('session limit setting saved', sv.data.settings.find((s) => s.key === 'SESSION_HOURS').value === '1');
    await setS({ SESSION_HOURS: '' });

    // guided tours (demo account)
    sql(`UPDATE tbl_tenant SET is_demo=1 WHERE tenant_id=${tid}`);
    const c11 = await br.newContext({ viewport: { width: 1300, height: 900 } }); const p11 = await login(c11, slug, EM, NEWPW);
    await p11.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await p11.waitForTimeout(500);
    await p11.waitForSelector('[data-testid=tour-title]', { timeout: 20000 }).catch(() => {});
    ok('demo: the dashboard tour starts by itself', (await p11.locator('[data-testid=tour-title]').innerText().catch(() => '')).includes('Welcome'));
    await p11.click('[data-testid=tour-next]'); await p11.waitForTimeout(700);
    ok('tour moves to the menu step', /Your menu/.test(await p11.locator('[data-testid=tour-title]').innerText()));
    await p11.screenshot({ path: 'sec_03_tour.png' });
    await p11.click('[data-testid=tour-skip]');
    await p11.goto(`${B}/dashboard/order-process/new-order`, { waitUntil: 'networkidle' }); await p11.waitForSelector('[data-testid=tour-title]', { timeout: 20000 }).catch(() => {});
    let titles = [];
    for (let k = 0; k < 12 && (await p11.locator('[data-testid=tour]').count()); k++) { titles.push(await p11.locator('[data-testid=tour-title]').innerText()); await p11.click('[data-testid=tour-next]'); await p11.waitForTimeout(600); }
    ok('New Sale tour walks through search → bill → money → Complete Sale', ['1. Find the product', '2. Your bill', '3. Money received', 'Complete Sale'].every((t) => titles.includes(t)), titles.join(' | '));
    await p11.reload({ waitUntil: 'networkidle' }); await p11.waitForTimeout(2500);
    ok('a finished tour does not start again by itself', (await p11.locator('[data-testid=tour]').count()) === 0);
    await p11.click('[data-testid=tour-help]'); await p11.waitForSelector('[data-testid=tour-title]');
    ok('Help button replays the tour', /Making a sale/.test(await p11.locator('[data-testid=tour-title]').innerText()));
  } finally {
    sql(`DELETE FROM tbl_platform_setting`); execSync('rm -f mail/*');
  }
  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); try { sql(`DELETE FROM tbl_platform_setting`) } catch {} process.exit(1); });
