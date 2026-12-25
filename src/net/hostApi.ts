/** Small HTTP API of the game server that shipped this page (absent on static hosting). */

export interface TunnelStatus {
  state: 'off' | 'starting' | 'on' | 'error';
  url: string;
  error: string;
  /** Shell command that installs cloudflared, set when it is missing */
  install: string;
}

export interface HostInfo {
  app: string;
  /** True only in the game window on the computer running the server */
  canHost: boolean;
  /** Changes when the server restarts */
  instance?: string;
  lanUrls?: string[];
  tunnel?: TunnelStatus;
}

export interface NearbyRoom {
  address: string;
  code: string;
  title: string;
  host: string;
  players: number;
  locked: boolean;
  mode: string;
  difficulty: string;
}

export interface UpdateInfo {
  available: boolean;
  /** False for copies downloaded as a ZIP: the player has to fetch the new one from `page` */
  installable: boolean;
  changes: string[];
  page: string;
}

async function call<T>(path: string, post = false, body?: unknown): Promise<T | null> {
  try {
    const res = await fetch(`./api/${path}`, {
      method: post ? 'POST' : 'GET',
      headers: { 'X-Arcane': '1' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export const hostApi = {
  async info(): Promise<HostInfo | null> {
    const info = await call<HostInfo>('info');
    return info?.app === 'arcane-towers' ? info : null;
  },
  open: () => call<HostInfo>('host/open', true),
  close: () => call<HostInfo>('host/close', true),
  startTunnel: () => call<HostInfo>('tunnel/start', true),
  stopTunnel: () => call<HostInfo>('tunnel/stop', true),
  update: () => call<UpdateInfo>('update'),
  /** Resolves to an error text, or to whether the server restarts by itself. */
  async installUpdate(): Promise<{ error: string } | { restarting: boolean }> {
    try {
      const res = await fetch('./api/update', { method: 'POST', headers: { 'X-Arcane': '1' } });
      return (await res.json()) as { error: string } | { restarting: boolean };
    } catch {
      return { error: 'Oyunun sunucusuna ulaşılamadı.' };
    }
  },
  readProgress: () => call<Record<string, unknown>>('progress'),
  writeProgress: (profile: string, data: unknown) => call('progress', true, { profile, data }),
  async nearby(): Promise<NearbyRoom[]> {
    return (await call<{ rooms: NearbyRoom[] }>('nearby'))?.rooms ?? [];
  },
};

export type JoinTarget = { origin: string; code: string } | { code: string } | null;

/** Accepts a 4-character room code or a full invite link. */
export function parseInvite(input: string): JoinTarget {
  const text = input.trim();
  const code = text.toUpperCase();
  if (/^[A-Z0-9]{4}$/.test(code)) return { code };
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `http://${text}`);
    const room = (url.searchParams.get('oda') ?? '').toUpperCase();
    if (/^[A-Z0-9]{4}$/.test(room)) return { origin: url.origin, code: room };
  } catch {
    // not a link
  }
  return null;
}

export const inviteLink = (origin: string, code: string): string => `${origin}/?oda=${code}`;
export const socketUrl = (origin: string): string => `${origin.replace(/^http/i, 'ws')}/ws`;
