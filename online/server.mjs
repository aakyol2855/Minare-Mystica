#!/usr/bin/env node
/**
 * Shared online service: room list, rooms, accounts and saves for any number of small games.
 * One Node.js process (22.13+), one SQLite file, no npm packages. Setup: online/README.md
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Accounts, ApiError } from './accounts.mjs';
import { createMailer } from './mail.mjs';
import { RoomHub } from './rooms.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const GAME_ID = /^[a-z0-9][a-z0-9-]{1,31}$/;
const CORS = {
  // Safe for any site: requests are authorised by a token the page itself holds, never by cookies
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE',
  'Access-Control-Max-Age': '86400',
};

class Limiter {
  constructor() {
    this.hits = new Map();
  }
  /** Throws once `key` was used more than `max` times within `ms`. */
  check(key, max, ms) {
    const now = Date.now();
    let e = this.hits.get(key);
    if (!e || now > e.until) this.hits.set(key, (e = { n: 0, until: now + ms }));
    if (++e.n > max) throw new ApiError(429, 'too_many');
  }
  cleanup() {
    const now = Date.now();
    for (const [k, e] of this.hits) if (now > e.until) this.hits.delete(k);
  }
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 100 * 1024) throw new ApiError(413, 'too_large');
    chunks.push(c);
  }
  if (size === 0) return {};
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // reported below
  }
  throw new ApiError(400, 'bad_request');
}

/**
 * options: dbFile, publicUrl, allowedOrigins[], clientIpHeader, google { id, secret, authUrl?, tokenUrl? },
 * mailer(to, subject, body), hub options
 */
export function createService(options) {
  const accounts = new Accounts(options.dbFile);
  const hub = new RoomHub({
    ...options.hub,
    authenticate: (token) => {
      const u = accounts.session(token);
      return u && { id: u.id, name: u.name };
    },
  });
  const limiter = new Limiter();
  const publicUrl = (options.publicUrl ?? '').replace(/\/+$/, '');
  const google = options.google?.id && publicUrl ? options.google : null;
  const googleStates = new Map();
  const listCache = new Map();
  const sdk = fs.readFileSync(path.join(DIR, 'sdk.js'));

  const clientIp = (req) =>
    (options.clientIpHeader && String(req.headers[options.clientIpHeader] ?? '').split(',').pop().trim()) ||
    req.socket.remoteAddress ||
    '';

  const originAllowed = (value) => {
    let url;
    try {
      url = new URL(value);
    } catch {
      return false;
    }
    if (url.origin !== value) return false;
    // The Linux game runs in a window served from the player's own computer
    if (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)) return true;
    return value === (publicUrl && new URL(publicUrl).origin) || (options.allowedOrigins ?? []).includes(value);
  };

  const auth = (req) => {
    const token = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
    const user = accounts.session(token);
    if (!user) throw new ApiError(401, 'signed_out');
    return { user, token };
  };
  const mailCode = (user, kind) => {
    const code = accounts.issueCode(user.id, kind);
    const subject = kind === 'verify' ? 'E-posta doğrulama kodun' : 'Şifre yenileme kodun';
    const body = `Merhaba ${user.name},\n\n${subject}: ${code}\n\nKod 15 dakika geçerli. Bunu sen istemediysen bu e-postayı yok sayabilirsin.\n`;
    return options.mailer(user.email, subject, body);
  };

  const routes = {
    'GET /v1/config': () => ({ google: Boolean(google), mail: Boolean(options.mailer) }),
    'GET /v1/rooms': ({ query }) => {
      const game = query.get('game') ?? '';
      if (!GAME_ID.test(game)) throw new ApiError(400, 'bad_request');
      // Many players refreshing at once share one answer
      const hit = listCache.get(game);
      if (hit && Date.now() - hit.at < 1000) return hit.value;
      const value = { rooms: hub.list(game) };
      if (listCache.size > 100) listCache.clear();
      listCache.set(game, { at: Date.now(), value });
      return value;
    },
    'POST /v1/register': async ({ req, ip }) => {
      limiter.check(`register ${ip}`, 10, 3600000);
      const result = await accounts.register(await readBody(req));
      if (options.mailer) mailCode(result.user, 'verify').catch((e) => console.error('mail:', e.message));
      return result;
    },
    'POST /v1/login': async ({ req, ip }) => {
      const body = await readBody(req);
      limiter.check(`login ${ip}`, 20, 5 * 60000);
      limiter.check(`login ${String(body.email).trim().toLowerCase().slice(0, 200)}`, 20, 15 * 60000);
      return accounts.login(body);
    },
    'POST /v1/logout': ({ req }) => {
      accounts.logout(auth(req).token);
      return {};
    },
    'GET /v1/me': ({ req }) => ({ user: Accounts.view(auth(req).user) }),
    'PATCH /v1/me': async ({ req }) => ({ user: accounts.rename(auth(req).user, (await readBody(req)).name) }),
    'DELETE /v1/me': async ({ req, ip }) => {
      limiter.check(`login ${ip}`, 20, 5 * 60000);
      await accounts.remove(auth(req).user, (await readBody(req)).password);
      return {};
    },
    'POST /v1/verify/send': async ({ req }) => {
      const { user } = auth(req);
      if (!options.mailer) throw new ApiError(501, 'no_mail');
      limiter.check(`mail ${user.email}`, 5, 3600000);
      await mailCode(user, 'verify');
      return {};
    },
    'POST /v1/verify': async ({ req }) => ({ user: accounts.verify(auth(req).user, (await readBody(req)).code) }),
    'POST /v1/password/forgot': async ({ req, ip }) => {
      if (!options.mailer) throw new ApiError(501, 'no_mail');
      const email = String((await readBody(req)).email ?? '').trim().toLowerCase();
      limiter.check(`forgot ${ip}`, 10, 3600000);
      limiter.check(`mail ${email.slice(0, 200)}`, 5, 3600000);
      const user = accounts.q.byEmail.get(email);
      // Same answer either way, and the mail is not awaited, so nobody can test which addresses exist
      if (user) mailCode(user, 'reset').catch((e) => console.error('mail:', e.message));
      return {};
    },
    'POST /v1/password/reset': async ({ req, ip }) => {
      limiter.check(`reset ${ip}`, 20, 3600000);
      return accounts.resetPassword(await readBody(req));
    },
  };

  function googleStart(res, query) {
    const origin = query.get('origin') ?? '';
    if (!google) throw new ApiError(501, 'no_google');
    if (!originAllowed(origin)) throw new ApiError(400, 'bad_origin');
    const now = Date.now();
    for (const [k, s] of googleStates) if (now > s.until) googleStates.delete(k);
    if (googleStates.size > 1000) throw new ApiError(503, 'busy');
    const state = crypto.randomBytes(24).toString('base64url');
    const nonce = crypto.randomBytes(16).toString('base64url');
    const verifier = crypto.randomBytes(32).toString('base64url');
    googleStates.set(state, { origin, nonce, verifier, until: now + 10 * 60000 });
    const url = new URL(google.authUrl ?? 'https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: google.id,
      redirect_uri: `${publicUrl}/v1/google/callback`,
      response_type: 'code',
      scope: 'openid email profile',
      prompt: 'select_account',
      state,
      nonce,
      code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    }).toString();
    res.writeHead(302, {
      Location: url.toString(),
      'Cache-Control': 'no-store',
      // Ties the answer to this browser
      'Set-Cookie': `gstate=${state}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600${publicUrl.startsWith('https:') ? '; Secure' : ''}`,
    });
    res.end();
  }

  async function googleCallback(req, res, query) {
    const key = query.get('state') ?? '';
    const state = googleStates.get(key);
    googleStates.delete(key);
    const cookie = /(?:^|;\s*)gstate=([^;]+)/.exec(String(req.headers.cookie ?? ''))?.[1];
    let message = { type: 'online-login', error: 'google_failed' };
    if (state && cookie === key && Date.now() < state.until && query.get('code')) {
      try {
        const answer = await fetch(google.tokenUrl ?? 'https://oauth2.googleapis.com/token', {
          method: 'POST',
          signal: AbortSignal.timeout(10000),
          body: new URLSearchParams({
            code: query.get('code'),
            client_id: google.id,
            client_secret: google.secret,
            redirect_uri: `${publicUrl}/v1/google/callback`,
            grant_type: 'authorization_code',
            code_verifier: state.verifier,
          }),
        });
        const { id_token: idToken } = await answer.json();
        // The token comes straight from Google over TLS, so its claims are checked, not its signature
        const c = JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8'));
        const valid =
          c.aud === google.id &&
          ['https://accounts.google.com', 'accounts.google.com'].includes(c.iss) &&
          c.exp * 1000 > Date.now() &&
          c.nonce === state.nonce &&
          c.email_verified === true;
        if (valid) message = { type: 'online-login', ...accounts.google({ sub: String(c.sub), email: c.email, name: c.name }) };
      } catch (e) {
        console.error('google:', e.message);
      }
    }
    const nonce = crypto.randomBytes(16).toString('base64');
    const script = state
      ? `window.opener&&window.opener.postMessage(${JSON.stringify(message).replace(/</g, '\\u003c')},${JSON.stringify(state.origin)});window.close();`
      : '';
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'`,
    });
    res.end(`<!doctype html><meta charset="utf-8"><title>Giriş</title><p>${message.error ? 'Giriş tamamlanamadı.' : 'Giriş tamam.'} Bu pencereyi kapatabilirsin.</p><script nonce="${nonce}">${script}</script>`);
  }

  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://x');
    const reply = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS });
      res.end(JSON.stringify(body));
    };
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, CORS);
        return res.end();
      }
      if (url.pathname === '/sdk.js') {
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', ...CORS });
        return res.end(sdk);
      }
      if (url.pathname === '/health') return reply(200, { ok: true, peers: hub.peers.size, rooms: hub.rooms.size });
      const ip = clientIp(req);
      limiter.check(`any ${ip}`, 600, 60000);
      if (req.method === 'GET' && url.pathname === '/v1/google/start') return googleStart(res, url.searchParams);
      if (req.method === 'GET' && url.pathname === '/v1/google/callback' && google) {
        return await googleCallback(req, res, url.searchParams);
      }
      const save = /^\/v1\/saves\/([^/]+)$/.exec(url.pathname);
      if (save && GAME_ID.test(save[1])) {
        const { user } = auth(req);
        if (req.method === 'GET') return reply(200, accounts.readSave(user, save[1]));
        if (req.method === 'PUT') return reply(200, accounts.writeSave(user, save[1], await readBody(req)));
      }
      const route = routes[`${req.method} ${url.pathname}`];
      if (!route) throw new ApiError(404, 'not_found');
      reply(200, await route({ req, ip, query: url.searchParams }));
    } catch (e) {
      if (!(e instanceof ApiError)) console.error(e);
      if (!res.headersSent) reply(e instanceof ApiError ? e.status : 500, { error: e instanceof ApiError ? e.code : 'server' });
      else res.destroy();
    }
  }

  const server = http.createServer((req, res) => void handle(req, res));
  server.requestTimeout = 20000;
  server.on('upgrade', (req, socket) => {
    if ((req.url ?? '').split('?')[0] === '/ws') hub.connect(req, socket, clientIp(req));
    else socket.destroy();
  });
  const chores = setInterval(() => {
    limiter.cleanup();
    accounts.cleanup();
  }, 10 * 60000);
  chores.unref();

  return {
    server,
    hub,
    accounts,
    close() {
      clearInterval(chores);
      hub.close();
      server.close();
      server.closeAllConnections();
      accounts.close();
    },
  };
}

function backupDaily(accounts, dir) {
  const run = () => {
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const file = path.join(dir, `online-${new Date().toISOString().slice(0, 10)}.db`);
      if (!fs.existsSync(file)) accounts.backup(file);
      const old = fs.readdirSync(dir).filter((f) => /^online-\d{4}-\d\d-\d\d\.db$/.test(f)).sort().slice(0, -7);
      for (const f of old) fs.rmSync(path.join(dir, f));
    } catch (e) {
      console.error('backup:', e.message);
    }
  };
  run();
  setInterval(run, 6 * 3600000).unref();
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const env = process.env;
  const dataDir = path.resolve(env.DATA_DIR || path.join(DIR, 'data'));
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const service = createService({
    dbFile: path.join(dataDir, 'online.db'),
    publicUrl: env.PUBLIC_URL,
    allowedOrigins: (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    clientIpHeader: env.CLIENT_IP_HEADER?.toLowerCase(),
    google: env.GOOGLE_CLIENT_ID ? { id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET } : null,
    mailer: env.SMTP_URL ? createMailer(env.SMTP_URL, env.MAIL_FROM || 'oyun@localhost') : null,
  });
  backupDaily(service.accounts, path.join(dataDir, 'backups'));
  const port = Number(env.PORT || 8790);
  service.server.listen(port, env.HOST || '127.0.0.1', () => console.log(`ONLINE_URL=http://${env.HOST || '127.0.0.1'}:${port}`));
  service.server.on('error', (e) => {
    console.error(e.message);
    process.exit(1);
  });
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      service.close();
      process.exit(0);
    });
  }
}
