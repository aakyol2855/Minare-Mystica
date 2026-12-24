#!/usr/bin/env node
/**
 * Arcane Towers — Zero-Dependency High-Performance HTTP + RFC-6455 WebSocket PvP Server
 * - Serves `dist/` static game files over HTTP AND handles real-time WebSocket PvP rooms on the same port!
 * - Zero npm runtime dependencies required (uses pure Node.js `node:http`, `node:crypto`, `node:fs`).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';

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
};

const WIZARDS = ['azure', 'ember', 'emerald', 'amethyst'];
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
    sendJson(peer, { type: 'error', message: `Oda bulunamadı: ${code}` });
    return;
  }
  if (room.members.length >= 4) {
    sendJson(peer, { type: 'error', message: 'Bu oda dolu (Maks 4 büyücü).' });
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
  peer.ready = true;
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
      peer.name = String(msg.name || 'Büyücü').slice(0, 20);
      if (WIZARDS.includes(msg.wizardId)) peer.wizardId = msg.wizardId;
      sendJson(peer, { type: 'welcome', peerId: peer.id });
      break;

    case 'ping':
      sendJson(peer, { type: 'pong', clientTime: msg.clientTime, serverTime: Date.now() });
      break;

    case 'create_room':
      if (msg.name) peer.name = String(msg.name).slice(0, 20);
      if (WIZARDS.includes(msg.wizardId)) peer.wizardId = msg.wizardId;
      createRoomForPeer(peer);
      break;

    case 'join_room':
      if (msg.name) peer.name = String(msg.name).slice(0, 20);
      if (WIZARDS.includes(msg.wizardId)) peer.wizardId = msg.wizardId;
      joinRoomForPeer(peer, String(msg.roomCode || '').toUpperCase());
      break;

    case 'quick_match': {
      if (msg.name) peer.name = String(msg.name).slice(0, 20);
      if (WIZARDS.includes(msg.wizardId)) peer.wizardId = msg.wizardId;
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

    case 'update_room_settings': {
      const room = peer.roomCode ? rooms.get(peer.roomCode) : null;
      if (!room || room.hostId !== peer.id) return;
      room.mode = msg.mode || room.mode;
      room.terrain = msg.terrain || room.terrain;
      room.difficulty = msg.difficulty || room.difficulty;
      room.puzzleIndex = Number(msg.puzzleIndex) || 0;
      room.windEnabled = Boolean(msg.windEnabled);
      room.fillAi = Boolean(msg.fillAi);
      broadcastRoomState(room);
      break;
    }

    case 'start_match': {
      const room = peer.roomCode ? rooms.get(peer.roomCode) : null;
      if (!room || room.hostId !== peer.id) return;
      if (room.members.length < 2 && !room.fillAi) {
        sendJson(peer, {
          type: 'error',
          message: 'PvP maçı başlatmak için en az 2 oyuncu olmalı (veya AI Doldur açın).',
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
      if (!room) return;
      if (msg.kind === 'win') room.inMatch = false;
      const payload = {
        type: 'lane_event',
        laneId: msg.laneId,
        kind: msg.kind,
        reason: msg.reason,
        score: msg.score,
      };
      for (const m of room.members) {
        if (m.id !== peer.id) sendJson(m, payload);
      }
      break;
    }
  }
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, peers: peers.size, rooms: rooms.size }));
    return;
  }

  // Serve built dist/ directory so LAN friends can play directly via browser!
  const cleanUrl = (req.url || '/').split('?')[0];
  const relPath = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
  const fullPath = path.resolve(DIST_DIR, relPath);

  if (!fullPath.startsWith(DIST_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(fullPath).pipe(res);
});

server.on('upgrade', (req, socket) => {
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
    roomCode: null,
    socket,
    closed: false,
  };
  peers.set(peer.id, peer);

  let buffer = Buffer.alloc(0);

  socket.on('data', (chunk) => {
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
        peer.closed = true;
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
});

server.listen(PORT, HOST, () => {
  const lanIps = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const iface of list || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        lanIps.push(iface.address);
      }
    }
  }
  console.log('========================================================');
  console.log(` 🌐 Arcane Towers PvP & Web Sunucusu Aktif! (Port: ${PORT})`);
  console.log(` • Yerel adres : http://127.0.0.1:${PORT}`);
  console.log(` • PvP WS      : ws://127.0.0.1:${PORT}`);
  for (const ip of lanIps) {
    console.log(` • LAN (Ağ)    : http://${ip}:${PORT}  (WS: ws://${ip}:${PORT})`);
  }
  console.log('========================================================');
});
