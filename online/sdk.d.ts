export class OnlineError extends Error {
  code: string;
  status: number;
}

export interface OnlineUser {
  id: string;
  email: string;
  verified: boolean;
  name: string;
  google: boolean;
  hasPassword: boolean;
}

export interface RoomMember {
  id: string;
  name: string;
  ready: boolean;
  meta: unknown;
  user: string | null;
}

export interface Room {
  code: string;
  title: string;
  host: string;
  max: number;
  locked: boolean;
  listed: boolean;
  playing: boolean;
  settings: unknown;
  members: RoomMember[];
}

export interface RoomListing {
  code: string;
  title: string;
  host: string;
  players: number;
  max: number;
  locked: boolean;
  playing: boolean;
  settings: unknown;
}

export interface RoomOptions {
  title?: string;
  max?: number;
  password?: string;
  listed?: boolean;
  settings?: unknown;
}

export class RoomConnection {
  readonly id: string;
  readonly room: Room | null;
  readonly connected: boolean;
  readonly isHost: boolean;
  onRoom: ((room: Room) => void) | null;
  onPeek: ((room: Room) => void) | null;
  onEvent: ((data: any, from: string) => void) | null;
  onMessage: ((data: any, from: string) => void) | null;
  onLive: ((text: string, from: string) => void) | null;
  onState: ((state: any) => void) | null;
  onLeft: ((id: string) => void) | null;
  onKicked: (() => void) | null;
  onError: ((code: string) => void) | null;
  onPing: ((ms: number) => void) | null;
  onClose: (() => void) | null;
  open(wsUrl: string, hello: { game: string; name?: string; meta?: unknown; token?: string }): Promise<void>;
  close(): void;
  create(options: RoomOptions): void;
  join(code: string, password?: string): void;
  peek(code: string, password?: string): void;
  leave(): void;
  setMe(patch: { name?: string; ready?: boolean; meta?: unknown }): void;
  setRoom(patch: Omit<RoomOptions, 'max'> & { playing?: boolean; state?: unknown }): void;
  kick(id: string): void;
  send(data: unknown, to?: string): void;
  event(data: unknown): void;
  live(text: string): void;
}

export class Online {
  readonly url: string;
  readonly game: string;
  readonly user: OnlineUser | null;
  readonly wsUrl: string;
  constructor(url: string, game: string);
  config(): Promise<{ google: boolean; mail: boolean }>;
  rooms(): Promise<RoomListing[]>;
  connect(connection: RoomConnection, hello: { name?: string; meta?: unknown }): Promise<void>;
  register(email: string, password: string, name: string): Promise<OnlineUser>;
  login(email: string, password: string): Promise<OnlineUser>;
  google(): Promise<OnlineUser>;
  logout(): Promise<void>;
  refresh(): Promise<OnlineUser | null>;
  rename(name: string): Promise<OnlineUser>;
  deleteAccount(password?: string): Promise<void>;
  sendVerification(): Promise<unknown>;
  verify(code: string): Promise<OnlineUser>;
  forgotPassword(email: string): Promise<unknown>;
  resetPassword(email: string, code: string, password: string): Promise<OnlineUser>;
  syncSave<T>(local: T, merge: (local: T, remote: T) => T): Promise<T>;
}
