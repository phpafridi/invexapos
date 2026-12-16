const { chromium } = require('playwright'); const fs = require('fs');
const { slug, EMAIL, PASS } = JSON.parse(fs.readFileSync('owner.json'));
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext(); const p = await ctx.newPage();
  await p.goto(`http://localhost:3100/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email], input[type=email]', EMAIL); await p.fill('input[type=password]', PASS);
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login')), p.click('button[type=submit]')]);
  p.on('pageerror', e => console.log('PAGEERR', e.message.slice(0, 1500))); p.on('console', m => { const t = m.text(); if (/hydrat|didn't match|tree/i.test(t)) console.log(t.slice(0, 1800)); });
  await p.goto('http://localhost:3100/dashboard', { waitUntil: 'networkidle', timeout: 120000 }); await p.waitForTimeout(2000);
  await b.close();
})();
