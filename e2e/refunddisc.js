// Refund breakdown (sale-discount share + deduction) and exchange discount in invoices, slips and reports.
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
const NOW = 'UTC_TIMESTAMP()', OLD = 'UTC_TIMESTAMP() - INTERVAL 40 DAY';
let ordNo = 0;
function order(t, when, lines /* [pid, code, name, qty, price, buy] */, customer) {
  const total = lines.reduce((s, l) => s + l[3] * l[4], 0); ordNo++;
  sql(`INSERT INTO tbl_order(order_no,order_number,customer_id,customer_name,customer_email,customer_phone,customer_address,shipping_address,sub_total,discount,discount_amount,total_tax,grand_total,payment_method,payment_ref,note,sales_person,order_status,order_date,shop_id)
       VALUES (${stamp % 100000 + ordNo},'ORD-RD${stamp % 100000}-${ordNo}',0,'${customer}','','','','',${total},0,0,0,${total},'cash','','','Owner',2,${when},${t.shop})`);
  const id = sql(`SELECT order_id FROM tbl_order WHERE shop_id=${t.shop} AND order_number='ORD-RD${stamp % 100000}-${ordNo}'`);
  for (const l of lines) sql(`INSERT INTO tbl_order_details(order_id,product_id,product_code,product_name,product_quantity,buying_price,selling_price,product_tax,sub_total,price_option) VALUES (${id},${l[0]},'${l[1]}','${l[2]}',${l[3]},${l[5]},${l[4]},0,${l[3] * l[4]},'retail')`);
  return id;
}
let retNo = 0;
function ret(t, when, orderId, type, method, amount, items /* [pid, code, name, qty, price, 'returned'|'exchange'] */, note) {
  retNo++;
  sql(`INSERT INTO tbl_return(return_no,order_id,return_type,refund_method,refund_amount,note,processed_by,return_date,shop_id) VALUES (${stamp % 100000 + retNo},${orderId},'${type}',${method ? `'${method}'` : 'NULL'},${amount},'${note}','Cashier Ali',${when},${t.shop})`);
  const id = sql(`SELECT return_id FROM tbl_return WHERE shop_id=${t.shop} AND return_no=${stamp % 100000 + retNo}`);
  for (const i of items) sql(`INSERT INTO tbl_return_item(return_id,product_id,product_name,product_code,qty,unit_price,sub_total,item_type) VALUES (${id},${i[0]},'${i[2]}','${i[1]}',${i[3]},${i[4]},${i[3] * i[4]},'${i[5]}')`);
  return stamp % 100000 + retNo;
}


// order with a % discount, plus its invoice row (so it's in the Sales Report)
function discOrder(t, lines, pct, customer) {
  const sub = lines.reduce((s, l) => s + l[3] * l[4], 0), dAmt = Math.round(sub * pct) / 100, grand = sub - dAmt; ordNo++;
  const num = `ORD-RD${stamp % 100000}-${ordNo}`;
  sql(`INSERT INTO tbl_order(order_no,order_number,customer_id,customer_name,customer_email,customer_phone,customer_address,shipping_address,sub_total,discount,discount_amount,total_tax,grand_total,payment_method,payment_ref,note,sales_person,order_status,order_date,shop_id)
       VALUES (${stamp % 100000 + ordNo},'${num}',0,'${customer}','','','','',${sub},${pct},${dAmt},0,${grand},'cash','','','Owner',2,UTC_TIMESTAMP(),${t.shop})`);
  const id = sql(`SELECT order_id FROM tbl_order WHERE order_number='${num}'`);
  for (const l of lines) sql(`INSERT INTO tbl_order_details(order_id,product_id,product_code,product_name,product_quantity,buying_price,selling_price,product_tax,sub_total,price_option) VALUES (${id},${l[0]},'${l[1]}','${l[2]}',${l[3]},${l[5]},${l[4]},0,${l[3] * l[4]},'retail')`);
  sql(`INSERT INTO tbl_invoice(invoice_no,order_id,invoice_date,invoice_number) VALUES (${stamp % 100000 + ordNo},${id},UTC_TIMESTAMP(),'INV-RD${stamp % 100000}-${ordNo}')`);
  return { id, num };
}
const ymdToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` };

async function openRefund(p, orderId) {
  await p.goto(`${B}/dashboard/order-process/invoice/${orderId}?isOrder=false`, { waitUntil: 'networkidle' }); await p.waitForTimeout(800);
  await p.locator('button', { hasText: 'Return / Exchange' }).first().click(); await p.waitForTimeout(500);
}

(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const pp = await login(await br.newContext(), 'platform', 'owner@platform.test', 'PlatformPass123');
  const t = await tenant(pp, 'Refund Disc', 'general');
  sql(`INSERT INTO tbl_category(category_name,tenant_id) VALUES ('Shoes',${t.tid})`);
  const cat = sql(`SELECT category_id FROM tbl_category WHERE tenant_id=${t.tid} AND category_name='Shoes'`);
  const A = `SHOE${stamp % 10000}`, Bc = `SOCK${stamp % 10000}`;
  const shoe = product(t, A, `BCS${stamp % 100000}`, 'Running Shoe', 600, 1000, 10, cat);
  const sock = product(t, Bc, `BCK${stamp % 100000}`, 'Sport Socks', 300, 500, 10, cat);
  // 2 shoes + 1 socks = 2500, 10% off = 2250
  const o1 = discOrder(t, [[shoe, A, 'Running Shoe', 2, 1000, 600], [sock, Bc, 'Sport Socks', 1, 500, 300]], 10, 'Usman Tariq');

  const c = await br.newContext({ viewport: { width: 1440, height: 950 } }); await c.addInitScript(init);
  const p = await login(c, t.slug, t.EM);

  // ── refund 1 shoe with a 50 deduction
  await openRefund(p, o1.id);
  await p.locator('.modal-body table tbody tr', { hasText: 'Running Shoe' }).locator('input[type=number]').fill('1'); await p.waitForTimeout(200);
  const txt = async (id) => (await p.locator(`[data-testid=${id}]`).innerText().catch(() => '')).replace(/\s+/g, ' ');
  ok('refund window: sale discount share − 100.00', /100\.00/.test(await txt('refund-sale-disc')), await txt('refund-sale-disc'));
  ok('refund window: refund to customer 900.00 before any deduction', /900\.00/.test(await txt('refund-to-customer')), await txt('refund-to-customer'));
  await p.fill('[data-testid=ref-deduction]', '99999'); await p.locator('.modal-footer .btn-danger').click(); await p.waitForTimeout(700);
  ok('a deduction bigger than the refund is refused', /more than the refund/i.test(await toasts(p)) && sql(`SELECT COUNT(*) FROM tbl_return WHERE order_id=${o1.id}`) === '0', await toasts(p));
  await p.fill('[data-testid=ref-deduction]', '50'); await p.waitForTimeout(200);
  ok('deduction 50 → refund 850.00', /50\.00/.test(await txt('ref-ded-value')) && /850\.00/.test(await txt('refund-to-customer')), (await txt('ref-ded-value')) + ' / ' + (await txt('refund-to-customer')));
  await p.locator('.modal-footer .btn-danger').click(); await p.waitForTimeout(2500);
  ok('saved: refund 850, deduction 50, order refunded_total 850', sql(`SELECT CONCAT(refund_amount,'/',refund_deduction) FROM tbl_return WHERE order_id=${o1.id}`) === '850.00/50.00' && sql(`SELECT refunded_total FROM tbl_order WHERE order_id=${o1.id}`) === '850.00', sql(`SELECT CONCAT(refund_amount,'/',refund_deduction) FROM tbl_return WHERE order_id=${o1.id}`));
  ok('activity log mentions the deduction', sql(`SELECT COUNT(*) FROM tbl_activity_log WHERE description LIKE '%order #${o1.id}%deduction 50.00%'`) === '1');

  // ── refund the socks with a 10% deduction: 500 − 50 sale discount = 450, 10% = 45 → 405
  await openRefund(p, o1.id);
  await p.locator('.modal-body table tbody tr', { hasText: 'Sport Socks' }).locator('input[type=number]').fill('1'); await p.waitForTimeout(200);
  await p.click('[data-testid=ref-ded-percent]'); await p.fill('[data-testid=ref-deduction]', '10'); await p.waitForTimeout(200);
  ok('10% deduction on 450 = − 45.00, refund 405.00', /45\.00/.test(await txt('ref-ded-value')) && /405\.00/.test(await txt('refund-to-customer')), (await txt('ref-ded-value')) + ' / ' + (await txt('refund-to-customer')));
  await p.locator('.modal-footer .btn-danger').click(); await p.waitForTimeout(2500);
  ok('second refund saved: 405 with 45 deduction; order total refunded 1255', sql(`SELECT COUNT(*) FROM tbl_return WHERE order_id=${o1.id} AND refund_amount=405 AND refund_deduction=45`) === '1' && sql(`SELECT refunded_total FROM tbl_order WHERE order_id=${o1.id}`) === '1255.00');

  // ── invoice page
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  ok('invoice: Refunded −1255.00', /1255\.00/.test(await txt('refunded-line')), await txt('refunded-line'));
  const bd = await txt('refund-breakdown');
  ok('invoice totals show items 1500 · sale discount −150 · deduction −95', /items 1500\.00/.test(bd) && /sale discount −150\.00/.test(bd) && /deduction −95\.00/.test(bd), bd);
  const parts = await p.locator('[data-testid=hist-refund-parts]').allInnerTexts();
  ok('invoice history: each refund shows its breakdown', parts.length === 2 && parts.some(x => /deduction −50\.00/.test(x)) && parts.some(x => /deduction −45\.00/.test(x)), parts.join(' | '));
  await p.screenshot({ path: 'refunddisc_01_invoice.png', fullPage: true });
  // ── refund slip reprint
  const views = p.locator('button', { hasText: 'View' });
  let slipOk = false, slipTxt = '';
  for (let i = 0; i < await views.count(); i++) {
    await views.nth(i).click(); await p.waitForTimeout(600);
    slipTxt = (await p.locator('#return-invoice-print').innerText().catch(() => '')).replace(/\s+/g, ' ');
    if (/Running Shoe/.test(slipTxt)) { slipOk = true; break }
    await p.mouse.click(5, 5); await p.waitForTimeout(300);
  }
  ok('refund slip: Less Sale Discount -100.00, Less Deduction -50.00, Amount Refunded 850.00', slipOk && /-100\.00/.test(await txt('ri-sale-disc')) && /-50\.00/.test(await txt('ri-deduction')) && /850\.00/.test(await txt('ri-refunded')), slipTxt.slice(0, 400));
  ok('refund slip summary: Returned Items Value 1000.00 … Amount Refunded to Customer 850.00', /Returned Items Value: 1000\.00/.test(slipTxt) && /Sale Discount: -100\.00/.test(slipTxt) && /Deduction: -50\.00/.test(slipTxt) && /Amount Refunded to Customer: 850\.00/.test(slipTxt));
  await p.locator('#return-invoice-print').screenshot({ path: 'refunddisc_02_slip.png' });

  // ── returns records + history
  await p.goto(`${B}/dashboard/order-process/returns`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  const rl = (await p.locator('[data-testid=rl-disc]').allInnerTexts()).map(x => x.replace(/\s+/g, ' '));
  ok('records list: discount column shows sale share + deduction', rl.some(x => /-150\.00/.test(x) && /sale 100\.00 · deduction 50\.00/.test(x)) && rl.some(x => /-95\.00/.test(x) && /deduction 45\.00/.test(x)), rl.join(' | '));
  await p.click('[data-testid=rt-tab-history]'); await p.waitForSelector('[data-testid=rh-table]', { timeout: 15000 }).catch(() => {});
  const md = await txt('rh-money-disc');
  ok('history: money refunded 1,255 less sale discount 150 · deduction 95', /1,255/.test(await txt('rh-money')) && /sale discount .*150/.test(md) && /deduction .*95/.test(md), (await txt('rh-money')) + ' | ' + md);
  const rhd = (await p.locator('[data-testid=rh-disc]').allInnerTexts()).map(x => x.replace(/\s+/g, ' '));
  ok('history rows: discount with breakdown', rhd.some(x => /150/.test(x) && /deduction .*50/.test(x)), rhd.join(' | '));

  // ── exchange discount for the profit check: socks order, socks back, shoe out, 500 discount
  const o2 = discOrder(t, [[sock, Bc, 'Sport Socks', 1, 500, 300]], 0, 'Hina Shah');
  sql(`INSERT INTO tbl_return(return_no,order_id,return_type,refund_method,refund_amount,exchange_discount,note,processed_by,return_date,shop_id) VALUES (${stamp % 100000 + 77},${o2.id},'exchange',NULL,0,500,'','Owner',UTC_TIMESTAMP(),${t.shop})`);
  const r2 = sql(`SELECT return_id FROM tbl_return WHERE order_id=${o2.id}`);
  sql(`INSERT INTO tbl_return_item(return_id,product_id,product_name,product_code,qty,unit_price,sub_total,item_type) VALUES (${r2},${sock},'Sport Socks','${Bc}',1,500,500,'returned'),(${r2},${shoe},'Running Shoe','${A}',1,1000,1000,'exchange')`);

  // ── the perfume case: returned 3,000; new item 5,000 − 2,000 discount = 3,000 → the sale stays 3,000
  const PF = `PERF${stamp % 10000}`, WT = `WATCH${stamp % 10000}`;
  const perfume = product(t, PF, `BCP${stamp % 100000}`, 'Perfume', 1800, 3000, 5, cat);
  const watch = product(t, WT, `BCW${stamp % 100000}`, 'Watch', 3200, 5000, 5, cat);
  const exch = (o, disc, no) => {
    sql(`INSERT INTO tbl_return(return_no,order_id,return_type,refund_method,refund_amount,exchange_discount,note,processed_by,return_date,shop_id) VALUES (${stamp % 100000 + no},${o.id},'exchange',NULL,0,${disc},'','Owner',UTC_TIMESTAMP(),${t.shop})`);
    const rid = sql(`SELECT return_id FROM tbl_return WHERE order_id=${o.id}`);
    sql(`INSERT INTO tbl_return_item(return_id,product_id,product_name,product_code,qty,unit_price,sub_total,item_type) VALUES (${rid},${perfume},'Perfume','${PF}',1,3000,3000,'returned'),(${rid},${watch},'Watch','${WT}',1,5000,5000,'exchange')`);
  };
  const o3 = discOrder(t, [[perfume, PF, 'Perfume', 1, 3000, 1800]], 0, 'Perfume Even'); exch(o3, 2000, 81);
  const o4 = discOrder(t, [[perfume, PF, 'Perfume', 1, 3000, 1800]], 0, 'Perfume Pays More'); exch(o4, 1900, 82);

  // ── sales report
  await p.goto(`${B}/dashboard/reports/sales-report`, { waitUntil: 'networkidle' }); await p.waitForTimeout(800);
  const dates = p.locator('input[type=date]'); if (await dates.count() >= 2) { await dates.nth(0).fill(ymdToday()); await dates.nth(1).fill(ymdToday()); }
  await p.locator('button', { hasText: /Generate|Show|Run/ }).first().click(); await p.waitForTimeout(3000);
  const rows = await p.locator('.rpt-table tbody tr').allInnerTexts();
  const r1t = (rows.find(r => r.includes(`INV-RD${stamp % 100000}-1`)) || '').replace(/\s+/g, ' ');
  ok('sales report: sale 1 grand total after refunds = 2250 − 1255 = 995.00', /995\.00/.test(r1t), r1t);
  const r2t = (rows.find(r => r.includes(`INV-RD${stamp % 100000}-2`)) || '').replace(/\s+/g, ' ');
  ok('sales report: exchange discount -500.00 and profit −100.00 (socks back, shoe out)', /-500\.00/.test(r2t) && /-100\.00/.test(r2t), r2t);
  const cells = (inv) => { const r = rows.find(x => x.includes(inv)) || ''; return r.split('\t').map(x => x.trim()) };
  const c3 = cells(`INV-RD${stamp % 100000}-3`), c4 = cells(`INV-RD${stamp % 100000}-4`);
  // columns: # | Invoice | Date | Cost | Selling | Tax | Discount | Exch. Discount | Refunded | Grand Total | Profit
  ok('perfume exchange evened by discount: Selling 5000, Exch. Discount −2000, Grand Total stays 3000.00, profit 3000 − 3200 = −200', c3[4] === '5000.00' && c3[7] === '-2000.00' && c3[9] === '3000.00' && c3[10] === '-200.00', c3.join(' | '));
  ok('perfume exchange with smaller discount (1900): sale grows only by the 100 difference → 3100.00', c4[9] === '3100.00' && c4[7] === '-1900.00', c4.join(' | '));
  ok('socks→shoe exchange: Selling 1000, Grand Total stays 500.00', /1000\.00/.test(r2t) && (cells(`INV-RD${stamp % 100000}-2`)[9] === '500.00'), cells(`INV-RD${stamp % 100000}-2`).join(' | '));
  ok('sales report: discount KPI includes exchange discounts (500 + 2000 + 1900)', /4400/.test(await txt('exdisc-total')), await txt('exdisc-total'));
  await p.click('[data-testid=refunds-tab]'); await p.waitForTimeout(800);
  const ded = await p.locator('[data-testid=ref-row-deduction]').allInnerTexts(), sd = await p.locator('[data-testid=ref-row-salediscount]').allInnerTexts();
  ok('refunds tab: deductions −50 and −45, sale discount −100 and −50', ded.join() .includes('-50.00') && ded.join().includes('-45.00') && sd.join().includes('-100.00') && sd.join().includes('-50.00'), ded.join() + ' / ' + sd.join());
  ok('refunds tab: discounts KPI 245', /245/.test(await txt('refund-discounts')), await txt('refund-discounts'));
  await p.screenshot({ path: 'refunddisc_03_refunds_tab.png', fullPage: true });

  await br.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
