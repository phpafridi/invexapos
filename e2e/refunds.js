// Refunds shown correctly: partial refund at paid value, statuses, lists, invoice page, sales report, dashboard.
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100';
const stamp = Date.now(); let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
async function login(ctx, slug, email, pw) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email], input[type=email]', email); await p.fill('input[type=password]', pw);
  await Promise.all([p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 60000 }).catch(() => {}), p.click('button[type=submit]')]);
  await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
async function refund(p, orderId, qty) {
  await p.goto(`${B}/dashboard/order-process/invoice/${orderId}?isOrder=true`, { waitUntil: 'networkidle' });
  await p.click('button:has-text("Return / Exchange")');
  await p.locator('input[type=number][max]').first().fill(String(qty));
  const shown = await p.locator('[data-testid=refund-to-customer]').innerText().catch(() => null);
  await p.click('button:has-text("Process Refund")');
  await p.waitForTimeout(2500); return shown;
}
(async () => {
  const br = await chromium.launch(); const plat = await br.newContext(); await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  const NAME = `Refund Traders ${stamp}`, EM = `rf${stamp}@x.test`;
  await plat.request.post(`${B}/api/platform/tenants`, { data: { business_name: NAME, owner_name: 'Rafi', owner_email: EM, owner_phone: '0300', password: 'ShopPass12345', plan_code: 'starter', trial_days: 14 } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${NAME}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  sql(`SET FOREIGN_KEY_CHECKS=0;
    INSERT INTO tbl_customer(customer_code,customer_name,email,phone,address,discount,tenant_id) VALUES (1,'Walk-in','','','','0',${tid}); SET @cu=LAST_INSERT_ID();
    INSERT INTO tbl_category(category_name,tenant_id) VALUES ('Shoes',${tid}); SET @c=LAST_INSERT_ID();
    INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('SH1','Shoe','',@c,'','SH1',0,'pcs',${tid},1); SET @p=LAST_INSERT_ID();
    INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@p,${shop},3000,5000); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity) VALUES (@p,${shop},10);
    INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('BG1','Bag','',@c,'','BG1',0,'pcs',${tid},1); SET @q=LAST_INSERT_ID();
    INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@q,${shop},50,2600); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity) VALUES (@q,${shop},10);
    INSERT INTO tbl_order(shop_id,order_no,order_number,order_date,customer_id,customer_name,customer_email,customer_phone,customer_address,shipping_address,sub_total,discount,discount_amount,total_tax,grand_total,payment_method,payment_ref,order_status,note,sales_person) VALUES (${shop},1,'RF${stamp}-1',UTC_TIMESTAMP(),@cu,'Walk-in','','','','',10000,0,0,0,10000,'cash','',2,'','Rafi'); SET @o1=LAST_INSERT_ID();
    INSERT INTO tbl_order_details(product_id,order_id,product_code,product_name,product_quantity,buying_price,selling_price,product_tax,sub_total,price_option) VALUES (@p,@o1,'SH1','Shoe',2,3000,5000,0,10000,'retail');
    INSERT INTO tbl_invoice(invoice_no,invoice_number,order_id,invoice_date) VALUES (1,'RFI${stamp}-1',@o1,UTC_TIMESTAMP());
    INSERT INTO tbl_order(shop_id,order_no,order_number,order_date,customer_id,customer_name,customer_email,customer_phone,customer_address,shipping_address,sub_total,discount,discount_amount,total_tax,grand_total,payment_method,payment_ref,order_status,note,sales_person) VALUES (${shop},2,'RF${stamp}-2',UTC_TIMESTAMP(),@cu,'Walk-in','','','','',2600,0,2500,0,100,'cash','',2,'','Rafi'); SET @o2=LAST_INSERT_ID();
    INSERT INTO tbl_order_details(product_id,order_id,product_code,product_name,product_quantity,buying_price,selling_price,product_tax,sub_total,price_option) VALUES (@q,@o2,'BG1','Bag',1,50,2600,0,2600,'retail');
    INSERT INTO tbl_invoice(invoice_no,invoice_number,order_id,invoice_date) VALUES (2,'RFI${stamp}-2',@o2,UTC_TIMESTAMP());`);
  const o1 = sql(`SELECT order_id FROM tbl_order WHERE order_number='RF${stamp}-1'`), o2 = sql(`SELECT order_id FROM tbl_order WHERE order_number='RF${stamp}-2'`);
  const c = await br.newContext({ viewport: { width: 1300, height: 900 } }); const p = await login(c, slug, EM, 'ShopPass12345');

  await refund(p, o1, 1);
  ok('partial refund: 5000 back, sale stays a sale', sql(`SELECT CONCAT(order_status,'|',refunded_total) FROM tbl_order WHERE order_id=${o1}`) === '2|5000.00');
  ok('invoice is not voided by a partial refund', sql(`SELECT invoice_no FROM tbl_invoice WHERE order_id=${o1}`) === '1');
  const shown = await refund(p, o2, 1);
  ok('return form shows refund at paid price (100, not 2600)', /100\.00/.test(shown || ''), shown);
  ok('discounted item refund valued at 100', sql(`SELECT refund_amount FROM tbl_return WHERE order_id=${o2}`) === '100.00');
  ok('fully refunded sale is marked refunded', sql(`SELECT order_status FROM tbl_order WHERE order_id=${o2}`) === '3');

  await p.goto(`${B}/dashboard/order-process/invoice/${o1}?isOrder=true`, { waitUntil: 'networkidle' });
  await p.waitForSelector('[data-testid=net-total]');
  ok('order page: Refunded and Net Total lines', /5000\.00/.test(await p.locator('[data-testid=refunded-line]').innerText()) && /5000\.00/.test(await p.locator('[data-testid=net-total]').innerText()));
  ok('order page: status Partially Refunded', (await p.locator('[data-testid=sale-status]').innerText()) === 'Partially Refunded');
  await p.waitForFunction(() => /RETURN \/ EXCHANGE HISTORY/i.test(document.querySelector('#printableArea')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
  ok('return history shows the amount refunded', /Refund\s*5000\.00/.test(await p.locator('#printableArea').innerText()), (await p.locator('#printableArea').innerText()).slice(-200));
  ok('Print Receipt is the main button, Invoice follows the printer settings', (await p.locator('button.btn-primary:has-text("Print Receipt")').count()) === 1 && (await p.locator('[data-testid=print-invoice]').count()) === 1);
  ok('return button still offered for the rest of the sale', (await p.locator('button:has-text("Return / Exchange")').count()) === 1);
  await p.screenshot({ path: 'rf_01_order.png', fullPage: true });

  await p.goto(`${B}/dashboard/order-process/manage-order`, { waitUntil: 'networkidle' });
  const list = await p.locator('table').innerText();
  ok('order list: net 5,000 with 10,000 struck through', /5,000\s*\n?\s*10,000\s*− 5,000/.test(list) && /Partially Refunded/.test(list) && /Refunded/.test(list), list.slice(0, 300));
  await p.screenshot({ path: 'rf_02_orders.png', fullPage: true });

  await p.goto(`${B}/dashboard/order-process/manage-invoice`, { waitUntil: 'networkidle' }).catch(() => {});
  const rev = await p.locator('[data-testid=invoice-revenue]').innerText().catch(() => '');
  ok('invoice list: revenue after refunds = 5000', rev === '5000', rev);
  await p.screenshot({ path: 'rf_03_invoices.png', fullPage: true });

  await p.goto(`${B}/dashboard/reports/sales-report`, { waitUntil: 'networkidle' }).catch(() => {});
  await p.locator('input[type=date]').nth(0).fill(day); await p.locator('input[type=date]').nth(1).fill(day);
  await p.click('button:has-text("Generate")'); await p.waitForSelector('[data-testid=refunds-tab]', { timeout: 30000 });
  const tbl = await p.locator('.rpt-table').first().innerText();
  ok('sales tab: partly refunded sale appears at 5000 with -5000 refunded; fully refunded one dropped', /-5000\.00/.test(tbl) && /TOTALS \(1 records\)/.test(tbl), tbl.slice(-200));
  await p.click('[data-testid=refunds-tab]');
  ok('refunds tab: total refunded 5,100 over 2 refunds', /5100\.00/.test(await p.locator('[data-testid=refund-total]').innerText()) && /TOTAL \(2 refunds\)/.test(await p.locator('#rpt-refunds').innerText()));
  ok('refunds tab: cash per-method total and order link', /Cash/.test(await p.locator('#rpt-refunds').innerText()) && (await p.locator(`#rpt-refunds a[href*="/invoice/${o1}?isOrder=true"]`).count()) === 1);
  await p.screenshot({ path: 'rf_04_refunds_tab.png', fullPage: true });

  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
