import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Tunnel } from '../server/tunnel.mjs';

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
    '🌐 Testing Live RFC-6455 WebSocket PvP Server (Room Code, Match Start, 20Hz Snap & Spell Relay)...'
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

    const url = `ws://127.0.0.1:${port}`;
    const ws1 = new WebSocket(url);
    const ws2 = new WebSocket(url);

    const q1 = [];
    const q2 = [];

    ws1.onmessage = (e) => q1.push(JSON.parse(String(e.data)));
    ws2.onmessage = (e) => q2.push(JSON.parse(String(e.data)));

    await Promise.all([
      new Promise((res) => (ws1.onopen = () => res())),
      new Promise((res) => (ws2.onopen = () => res())),
    ]);

    const waitMsg = async (queue, pred) => {
      const t0 = Date.now();
      while (Date.now() - t0 < 4000) {
        const idx = queue.findIndex(pred);
        if (idx >= 0) return queue.splice(idx, 1)[0];
        await new Promise((r) => setTimeout(r, 15));
      }
      throw new Error('Timed out waiting for WebSocket message');
    };

    ws1.send(JSON.stringify({ type: 'hello', name: 'Alaz', wizardId: 'azure' }));
    ws2.send(JSON.stringify({ type: 'hello', name: 'Kor', wizardId: 'ember' }));

    await waitMsg(q1, (m) => m.type === 'welcome');
    await waitMsg(q2, (m) => m.type === 'welcome');

    ws1.send(JSON.stringify({ type: 'create_room', name: 'Alaz', wizardId: 'azure' }));
    const roomCreated = await waitMsg(q1, (m) => m.type === 'room_state');
    const code = roomCreated.room.roomCode;
    assert(code.length === 4, `Expected 4-char room code, got ${code}`);

    ws2.send(JSON.stringify({ type: 'join_room', roomCode: code, name: 'Kor', wizardId: 'ember' }));
    const roomJoined = await waitMsg(
      q1,
      (m) => m.type === 'room_state' && m.room.members.length === 2
    );
    assert(roomJoined.room.members.length === 2, 'Room must have 2 connected wizards');

    // Guests start un-ready; the host cannot start until they confirm
    ws1.send(JSON.stringify({ type: 'start_match' }));
    await waitMsg(q1, (m) => m.type === 'error');
    ws2.send(JSON.stringify({ type: 'set_ready', ready: true }));
    await waitMsg(q1, (m) => m.type === 'room_state' && m.room.members.every((p) => p.ready));

    // Empty lanes become AI towers that only the host simulates
    ws1.send(
      JSON.stringify({
        type: 'update_room_settings', mode: 'survival', terrain: 'classic', difficulty: 'easy',
        puzzleIndex: 0, windEnabled: true, fillAi: true,
      })
    );
    ws1.send(JSON.stringify({ type: 'start_match' }));
    const start1 = await waitMsg(q1, (m) => m.type === 'match_started');
    const start2 = await waitMsg(q2, (m) => m.type === 'match_started');
    assert(
      start1.config.sharedSeed === start2.config.sharedSeed,
      'Both PvP peers must receive identical shared deterministic seed'
    );

    const hostPeer = start1.yourPeerId;
    const ais = start2.config.players.filter((p) => !p.isHuman);
    assert(ais.length === 2, 'Empty lanes must be filled with AI');
    assert(ais.every((p) => p.ownerPeerId === hostPeer), 'AI towers must belong to the host');

    ws1.send(
      JSON.stringify({
        type: 'lane_snap',
        snap: {
          laneId: 0,
          t: 100,
          topYQ: 45,
          hearts: 3,
          placed: 4,
          lost: 0,
          crystals: 0,
          stage: 1,
          laserYQ: 50,
          holdIdx: -1,
          nextIdxs: [0, 1],
          lightIdx: -1,
          darkIdx: -1,
          beamAngQ: 0,
          statusBits: 0,
          finishTimerQ: 0,
          targetXQ: 50,
          targetAngQ: 0,
          bricks: [[1, 0, 0, 100, 0, 100, 0, 2]],
        },
      })
    );
    ws1.send(
      JSON.stringify({
        type: 'cast_dark',
        fromLaneId: 0,
        toLaneId: 1,
        spell: 'vortex',
        casterName: 'Alaz',
      })
    );

    const relayedSnap = await waitMsg(q2, (m) => m.type === 'lane_snap');
    const relayedSpell = await waitMsg(q2, (m) => m.type === 'cast_dark');
    assert(relayedSnap.snap.topYQ === 45, 'Snapshot must relay intact to remote peer');
    assert(relayedSpell.spell === 'vortex', 'Dark spell must relay intact to remote peer');

    // Every client, sender included, must see eliminations in the same order
    ws1.send(JSON.stringify({ type: 'lane_event', laneId: 0, kind: 'eliminated' }));
    ws2.send(JSON.stringify({ type: 'lane_event', laneId: 1, kind: 'eliminated' }));
    const order = async (q) => [
      (await waitMsg(q, (m) => m.type === 'lane_event')).laneId,
      (await waitMsg(q, (m) => m.type === 'lane_event')).laneId,
    ];
    assert(
      JSON.stringify(await order(q1)) === JSON.stringify(await order(q2)),
      'Elimination order must match on both screens'
    );

    // Only the first win counts
    ws2.send(JSON.stringify({ type: 'lane_event', laneId: 1, kind: 'win' }));
    await waitMsg(q1, (m) => m.type === 'lane_event' && m.kind === 'win');
    await waitMsg(q1, (m) => m.type === 'room_state' && m.room.inMatch === false);
    ws1.send(JSON.stringify({ type: 'lane_event', laneId: 0, kind: 'win' }));
    ws1.send(JSON.stringify({ type: 'ping', clientTime: 0 }));
    await waitMsg(q1, (m) => m.type === 'pong');
    assert(!q1.some((m) => m.type === 'lane_event'), 'A late second win must be ignored');

    // Leaving with a normal close must free the seat
    ws2.close();
    await waitMsg(q1, (m) => m.type === 'peer_left');
    await waitMsg(q1, (m) => m.type === 'room_state' && m.room.members.length === 1);
    ws1.close();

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
