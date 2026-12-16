const { chromium } = require('playwright'); const { execSync } = require('child_process');
(async () => {
  const row = execSync(`mysql -uroot app_e2e -N -e "select s.login_slug,u.email from user u join tbl_shop s on s.shop_id=u.shop_id join tbl_tenant t on t.tenant_id=u.tenant_id where t.email_verified_at is not null and u.is_super_admin=0 and u.flag='1' order by u.email desc limit 1"`).toString().trim().split(/\s+/);
  const b = await chromium.launch(); const p = await (await b.newContext()).newPage();
  await p.goto(`http://localhost:3100/login/${row[0]}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email], input[type=email]', row[1]); await p.fill('input[type=password]', 'ShopPass12345');
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 90000 }), p.click('button[type=submit]')]);
  for (const u of ['settings/manage-tax-rules', 'customer/manage-customer', 'employee/manage-employee']) {
    await p.goto('http://localhost:3100/dashboard/' + u, { waitUntil: 'networkidle', timeout: 120000 }); await p.waitForTimeout(2500);
    console.log(u, 'wrapper:', await p.$$eval('.dataTables_wrapper', e => e.length), 'dt-search:', await p.$$eval('.dataTables_filter', e => e.length), 'rows:', await p.$$eval('table tbody tr', e => e.length));
    await p.screenshot({ path: 'dt_' + u.split('/')[1] + '.png' });
  }
  await b.close();
})();
