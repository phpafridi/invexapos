// Money for every business (expenses, staff salaries, P&L), email-based login address, photo cropper, and the Bakery
// (baking batches, leftovers, cake orders, simple vs full ingredient stock).
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100'; const stamp = Date.now(); let pass = 0, fail = 0; const PASS = 'ShopPass12345';
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
const num = (s) => Number(String(s).replace(/[^0-9.\-]/g, ''));
async function login(ctx, slug, email, pw = PASS) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw); await p.click('button[type=submit]');
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 30000 }).catch(() => {}); await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
const init = () => { try { localStorage.setItem('invexa:tour:off', '1'); localStorage.setItem('invexa:look', JSON.stringify({ theme: 'aurora', nav: 'sidebar' })) } catch {} };
const menu = async (p) => (await p.locator('ul.sidebar-menu').first().textContent().catch(() => '')) || '';

(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const plat = await br.newContext(); const pp = await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');

  // ═══════════ A. Money in an ordinary shop ═══════════
  const EM = `cloth.${stamp}@x.test`;
  const mk = await (await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: 'Al Noor Garments', owner_name: 'Noor', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'clothes' } })).json();
  ok('shop created even though the name is common', mk.success === true, mk.error);
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='${EM}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  ok('login address is from the email', slug === `cloth${stamp}`, slug);
  const c = await br.newContext({ viewport: { width: 1400, height: 900 } }); await c.addInitScript(init);
  const p = await login(c, slug, EM);
  await p.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await p.waitForSelector('ul.sidebar-menu', { state: 'attached' });
  const m = await menu(p);
  ok('clothes shop menu has Money: Expenses, Staff Salaries, Profit & Loss', /Money/.test(m) && /Expenses/.test(m) && /Staff Salaries/.test(m) && /Profit & Loss/.test(m), m.slice(0, 300));

  await p.goto(`${B}/dashboard/money/expenses`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=expenses-page]');
  await p.fill('[data-testid=exp-amount]', '15000'); await p.fill('[data-testid=exp-cat]', 'Rent'); await p.click('[data-testid=add-expense]');
  await p.waitForFunction(() => /15,000/.test(document.querySelector('[data-testid=exp-total]')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
  ok('expense saved and totalled', /15,000/.test(await p.locator('[data-testid=exp-total]').innerText()));

  // salaries
  await p.goto(`${B}/dashboard/money/salaries`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=salaries-page]');
  await p.click('[data-testid=add-staff]'); await p.fill('[data-testid=sf-name]', 'Bilal Salesman'); await p.fill('[data-testid=sf-salary]', '30000'); await p.click('[data-testid=sf-save]');
  await p.waitForSelector('[data-testid^=sal-row-]', { timeout: 15000 }).catch(() => {});
  const sid = sql(`SELECT staff_id FROM tbl_staff WHERE shop_id=${shop} AND name='Bilal Salesman'`);
  ok('staff member without a login added to the payroll', Boolean(sid));
  ok('owed the full salary at first', num(await p.locator(`[data-testid=sal-due-${sid}]`).innerText()) === 30000);
  const entry = async (kind, amt) => {
    await p.click(`[data-testid=more-${sid}]`); await p.click(`[data-testid=${kind}-${sid}]`); await p.fill('[data-testid=pf-amount]', String(amt)); await p.click('[data-testid=pf-save]');
    await p.waitForSelector('[data-testid=pay-form]', { state: 'detached', timeout: 15000 }).catch(() => {}); await p.waitForTimeout(600);
  };
  await entry('adv', 5000);
  ok('advance taken off what is owed', num(await p.locator(`[data-testid=sal-due-${sid}]`).innerText()) === 25000);
  await entry('ded', 1000);
  ok('deduction lowers it too', num(await p.locator(`[data-testid=sal-due-${sid}]`).innerText()) === 24000);
  await p.click(`[data-testid=pay-${sid}]`);
  ok('Pay fills in exactly what is still owed', (await p.inputValue('[data-testid=pf-amount]')) === '24000');
  await p.click('[data-testid=pf-save]'); await p.waitForSelector('[data-testid=pay-form]', { state: 'detached', timeout: 15000 }).catch(() => {}); await p.waitForTimeout(600);
  ok('salary marked paid', /Paid/.test(await p.locator(`[data-testid=sal-due-${sid}]`).innerText()));
  ok('advance and salary went to expenses as "Salaries" (deduction did not)', sql(`SELECT CONCAT(COUNT(*),'|',SUM(amount)) FROM tbl_expense WHERE shop_id=${shop} AND category='Salaries'`) === '2|29000.00');
  await p.click(`[data-testid=more-${sid}]`); await p.click(`[data-testid=slip-${sid}]`);
  const slip = await p.locator('[data-testid=payslip]').innerText();
  ok('payslip shows salary, deduction, advance and nothing left to pay', /30,000/.test(slip) && /Deductions/.test(slip) && /Advance taken/.test(slip) && /Still to pay\s*Rs\s*0|Still to pay\s*\S*\s*0\b/.test(slip.replace(/\n/g, ' ')), slip.replace(/\n/g, ' | ').slice(0, 300));
  await p.keyboard.press('Escape');
  await p.goto(`${B}/dashboard/money/expenses`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=exp-table] tbody tr');
  await p.waitForFunction(() => /44,000/.test(document.querySelector('[data-testid=exp-total]')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
  ok('expenses now 15,000 rent + 29,000 salaries', /44,000/.test(await p.locator('[data-testid=exp-total]').innerText()));
  ok('salary rows cannot be deleted from Expenses (only from Salaries)', (await p.locator('[data-testid=exp-table] tr:has(.label-info) button').count()) === 0);
  await p.goto(`${B}/dashboard/money/profit-loss`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=pl-exp]');
  ok('profit & loss counts the expenses and salaries', num(await p.locator('[data-testid=pl-exp]').innerText()) === 44000 && /loss/.test(await p.locator('[data-testid=pl-net]').innerText()));

  // a salesman login cannot open money screens
  await p.request.post(`${B}/api/create-user`, { multipart: { name: 'Counter Boy', email: `cb.${stamp}@x.test`, password: 'StaffPass12345!', user_type: '0', menus: JSON.stringify(['/dashboard/order-process/new-order']) } });
  const sc = await br.newContext(); await sc.addInitScript(init); const sp = await login(sc, slug, `cb.${stamp}@x.test`, 'StaffPass12345!');
  await sp.goto(`${B}/dashboard/money/salaries`, { waitUntil: 'networkidle' }); await sp.waitForTimeout(2500);
  ok('staff without the permission are refused salaries by the server', (await sp.locator('[data-testid^=sal-row-]').count()) === 0 && /permission/i.test(await sp.innerText('body')));
  ok('…and the menu does not show Money to them', !/Staff Salaries/.test(await menu(sp)));

  // photo cropper
  await p.goto(`${B}/dashboard/product/add-product`, { waitUntil: 'networkidle' });
  await p.setInputFiles('[data-testid=product-photo-file]', __dirname + '/wide_photo.jpg');
  await p.waitForSelector('[data-testid=crop-dialog]', { timeout: 10000 }).catch(() => {});
  ok('choosing a product photo opens the cropper', (await p.locator('[data-testid=crop-dialog]').count()) === 1);
  const fr = await p.locator('[data-testid=crop-frame]').boundingBox();
  await p.mouse.move(fr.x + 140, fr.y + 140); await p.mouse.down(); await p.mouse.move(fr.x + 60, fr.y + 150, { steps: 5 }); await p.mouse.up();
  await p.focus('[data-testid=crop-zoom]'); for (let i = 0; i < 50; i++) await p.keyboard.press('ArrowRight');
  await p.click('[data-testid=crop-save]'); await p.waitForSelector('[data-testid=product-photo-thumb]', { timeout: 10000 }).catch(() => {});
  const dims = await p.evaluate(() => { const i = document.querySelector('[data-testid=product-photo-thumb]'); return i ? `${i.naturalWidth}x${i.naturalHeight}` : '' });
  ok('cropped to a square 800×800 photo', dims === '800x800', dims);
  await p.goto(`${B}/dashboard/employee/add-employee`, { waitUntil: 'networkidle' });
  await p.setInputFiles('[data-testid=staff-photo-file]', __dirname + '/wide_photo.jpg'); await p.waitForSelector('[data-testid=crop-dialog]', { timeout: 10000 }).catch(() => {});
  await p.click('[data-testid=crop-fit]'); await p.click('[data-testid=crop-save]'); await p.waitForSelector('[data-testid=staff-photo-thumb]', { timeout: 10000 }).catch(() => {});
  const sd = await p.evaluate(() => { const i = document.querySelector('[data-testid=staff-photo-thumb]'); return i ? `${i.naturalWidth}x${i.naturalHeight}` : '' });
  ok('staff photo cropped to 480×480 (whole photo fitted)', sd === '480x480', sd);

  // ═══════════ B. Bakery signup (email first, ingredient question) ═══════════
  const BEM = `Sweet.Home${stamp}@x.test`;
  const sg = await (await br.newContext()).newPage(); await sg.goto(`${B}/signup`, { waitUntil: 'networkidle' }); await sg.waitForTimeout(2500);
  await sg.click('[data-testid=bt-bakery]');
  ok('bakery asks how to keep ingredients, not about instalments', (await sg.locator('[data-testid=ask-kitchen]').count()) === 1 && (await sg.locator('[data-testid=ask-instalments]').count()) === 0);
  await sg.click('[data-testid=kitchen-full]'); await sg.click('[data-testid=bt-next]');
  await sg.fill('#em', BEM); await sg.click('[data-testid=email-next]'); await sg.waitForSelector('[data-testid=login-preview]', { timeout: 20000 }).catch(() => {});
  ok('login address shown from the email', (await sg.locator('[data-testid=login-preview]').innerText().catch(() => '')).includes(`/login/sweethome${stamp}`));
  await sg.fill('#bn', 'Al Noor Garments'); await sg.fill('#on', 'Saima'); await sg.fill('#ph', '0333' + String(stamp).slice(-7)); await sg.fill('#pw', PASS);
  await sg.click('button:has-text("Create account")'); await sg.waitForSelector('text=/all set|Check your email/', { timeout: 60000 }).catch(() => {});
  const btid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='${BEM.toLowerCase()}'`);
  ok('bakery account created (same name as another shop is fine)', Boolean(btid));
  const bshop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${btid}`), bslug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${btid}`);
  ok('shop is a bakery that keeps ingredient stock', sql(`SELECT CONCAT(business_type,'|',ingredient_stock) FROM tbl_shop WHERE shop_id=${bshop}`) === 'bakery|1');
  sql(`UPDATE tbl_tenant SET email_verified_at=UTC_TIMESTAMP() WHERE tenant_id=${btid}`);
  const bc = await br.newContext({ viewport: { width: 1400, height: 900 } }); await bc.addInitScript(init);
  const bp = await login(bc, bslug, BEM.toLowerCase());
  await bp.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await bp.waitForSelector('ul.sidebar-menu', { state: 'attached' });
  const bm = await menu(bp);
  ok('bakery menu: Bakery, Menu, Stock, Money, Settings with baking and cake orders', /Today's Baking/.test(bm) && /Cake Orders/.test(bm) && /Menu \(items & ingredients\)/.test(bm) && /Counter Sale/.test(bm) && /Staff Salaries/.test(bm) && !/Tables & Orders/.test(bm), bm.slice(0, 400));

  const pid = (code) => sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${btid} AND product_code='${code}'`);
  const stock = (id) => Number(sql(`SELECT product_quantity FROM tbl_inventory WHERE product_id=${id} AND shop_id=${bshop}`));
  const bread = pid('DEMO-001'), flour = pid('DEMO-007'), pastry = pid('DEMO-004'), cocoa = pid('DEMO-012');
  await bp.goto(`${B}/dashboard/bakery`, { waitUntil: 'networkidle' }); await bp.waitForSelector(`[data-testid=bake-row-${bread}]`, { timeout: 30000 });
  ok('Today’s Baking lists the baked items with shelf stock', num(await bp.locator(`[data-testid=shelf-${bread}]`).innerText()) === 20);
  await bp.click(`[data-testid=bake-${bread}]`); await bp.fill('[data-testid=batch-qty]', '10'); await bp.waitForSelector('[data-testid=batch-ings]', { timeout: 10000 }).catch(() => {});
  ok('batch shows the ingredients it will use', /Flour.*4,000/.test((await bp.locator('[data-testid=batch-ings]').innerText().catch(() => '')).replace(/\n/g, ' ')));
  await bp.click('[data-testid=batch-save]'); await bp.waitForSelector('[data-testid=batch-form]', { state: 'detached', timeout: 15000 }).catch(() => {}); await bp.waitForTimeout(800);
  ok('baking 10 breads puts 10 on the shelf', stock(bread) === 30 && num(await bp.locator(`[data-testid=shelf-${bread}]`).innerText()) === 30);
  ok('…and takes 4 kg flour out of stock', stock(flour) === 46000, String(stock(flour)));

  // counter sale: shelf down, ingredients NOT used again
  await bp.goto(`${B}/dashboard/order-process/new-order`, { waitUntil: 'networkidle' });
  await bp.fill('.pos-search, input[placeholder*="earch"]', 'Bread Large'); await bp.waitForTimeout(900); await bp.keyboard.press('Enter'); await bp.waitForTimeout(900);
  if (!(await bp.locator('text=Bread Large').count())) { await bp.locator('text=Bread Large').first().click().catch(() => {}); await bp.waitForTimeout(600); }
  await bp.locator('.pos-paid-big, input[placeholder*="aid"]').first().fill('300').catch(() => {});
  await bp.keyboard.press('F12'); await bp.waitForTimeout(3500);
  ok('selling a bread takes it off the shelf', stock(bread) === 29, String(stock(bread)));
  ok('…without using flour again (it was used when baked)', stock(flour) === 46000, String(stock(flour)));

  // leftovers
  await bp.goto(`${B}/dashboard/bakery`, { waitUntil: 'networkidle' }); await bp.waitForSelector(`[data-testid=waste-${bread}]`);
  await bp.click(`[data-testid=waste-${bread}]`); await bp.fill('[data-testid=waste-qty]', '3'); await bp.click('[data-testid=waste-save]');
  await bp.waitForSelector('[data-testid=waste-form]', { state: 'detached', timeout: 15000 }).catch(() => {}); await bp.waitForTimeout(800);
  ok('leftover bread thrown away comes off the shelf', stock(bread) === 26);
  ok('wastage valued at recipe cost (3 × 100)', num(await bp.locator('[data-testid=bake-waste-value]').innerText()) === 300);

  // cake order
  await bp.goto(`${B}/dashboard/bakery/cake-orders`, { waitUntil: 'networkidle' }); await bp.waitForSelector('[data-testid=new-cake]');
  bp.on('dialog', (d) => d.dismiss().catch(() => {}));
  await bp.click('[data-testid=new-cake]'); await bp.fill('[data-testid=ck-name]', 'Ayesha'); await bp.fill('[data-testid=ck-phone]', '03211234567');
  await bp.fill('[data-testid=ck-item]', 'Chocolate fudge cake'); await bp.fill('[data-testid=ck-weight]', '2'); await bp.fill('[data-testid=ck-msg]', 'Happy Birthday Ayesha');
  await bp.fill('[data-testid=ck-total]', '3000'); await bp.fill('[data-testid=ck-adv]', '1000');
  ok('form shows the balance', num(await bp.locator('[data-testid=ck-balance]').innerText()) === 2000);
  await bp.click('[data-testid=ck-save]'); await bp.waitForSelector('[data-testid=cake-101]', { timeout: 15000 }).catch(() => {});
  ok('cake order #101 booked with balance 2,000', num(await bp.locator('[data-testid=bal-101]').innerText().catch(() => '0')) === 2000);
  ok('due time saved in Pakistan time (5 pm tomorrow)', /^17:00/.test(sql(`SELECT DATE_FORMAT(CONVERT_TZ(due_at,'+00:00','+05:00'),'%H:%i') FROM tbl_cake_order WHERE shop_id=${bshop}`)) || /^17:00/.test(sql(`SELECT DATE_FORMAT(DATE_ADD(due_at, INTERVAL 5 HOUR),'%H:%i') FROM tbl_cake_order WHERE shop_id=${bshop}`)));
  ok('advance held is shown', num(await bp.locator('[data-testid=cake-adv]').innerText()) === 1000);
  await bp.click('[data-testid=st-101-ready]'); await bp.waitForTimeout(800);
  ok('status moved to Ready', sql(`SELECT status FROM tbl_cake_order WHERE shop_id=${bshop}`) === 'ready');
  await bp.click('[data-testid=deliver-101]');
  ok('delivery asks only for the balance', num(await bp.locator('[data-testid=deliver-take]').innerText()) === 2000);
  await bp.click('[data-testid=deliver-save]'); await bp.waitForTimeout(3500);
  const sale = sql(`SELECT CONCAT(o.grand_total,'|',c.status,'|',o.note) FROM tbl_cake_order c JOIN tbl_order o ON o.order_id=c.sale_order_id WHERE c.shop_id=${bshop}`);
  ok('delivered: one sale of 3,000 recorded with the advance noted', /^3000\.00\|delivered\|Cake order #101.*advance 1000/.test(sale), sale);
  ok('custom cake product keeps no stock', sql(`SELECT COUNT(*) FROM tbl_inventory i JOIN tbl_product p USING(product_id) WHERE p.tenant_id=${btid} AND p.product_code='CAKE-ORDER'`) === '0');

  // P&L with wastage and cake sale
  await bp.goto(`${B}/dashboard/money/profit-loss`, { waitUntil: 'networkidle' }); await bp.waitForSelector('[data-testid=pl-sales]');
  ok('P&L includes the bread and cake sales', num(await bp.locator('[data-testid=pl-sales]').innerText()) === 3259.6, await bp.locator('[data-testid=pl-sales]').innerText());
  ok('P&L counts the wastage', num(await bp.locator('[data-testid=pl-waste]').innerText().catch(() => '0')) === 300);

  // simple mode
  await bp.goto(`${B}/dashboard/bakery`, { waitUntil: 'networkidle' }); await bp.waitForSelector('[data-testid=mode-simple]');
  await bp.click('[data-testid=mode-simple]'); await bp.waitForTimeout(1500);
  ok('switching to “just record what I spend”', sql(`SELECT ingredient_stock FROM tbl_shop WHERE shop_id=${bshop}`) === '0');
  const cocoaBefore = stock(cocoa);
  await bp.click(`[data-testid=bake-${pastry}]`); await bp.fill('[data-testid=batch-qty]', '5'); await bp.waitForTimeout(800); await bp.click('[data-testid=batch-save]');
  await bp.waitForSelector('[data-testid=batch-form]', { state: 'detached', timeout: 15000 }).catch(() => {}); await bp.waitForTimeout(800);
  ok('in simple mode baking adds shelf stock but leaves ingredients alone', stock(pastry) === 29 && stock(cocoa) === cocoaBefore, `${stock(pastry)} ${stock(cocoa)}`);
  await bp.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await bp.waitForTimeout(1500);
  ok('menu offers Stock and Purchases & Suppliers', /Stock \(ingredients & items\)/.test(await menu(bp)) && /Purchases & Suppliers/.test(await menu(bp)));
  await bp.goto(`${B}/dashboard/money/expenses`, { waitUntil: 'networkidle' }); await bp.waitForSelector('[data-testid=exp-amount]');
  await bp.fill('[data-testid=exp-amount]', '2000'); await bp.fill('[data-testid=exp-cat]', 'Ingredients'); await bp.click('[data-testid=add-expense]'); await bp.waitForTimeout(1500);
  await bp.goto(`${B}/dashboard/money/profit-loss`, { waitUntil: 'networkidle' }); await bp.waitForSelector('[data-testid=pl-sales]');
  ok('ingredient bills count as the cost of goods in P&L', num(await bp.locator('[data-testid=pl-ing]').innerText().catch(() => '0')) === 2000);
  ok('…and not as an ordinary expense', num(await bp.locator('[data-testid=pl-exp]').innerText()) === 0);

  // restaurant pages moved
  await bp.goto(`${B}/dashboard/bakery/recipes`, { waitUntil: 'networkidle' }); await bp.waitForTimeout(2000);
  const rb = await bp.innerText('body');
  ok('bakery can open Recipes & Cost (cost per item from its recipe)', /Bread Large[\s\S]*Cost %/.test(rb) || /Cost %[\s\S]*Bread Large/.test(rb));
  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
