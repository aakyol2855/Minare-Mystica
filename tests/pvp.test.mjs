import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Tunnel } from '../server/tunnel.mjs';
import { PvpClient } from '../src/net/PvpClient.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = path.resolve(__dirname, '..', 'server', 'pvp-server.mjs');

function assert(cond, msg) {
  if (!cond) throw new Error(`PVP TEST FAILED: ${msg}`);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function runPvpIntegrationTest() {
  console.log(
    '🌐 Testing online matches: rooms, passwords, match start, live towers, results...'
  );
  const port = await getFreePort();
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'arcane-test-'));
  const fake = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  fake('cloudflared', 'echo "INF |  https://calm-tower-test.trycloudflare.com  |" >&2; exec sleep 30');
  const proc = spawn(process.execPath, [SERVER_PATH], {
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('PvP server start timeout')), 5000);
      proc.stdout.on('data', (chunk) => {
        if (String(chunk).includes('ARCANE_URL=')) {
          clearTimeout(timer);
          resolve();
        }
      });
      proc.on('error', reject);
    });

    // The same client class the game uses, against the server every Linux copy runs
    const url = `ws://127.0.0.1:${port}/ws`;
    const settings = {
      mode: 'survival', terrain: 'classic', difficulty: 'easy', puzzleIndex: 0, windEnabled: true, fillAi: true,
    };
    const player = async (name, wizard) => {
      const log = { events: [], snaps: [], spells: [], left: [], errors: [], room: null, start: null };
      const client = new PvpClient({
        onRoomState: (r) => (log.room = r),
        onError: (c) => log.errors.push(c),
        onMatchStart: (config) => (log.start = config),
        onRemoteSnapshot: (from, snap) => log.snaps.push([from, snap]),
        onRemoteDarkSpell: (from, to, spell) => log.spells.push([from, to, spell]),
        onRemoteLaneEvent: (lane, kind) => log.events.push(`${lane} ${kind}`),
        onPeerLeft: (id) => log.left.push(id),
      });
      await client.connect(url, name, wizard);
      return { client, log };
    };
    const until = async (fn, what) => {
      for (let i = 0; i < 250; i++) {
        const v = fn();
        if (v) return v;
        await new Promise((r) => setTimeout(r, 15));
      }
      throw new Error(`PVP TEST FAILED: timed out waiting for ${what}`);
    };
    const a = await player('Alaz', 'azure');
    const b = await player('Kor', 'azure');
    a.client.createRoom('Kule gecesi', 'ejder', settings);
    const room = await until(() => a.log.room, 'room');
    assert(room.title === 'Kule gecesi' && room.locked, 'Room name and lock');
    b.client.joinRoom(room.roomCode, 'yanlış');
    await until(() => b.log.errors.includes('wrong_password'), 'wrong password');
    b.client.joinRoom(room.roomCode, 'ejder');
    await until(() => a.log.room.members.length === 2, 'second player');
    await until(() => new Set(a.log.room.members.map((m) => m.wizardId)).size === 2, 'separate wizards');

    // Guests start un-ready; the host cannot start until they confirm
    a.client.requestStartMatch();
    b.client.setReady(true);
    await until(() => a.log.room.members.every((m) => m.ready), 'ready');
    assert(!a.log.start, 'The match must wait for everyone');
    b.client.requestStartMatch();
    a.client.requestStartMatch();
    await until(() => a.log.start && b.log.start && b.log.room.inMatch, 'match start');
    assert(JSON.stringify(a.log.start) === JSON.stringify(b.log.start), 'Both must get the same match');
    const ais = b.log.start.players.filter((p) => !p.isHuman);
    assert(ais.length === 2 && ais.every((p) => p.ownerPeerId === a.client.peerId), 'AI towers belong to the host');

    a.client.sendSnapshot({ laneId: 0, topYQ: 45, bricks: [[1, 0, 0, 100, 0, 100, 0, 2]] });
    a.client.sendDarkSpell(0, 1, 'vortex', 'Alaz');
    a.client.sendDarkSpell(1, 0, 'vortex', 'Alaz');
    await until(() => b.log.snaps.length && b.log.spells.length, 'snapshot and spell');
    assert(b.log.snaps[0][0] === a.client.peerId && b.log.snaps[0][1].topYQ === 45, 'Snapshot must arrive intact');

    // Every screen, sender included, must see results in the same order
    a.client.sendLaneEvent(0, 'eliminated');
    a.client.sendLaneEvent(1, 'win');
    b.client.sendLaneEvent(1, 'eliminated');
    b.client.sendLaneEvent(1, 'win');
    await until(() => a.log.events.length >= 3 && b.log.events.length >= 3, 'results');
    assert(JSON.stringify(a.log.events) === JSON.stringify(b.log.events), 'Order must match on both screens');
    assert(a.log.events.filter((e) => e === '1 win').length === 1, 'Nobody can report for another player');
    assert(b.log.spells.length === 1, 'Nobody can cast for another player');

    // Anything after the end of the match is ignored
    a.client.notifyMatchFinished();
    b.client.notifyMatchFinished();
    await until(() => !b.log.room.inMatch && !b.log.room.members[1].ready, 'back in the room');
    b.client.sendLaneEvent(1, 'win');
    b.client.setReady(true);
    await until(() => a.log.room.members[1].ready, 'second round');
    assert(a.log.events.length === 3, 'A late win must be ignored');

    // A player who was waiting inherits the room when everybody else quits mid-match
    a.client.requestStartMatch();
    await until(() => b.log.room.inMatch, 'second match');
    const c = await player('Mira', 'verdant');
    c.client.joinRoom(room.roomCode, 'ejder');
    await until(() => c.log.room?.members.length === 3, 'waiting player');
    b.client.disconnect();
    a.client.disconnect();
    await until(() => c.log.left.length === 2 && c.log.room.members.length === 1 && !c.log.room.inMatch, 'room reopened');
    c.client.disconnect();

    // Host controls: only from the host's own window, and only with the game's header
    const base = `http://127.0.0.1:${port}/api`;
    const post = (p, headers) => fetch(`${base}/${p}`, { method: 'POST', headers });
    assert((await (await fetch(`${base}/info`)).json()).canHost === true, 'Local window can host');
    assert((await post('tunnel/start', {})).status === 405, 'Header is required');
    const proxied = { 'X-Arcane': '1', 'X-Forwarded-For': '203.0.113.5' };
    assert((await post('tunnel/start', proxied)).status === 403, 'Tunnelled visitors cannot control the host');

    // Internet invite (cloudflared is a stand-in, no network used)
    const started = await (await post('tunnel/start', { 'X-Arcane': '1' })).json();
    assert(started.tunnel.state === 'starting', 'The invite must start preparing');
    const stopped = await (await post('host/close', { 'X-Arcane': '1' })).json();
    assert(stopped.tunnel.state === 'off', 'Closing the room must close the tunnel');

    // Without cloudflared the player gets the install command; a crash is a plain error
    const settle = async (commands, ready) => {
      const t = new Tunnel(() => port, commands, ready);
      t.start();
      for (let i = 0; i < 100 && t.status.state === 'starting'; i++) await new Promise((r) => setTimeout(r, 30));
      const status = t.status;
      t.stop();
      return status;
    };
    let dnsReady = false;
    const good = await settle([path.join(bin, 'cloudflared')], async () => {
      await new Promise((r) => setTimeout(r, 100));
      dnsReady = true;
    });
    assert(dnsReady, 'The address must not be shown before it is reachable');
    assert(good.url === 'https://calm-tower-test.trycloudflare.com', `Wrong address: ${JSON.stringify(good)}`);
    const missing = await settle([path.join(bin, 'nope'), path.join(bin, 'nope2')]);
    assert(missing.state === 'error' && missing.install.includes('cloudflared'), 'Install help expected');
    fake('broken', 'exit 1');
    const broken = await settle([path.join(bin, 'broken')]);
    assert(broken.state === 'error' && !broken.install, 'A crash must not ask for an install');

    // Text files are compressed for friends on slower connections
    const page = await fetch(`http://127.0.0.1:${port}/`);
    assert(page.headers.get('content-encoding') === 'gzip', 'Pages must be compressed');
    assert((await page.text()).includes('Arcane'), 'Compressed page must arrive whole');
    console.log('✅ LIVE WEBSOCKET PVP SERVER & PROTOCOL TEST PASSED!');
  } finally {
    proc.kill('SIGTERM');
    fs.rmSync(bin, { recursive: true, force: true });
  }
}

runPvpIntegrationTest().catch((err) => {
  console.error(err);
  process.exit(1);
});
