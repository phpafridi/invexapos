const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push('pageerror ' + e.message)); p.on('console', m => m.type() === 'error' && errs.push('console ' + m.text().slice(0, 200)));
  for (const u of ['/', '/signup', '/login/platform']) {
    const r = await p.goto('http://localhost:3100' + u, { waitUntil: 'networkidle', timeout: 120000 });
    console.log(u, r.status(), (await p.title()), '| inputs:', await p.$$eval('input', els => els.map(e => e.name || e.id || e.type).join(',')));
    await p.screenshot({ path: 'probe' + u.replace(/\W/g, '_') + '.png' });
  }
  console.log(errs.slice(0, 8)); await b.close();
})();
