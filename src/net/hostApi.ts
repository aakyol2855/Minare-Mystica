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
  lanUrls?: string[];
  tunnel?: TunnelStatus;
}

export interface NearbyRoom {
  address: string;
  code: string;
  host: string;
  players: number;
  mode: string;
}

async function call<T>(path: string, post = false): Promise<T | null> {
  try {
    const res = await fetch(`./api/${path}`, {
      method: post ? 'POST' : 'GET',
      headers: post ? { 'X-Arcane': '1' } : undefined,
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
