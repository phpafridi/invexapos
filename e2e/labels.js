// Printers & labels through QZ Tray (a fake QZ Tray records every job): label printer type, label size / options /
// preview, per-type defaults, Barcode page (categories, search, Barcode / QR / SKU, "How many labels?"), the printed
// labels decode back to the right code, and documents also go through QZ Tray. No print window is ever opened.
const { chromium } = require('playwright'); const { execSync, spawn } = require('child_process'); const fs = require('fs'); const path = require('path');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100'; const stamp = Date.now(); let pass = 0, fail = 0; const PASS = 'ShopPass12345';
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
const JOBS = path.join(__dirname, 'fakeqz-jobs.jsonl');
const jobs = () => (fs.existsSync(JOBS) ? fs.readFileSync(JOBS, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
const prints = () => jobs().filter(j => j.t === 'print');
let qzProc = null;
const startQz = async () => { qzProc = spawn('node', [path.join(__dirname, 'fakeqz.js')], { stdio: 'ignore', env: { ...process.env, FAKEQZ_PRINTERS: 'POS-80,IT-505U', FAKEQZ_DEFAULT: 'POS-80' } }); await new Promise(r => setTimeout(r, 800)); };
const stopQz = async () => { if (qzProc) { qzProc.kill(); qzProc = null; await new Promise(r => setTimeout(r, 500)); } };
async function login(ctx, slug, email, pw = PASS) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw); await p.click('button[type=submit]');
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 30000 }).catch(() => {}); await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
const init = () => { try { localStorage.setItem('invexa:tour:off', '1'); localStorage.setItem('invexa:look', JSON.stringify({ theme: 'aurora', nav: 'sidebar' })) } catch {} };
const toasts = (p) => p.locator('[data-sonner-toast]').allInnerTexts().then(a => a.join(' | ')).catch(() => '');
// render each label of a printed job at its real size and decode it like a scanner would
async function decodeJob(br, job) {
  const W = job.options.size.width, H = job.options.size.height;
  const pg = await br.newPage({ viewport: { width: Math.ceil(W * 3.78 * 4), height: Math.ceil(H * 3.78 * 4) }, deviceScaleFactor: 1 });
  const html = job.data[0].data.replace('<style>', `<style>html{zoom:4}`);
  await pg.setContent(html); await pg.waitForTimeout(200);
  const n = await pg.locator('.lbl').count(); const out = [];
  for (let i = 0; i < Math.min(n, 3); i++) {
    const f = path.join(__dirname, `lbl_${stamp}_${i}.png`); await pg.locator('.lbl').nth(i).screenshot({ path: f });
    out.push(execSync(`python3 -c "import zxingcpp,sys;from PIL import Image;r=zxingcpp.read_barcodes(Image.open(sys.argv[1]).convert('L'));print('|'.join(x.text for x in r))" ${f}`).toString().trim());
    fs.unlinkSync(f);
  }
  const text = await pg.locator('.lbl').first().innerText(); await pg.close();
  return { n, decoded: out, text };
}
(async () => {
  try { fs.unlinkSync(JOBS) } catch {}
  await startQz();
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const plat = await br.newContext(); const pp = await login(plat, 'platform', 'owner@platform.test', 'PlatformPass123');
  const EM = `lb${stamp}@x.test`;
  await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: 'Label Mart', owner_name: 'Hamza', owner_email: EM, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: 'retail' } });
  const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE owner_email='${EM}'`), shop = sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug = sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`);
  const tx = sql(`SELECT tax_id FROM tbl_tax WHERE tenant_id=${tid} LIMIT 1`) || sql(`SELECT tax_id FROM tbl_tax LIMIT 1`);
  sql(`INSERT INTO tbl_category(category_name,tenant_id) VALUES ('Drinks',${tid}),('Snacks',${tid})`);
  const cDr = sql(`SELECT category_id FROM tbl_category WHERE tenant_id=${tid} AND category_name='Drinks'`), cSn = sql(`SELECT category_id FROM tbl_category WHERE tenant_id=${tid} AND category_name='Snacks'`);
  const mk = (name, code, cat, price, sku) => sql(`INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status,sku) VALUES ('${code}','${name}','',${cat},'','${code}',${tx},'pcs',${tid},1,${sku ? `'${sku}'` : 'NULL'}); INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (LAST_INSERT_ID(),${shop},0,${price});`);
  const C1 = `896101${String(stamp).slice(-7)}`;
  mk('Pepsi 345ml', C1, cDr, 120, `SKU-PEP-${stamp % 10000}`); mk('7Up 500ml', `7UP${stamp % 100000}`, cDr, 90); mk('Lays Masala', `LAYS${stamp % 100000}`, cSn, 50);

  const c = await br.newContext({ viewport: { width: 1366, height: 900 } }); await c.addInitScript(init);
  let popups = 0; c.on('page', () => { popups++ });
  const p = await login(c, slug, EM); popups = 0;

  // ── no label printer yet
  await p.goto(`${B}/dashboard/product/barcode-print`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  ok('Barcode page says there is no label printer yet, with a link to Printer Settings', (await p.locator('[data-testid=bp-noprinter] a[href="/dashboard/settings/printer-settings"]').count()) === 1);

  // ── Printer Settings
  await p.goto(`${B}/dashboard/settings/printer-settings`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  ok('Printer Settings sees QZ Tray and its printers', /QZ Tray is running · 2 printer/.test(await p.locator('[data-testid=qz-ok]').innerText().catch(() => '')));
  ok('no "Print window" choice any more', (await p.locator('[data-testid=pm-browser]').count()) === 0);
  const opts = await p.locator('[data-testid=ps-applies] option').allInnerTexts();
  ok('Applies To offers Barcode Labels and QR Code Labels', opts.includes('Barcode Labels') && opts.includes('QR Code Labels'), opts.join(','));
  // nothing set up: a document still goes through QZ Tray, to the computer's default printer
  let before = prints().length;
  await p.click('[data-testid=ps-test]'); await p.waitForTimeout(1500);
  let j = prints().slice(before);
  ok('with no printer set up, a test print goes through QZ Tray to the default printer (POS-80)', j.length >= 1 && j[0].printer.name === 'POS-80' && j[0].data[0].format === 'html', JSON.stringify(j[0]?.printer));
  ok('…and the request is signed (no "Allow?" pop-up)', j.length >= 1 && j[0].signed && jobs().some(x => x.t === 'cert' && x.cert));

  // receipt printer: all documents, default
  await p.selectOption('[data-testid=ps-applies]', 'all'); await p.fill('[data-testid=ps-name]', 'POS-80');
  await p.locator('label.ps-sw', { hasText: 'Default document printer' }).locator('input').check();
  await p.click('[data-testid=ps-save]'); await p.waitForTimeout(1500);
  // label printer
  await p.selectOption('[data-testid=ps-applies]', 'barcode');
  ok('a label printer shows label settings instead of receipt options', (await p.locator('[data-testid=ps-label-card]').count()) === 1 && (await p.locator('[data-testid=ps-paper]').count()) === 0 && (await p.locator('text=What is on the slip').count()) === 0);
  const sizes = await p.locator('[data-testid=ps-lsize] option').allInnerTexts();
  ok('19 common label sizes from 25 × 15 to 100 × 150 mm, plus Custom', sizes.length === 20 && sizes[0] === '25 × 15 mm' && sizes[18] === '100 × 150 mm' && /Custom/.test(sizes[19]), sizes.length + '');
  await p.selectOption('[data-testid=ps-lsize]', 'custom'); await p.fill('[data-testid=ps-lw]', '45'); await p.fill('[data-testid=ps-lh]', '28'); await p.waitForTimeout(600);
  ok('custom size is shown on the live preview', /45 × 28 mm/.test(await p.locator('h3', { hasText: 'Label preview' }).innerText()));
  await p.selectOption('[data-testid=ps-lsize]', '40x30'); await p.waitForTimeout(800);
  const prevHtml = await p.locator('[data-testid=ps-lprev-barcode]').getAttribute('srcdoc');
  ok('live preview: one 40 × 30 mm label with name, barcode, code and price', /40mm 30mm/.test(prevHtml) && /Pepsi 345ml/.test(prevHtml) && /<svg/.test(prevHtml) && /8961014000287/.test(prevHtml) && /Rs 120/.test(prevHtml));
  await p.locator('label.ps-sw', { has: p.locator('[data-testid=ps-lprice]') }).locator('input').uncheck(); await p.waitForTimeout(500);
  ok('switching off "Show price" updates the preview', !/Rs 120/.test(await p.locator('[data-testid=ps-lprev-barcode]').getAttribute('srcdoc')));
  await p.locator('label.ps-sw', { has: p.locator('[data-testid=ps-lprice]') }).locator('input').check();
  await p.fill('[data-testid=ps-name]', 'IT-505U');
  await p.locator('label.ps-sw', { hasText: 'Default label printer' }).locator('input').check();
  await p.click('[data-testid=ps-save]'); await p.waitForTimeout(1500);
  const defs = sql(`SELECT GROUP_CONCAT(CONCAT(printer_name,':',is_default) ORDER BY printer_id) FROM tbl_printer_setting WHERE shop_id=${shop}`);
  ok('label printer and receipt printer are BOTH default (one default per type)', defs === 'POS-80:1,IT-505U:1', defs);

  // ── Barcode page
  await p.goto(`${B}/dashboard/product/barcode-print`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
  ok('small shop: categories start open', (await p.locator('[data-testid=bp-item]').count()) === 3);
  ok('products are grouped by category', (await p.locator('[data-testid=bp-group]').count()) === 2 && /Drinks/.test(await p.locator('[data-testid=bp-group]').first().innerText()));
  await p.locator('[data-testid=bp-group] > button', { hasText: 'Snacks' }).click(); await p.waitForTimeout(200);
  ok('a category can be collapsed', !(await p.locator('[data-testid=bp-group]', { hasText: 'Snacks' }).innerText()).includes('Lays'));
  await p.fill('[data-testid=bp-search]', 'lays'); await p.waitForTimeout(300);
  ok('search finds the product (and opens its category)', (await p.locator('[data-testid=bp-item]').count()) === 1 && /Lays Masala/.test(await p.locator('[data-testid=bp-item]').innerText()));
  await p.fill('[data-testid=bp-search]', ''); await p.selectOption('[data-testid=bp-cat]', 'Drinks'); await p.waitForTimeout(300);
  ok('category filter', (await p.locator('[data-testid=bp-group]').count()) === 1 && (await p.locator('[data-testid=bp-item]').count()) === 2);
  const pep = p.locator('[data-testid=bp-item]', { hasText: 'Pepsi' });
  ok('each product has Barcode, QR, and SKU (when it has one)', (await pep.locator('[data-testid=bp-barcode]').count()) === 1 && (await pep.locator('[data-testid=bp-qr]').count()) === 1 && (await pep.locator('[data-testid=bp-sku]').count()) === 1 && (await p.locator('[data-testid=bp-item]', { hasText: '7Up' }).locator('[data-testid=bp-sku]').count()) === 0);
  await pep.locator('[data-testid=bp-barcode]').click(); await p.waitForTimeout(800);
  const bpv = await p.locator('[data-testid=bp-preview]').getAttribute('srcdoc');
  ok('label preview shows name, barcode, code and price', /Pepsi 345ml/.test(bpv) && /<svg/.test(bpv) && bpv.includes(C1) && /Rs 120/.test(bpv));
  ok('says which printer it will use', /IT-505U/.test(await p.locator('[data-testid=bp-printer]').innerText()));

  before = prints().length;
  await p.click('[data-testid=print-labels]'); await p.waitForSelector('[data-testid=label-count]');
  ok('Print asks "How many labels?"', (await p.locator('[role=dialog][aria-label="How many labels?"]').count()) === 1);
  await p.fill('[data-testid=label-count]', '1001'); await p.press('[data-testid=label-count]', 'Enter'); await p.waitForTimeout(600);
  ok('more than 1000 is refused', prints().length === before && /1 to 1000/.test(await toasts(p)));
  await p.fill('[data-testid=label-count]', '3'); await p.press('[data-testid=label-count]', 'Enter'); await p.waitForTimeout(2000);
  j = prints().slice(before);
  ok('Enter prints: ONE job to IT-505U through QZ Tray, label size 40 × 30 mm', j.length === 1 && j[0].printer.name === 'IT-505U' && j[0].options.size.width === 40 && j[0].options.size.height === 30 && j[0].options.units === 'mm', JSON.stringify(j[0]?.options?.size));
  let d = j[0] ? await decodeJob(br, j[0]) : { n: 0, decoded: [] };
  ok('3 labels, one barcode per label', d.n === 3);
  ok('every printed barcode scans back as the product code', d.decoded.length === 3 && d.decoded.every(x => x === C1), d.decoded.join(','));
  ok('label text: name, code and price', /Pepsi 345ml/.test(d.text) && d.text.includes(C1) && /Rs 120/.test(d.text));

  // QR → the barcode label printer (no QR printer set up)
  before = prints().length;
  await pep.locator('[data-testid=bp-qr]').click(); await p.waitForTimeout(800);
  ok('QR uses the barcode label printer when there is no QR printer', /IT-505U/.test(await p.locator('[data-testid=bp-printer]').innerText()));
  await p.click('[data-testid=print-labels]'); await p.fill('[data-testid=label-count]', '2'); await p.click('[data-testid=label-go]'); await p.waitForTimeout(2000);
  j = prints().slice(before); d = j[0] ? await decodeJob(br, j[0]) : { n: 0, decoded: [] };
  ok('QR labels print and scan back as the product code', j.length === 1 && d.n === 2 && d.decoded.every(x => x === C1), d.decoded.join(','));

  // SKU
  before = prints().length;
  await pep.locator('[data-testid=bp-sku]').click(); await p.waitForTimeout(600);
  await p.click('[data-testid=print-labels]'); await p.fill('[data-testid=label-count]', '1'); await p.click('[data-testid=label-go]'); await p.waitForTimeout(2000);
  j = prints().slice(before); d = j[0] ? await decodeJob(br, j[0]) : { n: 0, decoded: [] };
  ok('SKU label scans back as the SKU', d.decoded[0] === `SKU-PEP-${stamp % 10000}`, d.decoded.join(','));

  // upside down
  const pid = sql(`SELECT printer_id FROM tbl_printer_setting WHERE shop_id=${shop} AND printer_name='IT-505U'`);
  await p.goto(`${B}/dashboard/settings/printer-settings`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1000);
  await p.click(`[data-testid=ps-edit-${pid}]`); await p.waitForTimeout(500);
  await p.locator('label.ps-sw', { has: p.locator('[data-testid=ps-lflip]') }).locator('input').check(); await p.click('[data-testid=ps-save]'); await p.waitForTimeout(1500);
  await p.goto(`${B}/dashboard/product/barcode-print`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1200);
  before = prints().length;
  await p.locator('[data-testid=bp-item]', { hasText: 'Lays' }).locator('[data-testid=bp-barcode]').click();
  await p.waitForTimeout(500); await p.click('[data-testid=print-labels]'); await p.press('[data-testid=label-count]', 'Enter'); await p.waitForTimeout(2000);
  j = prints().slice(before); d = j[0] ? await decodeJob(br, j[0]) : { n: 0, decoded: [] };
  ok('"Print upside down" turns the label 180° and it still scans', j.length === 1 && /rotate\(180deg\)/.test(j[0].data[0].data) && d.decoded[0] === `LAYS${stamp % 100000}`, d.decoded.join(','));

  // documents go to the receipt printer through QZ Tray, labels never do
  before = prints().length;
  await p.goto(`${B}/dashboard/settings/printer-settings`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1000);
  const recId = sql(`SELECT printer_id FROM tbl_printer_setting WHERE shop_id=${shop} AND printer_name='POS-80'`);
  await p.locator('tr', { has: p.locator(`[data-testid=ps-edit-${recId}]`) }).locator('button', { hasText: 'Test' }).click(); await p.waitForTimeout(1500);
  j = prints().slice(before);
  ok('documents print on the receipt printer (POS-80) through QZ Tray', j.length >= 1 && j[0].printer.name === 'POS-80');

  // QZ Tray not running: a clear message, nothing printed, no print window for labels
  await stopQz();
  await p.goto(`${B}/dashboard/product/barcode-print`, { waitUntil: 'networkidle' }); await p.waitForTimeout(1200);
  popups = 0;
  await p.locator('[data-testid=bp-item]', { hasText: '7Up' }).locator('[data-testid=bp-barcode]').click(); await p.waitForTimeout(500);
  await p.click('[data-testid=print-labels]'); await p.press('[data-testid=label-count]', 'Enter'); await p.waitForTimeout(4000);
  ok('QZ Tray not running: labels say so and NO print window opens', /QZ Tray is not running/.test(await toasts(p)) && popups === 0, await toasts(p));

  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(async (e) => { console.error(e); await stopQz(); process.exit(1); });
