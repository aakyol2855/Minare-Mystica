#!/usr/bin/env node
/**
 * Local game server: serves `dist/`, hosts rooms for the local network and invite links, stores
 * progress on disk and installs updates. The shared internet service lives in `online/`.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { RoomHub } from '../online/rooms.mjs';
import { LanDiscovery, lanInterfaces, onLan } from './lan.mjs';
import { ProgressFile } from './progress.mjs';
import { Tunnel } from './tunnel.mjs';
import { Updater } from './update.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GAME_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(GAME_DIR, 'dist');
const GAME_ID = 'arcane-towers';
/** Exit code that asks the launcher to start the (just updated) server again */
const RESTART_CODE = 75;
const FIRST_PORT = Number(process.env.PORT || 8787);
/**
 * Launcher mode (ARCANE_DESKTOP=1): listen on this computer only until the player hosts a room,
 * then open the LAN addresses. Otherwise behave as a dedicated server on HOST.
 */
const DESKTOP = process.env.ARCANE_DESKTOP === '1';
const HOST = DESKTOP ? '127.0.0.1' : process.env.HOST || '0.0.0.0';
const INSTANCE_ID = crypto.randomBytes(6).toString('hex');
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

const hub = new RoomHub({ maxRooms: 50, maxPeers: 200 });
const updater = new Updater(GAME_DIR);
const progress = new ProgressFile();

/** Rooms on this server that can be joined right now. */
const openRooms = () =>
  hub
    .list(GAME_ID)
    .filter((r) => !r.playing && r.players < r.max)
    .map((r) => ({
      code: r.code,
      title: r.title,
      host: r.host,
      players: r.players,
      locked: r.locked,
      mode: r.settings?.mode,
      difficulty: r.settings?.difficulty,
    }));
const discovery = new LanDiscovery(() => ({ port, rooms: openRooms() }), INSTANCE_ID);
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
    !isProxied(req)
  );
}

const isProxied = (req) =>
  Boolean(req.headers['x-forwarded-for'] || req.headers['cf-connecting-ip'] || req.headers.forwarded);

function hostStatus() {
  return {
    app: 'arcane-towers',
    canHost: true,
    instance: INSTANCE_ID,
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

async function readJson(req) {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 256 * 1024) return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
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
  if (pathname === '/api/nearby' && (local || (onLan(req.socket.remoteAddress) && !isProxied(req)))) {
    // Our own announcements are ignored, so this server's rooms are added at the address the browser used
    const own = openRooms().map((r) => ({ ...r, address: req.headers.host }));
    if (!local) return reply(200, { rooms: own });
    discovery.start();
    return reply(200, { rooms: [...own, ...discovery.list()] });
  }
  if (!local) return reply(403, { error: 'forbidden' });
  // The custom header forces a CORS preflight, so other websites cannot reach what follows.
  if (req.headers['x-arcane'] !== '1') return reply(405, { error: 'method' });
  if (pathname === '/api/update' && req.method === 'GET') return reply(200, await updater.check());
  if (pathname === '/api/progress' && req.method === 'GET') return reply(200, progress.read());
  if (req.method !== 'POST') return reply(405, { error: 'method' });
  if (pathname === '/api/progress') {
    const body = await readJson(req);
    return reply(body && progress.write(String(body.profile), body.data ?? null) ? 200 : 400, {});
  }
  if (pathname === '/api/update') {
    try {
      await updater.apply();
    } catch (err) {
      return reply(409, { error: err.message.slice(0, 500) });
    }
    const restarting = process.env.ARCANE_SUPERVISED === '1';
    if (restarting) res.on('close', () => setTimeout(() => process.exit(RESTART_CODE), 100));
    res.setHeader('Connection', 'close');
    return reply(200, { restarting });
  }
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
    res.end(JSON.stringify({ ok: true, peers: hub.peers.size, rooms: hub.rooms.size }));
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
  srv.on('upgrade', (req, socket) => {
    const from = req.socket.remoteAddress || '';
    // Everyone using an internet invite arrives from the tunnel on this computer
    const ip = from.endsWith('127.0.0.1') ? String(req.headers['cf-connecting-ip'] ?? from) : from;
    hub.connect(req, socket, ip);
  });
  return srv;
}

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
// Windows cannot send those signals; there the launcher holds an ipc channel open while the game runs
process.on('disconnect', () => process.exit(0));
process.on('exit', () => tunnel.stop());
