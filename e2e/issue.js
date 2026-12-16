const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q}"`).toString().trim();
(async()=>{ const [email,slug]=sql(`select u.email,s.login_slug from user u join tbl_shop s on s.shop_id=u.shop_id join tbl_tenant t on t.tenant_id=u.tenant_id where t.business_name like 'Demo%' and u.flag='1' order by t.tenant_id desc limit 1`).split(/\s+/);
 const tid=sql(`select tenant_id from user where email='${email}'`); sql(`UPDATE tbl_tenant SET status='trial', is_demo=1, trial_ends_at=UTC_TIMESTAMP()-INTERVAL 1 MINUTE WHERE tenant_id=${tid}`);
 const b=await chromium.launch(); const p=await (await b.newContext()).newPage(); const msgs=[];
 p.on('console',m=>{ if(['error','warning'].includes(m.type())) msgs.push(m.type()+': '+m.text().slice(0,400)) }); p.on('response',r=>{ if(r.status()===404) msgs.push('404 '+r.url()) }); p.on('pageerror',e=>msgs.push('pageerror: '+e.message));
 await p.goto('http://localhost:3100/login/'+slug,{waitUntil:'networkidle'}); await p.fill('input[type=email],input[name=email]',email); await p.fill('input[type=password]','ShopPass12345');
 await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')).catch(()=>{}),p.click('button[type=submit]')]); await p.waitForTimeout(5000);
 console.log(p.url()); console.log(msgs.join('\n')||'no console errors'); await b.close(); })();
