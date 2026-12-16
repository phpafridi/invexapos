// Staff permissions only for this business · a staff account with nothing ticked gets nothing ·
// secure delete (permission + typed "delete" + reason + Activity Log + no bulk wiping).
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
const toasts = (p) => p.locator('[data-sonner-toast]').allInnerTexts().then(a => a.join(' | ')).catch(() => '');
(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const plat = await br.newContext(); const pp = await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  const EM = `sd${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: 'Karahi House', owner_name: 'Bilal', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'restaurant' } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='${EM}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  const c = await br.newContext({ viewport: { width: 1366, height: 900 } }); await c.addInitScript(init);
  const p = await login(c, slug, EM);

  // ── 1. Add staff: only what a restaurant has
  await p.goto(`${B}/dashboard/employee/add-employee`, { waitUntil: 'networkidle' }); await p.waitForTimeout(2500);
  const form = await p.locator('body').innerText();
  ok('restaurant staff form offers Restaurant, Money, Wastage…', /\nRestaurant\n/.test(form) && /\nMoney\n/.test(form) && /\nWastage\n/.test(form));
  await p.locator('div', { has: p.locator('label', { hasText: /^Restaurant$/ }) }).last().locator('input[type=checkbox]').first().check(); await p.waitForTimeout(500);
  const formR = await p.locator('body').innerText();
  ok('…ticking Restaurant shows Tables, Rider App, Purchases, Delete Purchase Invoice', /Tables & Orders/.test(formR) && /Rider App/.test(formR) && /Purchases & Suppliers/.test(formR) && /Delete Purchase Invoice/.test(formR));
  ok('…and NOT Tailor, Instalments, Warehouse or Franchises', !/Tailor Order/.test(form) && !/Instalment Sale/.test(form) && !/\nTailor\n|\nInstalments\n|\nWarehouse\n|\nBakery\n|\nManage Purchase\n|\nProduct\n/.test(form), form.match(/\n(Tailor|Instalments|Warehouse|Bakery|Manage Purchase|Product)\n/g)?.join(','));
  ok('…and not the shop-style New Order / Manage Purchase (restaurants sell from Tables)', !/New Order\b/.test(form.replace(/New Order Process/g, '')) && !/New Purchase\b/.test(form));
  // staff must get at least one permission
  await p.locator('div', { has: p.locator('label', { hasText: /^Restaurant$/ }) }).last().locator('input[type=checkbox]').first().uncheck();
  await p.fill('input[name=name]', 'Empty Staff'); await p.fill('input[name=email]', `none${stamp}@x.test`); await p.fill('input[name=password]', 'Waiter#Pass2026x');
  await p.click('button[type=submit]'); await p.waitForTimeout(1500);
  ok('saving a staff member with nothing ticked is refused', sql(`SELECT COUNT(*) FROM User WHERE email='none${stamp}@x.test'`) === '0' && /at least one permission/i.test(await toasts(p)));

  // the server drops anything this business doesn't offer
  const W = `wt${stamp}@x.test`;
  const r = await p.evaluate(async ({ W }) => { const f = new FormData(); f.append('name', 'Waiter Wali'); f.append('email', W); f.append('password', 'Waiter#Pass2026x'); f.append('user_type', '0');
    f.append('menus', JSON.stringify(['/dashboard/restaurant/waiter', '/dashboard/tailor/new-order', '/dashboard/instalments/new', '/dashboard/settings/shops', 'action:delete-customer']));
    return (await fetch('/api/create-user', { method: 'POST', body: f })).json() }, { W });
  const roles = sql(`SELECT GROUP_CONCAT(menu_name ORDER BY menu_name) FROM user_role WHERE email='${W}'`);
  ok('server keeps only allowed permissions (Tailor / Instalments / Franchises dropped)', r.success && roles === '/dashboard/restaurant/waiter,action:delete-customer', roles);
  const r2 = await p.evaluate(async ({ W }) => { const f = new FormData(); f.append('name', 'X'); f.append('email', 'x' + W); f.append('password', 'Waiter#Pass2026x'); f.append('user_type', '7'); f.append('menus', '[]'); return (await fetch('/api/create-user', { method: 'POST', body: f })).json() }, { W });
  ok('a made-up user type is saved as plain staff, never admin', r2.success && sql(`SELECT flag FROM User WHERE email='x${W}'`) === '0');

  // a staff account with NO permissions (older data) sees nothing — not everything
  const zc = await br.newContext({ viewport: { width: 1366, height: 900 } }); await zc.addInitScript(init);
  const zp = await login(zc, slug, `x${W}`, 'Waiter#Pass2026x');
  await zp.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }).catch(() => {}); await zp.waitForTimeout(1500);
  const zmenu = (await zp.locator('ul.sidebar-menu').first().innerText().catch(() => '')) || '';
  ok('staff with nothing ticked gets no menus (was: everything)', /no-access/.test(zp.url()) || !/Tables & Orders|Expenses|Manage Customer|Employee/.test(zmenu), zp.url());
  const zr = await zp.request.delete(`${B}/api/ledger/1?reason=testing`);
  ok('…and cannot delete through the API', zr.status() === 403 || zr.status() === 404);

  // ── 2. Secure delete in the UI: an expense
  sql(`INSERT INTO tbl_expense(shop_id,expense_date,category,amount,method,note) VALUES (${shop},CURDATE(),'Gas',2500,'cash','test')`);
  const exp = sql(`SELECT expense_id FROM tbl_expense WHERE shop_id=${shop} ORDER BY expense_id DESC LIMIT 1`);
  await p.goto(`${B}/dashboard/money/expenses`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=exp-del]', { timeout: 20000 });
  await p.locator('[data-testid=exp-del]').first().click();
  await p.waitForSelector('[data-testid=delete-reason]');
  const btn = p.locator('[data-testid=delete-confirm-btn]');
  await p.fill('[data-testid=delete-confirm-word]', 'delete');
  ok('Delete stays locked until a reason is written', await btn.isDisabled());
  await p.fill('[data-testid=delete-reason]', 'entered twice');
  ok('…and unlocks with reason + typed "delete"', !(await btn.isDisabled()));
  await btn.click(); await p.waitForTimeout(1500);
  ok('expense deleted', sql(`SELECT COUNT(*) FROM tbl_expense WHERE expense_id=${exp}`) === '0');
  const log = sql(`SELECT CONCAT(action,'|',user_email,'|',description) FROM tbl_activity_log WHERE entity_type='expense' AND entity_id='${exp}' ORDER BY log_id DESC LIMIT 1`);
  ok('Activity Log keeps who deleted it and why', log.startsWith(`expense.delete|${EM}|`) && /reason: entered twice/.test(log), log);
  // staff with Expenses page but no "Delete Expense" permission: no delete
  sql(`INSERT INTO tbl_expense(shop_id,expense_date,category,amount,method,note) VALUES (${shop},CURDATE(),'Rent',9000,'cash','')`);
  sql(`INSERT INTO user_role(email,menu_name) VALUES ('${W}','/dashboard/money/expenses')`);
  const ec = await br.newContext({ viewport: { width: 1366, height: 900 } }); await ec.addInitScript(init); const ep = await login(ec, slug, W, 'Waiter#Pass2026x');
  await ep.goto(`${B}/dashboard/money/expenses`, { waitUntil: 'networkidle' }); await ep.waitForSelector('[data-testid=expenses-page]', { timeout: 20000 }); await ep.waitForTimeout(800);
  if (await ep.locator('[data-testid=exp-del]').count()) {
    await ep.locator('[data-testid=exp-del]').first().click(); await ep.fill('[data-testid=delete-reason]', 'why not'); await ep.fill('[data-testid=delete-confirm-word]', 'delete'); await ep.click('[data-testid=delete-confirm-btn]'); await ep.waitForTimeout(1500);
  }
  ok('staff who can see Expenses but has no Delete permission cannot delete', sql(`SELECT COUNT(*) FROM tbl_expense WHERE shop_id=${shop} AND category='Rent'`) === '1');

  // ── 3. API deletes need a reason + the delete permission
  const mk = await p.evaluate(async (m) => (await fetch('/api/ledger', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ledger_name: 'Ali Traders', mobile_number: m }) })).json(), `0333${String(stamp).slice(-7)}`);
  const led = sql(`SELECT ledger_id FROM tbl_ledger WHERE shop_id=${shop} AND ledger_name='Ali Traders'`);
  ok('(ledger created for the test)', Boolean(led), JSON.stringify(mk).slice(0, 120));
  const noWhy = await p.request.delete(`${B}/api/ledger/${led}`);
  ok('owner: delete without a reason is refused', noWhy.status() === 403 && /reason/i.test((await noWhy.json()).error));
  // staff who can SEE the ledger but has no delete permission
  sql(`INSERT INTO user_role(email,menu_name) VALUES ('${W}','/dashboard/ledger')`);
  const wc = await br.newContext(); const wp = await login(wc, slug, W, 'Waiter#Pass2026x');
  const st = await wp.request.delete(`${B}/api/ledger/${led}?reason=cleanup`);
  ok('staff who can only view the ledger cannot delete it', st.status() === 403 && sql(`SELECT COUNT(*) FROM tbl_ledger WHERE ledger_id=${led}`) === '1', String(st.status()));
  // given the delete permission → allowed, but not in bulk
  sql(`INSERT INTO user_role(email,menu_name) VALUES ('${W}','action:delete-ledger'); UPDATE User SET session_version=session_version WHERE email='${W}'`);
  for (let i = 0; i < 20; i++) sql(`INSERT INTO tbl_activity_log(shop_id,user_email,user_name,action,entity_type,entity_id,description) VALUES (${shop},'${W}','Waiter Wali','x.delete','x','${i}','t')`);
  const wc2 = await br.newContext(); const wp2 = await login(wc2, slug, W, 'Waiter#Pass2026x');
  const burst = await wp2.request.delete(`${B}/api/ledger/${led}?reason=cleanup`);
  ok('staff deleting in bulk (20 in 10 minutes) is stopped', burst.status() === 403 && /too many/i.test((await burst.json()).error) && sql(`SELECT COUNT(*) FROM tbl_ledger WHERE ledger_id=${led}`) === '1');
  sql(`DELETE FROM tbl_activity_log WHERE user_email='${W}' AND action='x.delete'`);
  const good = await wp2.request.delete(`${B}/api/ledger/${led}?reason=${encodeURIComponent('closed account')}`);
  ok('staff with the delete permission + a reason can delete', good.ok() && sql(`SELECT COUNT(*) FROM tbl_ledger WHERE ledger_id=${led}`) === '0');
  ok('…and it is in the Activity Log with the reason', /reason: closed account/.test(sql(`SELECT description FROM tbl_activity_log WHERE action='ledger.delete' AND user_email='${W}' ORDER BY log_id DESC LIMIT 1`)));

  // ── 4. Purchase invoice delete needs the reason too
  const kc = sql(`SELECT category_id FROM tbl_category WHERE tenant_id=${tid} LIMIT 1`), tx = sql(`SELECT tax_id FROM tbl_tax WHERE tenant_id=${tid} LIMIT 1`);
  sql(`INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('PEP${stamp % 100000}','Pepsi 345ml','',${kc},'','PEP${stamp % 100000}',${tx},'pcs',${tid},1); SET @p=LAST_INSERT_ID(); INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@p,${shop},0,120);`);
  const pep = sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${tid} AND product_name='Pepsi 345ml'`);
  await p.goto(`${B}/dashboard/restaurant/purchases?new=${pep}`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=pc-form]', { timeout: 20000 });
  await p.selectOption('[data-testid=pc-supplier]', 'new'); await p.fill('[data-testid=pc-newsup]', 'Pepsi Agency');
  await p.fill('[data-testid=pc-qty-0]', '24'); await p.fill('[data-testid=pc-rate-0]', '90'); await p.click('[data-testid=pc-save]');
  await p.waitForSelector('[data-testid=pc-invoice]', { timeout: 15000 }).catch(() => {});
  const pur = sql(`SELECT purchase_id FROM tbl_purchase WHERE shop_id=${shop} ORDER BY purchase_id DESC LIMIT 1`);
  ok('(purchase saved: 24 Pepsi in stock)', Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${pep} AND shop_id=${shop}`)) === 24);
  await p.goto(`${B}/dashboard/restaurant/purchases`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1200);
  await p.click(`[data-testid=pc-view-${pur}]`); await p.waitForSelector('[data-testid=pc-delete]', { timeout: 10000 }).catch(() => {});
  await p.click('[data-testid=pc-delete]'); await p.waitForSelector('[data-testid=delete-reason]');
  await p.fill('[data-testid=delete-confirm-word]', 'delete');
  ok('purchase delete asks for a reason first', await btn.isDisabled());
  await p.fill('[data-testid=delete-reason]', 'entered twice'); await btn.click(); await p.waitForTimeout(1800);
  ok('purchase deleted, stock taken back out, reason logged', sql(`SELECT COUNT(*) FROM tbl_purchase WHERE purchase_id=${pur}`) === '0' && Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${pep} AND shop_id=${shop}`)) === 0 && /reason: entered twice/.test(sql(`SELECT description FROM tbl_activity_log WHERE action='purchase.delete' AND entity_id='${pur}'`)));

  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
