// A stand-in for QZ Tray on ws://localhost:8182 (what qz-tray.js falls back to). Answers the calls the app makes
// and writes every print job to fakeqz-jobs.jsonl so tests can check what was printed, where, at what size.
// FAKEQZ_PRINTERS=POS-80,IT-505U  FAKEQZ_DEFAULT=POS-80
const { WebSocketServer } = require('/home/claude/invexa_saas/node_modules/ws');
const fs = require('fs'); const path = require('path');
const OUT = process.env.FAKEQZ_OUT || path.join(__dirname, 'fakeqz-jobs.jsonl');
const printers = (process.env.FAKEQZ_PRINTERS || 'POS-80,IT-505U').split(',');
const def = process.env.FAKEQZ_DEFAULT || printers[0];
const wss = new WebSocketServer({ port: Number(process.env.FAKEQZ_PORT || 8182) });
wss.on('connection', (ws) => {
  ws.on('message', (buf) => {
    const txt = buf.toString(); if (txt === 'ping') return;
    let m; try { m = JSON.parse(txt) } catch { return }
    const reply = (result, error) => ws.send(JSON.stringify(error ? { uid: m.uid, error } : { uid: m.uid, result }));
    if (m.certificate !== undefined && !m.call) { fs.appendFileSync(OUT, JSON.stringify({ t: 'cert', cert: Boolean(m.certificate) }) + '\n'); return reply(null) }
    switch (m.call) {
      case 'getVersion': return reply('2.2.5');
      case 'printers.getDefault': return reply(def);
      case 'printers.find': {
        const q = m.params && m.params.query;
        if (!q) return reply(printers);
        const hit = printers.find(p => p.toLowerCase().includes(String(q).toLowerCase()));
        return hit ? reply(hit) : reply(null, `Specified printer could not be found.`);
      }
      case 'print':
        fs.appendFileSync(OUT, JSON.stringify({ t: 'print', at: Date.now(), printer: m.params.printer, options: m.params.options, data: m.params.data, signed: Boolean(m.signature) }) + '\n');
        return reply(null);
      default: return reply(null);
    }
  });
});
console.log('fake QZ Tray on', wss.options.port, 'printers', printers.join(','));
