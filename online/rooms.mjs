/**
 * Game-agnostic rooms. The hub knows who is in a room, who hosts it, whether it is locked, and
 * forwards messages; it never looks at game content. Rules live in the games themselves, so one
 * process serves any number of games and does almost nothing while nobody is playing.
 *
 * The browser side of the message format is online/sdk.js.
 */
import crypto from 'node:crypto';
import { accept, encode } from './ws.mjs';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const GAME_ID = /^[a-z0-9][a-z0-9-]{1,31}$/;
const SLOW_BYTES = 64 * 1024;

const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
const json = (v, max) => {
  const s = JSON.stringify(v ?? null);
  return s.length <= max ? JSON.parse(s) : undefined;
};
const digest = (password) => crypto.createHash('sha256').update(password).digest();

export class RoomHub {
  /** options: maxRooms, maxPeers, maxPeersPerIp, authenticate(token) -> { id, name } | null */
  constructor(options = {}) {
    this.maxRooms = options.maxRooms ?? 200;
    this.maxPeers = options.maxPeers ?? 500;
    this.maxPeersPerIp = options.maxPeersPerIp ?? 40;
    this.authenticate = options.authenticate ?? (() => null);
    this.peers = new Set();
    this.rooms = new Map();
    this.byIp = new Map();
    this.wrongPasswords = new Map();
    this.timer = setInterval(() => this.sweep(), 10000);
    this.timer.unref();
  }

  close() {
    clearInterval(this.timer);
    for (const p of this.peers) p.conn.destroy();
  }

  /** Attach to an HTTP server's upgrade event. */
  connect(req, socket, ip) {
    const fromIp = this.byIp.get(ip) ?? 0;
    if (this.peers.size >= this.maxPeers || fromIp >= this.maxPeersPerIp) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      return;
    }
    const peer = {
      id: crypto.randomBytes(6).toString('hex'),
      ip,
      game: '',
      name: '',
      user: null,
      ready: false,
      meta: null,
      room: null,
      budget: 400,
      since: Date.now(),
      conn: null,
    };
    const conn = accept(req, socket, {
      onText: (t) => this.receive(peer, t),
      onClose: () => this.drop(peer),
    });
    if (!conn) return;
    peer.conn = conn;
    this.peers.add(peer);
    this.byIp.set(ip, fromIp + 1);
  }

  drop(peer) {
    if (!this.peers.delete(peer)) return;
    const n = (this.byIp.get(peer.ip) ?? 1) - 1;
    if (n > 0) this.byIp.set(peer.ip, n);
    else this.byIp.delete(peer.ip);
    this.leave(peer);
  }

  sweep() {
    const now = Date.now();
    for (const p of this.peers) {
      // Dead connections (lid closed, Wi-Fi lost) and visitors who never enter a room
      if (!p.conn.alive || (!p.room && now - p.since > 120000)) {
        p.conn.destroy();
        continue;
      }
      p.conn.alive = false;
      p.conn.ping();
    }
    for (const [ip, w] of this.wrongPasswords) if (now > w.until) this.wrongPasswords.delete(ip);
  }

  receive(peer, raw) {
    // Allowance refills with time: 200 messages a second, bursts up to 400
    const now = Date.now();
    peer.budget = Math.min(400, peer.budget + ((now - (peer.last ?? now)) / 1000) * 200) - 1;
    peer.last = now;
    if (peer.budget < 0) return peer.conn.destroy();

    if (raw[0] === '!') {
      // Fast path for live positions: forwarded unparsed, and skipped for receivers that lag behind
      const room = peer.room;
      if (!room || room.members.length < 2) return;
      const packet = encode(`!${peer.id}${raw.slice(1)}`);
      for (const m of room.members) if (m !== peer && m.conn.backlog < SLOW_BYTES) m.conn.write(packet);
      return;
    }
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg && typeof msg === 'object') this.handle(peer, msg);
  }

  tell(peer, msg) {
    peer.conn.send(JSON.stringify(msg));
  }

  fail(peer, code) {
    this.tell(peer, { t: 'error', code });
  }

  toRoom(room, msg, except) {
    const packet = encode(JSON.stringify(msg));
    for (const m of room.members) if (m !== except) m.conn.write(packet);
  }

  describe(room) {
    return {
      code: room.code,
      title: room.title,
      host: room.host.id,
      max: room.max,
      locked: room.password !== null,
      listed: room.listed,
      playing: room.playing,
      settings: room.settings,
      members: room.members.map((m) => ({
        id: m.id,
        name: m.name,
        ready: m.ready,
        meta: m.meta,
        user: m.user?.id ?? null,
      })),
    };
  }

  publish(room) {
    this.toRoom(room, { t: 'room', room: this.describe(room) });
  }

  list(game) {
    const out = [];
    for (const r of this.rooms.values()) {
      if (r.game !== game || !r.listed) continue;
      out.push({
        code: r.code,
        title: r.title,
        host: r.host.name,
        players: r.members.length,
        max: r.max,
        locked: r.password !== null,
        playing: r.playing,
        settings: r.settings,
      });
    }
    return out;
  }

  handle(peer, msg) {
    if (msg.t === 'ping') return this.tell(peer, { t: 'pong', c: msg.c });
    if (msg.t === 'hello') {
      if (peer.game || !GAME_ID.test(String(msg.game))) return this.fail(peer, 'bad_request');
      peer.game = msg.game;
      peer.user = msg.token ? this.authenticate(String(msg.token)) : null;
      peer.name = text(msg.name, 24) || peer.user?.name || 'Oyuncu';
      peer.meta = json(msg.meta, 1000) ?? null;
      return this.tell(peer, { t: 'welcome', id: peer.id, user: peer.user?.id ?? null });
    }
    if (!peer.game) return this.fail(peer, 'bad_request');
    if (msg.t === 'create') return this.create(peer, msg);
    if (msg.t === 'join') return this.join(peer, msg);
    if (msg.t === 'peek') {
      const found = this.admit(peer, msg);
      if (found) this.tell(peer, { t: 'peek', room: this.describe(found) });
      return;
    }

    const room = peer.room;
    if (!room) return;
    const isHost = room.host === peer;
    switch (msg.t) {
      case 'leave':
        this.leave(peer);
        peer.since = Date.now();
        break;
      case 'me':
        if (typeof msg.ready === 'boolean') peer.ready = msg.ready;
        if (msg.name !== undefined) peer.name = text(msg.name, 24) || peer.name;
        if (msg.meta !== undefined) peer.meta = json(msg.meta, 1000) ?? peer.meta;
        this.publish(room);
        break;
      case 'room':
        if (!isHost) return this.fail(peer, 'not_host');
        if (msg.title !== undefined) room.title = text(msg.title, 32) || room.title;
        if (msg.settings !== undefined) room.settings = json(msg.settings, 2000) ?? room.settings;
        if (typeof msg.listed === 'boolean') room.listed = msg.listed;
        if (msg.password !== undefined) room.password = msg.password ? digest(text(msg.password, 64)) : null;
        if (typeof msg.playing === 'boolean' && msg.playing !== room.playing) {
          room.playing = msg.playing;
          if (!room.playing) for (const m of room.members) m.ready = false;
        }
        if (msg.state !== undefined) {
          room.state = json(msg.state, 32000) ?? room.state;
          this.toRoom(room, { t: 'state', state: room.state });
        }
        this.publish(room);
        break;
      case 'kick': {
        if (!isHost) return this.fail(peer, 'not_host');
        const target = room.members.find((m) => m.id === msg.id && m !== peer);
        if (!target) return;
        this.leave(target);
        this.tell(target, { t: 'kicked' });
        break;
      }
      case 'send': {
        const out = { t: 'msg', from: peer.id, data: msg.data };
        if (msg.to === undefined) return this.toRoom(room, out, peer);
        const target = room.members.find((m) => m.id === msg.to);
        if (target) this.tell(target, out);
        break;
      }
      case 'event':
        // Echoed to the sender as well, so every screen sees all events in one identical order
        this.toRoom(room, { t: 'event', from: peer.id, data: msg.data });
        break;
    }
  }

  create(peer, msg) {
    if (this.rooms.size >= this.maxRooms) return this.fail(peer, 'busy');
    this.leave(peer);
    let code;
    do {
      code = Array.from({ length: 4 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
    } while (this.rooms.has(code));
    const password = text(msg.password, 64);
    const room = {
      code,
      game: peer.game,
      title: text(msg.title, 32) || peer.name,
      host: peer,
      max: Math.max(2, Math.min(16, Math.floor(Number(msg.max)) || 4)),
      password: password ? digest(password) : null,
      listed: msg.listed !== false,
      playing: false,
      settings: json(msg.settings, 2000) ?? null,
      state: null,
      members: [peer],
    };
    this.rooms.set(code, room);
    peer.room = room;
    peer.ready = false;
    this.publish(room);
  }

  /** The room this player may enter, or null after telling them why not. */
  admit(peer, msg) {
    const refuse = (code) => {
      this.fail(peer, code);
      return null;
    };
    const room = this.rooms.get(String(msg.code ?? '').toUpperCase());
    if (!room || room.game !== peer.game) return refuse('not_found');
    if (room === peer.room) return room;
    if (room.password) {
      if (!msg.password) return refuse('password');
      const now = Date.now();
      const key = `${peer.ip} ${room.code}`;
      let wrong = this.wrongPasswords.get(key);
      if (wrong && now > wrong.until) wrong = undefined;
      if (wrong && wrong.count >= 8) return refuse('too_many');
      if (!crypto.timingSafeEqual(room.password, digest(text(msg.password, 64)))) {
        this.wrongPasswords.set(key, { count: (wrong?.count ?? 0) + 1, until: now + 5 * 60000 });
        return refuse('wrong_password');
      }
    }
    return room.members.length >= room.max ? refuse('full') : room;
  }

  join(peer, msg) {
    const room = this.admit(peer, msg);
    if (!room || room === peer.room) return;
    this.leave(peer);
    peer.room = room;
    peer.ready = false;
    room.members.push(peer);
    this.publish(room);
    if (room.state !== null) this.tell(peer, { t: 'state', state: room.state });
  }

  leave(peer) {
    const room = peer.room;
    if (!room) return;
    peer.room = null;
    room.members = room.members.filter((m) => m !== peer);
    if (room.members.length === 0) {
      this.rooms.delete(room.code);
      return;
    }
    if (room.host === peer) room.host = room.members[0];
    this.toRoom(room, { t: 'left', id: peer.id });
    this.publish(room);
  }
}
