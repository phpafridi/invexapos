// A Head Office must only ever see ITS OWN shops: dashboard totals, sales report, invoices, warranty search.
// Plus: paying no longer forces the Head Office; "Use my shop screens" removes an unused one; "Add a branch".
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100'; const stamp = Date.now(); let pass = 0, fail = 0; const PASS = 'ShopPass12345';
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
async function login(ctx, slug, email, pw = PASS) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw); await p.click('button[type=submit]');
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 30000 }).catch(() => {}); await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
const init = () => { try { localStorage.setItem('invexa:tour:off', '1'); localStorage.setItem('invexa:look', JSON.stringify({ theme: 'aurora', nav: 'sidebar' })) } catch {} };
(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const othersSales = Number(sql(`SELECT COUNT(*) FROM tbl_order WHERE order_status IN (2,4)`));
  const otherSerial = sql(`SELECT serial_no FROM tbl_order_details WHERE serial_no IS NOT NULL AND serial_no<>'' LIMIT 1`);
  ok('(setup) other customers have sales in this database', othersSales > 0, String(othersSales));
  const plat = await br.newContext(); const pp = await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  const EM = `hq${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: 'Quiet Shop', owner_name: 'Q', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'electronics' } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='${EM}'`);
  const slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  // pays for a 3-shop plan through the normal payment path
  await pp.request.patch(`${B}/api/platform/tenants/${tid}`, { data: { action: 'set_plan', plan_code: 'business' } });
  ok('(setup) account is on a multi-shop plan with a Head Office', sql(`SELECT COUNT(*) FROM tbl_shop WHERE tenant_id=${tid} AND is_head_office=1`) === '1');
  const hqSlug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid} AND is_head_office=1`);
  const c = await br.newContext({ viewport: { width: 1400, height: 900 } }); await c.addInitScript(init);
  const p = await login(c, hqSlug, EM);
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await p.waitForTimeout(3000);
  const body = await p.innerText('body');
  ok('Head Office dashboard: sales are 0 (no other customers’ sales)', /Sales \(all time\)\s*\n?\s*(Rs|PKR)\s*0\b/.test(body), (body.match(/Sales \(all time\)[^\n]*\n[^\n]*/) || [''])[0]);
  ok('…profit is 0 too', /Profit \(all time, before expenses\)\s*\n?\s*(Rs|PKR)\s*0\b/.test(body));
  ok('no eCommerce box any more', !/eCommerce/i.test(body));
  ok('plain wording: “All Branches”, not franchises', /All Branches/.test(body) && !/franchise/i.test(body));
  ok('one shop → offers to go back to the normal shop screens', (await p.locator('[data-testid=back-to-one-shop]').count()) === 1);
  // reports / lists
  await p.goto(`${B}/dashboard/order-process/manage-invoice`, { waitUntil: 'networkidle' }); await p.waitForTimeout(2500);
  const inv = await p.innerText('body');
  ok('sales history shows none of the other customers’ bills', !/INV-|ORD-/.test(inv.replace(/INV-\s*$/m, '')) || /No (data|records|invoices)/i.test(inv), inv.slice(0, 200).replace(/\n/g, ' | '));
  if (otherSerial) {
    await p.goto(`${B}/dashboard/order-process/warranty`, { waitUntil: 'networkidle' });
    await p.fill('[data-testid=serial-search]', otherSerial); await p.click('[data-testid=serial-go]'); await p.waitForTimeout(2000);
    ok('warranty check cannot find another customer’s IMEI', (await p.locator('[data-testid=wc-row]').count()) === 0);
  }
  const rep = await p.request.get(`${B}/dashboard/reports/sales-report`); ok('(sales report page opens)', rep.ok());
  // back to one shop
  p.on('dialog', (d) => d.accept());
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=back-to-one-shop]', { timeout: 20000 });
  await p.click('[data-testid=back-to-one-shop]'); await p.waitForURL(/\/login\//, { timeout: 20000 }).catch(() => {});
  ok('Head Office removed, owner back on the shop', sql(`SELECT COUNT(*) FROM tbl_shop WHERE tenant_id=${tid} AND is_head_office=1`) === '0' && sql(`SELECT CONCAT(u.is_super_admin,'|',s.login_slug) FROM User u JOIN tbl_shop s ON s.shop_id=u.shop_id WHERE u.email='${EM}'`) === `0|${slug}`);
  const c2 = await br.newContext({ viewport: { width: 1400, height: 900 } }); await c2.addInitScript(init);
  const p2 = await login(c2, slug, EM);
  await p2.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await p2.waitForTimeout(2500);
  ok('owner sees the normal shop dashboard again', !/All Branches/.test(await p2.innerText('body')));
  // paying again does not force a Head Office; the owner can add a branch when they want
  ok('menu offers “Add a shop / business” (plan allows 3 shops)', /Add a shop \/ business/.test(await p2.locator('ul.sidebar-menu').first().textContent()));
  await p2.goto(`${B}/dashboard/settings/shops`, { waitUntil: 'networkidle' }); await p2.waitForTimeout(1500);
  ok('Branches page shows “Add a branch”', /add a branch/i.test(await p2.innerText('body')));
  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
