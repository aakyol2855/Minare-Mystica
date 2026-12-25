#!/usr/bin/env node
/**
 * Arcane Towers — Zero-Dependency High-Performance HTTP + RFC-6455 WebSocket PvP Server
 * - Serves `dist/` static game files over HTTP AND handles real-time WebSocket PvP rooms on the same port!
 * - Zero npm runtime dependencies required (uses pure Node.js `node:http`, `node:crypto`, `node:fs`).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { LanDiscovery, lanInterfaces } from './lan.mjs';
import { Tunnel } from './tunnel.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const FIRST_PORT = Number(process.env.PORT || 8787);
/**
 * Launcher mode (ARCANE_DESKTOP=1): listen on this computer only until the player hosts a room,
 * then open the LAN addresses. Otherwise behave as a dedicated server on HOST.
 */
const DESKTOP = process.env.ARCANE_DESKTOP === '1';
const HOST = DESKTOP ? '127.0.0.1' : process.env.HOST || '0.0.0.0';
const INSTANCE_ID = crypto.randomBytes(6).toString('hex');
const MAX_MESSAGE_BYTES = 256 * 1024;
let port = FIRST_PORT;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.woff': 'font/woff',
};

const WIZARDS = ['azure', 'ember', 'emerald', 'amethyst'];
const MODES = ['race', 'survival', 'puzzle', 'endless', 'scales'];
const TERRAINS = ['varied', 'race_anchors', 'classic', 'battlements', 'steps', 'cradle'];
const DIFFICULTIES = ['easy', 'normal', 'hard'];
const AI_NAMES = ['Büyücü Zephyr', 'Kahin Ignis', 'Druid Sylva'];

/** @type {Map<string, any>} */
const peers = new Map();
/** @type {Map<string, any>} */
const rooms = new Map();

function randomRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? randomRoomCode() : code;
}

function encodeWsFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function sendJson(peer, obj) {
  if (!peer || peer.closed) return;
  try {
    peer.socket.write(encodeWsFrame(JSON.stringify(obj)));
  } catch {
    // Socket closed
  }
}

function serializeRoom(room) {
  return {
    roomCode: room.code,
    hostId: room.hostId,
    mode: room.mode,
    terrain: room.terrain,
    difficulty: room.difficulty,
    puzzleIndex: room.puzzleIndex,
    windEnabled: room.windEnabled,
    fillAi: room.fillAi,
    inMatch: room.inMatch,
    members: room.members.map((m) => ({
      peerId: m.id,
      name: m.name,
      wizardId: m.wizardId,
      ready: m.ready || m.id === room.hostId,
      isHost: m.id === room.hostId,
    })),
  };
}

function broadcastRoomState(room) {
  const payload = { type: 'room_state', room: serializeRoom(room) };
  for (const m of room.members) {
    sendJson(m, payload);
  }
}

function removePeerFromRoom(peer) {
  const code = peer.roomCode;
  if (!code) return;
  peer.roomCode = null;
  const room = rooms.get(code);
  if (!room) return;

  room.members = room.members.filter((m) => m.id !== peer.id);
  if (room.members.length === 0) {
    rooms.delete(code);
    return;
  }
  if (room.hostId === peer.id) {
    room.hostId = room.members[0].id;
  }
  for (const m of room.members) {
    sendJson(m, { type: 'peer_left', peerId: peer.id });
  }
  broadcastRoomState(room);
}

function applyIdentity(peer, msg) {
  if (msg.name) peer.name = String(msg.name).trim().slice(0, 18) || 'Büyücü';
  if (WIZARDS.includes(msg.wizardId)) peer.wizardId = msg.wizardId;
}

function finishRoomMatch(room) {
  if (!room.inMatch) return;
  room.inMatch = false;
  for (const m of room.members) m.ready = m.id === room.hostId;
  broadcastRoomState(room);
}

function createRoomForPeer(peer) {
  removePeerFromRoom(peer);
  const code = randomRoomCode();
  const room = {
    code,
    hostId: peer.id,
    inMatch: false,
    mode: 'race',
    terrain: 'varied',
    difficulty: 'normal',
    puzzleIndex: 0,
    windEnabled: true,
    fillAi: false,
    members: [peer],
  };
  peer.roomCode = code;
  peer.ready = true;
  rooms.set(code, room);
  broadcastRoomState(room);
}

function joinRoomForPeer(peer, code) {
  const room = rooms.get(code);
  if (!room) {
    sendJson(peer, { type: 'error', message: `${code} kodlu oda bulunamadı. Farklı ağdaysanız davet bağlantısını kullanın.` });
    return;
  }
  if (room.members.length >= 4) {
    sendJson(peer, { type: 'error', message: 'Bu oda dolu.' });
    return;
  }
  removePeerFromRoom(peer);
  // Assign distinct wizard theme if already taken
  const usedWizards = new Set(room.members.map((m) => m.wizardId));
  if (usedWizards.has(peer.wizardId)) {
    const avail = WIZARDS.find((w) => !usedWizards.has(w));
    if (avail) peer.wizardId = avail;
  }
  peer.roomCode = code;
  peer.ready = false;
  room.members.push(peer);
  broadcastRoomState(room);
}

function startRoomMatch(room) {
  const diff = room.difficulty;
  const raceTargetHeight = diff === 'easy' ? 15 : diff === 'hard' ? 24 : 19;
  const survivalBrickQuota = diff === 'easy' ? 40 : diff === 'hard' ? 75 : 55;
  const scalesCrystalQuota = diff === 'easy' ? 18 : diff === 'hard' ? 36 : 26;
  const sharedSeed = (Date.now() ^ 0x5f3759df) >>> 0;

  const players = room.members.map((m, idx) => ({
    id: idx,
    name: m.name,
    isHuman: true,
    isRemote: true, // Each client overrides its own slot to local!
    remotePeerId: m.id,
    controlScheme: 'p1_hybrid',
    wizardId: m.wizardId,
  }));

  if (room.fillAi && players.length < 4) {
    const used = new Set(players.map((p) => p.wizardId));
    let aiIdx = 0;
    while (players.length < 4) {
      const wiz = WIZARDS.find((w) => !used.has(w)) || WIZARDS[players.length % 4];
      used.add(wiz);
      players.push({
        id: players.length,
        name: AI_NAMES[aiIdx++] || `AI ${players.length}`,
        isHuman: false,
        isRemote: false,
        controlScheme: 'ai',
        wizardId: wiz,
        aiDifficulty: diff,
        // Only the host simulates AI towers; everyone else mirrors them, so all screens agree.
        ownerPeerId: room.hostId,
      });
    }
  }

  room.inMatch = true;
  const baseConfig = {
    mode: room.mode,
    difficulty: diff,
    terrain: room.terrain,
    players,
    puzzleIndex: room.puzzleIndex,
    sharedSeed,
    raceTargetHeight,
    survivalBrickQuota,
    scalesCrystalQuota,
    windEnabled: room.windEnabled,
  };

  for (const m of room.members) {
    sendJson(m, {
      type: 'match_started',
      config: baseConfig,
      yourPeerId: m.id,
    });
  }
}

function handleClientMessage(peer, msg) {
  if (!msg || typeof msg.type !== 'string') return;

  switch (msg.type) {
    case 'hello':
      applyIdentity(peer, msg);
      sendJson(peer, { type: 'welcome', peerId: peer.id });
      break;

    case 'ping':
      sendJson(peer, { type: 'pong', clientTime: msg.clientTime, serverTime: Date.now() });
      break;

    case 'create_room':
      applyIdentity(peer, msg);
      createRoomForPeer(peer);
      break;

    case 'join_room':
      applyIdentity(peer, msg);
      joinRoomForPeer(peer, String(msg.roomCode || '').toUpperCase());
      break;

    case 'quick_match': {
      applyIdentity(peer, msg);
      let openRoom = null;
      for (const r of rooms.values()) {
        if (!r.inMatch && r.members.length < 4) {
          openRoom = r;
          break;
        }
      }
      if (openRoom) {
        joinRoomForPeer(peer, openRoom.code);
      } else {
        createRoomForPeer(peer);
      }
      break;
    }

    case 'leave_room':
      removePeerFromRoom(peer);
      break;

    case 'set_ready': {
      peer.ready = Boolean(msg.ready);
      const room = peer.roomCode ? rooms.get(peer.roomCode) : null;
      if (room) broadcastRoomState(room);
      break;
    }

    case 'set_wizard': {
      const room = peer.roomCode ? rooms.get(peer.roomCode) : null;
      if (!room || room.inMatch || !WIZARDS.includes(msg.wizardId)) return;
      if (room.members.some((m) => m !== peer && m.wizardId === msg.wizardId)) return;
      peer.wizardId = msg.wizardId;
      broadcastRoomState(room);
      break;
    }

    case 'update_room_settings': {
      const room = peer.roomCode ? rooms.get(peer.roomCode) : null;
      if (!room || room.hostId !== peer.id) return;
      if (MODES.includes(msg.mode)) room.mode = msg.mode;
      if (TERRAINS.includes(msg.terrain)) room.terrain = msg.terrain;
      if (DIFFICULTIES.includes(msg.difficulty)) room.difficulty = msg.difficulty;
      room.puzzleIndex = Math.max(0, Math.min(99, Math.floor(Number(msg.puzzleIndex) || 0)));
      room.windEnabled = Boolean(msg.windEnabled);
      room.fillAi = Boolean(msg.fillAi);
      broadcastRoomState(room);
      break;
    }

    case 'start_match': {
      const room = peer.roomCode ? rooms.get(peer.roomCode) : null;
      if (!room || room.hostId !== peer.id || room.inMatch) return;
      if (room.members.some((m) => m.id !== room.hostId && !m.ready)) {
        sendJson(peer, { type: 'error', message: 'Tüm oyuncular hazır olmalı.' });
        return;
      }
      if (room.members.length < 2 && !room.fillAi) {
        sendJson(peer, {
          type: 'error',
          message: 'Başlamak için en az bir rakip gerekli.',
        });
        return;
      }
      startRoomMatch(room);
      break;
    }

    case 'lane_snap': {
      const room = peer.roomCode ? rooms.get(peer.roomCode) : null;
      if (!room) return;
      const packet = encodeWsFrame(
        JSON.stringify({ type: 'lane_snap', peerId: peer.id, snap: msg.snap })
      );
      for (const m of room.members) {
        if (m.id !== peer.id && !m.closed) {
          try {
            m.socket.write(packet);
          } catch {
            // ignore
          }
        }
      }
      break;
    }

    case 'cast_dark': {
      const room = peer.roomCode ? rooms.get(peer.roomCode) : null;
      if (!room) return;
      const payload = {
        type: 'cast_dark',
        fromLaneId: msg.fromLaneId,
        toLaneId: msg.toLaneId,
        spell: msg.spell,
        casterName: msg.casterName,
      };
      for (const m of room.members) {
        if (m.id !== peer.id) sendJson(m, payload);
      }
      break;
    }

    case 'lane_event': {
      const room = peer.roomCode ? rooms.get(peer.roomCode) : null;
      if (!room || !room.inMatch) return;
      if (msg.kind !== 'win' && msg.kind !== 'eliminated') return;
      const payload = {
        type: 'lane_event',
        laneId: msg.laneId,
        kind: msg.kind,
        reason: msg.reason,
        score: msg.score,
      };
      // Echoed to the sender too: every screen decides the match from the same ordered events.
      for (const m of room.members) sendJson(m, payload);
      if (msg.kind === 'win') finishRoomMatch(room);
      break;
    }

    case 'match_finished': {
      const room = peer.roomCode ? rooms.get(peer.roomCode) : null;
      if (room && room.hostId === peer.id) finishRoomMatch(room);
      break;
    }
  }
}

const discovery = new LanDiscovery(
  () => ({
    port,
    rooms: [...rooms.values()]
      .filter((r) => !r.inMatch && r.members.length < 4)
      .map((r) => ({
        code: r.code,
        host: r.members.find((m) => m.id === r.hostId)?.name ?? '',
        players: r.members.length,
        mode: r.mode,
      })),
  }),
  INSTANCE_ID
);
const tunnel = new Tunnel(() => port);
const lanServers = new Map();

/** Accept connections from the local network (launcher mode starts loopback-only). */
async function openLan() {
  discovery.start();
  if (!DESKTOP) return;
  const jobs = lanInterfaces()
    .filter((i) => !lanServers.has(i.address))
    .map(
      (i) =>
        new Promise((resolve) => {
          const srv = createGameServer();
          srv.once('error', () => resolve());
          srv.listen(port, i.address, () => {
            lanServers.set(i.address, srv);
            resolve();
          });
        })
    );
  await Promise.all(jobs);
}

/** Stop accepting new network players; peers already connected are unaffected. */
function closeLan() {
  tunnel.stop();
  for (const srv of lanServers.values()) srv.close();
  lanServers.clear();
}

/**
 * True only for the game window on the host computer. Tunnelled visitors also arrive from
 * loopback, so the Host header and proxy headers are checked as well.
 */
function isHostWindow(req) {
  const from = req.socket.remoteAddress || '';
  const hostname = String(req.headers.host || '').replace(/:\d+$/, '');
  return (
    (from === '127.0.0.1' || from === '::1' || from === '::ffff:127.0.0.1') &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(hostname) &&
    !req.headers['x-forwarded-for'] &&
    !req.headers['cf-connecting-ip'] &&
    !req.headers.forwarded
  );
}

function hostStatus() {
  return {
    app: 'arcane-towers',
    canHost: true,
    // Only addresses that really accept connections, so an invite never points nowhere
    lanUrls: (DESKTOP
      ? [...lanServers.keys()]
      : HOST === '0.0.0.0'
        ? lanInterfaces().map((i) => i.address)
        : []
    ).map((address) => `http://${address}:${port}`),
    tunnel: tunnel.status,
  };
}

async function handleApi(req, res, pathname) {
  const reply = (code, body) => {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  const local = isHostWindow(req);
  if (pathname === '/api/info') {
    return reply(200, local ? hostStatus() : { app: 'arcane-towers', canHost: false });
  }
  if (!local) return reply(403, { error: 'forbidden' });
  if (pathname === '/api/nearby') {
    discovery.start();
    return reply(200, { rooms: discovery.list() });
  }
  // The custom header forces a CORS preflight, so other websites cannot trigger these.
  if (req.method !== 'POST' || req.headers['x-arcane'] !== '1') return reply(405, { error: 'method' });
  if (pathname === '/api/host/open') await openLan();
  else if (pathname === '/api/host/close') closeLan();
  else if (pathname === '/api/tunnel/start') tunnel.start();
  else if (pathname === '/api/tunnel/stop') tunnel.stop();
  else return reply(404, { error: 'not found' });
  return reply(200, hostStatus());
}

function handleRequest(req, res) {
  const cleanUrl = (req.url || '/').split('?')[0];
  if (cleanUrl === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, peers: peers.size, rooms: rooms.size }));
    return;
  }
  if (cleanUrl.startsWith('/api/')) {
    handleApi(req, res, cleanUrl).catch(() => res.destroy());
    return;
  }

  // Serve the built game so friends only need a browser.
  const relPath = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
  const fullPath = path.resolve(DIST_DIR, relPath);
  const stat = fullPath.startsWith(DIST_DIR + path.sep)
    ? fs.statSync(fullPath, { throwIfNoEntry: false })
    : undefined;
  if (!stat?.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  // Text files shrink to about a quarter, which matters to friends joining over the internet
  const gzip =
    ['.html', '.js', '.css', '.json', '.svg'].includes(ext) &&
    /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    ...(gzip ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : { 'Content-Length': stat.size }),
    // Bundle files have hashed names; everything else must be revalidated after an update.
    'Cache-Control': relPath.startsWith('bundle/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  const file = fs.createReadStream(fullPath);
  if (gzip) file.pipe(zlib.createGzip()).pipe(res);
  else file.pipe(res);
}

function createGameServer() {
  const srv = http.createServer(handleRequest);
  srv.on('upgrade', handleUpgrade);
  return srv;
}

function handleUpgrade(req, socket) {
  socket.on('error', () => socket.destroy());
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }

  const accept = crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');

  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '\r\n',
    ].join('\r\n')
  );
  socket.setNoDelay(true);

  const peer = {
    id: crypto.randomBytes(6).toString('hex'),
    name: 'Büyücü',
    wizardId: 'azure',
    ready: true,
    alive: true,
    roomCode: null,
    socket,
    closed: false,
  };
  peers.set(peer.id, peer);

  let buffer = Buffer.alloc(0);

  socket.on('data', (chunk) => {
    peer.alive = true;
    buffer = Buffer.concat([buffer, chunk]);

    while (buffer.length >= 2) {
      const firstByte = buffer[0];
      const opcode = firstByte & 0x0f;
      const secondByte = buffer[1];
      const isMasked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        payloadLen = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }

      if (payloadLen > MAX_MESSAGE_BYTES) {
        socket.destroy();
        return;
      }

      const maskLen = isMasked ? 4 : 0;
      if (buffer.length < offset + maskLen + payloadLen) return;

      const payload = Buffer.alloc(payloadLen);
      if (isMasked) {
        const mask = buffer.subarray(offset, offset + 4);
        const enc = buffer.subarray(offset + 4, offset + 4 + payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          payload[i] = enc[i] ^ mask[i & 3];
        }
      } else {
        buffer.copy(payload, 0, offset, offset + payloadLen);
      }

      buffer = buffer.subarray(offset + maskLen + payloadLen);

      if (opcode === 0x8) {
        // Close frame
        onDisconnect();
        socket.end();
        return;
      } else if (opcode === 0x9) {
        // Ping -> Pong
        const pong = Buffer.concat([Buffer.from([0x8a, payload.length]), payload]);
        socket.write(pong);
      } else if (opcode === 0x1) {
        try {
          const parsed = JSON.parse(payload.toString('utf8'));
          handleClientMessage(peer, parsed);
        } catch {
          // ignore invalid JSON
        }
      }
    }
  });

  const onDisconnect = () => {
    if (peer.closed) return;
    peer.closed = true;
    removePeerFromRoom(peer);
    peers.delete(peer.id);
  };

  socket.on('close', onDisconnect);
  socket.on('error', onDisconnect);
}

// Drop peers whose connection died silently (laptop lid closed, Wi-Fi lost).
setInterval(() => {
  for (const peer of peers.values()) {
    if (!peer.alive) {
      peer.socket.destroy();
      continue;
    }
    peer.alive = false;
    try {
      peer.socket.write(Buffer.from([0x89, 0x00]));
    } catch {
      // Socket closed
    }
  }
}, 10000).unref();

const server = createGameServer();
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && DESKTOP && port < FIRST_PORT + 20) {
    port++;
    server.listen(port, HOST);
    return;
  }
  console.error(
    err.code === 'EADDRINUSE'
      ? `Port ${port} kullanımda. Başka bir port için: PORT=9000 ./start-pvp-server.sh`
      : err.message
  );
  process.exit(1);
});
server.on('listening', () => {
  if (HOST === '0.0.0.0') discovery.start();
  // The launcher waits for this line.
  console.log(`ARCANE_URL=http://127.0.0.1:${port}/`);
  console.log(`Arcane Towers sunucusu hazır (port ${port})`);
  if (HOST === '0.0.0.0') {
    for (const i of lanInterfaces()) console.log(`  Ağdaki adres: http://${i.address}:${port}`);
  }
});
server.listen(port, HOST);

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    tunnel.stop();
    process.exit(0);
  });
}
process.on('exit', () => tunnel.stop());
