const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q}"`).toString().trim();
const B = 'http://localhost:3100';
(async () => {
  sql(`DELETE FROM tbl_login_attempt`);
  const [tid, email] = (process.argv[2] || sql(`SELECT CONCAT(tenant_id,'|',owner_email) FROM tbl_tenant WHERE tenant_id=(SELECT MAX(tenant_id) FROM tbl_shop WHERE is_head_office=1)`)).split('|');
  const slugs = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`).split('\n');
  const br = await chromium.launch();
  for (const slug of slugs) {
    const p = await (await br.newContext()).newPage();
    const errs = []; p.on('console', m => m.type() === 'error' && errs.push(m.text().slice(0, 200)));
    await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle' });
    const before = (await p.innerText('body')).slice(0, 120).replace(/\n/g, ' | ');
    if (await p.$('input[type=email]')) {
      await p.fill('input[type=email]', email); await p.fill('input[type=password]', 'ShopPass12345');
      await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 20000 }).catch(() => {}), p.click('button[type=submit]')]);
      await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(2500);
    }
    console.log(slug, '→', p.url(), '\n  page:', before, '\n  now:', (await p.innerText('body')).slice(0, 160).replace(/\n/g, ' | '), errs.length ? '\n  errors: ' + errs.join(' ;; ') : '');
  }
  await br.close();
})();
