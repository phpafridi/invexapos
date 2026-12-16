const { chromium } = require('playwright'); const fs = require('fs');
const B = process.env.BASE_URL || 'http://localhost:3100'; const results = [];
const ok = (n, c, x = '') => { results.push(c); console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
const stamp = Date.now(), EMAIL = `verify${stamp}@shop.test`, PASS = 'ShopPass12345';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext(); const p = await ctx.newPage();
  const before = fs.existsSync('mail') ? fs.readdirSync('mail').length : 0;
  await p.goto(`${B}/signup`, { waitUntil: 'networkidle', timeout: 120000 }); await p.waitForTimeout(3500);
  if (await p.$('[data-testid=bt-next]')) { await p.click('[data-testid=bt-clothes]'); if (await p.$('[data-testid=inst-no]')) await p.click('[data-testid=inst-no]'); await p.click('[data-testid=bt-next]'); } await p.fill('#em', EMAIL); await p.click('[data-testid=email-next]'); await p.waitForSelector('#bn', { timeout: 20000 }); await p.fill('#bn', 'Verify Shop ' + stamp);  await p.fill('#pw', PASS); await p.fill('#ph', '0311' + String(stamp).slice(-7));
  const [sr] = await Promise.all([p.waitForResponse(r => r.url().endsWith('/api/signup') && r.request().method() === 'POST'), p.click('button:has-text("Create account")')]);
  const slug = (await sr.json()).data.login_slug;
  await p.waitForSelector('text=Check your email', { timeout: 60000 });
  ok('signup asks the owner to check email', true); await p.screenshot({ path: 'e2e_10_check_email.png' });
  // 1. login before verifying must fail
  const lp = await ctx.newPage(); await lp.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await lp.fill('input[name=email], input[type=email]', EMAIL); await lp.fill('input[type=password]', PASS); await lp.click('button[type=submit]');
  await lp.waitForSelector('.alert', { timeout: 20000 }).catch(() => {});
  const err1 = await lp.innerText('body');
  await lp.screenshot({ path: 'e2e_11_login_refused.png' });
  await lp.waitForTimeout(500);
  ok('login is refused before the email is confirmed', /login/.test(lp.url()), lp.url());
  ok('and the owner is told why', /confirm your email/i.test(err1));
  // 2. the mail arrived with a link
  let mail = ''; for (let i = 0; i < 20 && !mail; i++) { const f = fs.existsSync('mail') ? fs.readdirSync('mail').sort() : []; if (f.length > before) mail = require('child_process').execSync(`python3 -c "import quopri,sys;sys.stdout.write(quopri.decodestring(open(sys.argv[1],'rb').read()).decode('utf8','replace'))" mail/${f[f.length - 1]}`).toString(); else await new Promise(r => setTimeout(r, 500)); }
  const link = (mail.match(/http:\/\/localhost:3100\/api\/signup\/verify\?token=[\w.%-]+/) || [])[0];
  ok('a confirmation email with a link was sent', Boolean(link) && mail.includes(EMAIL), link ? link.slice(0, 80) + '…' : mail.slice(0, 200));
  // 3. tampered link is rejected
  const bad = await ctx.request.get(link.replace(/.$/, c => c === 'a' ? 'b' : 'a'), { maxRedirects: 0 });
  ok('a tampered link is rejected', (bad.headers()['location'] || '').includes('verify=invalid'), bad.headers()['location']);
  // 4. real link works and lands on login
  await p.goto(link, { waitUntil: 'networkidle' });
  ok('the real link confirms and opens the login page', /\/login\/.+verified=1/.test(p.url()), p.url());
  await p.screenshot({ path: 'e2e_12_verified.png' });
  await p.fill('input[name=email], input[type=email]', EMAIL); await p.fill('input[type=password]', PASS);
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 60000 }).catch(() => {}), p.click('button[type=submit]')]);
  ok('after confirming, the owner can log in', /\/dashboard/.test(p.url()), p.url());
  // 5. resend never leaks which emails exist
  const r1 = await (await ctx.request.post(`${B}/api/signup/resend`, { data: { email: 'nobody-here@x.com' } })).json();
  const r2 = await (await ctx.request.post(`${B}/api/signup/resend`, { data: { email: EMAIL } })).json();
  ok('resend answers identically for unknown and known emails', r1.message === r2.message);
  // 6. welcome / reminder mail path: platform alert helper does not crash; blocked email
  console.log(`\n${results.filter(Boolean).length}/${results.length} passed`); await b.close();
})().catch(e => { console.error('SCRIPT ERROR', e.message.slice(0, 400)); process.exit(1); });
