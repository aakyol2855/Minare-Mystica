/**
 * LAN discovery: a server that is hosting an open room announces it over UDP broadcast,
 * and every other copy of the game on the same network can list it without typing an address.
 */
import dgram from 'node:dgram';
import net from 'node:net';
import os from 'node:os';

const DISCOVERY_PORT = Number(process.env.ARCANE_DISCOVERY_PORT || 8788);
const ANNOUNCE_MS = 1500;
const EXPIRE_MS = 6000;
const MAX_ENTRIES = 32;

export function lanInterfaces() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    // Container bridges and VPN links are not the Wi-Fi a friend is on.
    if (/^(docker|br-|veth|virbr|vmnet|vboxnet|cni|flannel|tailscale|tun|tap|wg|zt|vEthernet|VMware|VirtualBox)/.test(name)) continue;
    for (const iface of list || []) {
      if (iface.family === 'IPv4' && !iface.internal) out.push(iface);
    }
  }
  return out;
}

function broadcastAddress(iface) {
  const ip = iface.address.split('.').map(Number);
  const mask = iface.netmask.split('.').map(Number);
  return ip.map((b, i) => (b & mask[i]) | (~mask[i] & 255)).join('.');
}

/** True for a device on one of this computer's own networks, and for this computer's LAN address. */
export function onLan(address, interfaces = lanInterfaces()) {
  const ip = String(address || '').replace(/^::ffff:/, '');
  if (!net.isIPv4(ip)) return false;
  return interfaces.some((i) => broadcastAddress({ address: ip, netmask: i.netmask }) === broadcastAddress(i));
}

export class LanDiscovery {
  /** @param {() => {port: number, rooms: any[]}} describe */
  constructor(describe, instanceId) {
    this.describe = describe;
    this.instanceId = instanceId;
    this.socket = null;
    this.timer = null;
    this.seen = new Map();
  }

  start() {
    if (this.socket) return;
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    this.socket = socket;
    socket.on('error', () => this.stop());
    socket.on('message', (buf, rinfo) => this.receive(buf, rinfo));
    socket.bind(DISCOVERY_PORT, () => {
      try {
        socket.setBroadcast(true);
      } catch {
        // Listening still works without broadcast permission
      }
    });
    this.timer = setInterval(() => this.announce(), ANNOUNCE_MS);
    this.timer.unref();
    socket.unref();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    const s = this.socket;
    this.socket = null;
    try {
      s?.close();
    } catch {
      // already closed
    }
  }

  announce() {
    const { port, rooms } = this.describe();
    if (!this.socket || rooms.length === 0) return;
    const msg = Buffer.from(
      JSON.stringify({ app: 'arcane-towers', id: this.instanceId, port, rooms: rooms.slice(0, 4) })
    );
    for (const iface of lanInterfaces()) {
      this.socket.send(msg, DISCOVERY_PORT, broadcastAddress(iface), () => {});
    }
  }

  receive(buf, rinfo) {
    if (buf.length > 2048) return;
    let data;
    try {
      data = JSON.parse(buf.toString('utf8'));
    } catch {
      return;
    }
    if (data?.app !== 'arcane-towers' || data.id === this.instanceId) return;
    const port = Number(data.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535 || !Array.isArray(data.rooms)) return;
    const key = `${rinfo.address}:${port}`;
    if (!this.seen.has(key) && this.seen.size >= MAX_ENTRIES) return;
    this.seen.set(key, {
      at: Date.now(),
      rooms: data.rooms.slice(0, 4).map((r) => ({
        address: key,
        code: String(r?.code || '').slice(0, 4),
        title: String(r?.title || '').slice(0, 32),
        host: String(r?.host || '').slice(0, 24),
        locked: r?.locked === true,
        players: Math.min(4, Math.max(0, Number(r?.players) || 0)),
        mode: String(r?.mode || 'race').slice(0, 12),
        difficulty: String(r?.difficulty || 'normal').slice(0, 12),
      })),
    });
  }

  list() {
    const now = Date.now();
    const rooms = [];
    for (const [key, entry] of this.seen) {
      if (now - entry.at > EXPIRE_MS) this.seen.delete(key);
      else rooms.push(...entry.rooms);
    }
    return rooms;
  }
}
