const { chromium } = require('playwright'); const fs = require('fs');
const { execSync } = require('child_process');
(async () => {
  const row = execSync(`mysql -uroot app_e2e -N -e "select s.login_slug,u.email from user u join tbl_shop s on s.shop_id=u.shop_id join tbl_tenant t on t.tenant_id=u.tenant_id where t.email_verified_at is not null and u.is_super_admin=0 and u.flag='1' order by u.email desc limit 1"`).toString().trim().split(/\s+/);
  execSync(`H=$(node -e "require('bcrypt').hash('ShopPass12345',10).then(h=>console.log(h))"); mysql -uroot app_e2e -e "update user set password='$H' where email='${row[1]}'"`, { shell: '/bin/bash' });
  const b = await chromium.launch(); const p = await (await b.newContext()).newPage();
  await p.goto(`http://localhost:3100/login/${row[0]}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email], input[type=email]', row[1]); await p.fill('input[type=password]', 'ShopPass12345');
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 90000 }), p.click('button[type=submit]')]);
  const msgs = [];
  p.on('pageerror', e => msgs.push(e.message + ' || STACK ' + String(e.stack).split('\n').slice(0,30).join(' | '))); p.on('console', m => { if (/hydrat|mismatch|didn't match/i.test(m.text())) msgs.push('C:' + m.text()); });
  await p.goto(process.argv[2] || 'http://localhost:3100/dashboard', { waitUntil: 'networkidle', timeout: 120000 }); await p.waitForTimeout(3000);
  const m = msgs.find(x => /Hydration/.test(x)); console.log(m ? m.slice(m.indexOf('...')) : 'no hydration error'); 
  msgs.filter(x => !/Hydration failed/.test(x)).forEach(x => console.log('MSG:', x.slice(0, 2200), '\n----'));
  await b.close();
})();
