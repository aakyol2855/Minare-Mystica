import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  const proc = spawn(process.execPath, [SERVER_PATH], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('PvP server start timeout')), 5000);
      proc.stdout.on('data', (chunk) => {
        if (String(chunk).includes('Sunucusu Aktif')) {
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

    ws1.send(JSON.stringify({ type: 'start_match' }));
    const start1 = await waitMsg(q1, (m) => m.type === 'match_started');
    const start2 = await waitMsg(q2, (m) => m.type === 'match_started');
    assert(
      start1.config.sharedSeed === start2.config.sharedSeed,
      'Both PvP peers must receive identical shared deterministic seed'
    );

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

    ws1.close();
    ws2.close();
    console.log('✅ LIVE WEBSOCKET PVP SERVER & PROTOCOL TEST PASSED!');
  } finally {
    proc.kill('SIGTERM');
  }
}

runPvpIntegrationTest().catch((err) => {
  console.error(err);
  process.exit(1);
});
