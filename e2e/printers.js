// Every print goes to the thermal printer from Settings → Printer, with its paper, look and per-document choice.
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

(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const pp = await login(await br.newContext(), 'platform', 'owner@platform.test', 'PlatformPass123');
  const EM = `prn.${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: 'Print Shop ' + stamp, owner_name: 'Asif', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'clothes' } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='${EM}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  sql(`SET FOREIGN_KEY_CHECKS=0;
    INSERT INTO tbl_category(category_name,tenant_id) VALUES ('Shirts',${tid}); SET @c=LAST_INSERT_ID();
    INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('PRT${stamp % 100000}','Print Shirt','',@c,'','PRT${stamp % 100000}',0,'pcs',${tid},1); SET @a=LAST_INSERT_ID();
    INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@a,${shop},600,1000); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity,notify_quantity) VALUES (@a,${shop},20,3);`);
  const c = await br.newContext({ viewport: { width: 1400, height: 950 } }); await c.addInitScript(init);
  const p = await login(c, slug, EM);

  // ── with no printer set up, prints are still thermal slips (80 mm)
  await p.goto(`${B}/dashboard/money/profit-loss`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  await p.locator('button:has-text("Print")').first().click();
  let h = await last(p); let n = 0;
  ok('no printer yet: statement prints as an 80 mm thermal slip', /size: 80mm auto/.test(h) && /class="slip"/.test(h), h.slice(0, 120));

  // ── settings page: add a 58 mm printer with a custom look
  await p.goto(`${B}/dashboard/settings/printer-settings`, { waitUntil: 'networkidle' });
  ok('printer page explains every print goes through QZ Tray', /Every print in the app goes straight to a printer through QZ Tray/.test(await p.innerText('body')));
  await p.waitForSelector('[data-testid=qz-no]', { timeout: 20000 }).catch(() => {});
  ok('QZ Tray not running is shown on the page', /QZ Tray is not running/.test(await p.locator('[data-testid=qz-no]').innerText().catch(() => '')));
  ok('no printers listed yet', (await p.locator('[data-testid=ps-none]').count()) === 1);
  await p.fill('[data-testid=ps-name]', 'Counter');
  await p.selectOption('[data-testid=ps-paper]', '58'); await p.click('[data-testid=fs-large]');
  await p.fill('[data-testid=ps-head]', 'Open 9 to 11'); await p.fill('[data-testid=ps-foot]', 'Shukriya, phir aaiye');
  await p.waitForTimeout(400);
  const prev = await p.frameLocator('[data-testid=ps-preview]').locator('body').innerText();
  const prevW = await p.locator('[data-testid=ps-preview]').evaluate(e => e.getBoundingClientRect().width);
  ok('live preview shows header and footer text', /Open 9 to 11/.test(prev) && /Shukriya, phir aaiye/.test(prev), prev.slice(0, 120));
  ok('preview is 58 mm wide', Math.abs(prevW - 219) < 4, String(prevW));
  n = (await printed(p)).length; await p.click('[data-testid=ps-test]'); h = await last(p, n);
  ok('test print uses 58 mm paper', /size: 58mm auto/.test(h) && /TEST PRINT/.test(h));
  await p.click('[data-testid=ps-save]'); await p.waitForSelector('[data-testid=ps-list]', { timeout: 15000 });
  ok('printer saved and listed for all documents', /Counter/.test(await p.innerText('[data-testid=ps-list]')) && /All documents/.test(await p.innerText('[data-testid=ps-list]')));
  const lj = JSON.parse(sql(`SELECT layout_json FROM tbl_printer_setting WHERE shop_id=${shop}`));
  ok('look saved (large text, header, footer, QZ Tray)', lj.fontSize === 'large' && lj.headerText === 'Open 9 to 11' && lj.method === 'qz');

  // ── a sale: the receipt goes to that printer (print window, 58 mm, with the header/footer)
  await p.goto(`${B}/dashboard/order-process/new-order`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  n = (await printed(p)).length;
  await p.fill('.pos-search, input[placeholder*="earch"]', 'Print Shirt'); await p.waitForTimeout(900); await p.keyboard.press('Enter'); await p.waitForTimeout(900);
  if (!(await p.locator('.pos-cart, [data-testid=cart]').locator('text=Print Shirt').count())) { await p.locator('text=Print Shirt').first().click().catch(() => {}); await p.waitForTimeout(600); }
  await p.locator('.pos-paid-big, input[placeholder*="aid"]').first().fill('1000').catch(() => {});
  await p.keyboard.press('F12'); h = await last(p, n);
  ok('sale receipt prints on the 58 mm printer with its header and footer', /size: 58mm auto/.test(h) && /Open 9 to 11/.test(h) && /Shukriya/.test(h) && /Grand Total/.test(h) && /Print Shirt/.test(h), h.replace(/<style>[\s\S]*?<\/style>/, '').slice(0, 200));
  ok('large text from settings', /font-size: 14px/.test(h));
  const oid = sql(`SELECT MAX(order_id) FROM tbl_order WHERE shop_id=${shop}`);

  // ── invoice page: full invoice on the same thermal printer
  await p.goto(`${B}/dashboard/order-process/invoice/${oid}`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=print-invoice]');
  n = (await printed(p)).length; await p.click('[data-testid=print-invoice]'); h = await last(p, n);
  ok('invoice prints as a 58 mm slip (no A4 styles)', /size: 58mm auto/.test(h) && !/<link/.test(h) && /Print Shirt/.test(h));

  // ── a second printer just for reports, on A4
  await p.goto(`${B}/dashboard/settings/printer-settings`, { waitUntil: 'networkidle' });
  await p.fill('[data-testid=ps-name]', 'Office A4'); await p.selectOption('[data-testid=ps-paper]', '210');
  await p.selectOption('[data-testid=ps-applies]', 'choose'); await p.waitForSelector('[data-testid=ps-docs]');
  await p.locator('[data-testid=doc-report]').check(); await p.locator('[data-testid=doc-receipt]').uncheck();
  await p.click('[data-testid=ps-save]'); await p.waitForFunction(() => /Office A4/.test(document.querySelector('[data-testid=ps-list]')?.textContent || ''), null, { timeout: 15000 });
  ok('second printer prints only reports', /Reports & statements/.test(await p.innerText('[data-testid=ps-list]')));
  await p.goto(`${B}/dashboard/money/profit-loss`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  n = (await printed(p)).length; await p.locator('button:has-text("Print")').first().click(); h = await last(p, n);
  ok('statement now goes to the A4 printer', /size: A4/.test(h), h.slice(0, 100));
  await p.goto(`${B}/dashboard/order-process/invoice/${oid}`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=print-invoice]');
  n = (await printed(p)).length; await p.click('[data-testid=print-invoice]'); h = await last(p, n);
  ok('invoices stay on the 58 mm thermal printer', /size: 58mm auto/.test(h));

  // ── edit: copies saved
  const id = sql(`SELECT printer_id FROM tbl_printer_setting WHERE shop_id=${shop} AND printer_name='Counter'`);
  await p.goto(`${B}/dashboard/settings/printer-settings`, { waitUntil: 'networkidle' }); await p.click(`[data-testid=ps-edit-${id}]`);
  ok('edit loads the saved look', (await p.inputValue('[data-testid=ps-head]')) === 'Open 9 to 11');
  await p.fill('[data-testid=ps-copies]', '2'); await p.click('[data-testid=ps-save]'); await p.waitForTimeout(1500);
  ok('edited printer saved (2 copies)', JSON.parse(sql(`SELECT layout_json FROM tbl_printer_setting WHERE printer_id=${id}`)).copies === 2);

  // ── labels never go to a receipt / document printer
  await p.goto(`${B}/dashboard/product/barcode-print`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  ok('barcode labels need a label printer (not the receipt printer "Counter")', (await p.locator('[data-testid=bp-noprinter]').count()) === 1);
  await p.locator('[data-testid=bp-item]', { hasText: 'Print Shirt' }).locator('[data-testid=bp-barcode]').click(); await p.waitForTimeout(500);
  ok('…so Print stays off until one is added', await p.locator('[data-testid=print-labels]').isDisabled());

  console.log(`${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
