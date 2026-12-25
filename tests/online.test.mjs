import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createMailer } from '../online/mail.mjs';
import { createService } from '../online/server.mjs';
import { Online, RoomConnection } from '../online/sdk.js';

const assert = (cond, msg) => {
  if (!cond) throw new Error(`ONLINE TEST FAILED: ${msg}`);
};
const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
const until = async (fn, what) => {
  for (let i = 0; i < 200; i++) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error(`ONLINE TEST FAILED: timed out waiting for ${what}`);
};
const code = async (p) => {
  try {
    await p;
    return 'ok';
  } catch (e) {
    return e.code ?? String(e);
  }
};

// Stand-in mail server, so real SMTP conversation is exercised without the network
const mails = [];
const smtp = net.createServer((s) => {
  let data = null;
  s.write('220 test\r\n');
  s.setEncoding('utf8');
  let buf = '';
  s.on('error', () => {});
  s.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (data !== null) {
        if (line === '.') {
          const body = Buffer.from(data.split('\n\n')[1], 'base64').toString('utf8');
          mails.push(body);
          data = null;
          s.write('250 ok\r\n');
        } else data += `${line}\n`;
      } else if (line === 'DATA') {
        data = '';
        s.write('354 go\r\n');
      } else s.write(line.startsWith('EHLO') ? '250-test\r\n250 AUTH PLAIN\r\n' : '250 ok\r\n');
    }
  });
});

// Stand-in for Google's token endpoint
let claims = {};
const googleSrv = http.createServer((_req, res) =>
  res.end(JSON.stringify({ id_token: `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x` }))
);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'online-test-'));
let service;
try {
  const smtpPort = await listen(smtp);
  const googlePort = await listen(googleSrv);
  const probe = net.createServer();
  const port = await listen(probe);
  await new Promise((r) => probe.close(r));
  const url = `http://127.0.0.1:${port}`;
  service = createService({
    dbFile: path.join(dir, 'online.db'),
    publicUrl: url,
    allowedOrigins: ['https://oyun.example'],
    google: { id: 'gid', secret: 's', tokenUrl: `http://127.0.0.1:${googlePort}/` },
    mailer: createMailer(`smtp://127.0.0.1:${smtpPort}`, 'Oyun <oyun@example.com>'),
  });
  await new Promise((r) => service.server.listen(port, '127.0.0.1', r));

  // ---- Rooms
  const join = async (online, name) => {
    const c = new RoomConnection();
    c.log = [];
    c.onEvent = (d, from) => c.log.push(['event', d, from]);
    c.onMessage = (d) => c.log.push(['msg', d]);
    c.onLive = (d, from) => c.log.push(['live', d, from]);
    c.onState = (d) => (c.state = d);
    c.onError = (e) => (c.error = e);
    c.onKicked = () => (c.kicked = true);
    c.onClose = () => (c.dropped = true);
    await online.connect(c, { name, meta: { n: name } });
    return c;
  };
  const tabu = new Online(url, 'tabu');
  const kule = new Online(url, 'arcane-towers');
  const a = await join(tabu, 'Ayşe\u0007');
  a.create({ title: 'Bizim oda', password: 'gizli', max: 3, settings: { tur: 5 } });
  const room = await until(() => a.room, 'room');
  assert(room.members[0].name === 'Ayşe', 'Control characters must be removed from names');
  let list = await tabu.rooms();
  assert(list.length === 1 && list[0].locked && list[0].title === 'Bizim oda', 'Room must be listed as locked');
  assert(!JSON.stringify(list).includes('gizli'), 'The password must never leave the server');
  assert((await kule.rooms()).length === 0, 'Games must not see each other’s rooms');

  const b = await join(tabu, 'Baran');
  b.join(room.code);
  await until(() => b.error === 'password', 'password request');
  b.join(room.code, 'yanlış');
  await until(() => b.error === 'wrong_password', 'wrong password');
  a.setRoom({ state: { skor: 7 } });
  b.onPeek = (r) => (b.peeked = r);
  b.error = '';
  b.peek(room.code);
  await until(() => b.error === 'password', 'a locked room cannot be looked into');
  b.peek(room.code, 'gizli');
  await until(() => b.peeked, 'peek');
  assert(b.peeked.members.length === 1 && !b.room, 'Looking into a room must not enter it');
  b.join(room.code.toLowerCase(), 'gizli');
  await until(() => b.room?.members.length === 2 && b.state?.skor === 7, 'join with stored state');
  const other = await join(kule, 'Can');
  other.join(room.code, 'gizli');
  await until(() => other.error === 'not_found', 'room of another game');

  b.setRoom({ title: 'Ele geçirildi' });
  await until(() => b.error === 'not_host', 'host check');
  a.event(1);
  b.event(2);
  await until(() => a.log.length === 2 && b.log.length === 2, 'events');
  assert(JSON.stringify(a.log) === JSON.stringify(b.log), 'Event order must match on every screen');
  a.send('rol: vampir', b.id);
  b.live('{"x":1}');
  await until(() => b.log.some((l) => l[1] === 'rol: vampir') && a.log.some((l) => l[0] === 'live'), 'direct messages');
  assert(a.log.at(-1)[1] === '{"x":1}' && a.log.at(-1)[2] === b.id, 'Live data must arrive untouched');

  const c = await join(tabu, 'Cem');
  c.join(room.code, 'gizli');
  await until(() => a.room.members.length === 3, 'third player');
  const d = await join(tabu, 'Deniz');
  d.join(room.code, 'gizli');
  await until(() => d.error === 'full', 'full room');
  a.kick(c.id);
  await until(() => c.kicked && a.room.members.length === 2, 'kick');
  for (let i = 0; i < 9; i++) c.join(room.code, 'x');
  await until(() => c.error === 'too_many', 'password guessing limit');

  a.setRoom({ playing: true });
  b.setMe({ ready: true });
  await until(() => b.room.playing && b.room.members[1].ready, 'ready');
  a.setRoom({ playing: false });
  await until(() => !b.room.playing && !b.room.members[1].ready, 'ready reset');
  a.close();
  await until(() => b.room.host === b.id && b.room.members.length === 1, 'host handover');
  for (let i = 0; i < 1000; i++) d.live('x');
  await until(() => d.dropped, 'flood protection');

  // ---- Accounts
  const me = new Online(url, 'arcane-towers');
  assert((await code(me.register('kötü', 'uzunşifre1', 'A'))) === 'bad_email', 'Bad email');
  assert((await code(me.register('a@example.com', 'kısa', 'A'))) === 'weak_password', 'Weak password');
  await me.register('A@Example.com', 'uzunşifre1', 'Alaz');
  assert(me.user.email === 'a@example.com' && !me.user.verified, 'Registration');
  const mail = await until(() => mails[0], 'verification mail');
  assert((await code(me.verify('0000000'))) === 'bad_code', 'Wrong code');
  await me.verify(/: (\d{6})/.exec(mail)[1]);
  assert(me.user.verified, 'Verification');
  const second = new Online(url, 'arcane-towers');
  assert((await code(second.register('a@example.com', 'uzunşifre2', 'B'))) === 'email_taken', 'Duplicate email');
  assert((await code(second.login('a@example.com', 'yanlış-şifre'))) === 'bad_login', 'Wrong password');
  assert((await code(second.login('yok@example.com', 'yanlış-şifre'))) === 'bad_login', 'Unknown email looks the same');
  assert((await code(second.syncSave({}, (x) => x))) === 'signed_out', 'Saves need a sign-in');
  await second.login('a@example.com', 'uzunşifre1');

  // Two devices saving at the same time keep both results
  const merge = (l, r) => ({ best: Math.max(l.best, r.best) });
  const [s1, s2] = await Promise.all([me.syncSave({ best: 5 }, merge), second.syncSave({ best: 9 }, merge)]);
  assert(Math.max(s1.best, s2.best) === 9, 'Merge');
  assert((await me.syncSave({ best: 1 }, merge)).best === 9, 'The best score must survive');

  // Account name reaches rooms
  const named = await join(me, '');
  named.create({});
  await until(() => named.room?.members[0].name === 'Alaz' && named.room.members[0].user === me.user.id, 'signed-in player');

  await me.forgotPassword('a@example.com');
  assert((await code(me.forgotPassword('yok@example.com'))) === 'ok', 'Unknown address must look the same');
  const reset = await until(() => mails[1], 'reset mail');
  await me.resetPassword('a@example.com', /: (\d{6})/.exec(reset)[1], 'yepyenişifre');
  assert((await code(second.refresh())) === 'signed_out', 'Reset must sign out other devices');

  // ---- Google
  const googleLogin = async (origin, change = {}) => {
    const start = await fetch(`${url}/v1/google/start?origin=${encodeURIComponent(origin)}`, { redirect: 'manual' });
    if (start.status !== 302) return null;
    const to = new URL(start.headers.get('location'));
    const state = to.searchParams.get('state');
    claims = {
      aud: 'gid', iss: 'https://accounts.google.com', exp: Date.now() / 1000 + 60, email_verified: true,
      nonce: to.searchParams.get('nonce'), sub: '42', email: 'g@example.com', name: 'Gül</script>', ...change,
    };
    const page = await fetch(`${url}/v1/google/callback?code=x&state=${state}`, {
      headers: change.noCookie ? {} : { cookie: start.headers.get('set-cookie').split(';')[0] },
    });
    return page.text();
  };
  assert((await googleLogin('https://kotu.example')) === null, 'Unknown sites must not receive sign-ins');
  const page = await googleLogin('https://oyun.example');
  assert(page.includes('"token"') && page.includes('"https://oyun.example"'), 'Google sign-in');
  assert(!page.includes('Gül</script>'), 'Names must not break out of the page script');
  for (const bad of [{ aud: 'x' }, { nonce: 'x' }, { email_verified: false }, { exp: 1 }, { noCookie: true }]) {
    assert((await googleLogin('http://127.0.0.1:8787', bad)).includes('google_failed'), `Must reject ${JSON.stringify(bad)}`);
  }
  // Someone else registered the address first, without proving it
  const squatter = new Online(url, 'tabu');
  await squatter.register('kurban@example.com', 'saldırgan1', 'X');
  await googleLogin('https://oyun.example', { sub: '43', email: 'kurban@example.com' });
  assert((await code(squatter.refresh())) === 'signed_out', 'A squatter must lose access to the account');
  assert((await code(squatter.login('kurban@example.com', 'saldırgan1'))) === 'bad_login', 'Old password must stop working');

  assert((await code(me.deleteAccount('yanlış-şifre'))) === 'bad_login', 'Deleting needs the password');
  await me.deleteAccount('yepyenişifre');
  assert(service.accounts.db.prepare('SELECT count(*) n FROM saves').get().n === 0, 'Deleting removes the saves');
  service.accounts.backup(path.join(dir, 'copy.db'));
  assert(fs.statSync(path.join(dir, 'copy.db')).size > 0, 'Backup');
  for (const x of [b, c, other, named]) x.close();
  console.log('✅ ONLINE SERVICE TEST PASSED!');
} finally {
  service?.close();
  smtp.close();
  googleSrv.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(0);
