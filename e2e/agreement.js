const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q}"`).toString().trim();
(async () => {
  const [email, slug, plan] = sql(`SELECT t.owner_email, s.login_slug, p.plan_id FROM tbl_instalment_plan p JOIN tbl_shop s ON s.shop_id=p.shop_id JOIN tbl_tenant t ON t.tenant_id=s.tenant_id ORDER BY p.plan_id DESC LIMIT 1`).split('\t');
  sql(`UPDATE tbl_tenant t JOIN tbl_shop s ON s.tenant_id=t.tenant_id SET t.instalments_enabled=1 WHERE s.login_slug='${slug}'`);
  const b = await chromium.launch(); const c = await b.newContext({ viewport: { width: 1280, height: 900 } }); const p = await c.newPage();
  await p.goto('http://localhost:3100/login/' + slug, { waitUntil: 'networkidle' }); await p.fill('input[type=email],input[name=email]', email); await p.fill('input[type=password]', 'ShopPass12345');
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith('/login')), p.click('button[type=submit]')]);
  await p.goto('http://localhost:3100/dashboard/instalments/' + plan, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=print-agreement]');
  await p.evaluate(() => { window.print = () => { throw new Error('hold print view for the test') } }); // keep the print view open for the check
  await p.click('[data-testid=print-agreement]'); await p.waitForTimeout(800);
  await p.emulateMedia({ media: 'print' });
  await p.pdf({ path: 'agreement.pdf', format: 'A4', printBackground: true });
  await p.screenshot({ path: 'plan_after_fix.png' });
  await b.close();
})();
