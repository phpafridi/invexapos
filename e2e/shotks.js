const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q}"`).toString().trim();
(async () => {
  sql(`DELETE FROM tbl_login_attempt`);
  const EM = sql(`SELECT owner_email FROM tbl_tenant WHERE owner_email LIKE 'kr%' ORDER BY tenant_id DESC LIMIT 1`) ;
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='${EM}'`); const slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid} LIMIT 1`);
  const br = await chromium.launch(); const c = await br.newContext({ viewport: { width: 1366, height: 900 } });
  await c.addInitScript(() => { try { localStorage.setItem('invexa:tour:off', '1') } catch {} });
  const p = await c.newPage(); await p.goto(`http://localhost:3100/login/${slug}`, { waitUntil: 'networkidle' });
  await p.fill('input[name=email]', EM); await p.fill('input[name=password]', 'ShopPass12345'); await p.click('button[type=submit]'); await p.waitForURL(u => !u.pathname.startsWith('/login'));
  await p.goto('http://localhost:3100/dashboard/restaurant/ingredients', { waitUntil: 'networkidle' }); await p.waitForTimeout(6000);
  console.log('offline bar:', await p.locator('text=No internet connection').count());
  await p.screenshot({ path: process.argv[2] + '/ks.png', fullPage: true });
  await p.click('[data-testid=ks-add]'); await p.fill('[data-testid=ks-name]', 'Beef'); await p.fill('[data-testid=ks-cost]', '1800'); await p.fill('[data-testid=ks-opening]', '10'); await p.waitForTimeout(300);
  await p.screenshot({ path: process.argv[2] + '/ks_add.png' });
  await p.goto('http://localhost:3100/dashboard/settings/shops', { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  await p.screenshot({ path: process.argv[2] + '/ks_shops.png' });
  await br.close();
})();
