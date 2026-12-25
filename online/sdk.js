/**
 * Browser client of the online service, shared by every game on the site.
 * No build step needed:  import { Online } from 'https://<service>/sdk.js'
 */
export class OnlineError extends Error {
  constructor(code, status = 0) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

/** One player's connection to a room server. Set the on… callbacks before calling open(). */
export class RoomConnection {
  id = '';
  room = null;
  onRoom = null; // (room) after every change
  onPeek = null; // (room) answer to peek()
  onEvent = null; // (data, fromId) same order on every screen, sender included
  onMessage = null; // (data, fromId) from another player
  onLive = null; // (text, fromId) fast updates, may be skipped on slow connections
  onState = null; // (state) stored by the host, also sent to players who join later
  onLeft = null; // (id)
  onKicked = null; // ()
  onError = null; // (code)
  onPing = null; // (ms)
  onClose = null; // ()
  #ws = null;
  #timer = 0;

  get connected() {
    return this.#ws?.readyState === WebSocket.OPEN;
  }
  get isHost() {
    return this.room?.host === this.id;
  }

  open(wsUrl, hello) {
    this.close();
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.#ws = ws;
      const giveUp = setTimeout(() => ws.close(), 8000);
      ws.onopen = () => {
        this.#send({ t: 'hello', ...hello });
        this.#ping();
        this.#timer = setInterval(() => this.#ping(), 2500);
      };
      ws.onmessage = (e) => {
        if (this.#ws !== ws) return;
        const text = String(e.data);
        if (text[0] === '!') return this.onLive?.(text.slice(13), text.slice(1, 13));
        const m = JSON.parse(text);
        if (m.t === 'welcome') {
          clearTimeout(giveUp);
          this.id = m.id;
          resolve();
        } else this.#receive(m);
      };
      ws.onclose = () => {
        clearTimeout(giveUp);
        if (this.#ws !== ws) return;
        const wasOpen = this.id !== '';
        this.#reset();
        if (wasOpen) this.onClose?.();
        else reject(new OnlineError('offline'));
      };
    });
  }

  close() {
    const ws = this.#ws;
    this.#reset();
    ws?.close();
  }

  /** options: { title, max, password, listed, settings } */
  create(options) {
    this.#send({ t: 'create', ...options });
  }
  join(code, password) {
    this.#send({ t: 'join', code, password });
  }
  /** Asks who is in a room without entering it; refused for the same reasons as join() */
  peek(code, password) {
    this.#send({ t: 'peek', code, password });
  }
  leave() {
    this.#send({ t: 'leave' });
    this.room = null;
  }
  /** patch: { name, ready, meta } */
  setMe(patch) {
    this.#send({ t: 'me', ...patch });
  }
  /** Host only. patch: { title, settings, listed, password, playing, state } */
  setRoom(patch) {
    this.#send({ t: 'room', ...patch });
  }
  kick(id) {
    this.#send({ t: 'kick', id });
  }
  /** To everyone else, or privately to one player */
  send(data, to) {
    this.#send({ t: 'send', data, to });
  }
  event(data) {
    this.#send({ t: 'event', data });
  }
  live(text) {
    if (this.connected) this.#ws.send(`!${text}`);
  }

  #reset() {
    clearInterval(this.#timer);
    this.#ws = null;
    this.id = '';
    this.room = null;
  }
  #ping() {
    this.#send({ t: 'ping', c: performance.now() });
  }
  #send(msg) {
    if (this.connected) this.#ws.send(JSON.stringify(msg));
  }
  #receive(m) {
    switch (m.t) {
      case 'room':
        this.room = m.room;
        this.onRoom?.(m.room);
        break;
      case 'peek':
        this.onPeek?.(m.room);
        break;
      case 'event':
        this.onEvent?.(m.data, m.from);
        break;
      case 'msg':
        this.onMessage?.(m.data, m.from);
        break;
      case 'state':
        this.onState?.(m.state);
        break;
      case 'left':
        this.onLeft?.(m.id);
        break;
      case 'kicked':
        this.room = null;
        this.onKicked?.();
        break;
      case 'error':
        this.onError?.(m.code);
        break;
      case 'pong':
        this.onPing?.(Math.max(1, Math.round(performance.now() - m.c)));
        break;
    }
  }
}

/** Accounts, saves and the room list for one game. */
export class Online {
  user = null;
  #token = '';
  #key;

  constructor(url, game) {
    this.url = url.replace(/\/+$/, '');
    this.game = game;
    // One sign-in is shared by all games on the same site
    this.#key = `online-session ${this.url}`;
    try {
      const saved = JSON.parse(localStorage.getItem(this.#key) ?? 'null');
      if (saved?.token) {
        this.#token = saved.token;
        this.user = saved.user;
      }
    } catch {
      // storage blocked: the sign-in lasts until the page closes
    }
  }

  get wsUrl() {
    return `${this.url.replace(/^http/, 'ws')}/ws`;
  }

  async #call(method, path, body) {
    let res;
    try {
      res = await fetch(`${this.url}/v1/${path}`, {
        method,
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(this.#token ? { Authorization: `Bearer ${this.#token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new OnlineError('offline');
    }
    const data = await res.json().catch(() => null);
    if (res.ok && data) return data;
    // An answer that is not ours (proxy error page) means the service itself is down
    const code = data?.error ?? 'offline';
    if (code === 'signed_out') this.#store('', null);
    throw new OnlineError(code, res.status);
  }

  #store(token, user) {
    this.#token = token;
    this.user = user;
    try {
      if (token) localStorage.setItem(this.#key, JSON.stringify({ token, user }));
      else localStorage.removeItem(this.#key);
    } catch {
      // see constructor
    }
    return user;
  }

  config() {
    return this.#call('GET', 'config');
  }
  async rooms() {
    return (await this.#call('GET', `rooms?game=${encodeURIComponent(this.game)}`)).rooms;
  }
  /** Opens `connection` on this service with the current sign-in. hello: { name, meta } */
  connect(connection, hello) {
    return connection.open(this.wsUrl, { game: this.game, token: this.#token || undefined, ...hello });
  }

  async register(email, password, name) {
    const r = await this.#call('POST', 'register', { email, password, name });
    return this.#store(r.token, r.user);
  }
  async login(email, password) {
    const r = await this.#call('POST', 'login', { email, password });
    return this.#store(r.token, r.user);
  }
  /** Must be called directly from a click, or the browser blocks the window. */
  google() {
    const popup = window.open(
      `${this.url}/v1/google/start?origin=${encodeURIComponent(location.origin)}`,
      'online-login',
      'width=480,height=640'
    );
    if (!popup) return Promise.reject(new OnlineError('popup_blocked'));
    return new Promise((resolve, reject) => {
      const done = () => {
        clearInterval(watch);
        window.removeEventListener('message', receive);
      };
      const receive = (e) => {
        if (e.origin !== new URL(this.url).origin || e.data?.type !== 'online-login') return;
        done();
        if (e.data.token) resolve(this.#store(e.data.token, e.data.user));
        else reject(new OnlineError(e.data.error ?? 'google_failed'));
      };
      const watch = setInterval(() => {
        if (!popup.closed) return;
        clearInterval(watch);
        // The message may still be on its way when the window closes
        setTimeout(() => {
          done();
          reject(new OnlineError('cancelled'));
        }, 500);
      }, 400);
      window.addEventListener('message', receive);
    });
  }
  async logout() {
    await this.#call('POST', 'logout').catch(() => {});
    this.#store('', null);
  }
  async refresh() {
    if (!this.#token) return null;
    return this.#store(this.#token, (await this.#call('GET', 'me')).user);
  }
  async rename(name) {
    return this.#store(this.#token, (await this.#call('PATCH', 'me', { name })).user);
  }
  async deleteAccount(password) {
    await this.#call('DELETE', 'me', { password });
    this.#store('', null);
  }
  sendVerification() {
    return this.#call('POST', 'verify/send');
  }
  async verify(code) {
    return this.#store(this.#token, (await this.#call('POST', 'verify', { code })).user);
  }
  forgotPassword(email) {
    return this.#call('POST', 'password/forgot', { email });
  }
  async resetPassword(email, code, password) {
    const r = await this.#call('POST', 'password/reset', { email, code, password });
    return this.#store(r.token, r.user);
  }

  /**
   * Combines `local` with the stored save and writes the result back.
   * merge(local, remote) must keep the best of both, because either side may be newer.
   */
  async syncSave(local, merge) {
    for (let attempt = 0; ; attempt++) {
      const { rev, data } = await this.#call('GET', `saves/${this.game}`);
      const merged = data === null ? local : merge(local, data);
      if (data !== null && JSON.stringify(merged) === JSON.stringify(data)) return merged;
      try {
        await this.#call('PUT', `saves/${this.game}`, { rev, data: merged });
        return merged;
      } catch (e) {
        if (e.code !== 'conflict' || attempt >= 3) throw e;
      }
    }
  }
}
