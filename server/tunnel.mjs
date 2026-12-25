/**
 * Temporary public address for playing across different networks, using `cloudflared`.
 * No account or router setup is needed, and the address lives only while the host keeps it open.
 *
 * The free ssh tunnel of localhost.run was tried as a no-install fallback and dropped: it is
 * throttled to about 4 KB/s, while a match needs roughly 9 KB/s for every tower.
 */
import { spawn } from 'node:child_process';
import dns from 'node:dns/promises';
import os from 'node:os';
import path from 'node:path';

const START_TIMEOUT_MS = 25000;
const ADDRESS = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/i;

const WINDOWS = process.platform === 'win32';
// Desktop shortcuts often start without ~/.local/bin on PATH, and a game that was already open does
// not see what winget has just added to it, so look in those places as well
const COMMANDS = WINDOWS
  ? [
      'cloudflared',
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'cloudflared', 'cloudflared.exe'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'cloudflared', 'cloudflared.exe'),
      path.join(process.env.LOCALAPPDATA || os.homedir(), 'Microsoft', 'WinGet', 'Links', 'cloudflared.exe'),
    ]
  : ['cloudflared', path.join(os.homedir(), '.local', 'bin', 'cloudflared')];

const ARCH = { x64: 'amd64', arm64: 'arm64', arm: 'arm', ia32: '386' }[process.arch];
const LINUX_INSTALL = ARCH
  ? `mkdir -p ~/.local/bin && curl -fL -o ~/.local/bin/cloudflared https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${ARCH} && chmod +x ~/.local/bin/cloudflared`
  : '';
const INSTALL = WINDOWS ? 'winget install --id Cloudflare.cloudflared' : LINUX_INSTALL;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * cloudflared prints the address a few seconds before it exists in DNS. Anyone opening it too early
 * gets "not found", and their resolver remembers that for up to a minute. So ask Cloudflare's own
 * name server, which caches nothing, and only then show the invite.
 */
async function waitForDns(url, cancelled) {
  const host = new URL(url).hostname;
  const deadline = Date.now() + 25000;
  try {
    const [ns] = await dns.resolveNs('trycloudflare.com');
    const [ip] = await dns.resolve4(ns);
    const resolver = new dns.Resolver({ timeout: 2000, tries: 1 });
    resolver.setServers([ip]);
    let hits = 0;
    while (Date.now() < deadline && !cancelled()) {
      try {
        await resolver.resolve4(host);
        if (++hits === 2) return;
      } catch (err) {
        if (err.code !== 'ENOTFOUND' && err.code !== 'ENODATA') break; // direct DNS is blocked here
        hits = 0;
      }
      await sleep(500);
    }
  } catch {
    // no direct DNS: fall through to a fixed wait
  }
  if (!cancelled()) await sleep(Math.min(12000, Math.max(0, deadline - Date.now())));
}

const OFF = { state: 'off', url: '', error: '', install: '' };

export class Tunnel {
  constructor(getPort, commands = COMMANDS, waitReady = waitForDns) {
    this.getPort = getPort;
    this.waitReady = waitReady;
    this.commands = commands;
    this.child = null;
    this.run = 0;
    this.status = OFF;
  }

  start() {
    if (this.status.state === 'starting' || this.status.state === 'on') return;
    this.status = { ...OFF, state: 'starting' };
    this.tryCommand(0, ++this.run);
  }

  tryCommand(index, run) {
    const command = this.commands[index];
    if (!command) {
      this.status = { ...OFF, state: 'error', install: INSTALL, error: 'Bunun için cloudflared gerekli.' };
      return;
    }
    const child = spawn(
      command,
      ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${this.getPort()}`],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    this.child = child;
    let output = '';
    let settled = false;
    const settle = (next) => {
      clearTimeout(timer);
      if (settled || run !== this.run) return;
      settled = true;
      next();
    };
    const fail = () =>
      settle(() => {
        child.kill();
        this.status = {
          ...OFF,
          state: 'error',
          error: 'İnternet adresi açılamadı. Bağlantını kontrol edip tekrar dene.',
        };
      });
    const timer = setTimeout(fail, START_TIMEOUT_MS);
    const read = (chunk) => {
      if (settled) return;
      output = (output + chunk).slice(-16000);
      const m = output.match(ADDRESS);
      if (!m) return;
      settle(async () => {
        const stale = () => run !== this.run || child.exitCode !== null;
        await this.waitReady(m[0], stale);
        if (!stale()) this.status = { ...OFF, state: 'on', url: m[0] };
      });
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('error', (err) => {
      if (err.code === 'ENOENT') settle(() => this.tryCommand(index + 1, run));
      else fail();
    });
    child.on('exit', () => {
      if (!settled) return fail();
      if (run === this.run && this.status.state !== 'error') {
        this.status = { ...OFF, state: 'error', error: 'İnternet bağlantısı kapandı.' };
      }
    });
  }

  stop() {
    this.run++;
    this.child?.kill();
    this.child = null;
    this.status = OFF;
  }
}
