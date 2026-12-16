const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q}"`).toString().trim();
const B = 'http://localhost:3100';
(async () => {
  sql(`DELETE FROM tbl_login_attempt`);
  const EM = sql(`SELECT owner_email FROM tbl_tenant WHERE owner_email LIKE 'prn.%' ORDER BY tenant_id DESC LIMIT 1`);
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='${EM}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  const br = await chromium.launch(); const c = await br.newContext({ viewport: { width: 1400, height: 1000 } });
  await c.addInitScript(() => { try { localStorage.setItem('invexa:tour:off', '1') } catch {} ; window.__printed = []; window.open = function () { const b = []; return { document: { write: h => b.push(h), close: () => window.__printed.push(b.join('')) }, focus() {}, print() {}, close() {} } } });
  const p = await c.newPage(); const errs = []; p.on('console', m => m.type() === 'error' && errs.push(m.text().slice(0, 300))); p.on('pageerror', e => errs.push('PAGEERR ' + e.message)); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle' });
  await p.fill('input[name=email]', EM); await p.fill('input[name=password]', 'ShopPass12345'); await p.click('button[type=submit]'); await p.waitForURL(u => !u.pathname.startsWith('/login')); 
  await p.goto(`${B}/dashboard/settings/printer-settings`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1200);
  await p.screenshot({ path: process.argv[2] + '/prn_settings.png', fullPage: true });
  const oid = sql(`SELECT MAX(order_id) FROM tbl_order WHERE shop_id=${shop}`);
  await p.goto(`${B}/dashboard/order-process/invoice/${oid}`, { waitUntil: 'networkidle' }); await p.click('[data-testid=print-invoice]'); await p.waitForTimeout(2000);
  const inv = (await p.evaluate(() => window.__printed)).pop();
  await p.click('text=Print Receipt'); await p.waitForTimeout(2500);
  const rec = (await p.evaluate(() => window.__printed)).pop();
  for (const [n, h] of [['inv', inv], ['rec', rec]]) { const q = await c.newPage(); await q.setViewportSize({ width: 260, height: 900 }); await q.setContent(h); await q.waitForTimeout(800); await q.screenshot({ path: `${process.argv[2]}/prn_${n}.png`, fullPage: true }); }
  console.log('ERRORS', JSON.stringify(errs, null, 1));
  await br.close();
})();
