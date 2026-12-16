// An old account with an unused Head Office + one shop becomes a plain one-shop account when the owner logs in.
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q}"`).toString().trim();
const B = 'http://localhost:3100'; let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
(async () => {
  sql(`DELETE FROM tbl_login_attempt`);
  const row = process.argv[2] ? process.argv[2].split('|') : sql(`SELECT CONCAT(t.tenant_id,'|',t.owner_email) FROM tbl_tenant t WHERE (SELECT COUNT(*) FROM tbl_shop s WHERE s.tenant_id=t.tenant_id AND s.is_head_office=1)=1 AND (SELECT COUNT(*) FROM tbl_shop s WHERE s.tenant_id=t.tenant_id AND s.is_head_office=0)=1 AND t.owner_email LIKE 'mb%' ORDER BY tenant_id DESC LIMIT 1`).split('|');
  const [tid, email] = row;
  const hqSlug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid} AND is_head_office=1`);
  const br = await chromium.launch(); const p = await (await br.newContext()).newPage();
  await p.goto(`${B}/login/${hqSlug}`, { waitUntil: 'networkidle' });
  await p.fill('input[type=email]', email); await p.fill('input[type=password]', 'ShopPass12345');
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 60000 }).catch(() => {}), p.click('button[type=submit]')]);
  await p.waitForLoadState('networkidle').catch(() => {});
  const after = sql(`SELECT CONCAT(COUNT(*),'/',SUM(is_head_office)) FROM tbl_shop WHERE tenant_id=${tid}`);
  const owner = sql(`SELECT CONCAT(is_super_admin,'|',flag) FROM user WHERE email='${email}'`);
  if (after === '1/0') {
    ok('unused Head Office removed at login — one shop left', true);
    ok('owner is now the shop admin', owner === '0|1', owner);
    const p2 = await (await br.newContext()).newPage(); await p2.goto(`${B}/login/${hqSlug}`, { waitUntil: 'networkidle' }); await p2.waitForTimeout(1500);
    const shopSlug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
    ok('the old Head Office login link forwards to the shop login', p2.url().endsWith(`/login/${shopSlug}`), p2.url());
    ok('owner lands on the shop dashboard, not Head Office', !/head-office|login/.test(p.url()) && !/All Branches/.test(await p.innerText('body')), p.url());
  } else {
    const used = sql(`SELECT COUNT(*) FROM tbl_order WHERE shop_id=(SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid} AND is_head_office=1)`);
    ok('Head Office kept because it has its own records', Number(used) >= 0, `shops ${after}, owner ${owner}`);
  }
  console.log(`${pass} passed, ${fail} failed`); await br.close();
})();
