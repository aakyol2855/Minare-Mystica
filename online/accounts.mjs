/** Accounts, sessions and per-game saves in one SQLite file. */
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const DAY = 86400000;
const SESSION_DAYS = 180;
// One of the OWASP scrypt settings; uses 16 MB per check instead of 128, which suits a small server
const SCRYPT = { N: 2 ** 14, r: 8, p: 5, maxmem: 64 * 1024 * 1024 };

export class ApiError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');

// Password checks run one at a time: a burst of logins must not take over the whole machine
let queue = Promise.resolve();
let queued = 0;
function scrypt(password, salt) {
  if (queued >= 50) throw new ApiError(503, 'busy');
  queued++;
  const run = queue.then(
    () =>
      new Promise((resolve, reject) =>
        crypto.scrypt(password.normalize('NFKC'), salt, 32, SCRYPT, (e, key) => (e ? reject(e) : resolve(key)))
      )
  );
  queue = run.then(
    () => queued--,
    () => queued--
  );
  return run;
}
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('base64')}:${(await scrypt(password, salt)).toString('base64')}`;
}
const DUMMY = `${Buffer.alloc(16).toString('base64')}:${Buffer.alloc(32).toString('base64')}`;
async function checkPassword(password, stored) {
  const [salt, key] = (stored ?? DUMMY).split(':').map((s) => Buffer.from(s, 'base64'));
  const same = crypto.timingSafeEqual(await scrypt(password, salt), key);
  return same && Boolean(stored);
}

export function cleanEmail(v) {
  const email = String(v ?? '').trim().toLowerCase();
  if (email.length > 200 || !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) throw new ApiError(400, 'bad_email');
  return email;
}
const cleanName = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 18);
function cleanPassword(v) {
  if (typeof v !== 'string' || v.length < 8) throw new ApiError(400, 'weak_password');
  if (v.length > 200) throw new ApiError(400, 'bad_request');
  return v;
}

export class Accounts {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;
      PRAGMA cache_size = -2000;
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, verified INTEGER NOT NULL DEFAULT 0,
        password TEXT, google TEXT UNIQUE, name TEXT NOT NULL, created INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, seen INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user);
      CREATE TABLE IF NOT EXISTS codes (
        user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL,
        code TEXT NOT NULL, expires INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user, kind)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS saves (
        user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, game TEXT NOT NULL,
        rev INTEGER NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (user, game)
      ) STRICT;
    `);
    this.cache = new Map();
    const p = (sql) => this.db.prepare(sql);
    this.q = {
      byEmail: p('SELECT * FROM users WHERE email = ?'),
      byId: p('SELECT * FROM users WHERE id = ?'),
      byGoogle: p('SELECT * FROM users WHERE google = ?'),
      addUser: p('INSERT INTO users (id, email, verified, password, google, name, created) VALUES (?, ?, ?, ?, ?, ?, ?)'),
      session: p('SELECT s.seen, u.* FROM sessions s JOIN users u ON u.id = s.user WHERE s.token = ?'),
      addSession: p('INSERT INTO sessions (token, user, seen) VALUES (?, ?, ?)'),
      save: p('SELECT rev, data, updated FROM saves WHERE user = ? AND game = ?'),
    };
  }

  close() {
    this.db.close();
  }

  run(sql, ...args) {
    return this.db.prepare(sql).run(...args);
  }

  cleanup() {
    this.run('DELETE FROM sessions WHERE seen < ?', Date.now() - SESSION_DAYS * DAY);
    this.run('DELETE FROM codes WHERE expires < ?', Date.now());
  }

  backup(file) {
    this.run('VACUUM INTO ?', file);
  }

  static view(u) {
    return { id: u.id, email: u.email, verified: Boolean(u.verified), name: u.name, google: Boolean(u.google), hasPassword: Boolean(u.password) };
  }

  openSession(userId) {
    const token = crypto.randomBytes(32).toString('base64url');
    this.q.addSession.run(hash(token), userId, Date.now());
    return { token, user: Accounts.view(this.q.byId.get(userId)) };
  }

  /** User row for a session token, or null. */
  session(token) {
    if (!token || token.length > 100) return null;
    const key = hash(token);
    const row = this.q.session.get(key);
    const now = Date.now();
    if (!row || row.seen < now - SESSION_DAYS * DAY) return null;
    if (row.seen < now - DAY) this.run('UPDATE sessions SET seen = ? WHERE token = ?', now, key);
    return row;
  }

  logout(token) {
    this.run('DELETE FROM sessions WHERE token = ?', hash(token));
  }

  async register(body) {
    const email = cleanEmail(body.email);
    const password = cleanPassword(body.password);
    const name = cleanName(body.name) || email.split('@')[0].slice(0, 18);
    if (this.q.byEmail.get(email)) throw new ApiError(409, 'email_taken');
    const stored = await hashPassword(password);
    if (this.q.byEmail.get(email)) throw new ApiError(409, 'email_taken');
    const id = crypto.randomUUID();
    this.q.addUser.run(id, email, 0, stored, null, name, Date.now());
    return this.openSession(id);
  }

  async login(body) {
    const user = this.q.byEmail.get(cleanEmail(body.email));
    // The same work is done for unknown addresses, so timing does not reveal who has an account
    if (!(await checkPassword(String(body.password ?? '').slice(0, 200), user?.password))) {
      throw new ApiError(401, 'bad_login');
    }
    return this.openSession(user.id);
  }

  /** profile: { sub, email, name }, already checked to be a verified Google address. */
  google(profile) {
    const known = this.q.byGoogle.get(profile.sub);
    if (known) return this.openSession(known.id);
    const email = cleanEmail(profile.email);
    const same = this.q.byEmail.get(email);
    if (same) {
      if (!same.verified) {
        // Someone registered this address without proving it was theirs. Google just proved who owns
        // it, so the old password and its sessions must stop working.
        this.run('UPDATE users SET password = NULL WHERE id = ?', same.id);
        this.run('DELETE FROM sessions WHERE user = ?', same.id);
        this.run('DELETE FROM codes WHERE user = ?', same.id);
      }
      this.run('UPDATE users SET google = ?, verified = 1 WHERE id = ?', profile.sub, same.id);
      return this.openSession(same.id);
    }
    const id = crypto.randomUUID();
    this.q.addUser.run(id, email, 1, null, profile.sub, cleanName(profile.name) || 'Oyuncu', Date.now());
    return this.openSession(id);
  }

  rename(user, name) {
    const clean = cleanName(name);
    if (!clean) throw new ApiError(400, 'bad_name');
    this.run('UPDATE users SET name = ? WHERE id = ?', clean, user.id);
    return Accounts.view({ ...user, name: clean });
  }

  async remove(user, password) {
    if (user.password && !(await checkPassword(String(password ?? '').slice(0, 200), user.password))) {
      throw new ApiError(401, 'bad_login');
    }
    this.run('DELETE FROM users WHERE id = ?', user.id);
  }

  /** Six-digit code valid for 15 minutes; returned in clear only to be mailed. */
  issueCode(userId, kind) {
    const code = String(crypto.randomInt(1000000)).padStart(6, '0');
    this.run(
      'INSERT OR REPLACE INTO codes (user, kind, code, expires, tries) VALUES (?, ?, ?, ?, 0)',
      userId, kind, hash(`${userId}:${code}`), Date.now() + 15 * 60000
    );
    return code;
  }

  useCode(userId, kind, code) {
    const row = this.db.prepare('SELECT * FROM codes WHERE user = ? AND kind = ?').get(userId, kind);
    if (!row || row.expires < Date.now() || row.tries >= 5) throw new ApiError(400, 'bad_code');
    if (row.code !== hash(`${userId}:${String(code ?? '').trim()}`)) {
      this.run('UPDATE codes SET tries = tries + 1 WHERE user = ? AND kind = ?', userId, kind);
      throw new ApiError(400, 'bad_code');
    }
    this.run('DELETE FROM codes WHERE user = ? AND kind = ?', userId, kind);
  }

  verify(user, code) {
    this.useCode(user.id, 'verify', code);
    this.run('UPDATE users SET verified = 1 WHERE id = ?', user.id);
    return Accounts.view({ ...user, verified: 1 });
  }

  async resetPassword(body) {
    const password = cleanPassword(body.password);
    const user = this.q.byEmail.get(cleanEmail(body.email));
    if (!user) throw new ApiError(400, 'bad_code');
    this.useCode(user.id, 'reset', body.code);
    const stored = await hashPassword(password);
    // Receiving the code also proves the address
    this.run('UPDATE users SET password = ?, verified = 1 WHERE id = ?', stored, user.id);
    this.run('DELETE FROM sessions WHERE user = ?', user.id);
    return this.openSession(user.id);
  }

  readSave(user, game) {
    const row = this.q.save.get(user.id, game);
    return row ? { rev: row.rev, data: JSON.parse(row.data) } : { rev: 0, data: null };
  }

  /** Writes only on top of the revision the client has seen, so two devices never erase each other. */
  writeSave(user, game, body) {
    const data = JSON.stringify(body.data ?? null);
    if (data.length > 64 * 1024) throw new ApiError(413, 'too_large');
    const rev = this.q.save.get(user.id, game)?.rev ?? 0;
    if (Number(body.rev) !== rev) throw new ApiError(409, 'conflict');
    this.run(
      'INSERT OR REPLACE INTO saves (user, game, rev, data, updated) VALUES (?, ?, ?, ?, ?)',
      user.id, game, rev + 1, data, Date.now()
    );
    return { rev: rev + 1 };
  }
}
