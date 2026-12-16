// Sale paid by Easypaisa / Bank: the account is picked from Settings (default automatically), a payment note can be added; both show on the order / invoice screen and in the invoice list, and are NEVER printed.
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100'; const stamp = Date.now(); let pass = 0, fail = 0; const PASS = 'ShopPass12345';
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
async function login(ctx, slug, email, pw = PASS) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw); await p.click('button[type=submit]');
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 30000 }).catch(() => {}); await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
// record what would be sent to the print window instead of opening it
const init = () => {
  try { localStorage.setItem('invexa:tour:off', '1'); localStorage.setItem('invexa:look', JSON.stringify({ theme: 'aurora', nav: 'sidebar' })) } catch {}
  window.__printed = [];
  window.open = function () { const buf = []; return { document: { write: (h) => buf.push(h), close: () => window.__printed.push(buf.join('')) }, focus() {}, print() {}, close() {} } }
};
const printed = (p) => p.evaluate(() => window.__printed.slice());
const last = async (p, n = 0) => { for (let i = 0; i < 40; i++) { const a = await printed(p); if (a.length > n) return a[a.length - 1]; await p.waitForTimeout(250) } return '' };

async function sell(p, method, note, pickLabel) {
  await p.goto(`${B}/dashboard/order-process/new-order`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  await p.fill('.pos-search, input[placeholder*="earch"]', 'Pay Shirt'); await p.waitForTimeout(900); await p.keyboard.press('Enter'); await p.waitForTimeout(900);
  if (!(await p.locator('.pos-cart, [data-testid=cart]').locator('text=Pay Shirt').count())) { await p.locator('text=Pay Shirt').first().click().catch(() => {}); await p.waitForTimeout(600); }
  await p.click(`[data-testid=pm-${method}]`); await p.waitForTimeout(300);
  const chosen = await p.locator('[data-testid=pay-account]').inputValue().catch(() => '');
  if (pickLabel) await p.selectOption('[data-testid=pay-account]', pickLabel);
  if (note) await p.fill('[data-testid=pay-note]', note);
  await p.locator('.pos-paid-big, input[placeholder*="aid"]').first().fill('1000').catch(() => {});
  return chosen;
}

(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const pp = await login(await br.newContext(), 'platform', 'owner@platform.test', 'PlatformPass123');
  const EM = `pay.${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: 'Pay Shop ' + stamp, owner_name: 'Asif', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'clothes' } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='${EM}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  sql(`SET FOREIGN_KEY_CHECKS=0;
    INSERT INTO tbl_category(category_name,tenant_id) VALUES ('Shirts',${tid}); SET @c=LAST_INSERT_ID();
    INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('PAY${stamp % 100000}','Pay Shirt','',@c,'','PAY${stamp % 100000}',0,'pcs',${tid},1); SET @a=LAST_INSERT_ID();
    INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@a,${shop},600,1000); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity,notify_quantity) VALUES (@a,${shop},50,3);`);
  const c = await br.newContext({ viewport: { width: 1400, height: 950 } }); await c.addInitScript(init);
  const p = await login(c, slug, EM);

  // no accounts yet
  await sell(p, 'bank');
  ok('Bank and Easypaisa are payment methods; with no account yet it links to Payment Settings', (await p.locator('[data-testid=pay-account-none] a[href="/dashboard/settings/business-profile?tab=payment"]').count()) === 1);

  // ── Settings → Shop Details → Payment Settings tab
  await p.goto(`${B}/dashboard/settings/business-profile`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=tab-payment]');
  ok('Shop Details has Business Profile and Payment Settings tabs', (await p.locator('[data-testid=tab-profile]').getAttribute('aria-selected')) === 'true' && /Company Name/.test(await p.innerText('body')) && (await p.locator('[data-testid=pay-accounts]').count()) === 0);
  await p.click('[data-testid=tab-payment]'); await p.waitForSelector('[data-testid=pay-accounts]');
  ok('Payment Settings tab: Easypaisa, Bank & Raast, JazzCash cards', (await p.locator('[data-testid=pay-card-easypaisa]').count()) === 1 && (await p.locator('[data-testid=pay-card-bank]').count()) === 1 && (await p.locator('[data-testid=pay-card-jazzcash]').count()) === 1 && !/Company Name/.test(await p.innerText('body')));
  ok('the tab is in the address (?tab=payment)', /tab=payment/.test(p.url()));
  const addAcc = async (kind, f) => {
    await p.click(`[data-testid=pay-add-${kind}]`); await p.waitForSelector('[data-testid=pay-form]');
    if (f.bank) await p.fill('[data-testid=pay-f-bank]', f.bank);
    await p.fill('[data-testid=pay-f-title]', f.title); await p.fill('[data-testid=pay-f-number]', f.number);
    if (f.def) await p.check('[data-testid=pay-f-default]');
    await p.click('[data-testid=pay-f-save]'); await p.waitForTimeout(1200);
  };
  await addAcc('easypaisa', { title: 'Shop Easypaisa', number: '03001234567' });
  ok('the first Easypaisa account is the default by itself', (await p.locator('[data-testid=pay-card-easypaisa] [data-testid=pay-default-badge]').count()) === 1);
  await addAcc('easypaisa', { title: 'Owner Easypaisa', number: '03119998887' });
  await addAcc('bank', { bank: 'Meezan', title: 'Pay Shop Pvt', number: 'PK36MEZN0001234567890' });
  // a bad number is refused before saving
  await p.click('[data-testid=pay-add-jazzcash]'); await p.fill('[data-testid=pay-f-title]', 'JC'); await p.fill('[data-testid=pay-f-number]', '12'); await p.click('[data-testid=pay-f-save]'); await p.waitForTimeout(500);
  ok('a number with fewer than 4 digits is refused', (await p.locator('[data-testid=pay-form]').count()) === 1 && /mobile number/i.test(await p.locator('[data-sonner-toast]').allInnerTexts().then(a => a.join(' '))));
  await p.locator('[data-testid=pay-form] button', { hasText: 'Cancel' }).click();
  // make Owner Easypaisa the default
  await p.locator('[data-testid=pay-card-easypaisa] [data-testid=pay-row]', { hasText: 'Owner Easypaisa' }).locator('[data-testid=pay-make-default]').click(); await p.waitForTimeout(1200);
  const saved = JSON.parse(sql(`SELECT pay_accounts FROM tbl_business_profile WHERE shop_id=${shop}`) || '[]');
  ok('saved at once: Owner Easypaisa is the default, one per method', saved.length === 3 && saved.find(a => a.title === 'Owner Easypaisa').isDefault === true && saved.filter(a => a.isDefault && a.kind === 'easypaisa').length === 1, JSON.stringify(saved.map(a => [a.title, a.isDefault])));
  ok('the default shows a ★ DEFAULT badge', /Owner Easypaisa/.test(await p.locator('[data-testid=pay-row]', { has: p.locator('[data-testid=pay-default-badge]') }).first().innerText()));
  // edit + remove
  await p.locator('[data-testid=pay-row]', { hasText: 'Shop Easypaisa' }).locator('[data-testid=pay-edit]').click();
  await p.fill('[data-testid=pay-f-title]', 'Counter Easypaisa'); await p.click('[data-testid=pay-f-save]'); await p.waitForTimeout(1200);
  ok('edit an account', /Counter Easypaisa/.test(sql(`SELECT pay_accounts FROM tbl_business_profile WHERE shop_id=${shop}`)));
  await addAcc('jazzcash', { title: 'Old JazzCash', number: '03211112223' });
  await p.locator('[data-testid=pay-row]', { hasText: 'Old JazzCash' }).locator('[data-testid=pay-del]').click();
  await p.fill('[data-testid=delete-confirm-word]', 'delete'); await p.click('[data-testid=delete-confirm-btn]'); await p.waitForTimeout(1200);
  ok('remove an account (asks to type delete first)', !/Old JazzCash/.test(sql(`SELECT pay_accounts FROM tbl_business_profile WHERE shop_id=${shop}`)));

  // ── Easypaisa sale: default picked automatically, note added
  const NOTE = `TID 7731${stamp % 1000} from Ali`;
  const chosen = await sell(p, 'easypaisa', NOTE);
  ok('Easypaisa picks the default account automatically', /03119998887/.test(chosen) && /Owner Easypaisa/.test(chosen), chosen);
  const opts = await p.locator('[data-testid=pay-account] option').allInnerTexts();
  ok('only Easypaisa accounts are offered for Easypaisa', opts.length === 2 && opts.every(o => /Easypaisa/.test(o)), opts.join(' | '));
  let n = (await printed(p)).length;
  await p.keyboard.press('F12'); const receipt = await last(p, n);
  const o1 = sql(`SELECT CONCAT(order_id,'|',payment_method,'|',pay_account_label,'|',pay_note) FROM tbl_order WHERE shop_id=${shop} ORDER BY order_id DESC LIMIT 1`).split('|');
  ok('sale saved with method, account and note', o1[1] === 'easypaisa' && /03119998887/.test(o1[2]) && o1[3] === NOTE, o1.join('|'));
  ok('the receipt does NOT print the account or the note', /Pay Shirt/.test(receipt) && !receipt.includes('03119998887') && !receipt.includes(NOTE) && !/Owner Easypaisa/.test(receipt), receipt.length + '');

  // ── invoice screen: shown; invoice print: not
  await p.goto(`${B}/dashboard/order-process/invoice/${o1[0]}`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=print-invoice]');
  const info = await p.locator('[data-testid=inv-pay-info]').innerText().catch(() => '');
  ok('invoice screen shows "Paid into" account and the payment note', /Paid into/.test(info) && info.includes('03119998887') && info.includes(NOTE), info);
  n = (await printed(p)).length; await p.click('[data-testid=print-invoice]'); const inv = await last(p, n);
  ok('the printed invoice does NOT include the account or the note', /Pay Shirt/.test(inv) && !inv.includes('03119998887') && !inv.includes(NOTE), inv.length + '');
  n = (await printed(p)).length; await p.click('button:has-text("Print Receipt")'); const rec2 = await last(p, n);
  ok('reprinting the receipt from the invoice also leaves them out', rec2.length > 0 && !rec2.includes('03119998887') && !rec2.includes(NOTE));

  // ── invoice list
  await p.goto(`${B}/dashboard/order-process/manage-invoice`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  ok('invoice list shows the account under the payment method', (await p.locator('[data-testid=inv-list-account]').allInnerTexts()).some(t => t.includes('03119998887')));

  // ── Bank sale: the bank account is picked; can choose another Easypaisa? no — only bank accounts
  const chosenB = await sell(p, 'bank');
  ok('Bank picks the bank account automatically', /Meezan/.test(chosenB) && /PK36MEZN0001234567890/.test(chosenB), chosenB);
  n = (await printed(p)).length; await p.keyboard.press('F12'); await last(p, n);
  const o2 = sql(`SELECT CONCAT(payment_method,'|',pay_account_label,'|',pay_note) FROM tbl_order WHERE shop_id=${shop} ORDER BY order_id DESC LIMIT 1`);
  ok('bank sale saved (no note needed)', /^bank\|.*PK36MEZN0001234567890.*\|$/.test(o2), o2);

  // ── a made-up account is refused by the server
  await sell(p, 'easypaisa');
  await p.evaluate(() => { const s = document.querySelector('[data-testid=pay-account]'); const o = document.createElement('option'); o.value = 'Easypaisa: 03000000000 — Thief'; o.text = 'x'; s.appendChild(o) });
  await p.selectOption('[data-testid=pay-account]', 'Easypaisa: 03000000000 — Thief');
  const before = sql(`SELECT COUNT(*) FROM tbl_order WHERE shop_id=${shop}`);
  await p.keyboard.press('F12'); await p.waitForTimeout(2500);
  ok('an account that is not the shop\'s own is refused', sql(`SELECT COUNT(*) FROM tbl_order WHERE shop_id=${shop}`) === before);

  // ── cash sale: note allowed, no account
  await sell(p, 'cash', 'Paid by brother');
  ok('cash has no account picker but can have a note', (await p.locator('[data-testid=pay-account]').count()) === 0 && (await p.locator('[data-testid=pay-note]').count()) === 1);

  // ── without touch mode: a keypad button next to Amount paid opens the same pop-up
  await p.goto(`${B}/dashboard/order-process/new-order`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1200);
  if (await p.locator('[data-testid=touch-grid]').count()) await p.click('[data-testid=touch-toggle]');
  await p.waitForSelector('[data-testid=paid-keypad]');
  await p.click('[data-testid=paid-keypad]'); await p.waitForSelector('[data-testid=keypad-popup]');
  for (const k of ['7', '0', '0']) await p.click(`[data-testid=key-${k}]`);
  await p.click('[data-testid=keypad-done]'); await p.waitForTimeout(200);
  ok('keypad button (touch mode off): typed 700 lands in the Amount paid box', (await p.locator('.pos-paid-big').inputValue()) === '700', await p.locator('.pos-paid-big').inputValue());

  // ── touch screen: the keypad pops up when the amount box is tapped
  await p.goto(`${B}/dashboard/order-process/new-order`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1200);
  if (!(await p.locator('[data-testid=touch-grid]').count())) await p.click('[data-testid=touch-toggle]');
  await p.waitForSelector('[data-testid=touch-grid]');
  await p.locator('[data-testid=touch-grid] button', { hasText: 'Pay Shirt' }).first().click(); await p.waitForTimeout(500);
  ok('touch: no keypad on screen, just a big "Tap to enter" box', (await p.locator('[data-testid=keypad-popup]').count()) === 0 && /Tap to enter/.test(await p.locator('[data-testid=paid-tap]').innerText()) && (await p.locator('[data-testid=numpad]').count()) === 0);
  await p.click('[data-testid=pm-easypaisa]');
  ok('touch: account and notes are visible without scrolling past a keypad', await p.locator('[data-testid=pay-account]').isVisible() && await p.locator('[data-testid=pay-note]').isVisible());
  await p.click('[data-testid=paid-tap]'); await p.waitForSelector('[data-testid=keypad-popup]');
  const box = await p.locator('[role=dialog][aria-label="Amount paid keypad"]').boundingBox(), field = await p.locator('[data-testid=paid-tap]').boundingBox();
  const vp = p.viewportSize();
  ok('tapping the box pops up the keypad in the middle of the screen, fully visible', box && box.width > 300 && Math.abs(box.x + box.width / 2 - vp.width / 2) < 3 && Math.abs(box.y + box.height / 2 - vp.height / 2) < 3 && box.y >= 0 && box.y + box.height <= vp.height, JSON.stringify(box));
  for (const k of ['1', '5', '0', '0']) await p.click(`[data-testid=key-${k}]`);
  ok('typing shows the amount and the change (1,500 → change 500)', /1,500/.test(await p.locator('[data-testid=keypad-display]').innerText()) && /Change .*500/.test(await p.locator('[data-testid=keypad-change]').innerText()));
  await p.click('[data-testid=key-back]');
  ok('backspace', /150$/.test((await p.locator('[data-testid=keypad-display]').innerText()).trim()) && /Remaining/.test(await p.locator('[data-testid=keypad-change]').innerText()));
  await p.locator('[data-testid=keypad-quick]').first().click();
  ok('"Exact" fills the grand total', /1,000/.test(await p.locator('[data-testid=keypad-display]').innerText()));
  await p.click('[data-testid=keypad-done]'); await p.waitForTimeout(300);
  ok('Done closes it and the box shows the amount', (await p.locator('[data-testid=keypad-popup]').count()) === 0 && /1,000/.test(await p.locator('[data-testid=paid-tap]').innerText()));
  await p.click('[data-testid=paid-tap]'); await p.waitForSelector('[data-testid=keypad-popup]');
  await p.keyboard.type('2000'); 
  ok('a real keyboard also types into the keypad', /2,000/.test(await p.locator('[data-testid=keypad-display]').innerText()));
  await p.click('[data-testid=keypad-backdrop]', { position: { x: 20, y: 20 } }); await p.waitForTimeout(300);
  ok('tapping outside closes it', (await p.locator('[data-testid=keypad-popup]').count()) === 0);
  const nT = (await printed(p)).length; await p.keyboard.press('F12'); await last(p, nT);
  const oT = sql(`SELECT CONCAT(payment_method,'|',grand_total) FROM tbl_order WHERE shop_id=${shop} ORDER BY order_id DESC LIMIT 1`);
  ok('the sale goes through with the keypad amount', /^easypaisa\|/.test(oT), oT);
  await p.click('[data-testid=touch-toggle]').catch(() => {});

  console.log(`${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
