// Purchase Report: filter and search by category, product, barcode, supplier.
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "SET FOREIGN_KEY_CHECKS=0; ${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100'; const stamp = Date.now(); let pass = 0, fail = 0; const PASS = 'ShopPass12345';
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
async function login(ctx, slug, email, pw = PASS) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw); await p.click('button[type=submit]');
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 30000 }).catch(() => {}); await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
const toasts = (p) => p.locator('[data-sonner-toast]').allInnerTexts().then(a => a.join(' | ')).catch(() => '');
const init = () => { try { localStorage.setItem('invexa:tour:off', '1'); localStorage.setItem('invexa:look', JSON.stringify({ theme: 'aurora', nav: 'sidebar' })) } catch {} };
async function tenant(pp, name, type) {
  const EM = `${name.toLowerCase().replace(/\W/g, '')}${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: `${name} ${stamp}`, owner_name: 'Owner', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: type } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='${EM}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  return { EM, tid, shop, slug };
}
function product(t, code, barcode, name, buy, price, stock, cat) {
  sql(`SET FOREIGN_KEY_CHECKS=0; INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('${code}','${name}','Cotton, machine wash',${cat},'','${barcode}',0,'pcs',${t.tid},1); SET @a=LAST_INSERT_ID();
    INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@a,${t.shop},${buy},${price}); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity,notify_quantity) VALUES (@a,${t.shop},${stock},0);`);
  return sql(`SELECT product_id FROM tbl_product WHERE tenant_id=${t.tid} AND product_code='${code}'`);
}

(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const pp = await login(await br.newContext(), 'platform', 'owner@platform.test', 'PlatformPass123');
  const t = await tenant(pp, 'Purchase Cats', 'general');
  sql(`INSERT INTO tbl_category(category_name,tenant_id) VALUES ('Shirts',${t.tid}),('Hats',${t.tid})`);
  const shirts = sql(`SELECT category_id FROM tbl_category WHERE tenant_id=${t.tid} AND category_name='Shirts'`);
  const hats = sql(`SELECT category_id FROM tbl_category WHERE tenant_id=${t.tid} AND category_name='Hats'`);
  const BC = `896${String(stamp).slice(-10)}`;
  const polo = product(t, `POLO${stamp % 10000}`, BC, 'Polo Shirt', 300, 500, 0, shirts);
  const cap = product(t, `CAP${stamp % 10000}`, `CAPBC${stamp % 10000}`, 'Sports Cap', 200, 400, 0, hats);
  sql(`INSERT INTO tbl_supplier(company_name,supplier_name,email,phone,address,shop_id,tenant_id) VALUES ('Lahore Textiles','Lahore Textiles','','','',${t.shop},${t.tid}),('Cap Mart','Cap Mart','','','',${t.shop},${t.tid})`);
  const s1 = sql(`SELECT supplier_id FROM tbl_supplier WHERE tenant_id=${t.tid} AND supplier_name='Lahore Textiles'`), s2 = sql(`SELECT supplier_id FROM tbl_supplier WHERE tenant_id=${t.tid} AND supplier_name='Cap Mart'`);
  const po = (num, sid, sname, total) => { sql(`INSERT INTO tbl_purchase(purchase_order_number,supplier_id,supplier_name,grand_total,purchase_ref,payment_method,payment_ref,purchase_by,datetime,shop_id) VALUES ('${num}',${sid},'${sname}',${total},'','cash','','Owner',UTC_TIMESTAMP(),${t.shop})`); return sql(`SELECT purchase_id FROM tbl_purchase WHERE purchase_order_number='${num}' AND shop_id=${t.shop}`) };
  const p1 = po(`PUR-A${stamp % 10000}`, s1, 'Lahore Textiles', 4000), p2 = po(`PUR-B${stamp % 10000}`, s2, 'Cap Mart', 600);
  sql(`INSERT INTO tbl_purchase_product(purchase_id,product_id,product_code,product_name,qty,unit_price,sub_total) VALUES (${p1},${polo},'POLO','Polo Shirt',10,300,3000),(${p1},${cap},'CAP','Sports Cap',5,200,1000),(${p2},${cap},'CAP','Sports Cap',3,200,600)`);

  const c = await br.newContext({ viewport: { width: 1440, height: 950 } }); await c.addInitScript(init);
  const p = await login(c, t.slug, t.EM);
  const pageErrors = []; p.on('pageerror', e => pageErrors.push(e.message));
  await p.goto(`${B}/dashboard/reports/purchase-report`, { waitUntil: 'networkidle' });
  const d = new Date(); const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dates = p.locator('input[type=date]'); await dates.nth(0).fill(today); await dates.nth(1).fill(today);
  await p.locator('button', { hasText: 'Generate' }).click(); await p.waitForSelector('[data-testid=pur-row]', { timeout: 15000 }).catch(() => {});
  const txt = async (id) => (await p.locator(`[data-testid=${id}]`).innerText().catch(() => '')).replace(/\s+/g, ' ');
  const rows = () => p.locator('[data-testid=pur-row]');
  ok('report lists both purchases', await rows().count() === 2);
  ok('total amount 4,600 before filtering', /4600\.00/.test(await txt('pur-amount')), await txt('pur-amount'));
  const opts = await p.locator('[data-testid=pur-cat] option').allInnerTexts();
  ok('category drop-down lists Shirts and Hats', opts.some(o => /^Shirts/.test(o)) && opts.some(o => /^Hats/.test(o)), opts.join(' / '));
  const cats = (await p.locator('[data-testid=pur-cat-row]').allInnerTexts()).map(x => x.replace(/\s+/g, ' '));
  ok('"By category" summary: Shirts 3,000 (65.2%), Hats 1,600 (34.8%)', cats.some(x => /Shirts/.test(x) && /3000\.00/.test(x) && /65\.2%/.test(x)) && cats.some(x => /Hats/.test(x) && /1600\.00/.test(x) && /8 pcs/.test(x)), cats.join(' | '));
  // filter Hats
  await p.selectOption('[data-testid=pur-cat]', 'Hats'); await p.waitForTimeout(300);
  ok('Hats: both purchases (each has caps)', await rows().count() === 2);
  ok('Hats: amount 1,600, 2 lines, 8 pcs', /1600\.00/.test(await txt('pur-amount')) && (await txt('pur-lines')) === '2' && /8 pcs/.test(await txt('pur-qty')), `${await txt('pur-amount')} / ${await txt('pur-lines')} / ${await txt('pur-qty')}`);
  const head1 = (await rows().filter({ hasText: 'Lahore Textiles' }).locator('.pur-head').innerText()).replace(/\s+/g, ' ');
  ok('Lahore purchase shows only the cap line: 1,000 of 4,000', /1000\.00/.test(head1) && /of .*4000\.00/.test(head1), head1);
  const lines1 = await rows().filter({ hasText: 'Lahore Textiles' }).locator('tbody tr').allInnerTexts();
  ok('…and its table has just the Sports Cap line (shown open)', lines1.length === 1 && /Sports Cap/.test(lines1[0]) && /Hats/.test(lines1[0]), lines1.join(' | '));
  ok('counter says 2 of 2', /2 purchase orders of 2/.test(await txt('pur-count')), await txt('pur-count'));
  // filter Shirts
  await p.selectOption('[data-testid=pur-cat]', 'Shirts'); await p.waitForTimeout(300);
  ok('Shirts: only the Lahore purchase, 3,000', await rows().count() === 1 && /3000\.00/.test(await txt('pur-amount')));
  ok('print header names the filter', /Category: Shirts/.test(await p.locator('#pur-print-hdr').textContent()));
  await p.screenshot({ path: 'purcat_01_shirts.png', fullPage: true });
  // search by supplier → keeps all its lines
  await p.click('[data-testid=pur-clear]'); await p.fill('[data-testid=pur-search]', 'cap mart'); await p.waitForTimeout(300);
  ok('search "cap mart" (supplier): only that purchase, 600', await rows().count() === 1 && /600\.00/.test(await txt('pur-amount')));
  // search by barcode
  await p.fill('[data-testid=pur-search]', BC); await p.waitForTimeout(300);
  ok('search by Polo barcode: 1 purchase, 1 line, 3,000', await rows().count() === 1 && (await txt('pur-lines')) === '1' && /3000\.00/.test(await txt('pur-amount')));
  // search + category with nothing in common
  await p.selectOption('[data-testid=pur-cat]', 'Hats'); await p.waitForTimeout(300);
  ok('Hats + Polo barcode: nothing matches, says so', await rows().count() === 0 && (await p.locator('[data-testid=pur-nomatch]').count()) === 1);
  await p.click('[data-testid=pur-clear]'); await p.waitForTimeout(300);
  ok('Clear brings everything back (4,600)', await rows().count() === 2 && /4600\.00/.test(await txt('pur-amount')));
  // click a category row to filter
  await p.locator('[data-testid=pur-cat-row]', { hasText: 'Hats' }).click(); await p.waitForTimeout(300);
  ok('clicking "Hats" in the summary filters to Hats', (await p.inputValue('[data-testid=pur-cat]')) === 'Hats' && /1600\.00/.test(await txt('pur-amount')));
  const [pdf] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }).catch(() => null), p.locator('button', { hasText: 'Download PDF' }).click()]);
  ok('PDF downloads with the category in its name', !!pdf && /purchase-report-Hats-/.test(pdf.suggestedFilename()), pdf ? pdf.suggestedFilename() : 'none');
  ok('no page errors while filtering', pageErrors.length === 0, pageErrors.join(' | '));

  // ── real-life data: a purchase whose supplier was deleted, and a big report (300 purchases × 5 lines)
  po(`PUR-GONE${stamp % 10000}`, 99999999, 'Old Supplier', 200);
  sql(`INSERT INTO tbl_purchase_product(purchase_id,product_id,product_code,product_name,qty,unit_price,sub_total) SELECT purchase_id, ${cap}, 'CAP', 'Sports Cap', 1, 200, 200 FROM tbl_purchase WHERE purchase_order_number='PUR-GONE${stamp % 10000}'`);
  const vals = [];
  for (let k = 0; k < 300; k++) vals.push(`('PUR-BULK${stamp % 10000}-${k}',${s1},'Lahore Textiles',2500,'','cash','','Owner',UTC_TIMESTAMP(),${t.shop})`);
  sql(`INSERT INTO tbl_purchase(purchase_order_number,supplier_id,supplier_name,grand_total,purchase_ref,payment_method,payment_ref,purchase_by,datetime,shop_id) VALUES ${vals.join(',')}`);
  sql(`INSERT INTO tbl_purchase_product(purchase_id,product_id,product_code,product_name,qty,unit_price,sub_total) SELECT pu.purchase_id, x.pid, 'X', 'X', 5, x.price, 5*x.price FROM tbl_purchase pu JOIN (SELECT ${polo} pid, 300 price UNION ALL SELECT ${cap}, 200 UNION ALL SELECT ${polo}, 300 UNION ALL SELECT ${cap}, 200 UNION ALL SELECT ${polo}, 300) x WHERE pu.purchase_order_number LIKE 'PUR-BULK${stamp % 10000}-%'`);
  await p.reload({ waitUntil: 'networkidle' });
  await dates.nth(0).fill(today); await dates.nth(1).fill(today);
  let t0 = Date.now();
  await p.locator('button', { hasText: 'Generate' }).click(); await p.waitForFunction(() => document.querySelectorAll('[data-testid=pur-row]').length > 300, null, { timeout: 60000 }).catch(() => {});
  ok('big report loads: 303 purchases, incl. the one whose supplier was deleted', await rows().count() === 303 && (await rows().filter({ hasText: `PUR-GONE${stamp % 10000}` }).count()) === 1, `${await rows().count()} rows in ${Date.now() - t0} ms`);
  t0 = Date.now();
  await p.selectOption('[data-testid=pur-cat]', 'Hats');
  await p.waitForFunction(() => /Amount \(matching/i.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
  const ms = Date.now() - t0;
  ok(`choosing a category on 303 purchases is quick (${ms} ms) and correct: 1600 + 200 + 300×2000 = 601,800`, ms < 4000 && /601800\.00/.test(await txt('pur-amount')), `${ms} ms, ${await txt('pur-amount')}`);
  t0 = Date.now(); await p.fill('[data-testid=pur-search]', 'gone'); await p.waitForFunction(() => document.querySelectorAll('[data-testid=pur-row]').length === 1, null, { timeout: 15000 }).catch(() => {});
  ok(`typing a search on the big report is quick (${Date.now() - t0} ms)`, await rows().count() === 1 && Date.now() - t0 < 4000);
  const [pdf2] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }).catch(() => null), p.click('[data-testid=pur-pdf]')]);
  ok('PDF still downloads after filtering the big report', !!pdf2);
  ok('still no page errors', pageErrors.length === 0, pageErrors.join(' | '));
  await p.screenshot({ path: 'purcat_02_big.png' });

  // ── the other PDF buttons build on click now
  sql(`INSERT INTO tbl_order(order_no,order_number,customer_id,customer_name,customer_email,customer_phone,customer_address,shipping_address,sub_total,discount,discount_amount,total_tax,grand_total,payment_method,payment_ref,note,sales_person,order_status,order_date,shop_id) VALUES (${stamp % 100000},'ORD-PC${stamp % 100000}',0,'Walk-in','','','','',500,0,0,0,500,'cash','','','Owner',2,UTC_TIMESTAMP(),${t.shop})`);
  const oid = sql(`SELECT order_id FROM tbl_order WHERE order_number='ORD-PC${stamp % 100000}'`);
  sql(`INSERT INTO tbl_order_details(order_id,product_id,product_code,product_name,product_quantity,buying_price,selling_price,product_tax,sub_total,price_option) VALUES (${oid},${polo},'POLO','Polo Shirt',1,300,500,0,500,'retail')`);
  sql(`INSERT INTO tbl_invoice(invoice_no,order_id,invoice_date,invoice_number) VALUES (${stamp % 100000},${oid},UTC_TIMESTAMP(),'INV-PC${stamp % 100000}')`);
  for (const [path, prep] of [['sales-report', true], ['sales-summery-report', true], ['stock-report', false]]) {
    await p.goto(`${B}/dashboard/reports/${path}`, { waitUntil: 'networkidle' }); await p.waitForTimeout(800);
    if (prep) { const dd = p.locator('input[type=date]'); await dd.nth(0).fill(today); await dd.nth(1).fill(today); await p.locator('button', { hasText: 'Generate' }).first().click(); await p.waitForTimeout(2500); }
    const btn = p.locator('[data-testid=pdf-btn]');
    if (!(await btn.count())) { ok(`${path}: PDF button shown`, false, 'no button (no data?)'); continue; }
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }).catch(() => null), btn.first().click()]);
    ok(`${path}: PDF downloads on click`, !!dl && /\.pdf$/.test(dl.suggestedFilename()), dl ? dl.suggestedFilename() : 'none');
  }
  ok('no page errors on the other reports', pageErrors.length === 0, pageErrors.join(' | '));

  await br.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
