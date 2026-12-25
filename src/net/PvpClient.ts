import { Online, Room, RoomConnection } from '../../online/sdk.js';
import { WIZARD_THEMES } from '../constants';
import { DIFFICULTY_CHOICES, MODE_INFO, TERRAIN_CHOICES } from '../ui/content';
import { DarkSpellId, GameMode, MatchConfig, PlayerSlotConfig, WizardCharacterId } from '../types';
import { LaneSnapshot, RoomSettings, RoomStatePayload } from './protocol';

export const GAME_ID = 'arcane-towers';
const WIZARDS = Object.keys(WIZARD_THEMES) as WizardCharacterId[];
const AI_NAMES = ['Büyücü Zephyr', 'Kahin Ignis', 'Druid Sylva'];

export interface PvpClientEvents {
  onDisconnect?: () => void;
  onRoomState?: (room: RoomStatePayload) => void;
  onError?: (code: string) => void;
  onKicked?: () => void;
  onMatchStart?: (config: MatchConfig, yourPeerId: string) => void;
  onRemoteSnapshot?: (peerId: string, snap: LaneSnapshot) => void;
  onRemoteDarkSpell?: (fromLaneId: number, toLaneId: number, spell: DarkSpellId, casterName: string) => void;
  onRemoteLaneEvent?: (laneId: number, kind: 'win' | 'eliminated', reason?: string, score?: number) => void;
  onPeerLeft?: (peerId: string) => void;
  onPingUpdate?: (rttMs: number) => void;
}

interface LaneEvent {
  k: 'lane';
  match: number;
  laneId: number;
  kind: 'win' | 'eliminated';
  reason?: string;
  score?: number;
}

/** Settings arrive from another player's computer, so unknown values fall back to defaults. */
export function cleanSettings(raw: unknown): RoomSettings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<RoomSettings>;
  const one = <T>(list: Array<{ value: T }>, v: unknown, fallback: T) => list.find((c) => c.value === v)?.value ?? fallback;
  return {
    mode: s.mode && Object.hasOwn(MODE_INFO, s.mode) ? s.mode : 'race',
    terrain: one(TERRAIN_CHOICES, s.terrain, 'varied'),
    difficulty: one(DIFFICULTY_CHOICES, s.difficulty, 'normal'),
    puzzleIndex: Math.max(0, Math.min(99, Math.floor(Number(s.puzzleIndex)) || 0)),
    windEnabled: s.windEnabled !== false,
    fillAi: s.fillAi === true,
  };
}

/** Arcane Towers' own rules on top of the general room service. */
export class PvpClient {
  private conn = new RoomConnection();
  private matchId = 0;
  private lanes: PlayerSlotConfig[] = [];
  currentRoom: RoomStatePayload | null = null;
  rttMs = 0;

  constructor(private events: PvpClientEvents = {}) {
    const c = this.conn;
    c.onRoom = (room) => this.handleRoom(room);
    c.onEvent = (data, from) => this.handleEvent(data, from);
    c.onMessage = (m, from) => {
      if (m?.k === 'dark' && this.owns(from, m.fromLaneId)) {
        this.events.onRemoteDarkSpell?.(m.fromLaneId, m.toLaneId, m.spell, String(m.casterName).slice(0, 24));
      }
    };
    c.onLive = (text, from) => {
      try {
        this.events.onRemoteSnapshot?.(from, JSON.parse(text) as LaneSnapshot);
      } catch {
        // damaged packet; the next one follows in 50 ms
      }
    };
    c.onLeft = (id) => this.events.onPeerLeft?.(id);
    c.onKicked = () => {
      this.disconnect();
      this.events.onKicked?.();
    };
    c.onError = (code) => this.events.onError?.(code);
    c.onPing = (ms) => {
      this.rttMs = ms;
      this.events.onPingUpdate?.(ms);
    };
    c.onClose = () => {
      this.currentRoom = null;
      this.events.onDisconnect?.();
    };
  }

  get isConnected(): boolean {
    return this.conn.connected;
  }
  get peerId(): string {
    return this.conn.id;
  }
  private get isHost(): boolean {
    return this.conn.isHost;
  }

  /** target: the shared service, or the socket address of a game on the local network */
  connect(target: Online | string, name: string, wizard: WizardCharacterId): Promise<void> {
    this.disconnect();
    const hello = { name, meta: { wizard } };
    return typeof target === 'string'
      ? this.conn.open(target, { game: GAME_ID, ...hello })
      : target.connect(this.conn, hello);
  }

  /**
   * Which wizards are taken in a room we have not entered. Uses a short connection of its own, so
   * a player can take their time choosing. `error` is a service code such as "full" or "password".
   */
  async peek(target: Online | string, code: string, password = ''): Promise<{ taken: WizardCharacterId[]; error?: string }> {
    const conn = new RoomConnection();
    try {
      if (typeof target === 'string') await conn.open(target, { game: GAME_ID });
      else await target.connect(conn, {});
      return await new Promise((done) => {
        // A friend's older copy of the game does not know the question
        const timer = setTimeout(() => done({ taken: [] }), 2000);
        const answer = (result: { taken: WizardCharacterId[]; error?: string }) => {
          clearTimeout(timer);
          done(result);
        };
        conn.onPeek = (room) => {
          const used = room.members.map((m) => (m.meta as { wizard?: WizardCharacterId } | null)?.wizard);
          answer({ taken: WIZARDS.filter((w) => used.includes(w)) });
        };
        conn.onError = (error) => answer({ taken: [], error });
        conn.onClose = () => answer({ taken: [], error: 'offline' });
        conn.peek(code, password || undefined);
      });
    } catch {
      return { taken: [], error: 'offline' };
    } finally {
      conn.close();
    }
  }

  disconnect(): void {
    this.conn.close();
    this.currentRoom = null;
    this.matchId = 0;
  }

  createRoom(title: string, password: string, settings: RoomSettings): void {
    this.conn.create({ title, password: password || undefined, max: 4, settings });
  }
  joinRoom(code: string, password?: string): void {
    this.conn.join(code, password);
  }
  setReady(ready: boolean): void {
    this.conn.setMe({ ready });
  }
  setWizard(wizard: WizardCharacterId): void {
    this.conn.setMe({ meta: { wizard } });
  }
  kick(peerId: string): void {
    this.conn.kick(peerId);
  }
  updateRoomSettings(settings: RoomSettings): void {
    this.conn.setRoom({ settings });
  }

  requestStartMatch(): void {
    const room = this.currentRoom;
    if (!room || !this.isHost || room.inMatch) return;
    if (room.members.some((m) => !m.ready) || (room.members.length < 2 && !room.fillAi)) return;
    // The match first: a room marked as playing without one is treated as abandoned (see handleRoom)
    this.conn.event({ k: 'start', config: buildMatch(room) });
    this.conn.setRoom({ playing: true });
  }

  notifyMatchFinished(): void {
    this.matchId = 0;
    if (this.isHost) this.conn.setRoom({ playing: false });
  }

  sendSnapshot(snap: LaneSnapshot): void {
    this.conn.live(JSON.stringify(snap));
  }
  sendDarkSpell(fromLaneId: number, toLaneId: number, spell: DarkSpellId, casterName: string): void {
    this.conn.send({ k: 'dark', fromLaneId, toLaneId, spell, casterName });
  }
  sendLaneEvent(laneId: number, kind: 'win' | 'eliminated', reason?: string, score?: number): void {
    this.conn.event({ k: 'lane', match: this.matchId, laneId, kind, reason, score } satisfies LaneEvent);
  }

  private owns(peerId: string, laneId: number): boolean {
    const p = this.lanes[laneId];
    return p !== undefined && (p.remotePeerId ?? p.ownerPeerId) === peerId;
  }

  private handleRoom(room: Room): void {
    const members = room.members.map((m) => {
      const wizard = (m.meta as { wizard?: WizardCharacterId } | null)?.wizard;
      return {
        peerId: m.id,
        name: m.name,
        wizardId: wizard && WIZARDS.includes(wizard) ? wizard : 'azure',
        ready: m.ready || m.id === room.host,
        isHost: m.id === room.host,
      };
    });
    this.currentRoom = {
      roomCode: room.code,
      title: room.title,
      locked: room.locked,
      hostId: room.host,
      inMatch: room.playing,
      members,
      ...cleanSettings(room.settings),
    };
    // Two players with the same wizard: whoever came later switches to a free one
    const at = members.findIndex((m) => m.peerId === this.peerId);
    const mine = members[at];
    if (mine && members.slice(0, at).some((m) => m.wizardId === mine.wizardId)) {
      const free = WIZARDS.find((w) => !members.some((m) => m.wizardId === w));
      if (free) this.setWizard(free);
    }
    // Everyone who was playing has left, and we inherited the room while waiting
    if (room.playing && room.host === this.peerId && !this.matchId) this.conn.setRoom({ playing: false });
    this.events.onRoomState?.(this.currentRoom);
  }

  private handleEvent(
    data: { k?: string; config?: MatchConfig } & Partial<Omit<LaneEvent, 'k'>>,
    from: string
  ): void {
    if (data?.k === 'start' && data.config && from === this.currentRoom?.hostId) {
      this.matchId = data.config.sharedSeed ?? 1;
      this.lanes = data.config.players;
      this.events.onMatchStart?.(data.config, this.peerId);
      return;
    }
    // Only the first win counts, and nothing from an earlier match may leak into this one
    if (data?.k !== 'lane' || !this.matchId || data.match !== this.matchId) return;
    if (data.laneId === undefined || !this.owns(from, data.laneId)) return;
    if (data.kind !== 'win' && data.kind !== 'eliminated') return;
    const reason = data.reason ? String(data.reason).slice(0, 80) : undefined;
    this.events.onRemoteLaneEvent?.(data.laneId, data.kind, reason, data.score);
  }
}

export function buildMatch(room: RoomStatePayload): MatchConfig {
  const pick = (easy: number, normal: number, hard: number) =>
    room.difficulty === 'easy' ? easy : room.difficulty === 'hard' ? hard : normal;
  const players: PlayerSlotConfig[] = room.members.map((m, id) => ({
    id,
    name: m.name,
    isHuman: true,
    isRemote: true, // each computer turns its own slot into the local player
    remotePeerId: m.peerId,
    controlScheme: 'p1_hybrid',
    wizardId: m.wizardId,
  }));
  for (let ai = 0; room.fillAi && players.length < 4; ai++) {
    players.push({
      id: players.length,
      name: AI_NAMES[ai],
      isHuman: false,
      isRemote: false,
      controlScheme: 'ai',
      wizardId: WIZARDS.find((w) => !players.some((p) => p.wizardId === w)) ?? WIZARDS[players.length],
      aiDifficulty: room.difficulty,
      // Only the host simulates AI towers; everyone else mirrors them, so all screens agree
      ownerPeerId: room.hostId,
    });
  }
  return {
    mode: room.mode as GameMode,
    difficulty: room.difficulty,
    terrain: room.terrain,
    players,
    puzzleIndex: room.puzzleIndex,
    sharedSeed: crypto.getRandomValues(new Uint32Array(1))[0] || 1,
    raceTargetHeight: pick(15, 19, 24),
    survivalBrickQuota: pick(40, 55, 75),
    scalesCrystalQuota: pick(18, 26, 36),
    windEnabled: room.windEnabled,
  };
}
