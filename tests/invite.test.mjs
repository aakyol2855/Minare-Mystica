/**
 * Inviting on the same network, end to end: the launcher's server, a room created in the game
 * window, and a friend's browser on the LAN address. Uses the built copy in dist/, which is what
 * players run, so build first. The browser part needs Chrome or Chromium.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RoomConnection } from '../online/sdk.js';
import { lanInterfaces, onLan } from '../server/lan.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const check = (cond, msg) => {
  console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`);
  if (!cond) failures.push(msg);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 6000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
    const v = await fn();
    if (v) return v;
  }
  return null;
}
const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

/** Opens a page in headless Chrome and returns a function that evaluates code in it. */
async function openPage(debugPort, url) {
  const target = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    waiting.get(m.id)?.(m.result);
    waiting.delete(m.id);
  };
  const send = (method, params = {}) =>
    new Promise((r) => {
      waiting.set(++id, r);
      ws.send(JSON.stringify({ id, method, params }));
    });
  // A tab in the background pauses its updates, as it should
  await send('Page.bringToFront');
  await send('Page.navigate', { url });
  const page = async (expression) => (await send('Runtime.evaluate', { expression }))?.result?.value;
  page.send = send;
  return page;
}

const lan = lanInterfaces()[0]?.address;
if (!lan) {
  console.log('⚠️  INVITE TEST SKIPPED: this computer is not on a network');
  process.exit(0);
}

const port = await freePort();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arcane-invite-'));
const children = [];
try {
  const server = spawn(process.execPath, [path.join(ROOT, 'server', 'pvp-server.mjs')], {
    env: {
      ...process.env, ARCANE_DESKTOP: '1', PORT: String(port), ARCANE_DISCOVERY_PORT: String(await freePort()),
      XDG_DATA_HOME: tmp, HOME: tmp,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  children.push(server);
  await new Promise((r) => server.stdout.on('data', (c) => String(c).includes('ARCANE_URL=') && r()));

  const own = `http://127.0.0.1:${port}`;
  const friend = `http://${lan}:${port}`;
  await fetch(`${own}/api/host/open`, { method: 'POST', headers: { 'X-Arcane': '1' } });

  const host = new RoomConnection();
  let room = null;
  host.onRoom = (r) => (room = r);
  await host.open(`ws://127.0.0.1:${port}/ws`, { game: 'arcane-towers', name: 'Alaz', meta: { wizard: 'azure' } });
  host.create({ title: 'Kule gecesi', max: 4, settings: { mode: 'race', difficulty: 'normal' } });
  await until(() => room);

  console.log('🏠 Testing same-network invites: room list and invite link...');
  const nearby = async (origin, headers = {}) => {
    const res = await fetch(`${origin}/api/nearby`, { headers });
    return res.ok ? (await res.json()).rooms : res.status;
  };
  const listed = (rooms, address) =>
    Array.isArray(rooms) && rooms.some((r) => r.code === room.code && r.address === address);
  check(listed(await nearby(friend), `${lan}:${port}`), 'A browser on the network gets the room from the list');
  check(listed(await nearby(own), `127.0.0.1:${port}`), 'Another window on the host computer gets it too');
  check((await nearby(own, { 'X-Forwarded-For': '203.0.113.5' })) === 403, 'Internet invite visitors get no list');

  const home = [{ address: '192.168.1.2', netmask: '255.255.255.0' }];
  check(
    onLan('192.168.1.40', home) && onLan('::ffff:192.168.1.2', home) &&
      !onLan('192.168.2.40', home) && !onLan('203.0.113.5', home) && !onLan('127.0.0.1', home) && !onLan('', home),
    'Only devices on the same network count as nearby'
  );

  // Rooms that are marked unlisted, or cannot be joined, stay out of the list
  host.setRoom({ listed: false });
  await until(() => room.listed === false);
  check(!listed(await nearby(friend), `${lan}:${port}`), 'An unlisted room stays hidden');
  host.setRoom({ listed: true });
  await until(() => room.listed);

  const chrome = (process.env.PATH ?? '').split(':').flatMap((dir) =>
    ['google-chrome', 'chromium', 'chromium-browser'].map((name) => path.join(dir, name))
  ).find((file) => fs.existsSync(file));
  if (!chrome) {
    console.log('⚠️  Browser part skipped: Chrome or Chromium not found');
  } else {
    const debugPort = await freePort();
    children.push(
      spawn(chrome, [
        '--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${path.join(tmp, 'chrome')}`,
        '--no-first-run', '--no-default-browser-check', 'about:blank',
      ], { stdio: 'ignore' })
    );
    const up = await until(() => fetch(`http://127.0.0.1:${debugPort}/json/version`).then((r) => r.ok, () => false), 15000);
    if (!up) throw new Error('Chrome did not start');
    const shown = `document.querySelector('[data-screen]:not([hidden])')?.dataset.screen`;

    const lobby = await openPage(debugPort, `${friend}/`);
    await until(async () => (await lobby(shown)) === 'title');
    await lobby(`document.querySelector('#btn-friends, [data-go="friends"]')?.click()`);
    await until(async () => (await lobby(shown)) === 'friends');
    const row = await until(() => lobby(`Boolean(document.querySelector('[data-room="${room.code}"]'))`));
    check(row, 'The room shows up on the friend\'s "Arkadaşınla oyna" screen');

    // Everyone chooses before entering: a name once, a free wizard every time
    const members = () => room.members.map((m) => `${m.name}/${m.meta?.wizard}`).join(' ');
    const isOpen = `document.querySelector('#join-dialog')?.open === true`;
    const nameAsked = `!document.querySelector('#join-name-field').hidden`;
    const takenNow = `[...document.querySelectorAll('#join-wizards button:disabled')].map((b) => b.dataset.wizard).join()`;
    const pick = (id) => `document.querySelector('#join-wizards [data-wizard="${id}"]').click()`;
    const submit = `document.querySelector('#join-dialog form').requestSubmit()`;

    const invited = await openPage(debugPort, `${friend}/?oda=${room.code}`);
    const asked = await until(() => invited(isOpen));
    check(asked && room.members.length === 1, 'The invite link asks for a name and wizard before entering');
    if (asked) {
      check(await invited(nameAsked), 'A new player is asked for a name');
      check((await invited(takenNow)) === 'azure', 'The wizard already in the room cannot be chosen');
      await invited(submit);
      await sleep(300);
      check(room.members.length === 1, 'Nobody enters without a name');
      await invited(`document.querySelector('#join-name').value = 'Kor'; ${pick('ember')}; ${submit}`);
      await until(async () => (await invited(shown)) === 'room');
      check(members() === 'Alaz/azure Kor/ember', `The chosen name and wizard are used (${members()})`);

      const again = await openPage(debugPort, `${friend}/?oda=${room.code}`);
      await until(() => again(isOpen));
      if (process.env.SHOTS) {
        for (const [file, width, height] of [['wide', 1280, 800], ['phone', 375, 700]]) {
          await again.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
          await sleep(500);
          const { data } = await again.send('Page.captureScreenshot');
          fs.writeFileSync(path.join(process.env.SHOTS, `${file}.png`), Buffer.from(data, 'base64'));
        }
      }
      check(!(await again(nameAsked)), 'A player with a saved name is not asked again');
      check((await again(takenNow)) === 'azure,ember', 'They still see which wizards are free');
      host.setMe({ meta: { wizard: 'emerald' } });
      const fresh = await until(async () => (await again(takenNow)) === 'ember,emerald');
      check(fresh, 'The choice follows changes in the room');
      await again(`${pick('azure')}; ${submit}`);
      await until(() => room.members.length === 3);
      check(members() === 'Alaz/emerald Kor/ember Kor/azure', `The saved name is used (${members()})`);

      await lobby(`document.querySelector('[data-room="${room.code}"]').click()`);
      check(await until(() => lobby(isOpen)), 'Joining from the list asks as well');

      // Locked room: the password comes first
      host.setRoom({ password: 'ejder' });
      await until(() => room.locked);
      const locked = await openPage(debugPort, `${friend}/?oda=${room.code}`);
      check(await until(() => locked(`document.querySelector('#password-dialog').open`)), 'A locked room asks for its password');
      await locked(`document.querySelector('#inp-room-password').value = 'ejder'; document.querySelector('#password-form').requestSubmit()`);
      check(await until(() => locked(isOpen)), 'Then for the wizard');
      await locked(submit);
      check(await until(() => room.members.length === 4), 'And then enters');
    }
    const gone = await openPage(debugPort, `${friend}/?oda=ZZZZ`);
    const text = await until(() => gone(`document.querySelector('#friends-status.error')?.textContent`));
    check(text?.includes('Bu oda artık yok') && !(await gone(isOpen)), 'An old link says the room is gone');
  }
  host.close();
} finally {
  for (const c of children) {
    const gone = new Promise((r) => (c.exitCode === null ? c.once('exit', r) : r()));
    c.kill('SIGTERM');
    await gone;
  }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
if (failures.length) {
  console.error(`INVITE TEST FAILED: ${failures.length} problem(s)`);
  process.exit(1);
}
console.log('✅ INVITE TEST PASSED!');
process.exit(0);
