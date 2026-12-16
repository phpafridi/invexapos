import asyncio, base64, os
OUT = '/tmp/claude-0/-home-claude/b8691a48-2924-5cdc-b5ff-aa80ebbc21cb/scratchpad/e2e/mail'
os.makedirs(OUT, exist_ok=True)
n = 0
async def handle(r, w):
    global n
    async def send(s): w.write((s + '\r\n').encode()); await w.drain()
    await send('220 sink ESMTP')
    data_mode = False; buf = []
    while True:
        line = await r.readline()
        if not line: break
        t = line.decode(errors='replace').rstrip('\r\n')
        if data_mode:
            if t == '.':
                n += 1; open(f'{OUT}/{n:03d}.eml', 'w').write('\n'.join(buf)); buf = []; data_mode = False; await send('250 OK queued')
            else: buf.append(t[1:] if t.startswith('..') else t)
            continue
        u = t.upper()
        if u.startswith('EHLO') or u.startswith('HELO'):
            w.write(b'250-sink\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n'); await w.drain()
        elif u.startswith('AUTH PLAIN'): await send('235 ok')
        elif u.startswith('AUTH LOGIN'):
            await send('334 VXNlcm5hbWU6'); await r.readline(); await send('334 UGFzc3dvcmQ6'); await r.readline(); await send('235 ok')
        elif u.startswith('MAIL') or u.startswith('RCPT'): await send('250 OK')
        elif u == 'DATA': data_mode = True; await send('354 go')
        elif u == 'QUIT': await send('221 bye'); break
        else: await send('250 OK')
    w.close()
async def main():
    s = await asyncio.start_server(handle, '127.0.0.1', 2525)
    async with s: await s.serve_forever()
asyncio.run(main())
