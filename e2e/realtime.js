// Restaurant live updates over Socket.IO: instant kitchen / waiter / dispatch / rider updates, shop isolation,
// passes, emit key, shops never connect, and screens keep working (auto-refresh) when the service is down.
const { chromium, devices } = require('playwright'); const { execSync } = require('child_process');
const { io } = require('socket.io-client');
const sql = (q) => execSync(`mysql -uroot app_e2e -N -e "${q.replace(/"/g, '\\"')}"`).toString().trim();
const B = process.env.BASE_URL || 'http://localhost:3100', RT = 'http://localhost:3101'; const stamp = Date.now(); let pass = 0, fail = 0; const PASS = 'ShopPass12345';
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
async function login(ctx, slug, email) {
  const p = await ctx.newPage(); await p.goto(`${B}/login/${slug}`, { waitUntil: 'networkidle', timeout: 120000 });
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', email.startsWith('owner@platform') ? 'PlatformPass123' : PASS); await p.click('button[type=submit]');
  await p.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 30000 }).catch(() => {}); await p.waitForLoadState('networkidle').catch(() => {}); return p;
}
const tile = (p, name) => p.locator('[data-testid=touch-tile]', { hasText: name }).first();
const sendKot = async (p) => { const pop = p.waitForEvent('popup', { timeout: 6000 }).catch(() => null); await p.click('[data-testid=send-kot]'); const x = await pop; if (x) await x.close().catch(() => {}); await p.waitForTimeout(300) };
const timed = async (fn, ms = 4000) => { const t0 = Date.now(); try { await fn(ms); return Date.now() - t0 } catch { return -1 } };
const ctxOpts = { viewport: { width: 1440, height: 900 } };
async function newCtx(br, o = ctxOpts) { const c = await br.newContext(o); await c.addInitScript(() => { try { localStorage.setItem('invexa:tour:off', '1') } catch {} }); await c.route(/wa\.me|google\.com\/maps/, r => r.fulfill({ status: 200, contentType: 'text/html', body: 'x' })); return c }

(async () => {
  const br = await chromium.launch(); sql(`DELETE FROM tbl_login_attempt`);
  const health = await (await fetch(`${RT}/health`)).json().catch(() => null);
  ok('live-update service is running', health?.ok === true);
  const plat = await br.newContext(); const pp = await login(plat, 'platform', 'owner@platform.test');
  const mk = async (name, email, type) => { await pp.request.post(`${B}/api/platform/tenants`, { data: { business_name: name, owner_name: 'O', owner_email: email, owner_phone: '0300', password: PASS, plan_code: 'starter', trial_days: 14, business_type: type } }); const tid = sql(`SELECT tenant_id FROM tbl_tenant WHERE business_name='${name}'`); return { tid, shop: sql(`SELECT shop_id FROM tbl_shop WHERE tenant_id=${tid}`), slug: sql(`SELECT login_slug FROM tbl_shop WHERE tenant_id=${tid}`) } };
  const A = await mk(`Live Grill ${stamp}`, `lg${stamp}@x.test`, 'restaurant');
  const Bt = await mk(`Other Grill ${stamp}`, `og${stamp}@x.test`, 'restaurant');
  const R = await mk(`Plain Shop ${stamp}`, `ps${stamp}@x.test`, 'clothes');
  const prod = (tid, shop, code, name, cat, price) => `INSERT INTO tbl_product(product_code,product_name,product_note,category_id,barcode_path,barcode,tax_id,measurement_units,tenant_id,status) VALUES ('${code}','${name}','',(SELECT category_id FROM tbl_category WHERE tenant_id=${tid} AND category_name='${cat}'),'','${code}',0,'pcs',${tid},1); SET @x=LAST_INSERT_ID(); INSERT INTO tbl_product_price(product_id,shop_id,buying_price,selling_price) VALUES (@x,${shop},0,${price}); INSERT INTO tbl_inventory(product_id,shop_id,product_quantity) VALUES (@x,${shop},100);`
  const COOK = `lc${stamp}@x.test`, RID = `lr${stamp}@x.test`;
  sql(`SET FOREIGN_KEY_CHECKS=0; ${prod(A.tid, A.shop, 'KRH', 'Chicken Karahi', 'Main Course', 1000)} ${prod(Bt.tid, Bt.shop, 'KRH', 'Chicken Karahi', 'Main Course', 1000)}
    INSERT INTO tbl_rest_table(shop_id,name,seats) VALUES (${A.shop},'T1',4),(${Bt.shop},'T1',4);
    INSERT INTO User (id,name,email,password,flag,is_active,shop_id,tenant_id) SELECT 'lc${stamp}','Cook','${COOK}',password,'0',1,shop_id,tenant_id FROM User WHERE email='lg${stamp}@x.test';
    INSERT INTO User (id,name,email,password,flag,is_active,shop_id,tenant_id) SELECT 'lr${stamp}','Rider Live','${RID}',password,'0',1,shop_id,tenant_id FROM User WHERE email='lg${stamp}@x.test';
    INSERT INTO user_role(email,menu_name) VALUES ('${COOK}','/dashboard/restaurant/kitchen'),('${RID}','/dashboard/restaurant/rider');`);

  // passes
  const owner = await newCtx(br); const p = await login(owner, A.slug, `lg${stamp}@x.test`);
  const tokA = await (await p.request.get(`${B}/api/realtime/token`)).json();
  ok('restaurant login gets a live pass for its own shop only', tokA.enabled === true && JSON.parse(Buffer.from(tokA.token.split('.')[0], 'base64url')).s.join() === A.shop);
  const shopCtx = await newCtx(br); const sp = await login(shopCtx, R.slug, `ps${stamp}@x.test`);
  ok('a normal shop (clothes) gets a pass too — every account uses live updates now', (await (await sp.request.get(`${B}/api/realtime/token`)).json()).enabled === true);
  await p.waitForTimeout(1500); const before = (await (await fetch(`${RT}/health`)).json()).connections;
  await sp.goto(`${B}/dashboard`, { waitUntil: 'networkidle' }); await sp.waitForTimeout(1500);
  const after = (await (await fetch(`${RT}/health`)).json()).connections;
  ok('shop dashboard opens no socket', after === before, `${before} → ${after}`);
  const anon = await fetch(`${B}/api/realtime/token`); ok('no pass without login', anon.status === 401);

  // a socket for shop B listens: it must hear nothing from shop A
  const other = await newCtx(br); const op = await login(other, Bt.slug, `og${stamp}@x.test`);
  const tokB = await (await op.request.get(`${B}/api/realtime/token`)).json();
  const heardB = []; const sB = io(RT, { path: '/socket.io', transports: ['websocket'], auth: { token: tokB.token } }); sB.on('rest', m => heardB.push(m));
  const heardA = []; const sA = io(RT, { path: '/socket.io', transports: ['websocket'], auth: { token: tokA.token } }); sA.on('live', m => heardA.push(m));
  await new Promise(r => setTimeout(r, 1200));
  ok('valid passes connect', sA.connected && sB.connected);
  const forged = io(RT, { path: '/socket.io', transports: ['websocket'], auth: { token: tokB.token.split('.')[0] + '.AAAA' }, reconnection: false });
  const forgedErr = await new Promise(r => { forged.on('connect_error', e => r(e.message)); forged.on('connect', () => r('connected')); setTimeout(() => r('timeout'), 4000) });
  ok('a forged pass is refused', forgedErr === 'unauthorized', forgedErr);
  const noKey = await fetch(`${RT}/emit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ shop_id: Number(Bt.shop), topics: ['kitchen'] }) });
  ok('nobody can push events without the app’s key', noKey.status === 403);

  // kitchen screen updates instantly
  const cookCtx = await newCtx(br, { viewport: { width: 1600, height: 900 } }); const k = await login(cookCtx, A.slug, COOK);
  await k.goto(`${B}/dashboard/restaurant/kitchen`, { waitUntil: 'networkidle' });
  await k.waitForSelector('[data-testid=live-badge][data-live="1"]', { timeout: 15000 }).catch(() => {});
  ok('kitchen screen shows ● Live', (await k.locator('[data-testid=live-badge]').getAttribute('data-live')) === '1');
  await p.goto(`${B}/dashboard/restaurant`, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid=live-badge][data-live="1"]', { timeout: 15000 }).catch(() => {});
  ok('Tables & Orders shows ● Live', (await p.locator('[data-testid=live-badge]').getAttribute('data-live')) === '1');
  await p.locator('[data-testid=rest-table]', { hasText: 'T1' }).first().click(); await p.waitForSelector('[data-testid=rest-ticket]');
  await tile(p, 'Chicken Karahi').click(); await p.waitForTimeout(400);
  heardA.length = 0;
  await sendKot(p);
  let ms = await timed(t => k.waitForSelector('[data-testid=kds-card]', { timeout: t }));
  ok('order appears on the kitchen screen within 2 s, no reload (polling is 60 s while live)', ms >= 0 && ms < 2000, `${ms} ms`);
  ok('the event says what changed, not the order itself (no business data on the wire)', heardA.some(m => m.topics.includes('kitchen') && m.ticket_id) && heardA.every(m => Object.keys(m).sort().join() === 'at,ticket_id,topics'));
  ok('shop B heard nothing from shop A', heardB.length === 0, JSON.stringify(heardB).slice(0, 80));

  // kitchen → waiter: food ready bar on the open order, instantly
  await k.locator('[data-testid=kot-ready]').first().click();
  ms = await timed(t => p.waitForSelector('[data-testid=food-ready-bar]', { timeout: t }));
  ok('kitchen Ready → waiter’s open order shows 🔔 within 2 s', ms >= 0 && ms < 2000, `${ms} ms`);
  await p.click('[data-testid=mark-served]');
  ms = await timed(t => k.waitForFunction(() => document.querySelectorAll('[data-testid=kds-card]').length === 0, null, { timeout: t }));
  ok('Served → ticket leaves the kitchen screen within 2 s', ms >= 0 && ms < 2000, `${ms} ms`);

  // delivery: dispatch + rider + customer pin
  const rc = await newCtx(br, { ...devices['Pixel 7'] }); const r = await login(rc, A.slug, RID);
  await r.goto(`${B}/dashboard/restaurant/rider`, { waitUntil: 'networkidle' }); await r.waitForSelector('[data-testid=rider-duty]');
  await r.click('[data-testid=rider-duty]'); await r.waitForTimeout(800);
  const d = await newCtx(br); const dp = await login(d, A.slug, `lg${stamp}@x.test`);
  await dp.goto(`${B}/dashboard/restaurant/delivery`, { waitUntil: 'networkidle' }); await dp.waitForSelector('[data-testid=live-badge][data-live="1"]', { timeout: 15000 }).catch(() => {});
  await p.click('[data-testid=back-to-floor]').catch(() => {}); await p.goto(`${B}/dashboard/restaurant`, { waitUntil: 'networkidle' });
  await p.click('[data-testid=new-delivery]'); await p.fill('[data-testid=cust-name]', 'Ayesha'); await p.fill('[data-testid=cust-phone]', '03011234567'); await p.fill('[data-testid=cust-address]', 'DHA Phase 5');
  await p.click('[data-testid=create-order]'); await p.waitForSelector('[data-testid=rest-ticket]'); await tile(p, 'Chicken Karahi').click(); await p.waitForTimeout(400); await sendKot(p);
  ms = await timed(t => dp.waitForSelector('[data-testid=disp-card]', { timeout: t }));
  ok('new delivery appears on the dispatch board within 2 s', ms >= 0 && ms < 2000, `${ms} ms`);
  ok('rider panel shows the rider on duty (live)', /Rider Live[\s\S]*(Free|Assigned)/.test(await dp.locator('[data-testid=rider-panel]').innerText()));
  await k.locator('[data-testid=kot-ready]').first().click(); await dp.waitForTimeout(1200);
  await dp.selectOption('[data-testid=disp-rider]', { label: 'Rider Live — free' });
  ms = await timed(t => r.waitForSelector('[data-testid=rider-job]', { timeout: t }), 5000);
  ok('assigning the rider → job rings on the rider’s phone within 2 s', ms >= 0 && ms < 2000, `${ms} ms`);
  // customer sends the pin
  const tk = sql(`SELECT ticket_id FROM tbl_rest_ticket WHERE shop_id=${A.shop} AND order_type='delivery' ORDER BY ticket_id DESC LIMIT 1`);
  sql(`UPDATE tbl_rest_ticket SET location_token='locationtok${stamp}' WHERE ticket_id=${tk}`);
  await fetch(`${B}/api/public/location`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.9.${stamp % 200}.1` }, body: JSON.stringify({ t: `locationtok${stamp}`, lat: 31.47, lng: 74.41 }) });
  ms = await timed(t => dp.waitForSelector('[data-testid=loc-ok]', { timeout: t }));
  ok('customer’s location appears on the board within 2 s', ms >= 0 && ms < 2000, `${ms} ms`);
  ms = await timed(t => r.waitForFunction(() => /exact location ✓/.test(document.body.innerText), null, { timeout: t }));
  ok('…and on the rider’s phone', ms >= 0 && ms < 2000, `${ms} ms`);
  await r.click('[data-testid=rider-picked]');
  ms = await timed(t => dp.waitForSelector('[data-testid=disp-col-out] [data-testid=disp-card]', { timeout: t }));
  ok('rider “picked up” → board moves it to On the road within 2 s', ms >= 0 && ms < 2000, `${ms} ms`);
  await k.screenshot({ path: 'rt_kitchen.png' });

  // service down → screens fall back to auto-refresh and keep working
  execSync(`pkill -f "[r]ealtime/server.js" || true`); await k.waitForTimeout(2500);
  ok('service stopped → kitchen shows ○ Reconnecting', (await k.locator('[data-testid=live-badge]').getAttribute('data-live')) === '0');
  await p.goto(`${B}/dashboard/restaurant`, { waitUntil: 'networkidle' }); await p.locator('[data-testid=rest-table]', { hasText: 'T1' }).first().click(); await p.waitForSelector('[data-testid=rest-ticket]');
  await tile(p, 'Chicken Karahi').click(); await p.waitForTimeout(400); await sendKot(p);
  ok('orders still save while the service is down', sql(`SELECT COUNT(*) FROM tbl_rest_kot k JOIN tbl_rest_ticket t USING(ticket_id) WHERE t.shop_id=${A.shop}`) === '3');
  execSync(`cd /home/claude/e2e_app && (nohup node realtime/server.js > /tmp/claude-0/-home-claude/b8691a48-2924-5cdc-b5ff-aa80ebbc21cb/scratchpad/realtime.log 2>&1 &)`);
  await k.waitForSelector('[data-testid=live-badge][data-live="1"]', { timeout: 25000 }).catch(() => {});
  ok('service back → kitchen reconnects by itself (● Live)', (await k.locator('[data-testid=live-badge]').getAttribute('data-live')) === '1');
  await k.waitForTimeout(2500);
  const seen = await k.locator('[data-testid=kds-card]').count();
  const k2 = await cookCtx.newPage(); await k2.goto(`${B}/dashboard/restaurant/kitchen`, { waitUntil: 'networkidle' }); await k2.waitForTimeout(1500);
  const truth = await k2.locator('[data-testid=kds-card]').count(); await k2.close();
  ok('…and catches up on the order sent while it was down (no polling)', seen === truth && truth >= 1, `${seen} shown, ${truth} after reload`);

  sA.close(); sB.close(); forged.close();
  console.log(`\n${pass} passed, ${fail} failed`); await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
