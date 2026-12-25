import { DarkSpellId, GameMode, MatchConfig, TerrainArchetype, WizardCharacterId } from '../types';
import {
  ClientToServerMessage,
  LaneSnapshot,
  RoomStatePayload,
  ServerToClientMessage,
} from './protocol';

export interface PvpClientEvents {
  onStatusChange?: (connected: boolean, info?: string) => void;
  onRoomState?: (room: RoomStatePayload | null) => void;
  onError?: (msg: string) => void;
  onMatchStart?: (config: MatchConfig, yourPeerId: string) => void;
  onRemoteSnapshot?: (peerId: string, snap: LaneSnapshot) => void;
  onRemoteDarkSpell?: (
    fromLaneId: number,
    toLaneId: number,
    spell: DarkSpellId,
    casterName: string
  ) => void;
  onRemoteLaneEvent?: (
    laneId: number,
    kind: 'win' | 'eliminated',
    reason?: string,
    score?: number
  ) => void;
  onPeerLeft?: (peerId: string) => void;
  onPingUpdate?: (rttMs: number) => void;
}

export class PvpClient {
  private ws: WebSocket | null = null;
  private events: PvpClientEvents;
  private pingTimer: number | null = null;

  peerId = '';
  rttMs = 0;
  currentRoom: RoomStatePayload | null = null;

  constructor(events: PvpClientEvents = {}) {
    this.events = events;
  }

  get isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  connect(url: string, name: string, wizardId: WizardCharacterId): Promise<void> {
    this.disconnect();
    return new Promise((resolve, reject) => {
      let settled = false;
      try {
        const ws = new WebSocket(url);
        this.ws = ws;

        ws.onopen = () => {
          this.send({ type: 'hello', name, wizardId });
          this.startPingLoop();
          this.events.onStatusChange?.(true, url);
        };

        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data)) as ServerToClientMessage;
            this.handleMessage(msg);
            if (msg.type === 'welcome' && !settled) {
              settled = true;
              resolve();
            }
          } catch {
            // Ignore malformed packet
          }
        };

        ws.onerror = () => {
          if (!settled) {
            settled = true;
            reject(new Error('PvP sunucusuna bağlanılamadı.'));
          }
        };

        ws.onclose = () => {
          // A socket we already replaced or closed on purpose must not reset current state
          if (this.ws !== ws) return;
          this.stopPingLoop();
          this.ws = null;
          this.currentRoom = null;
          this.events.onRoomState?.(null);
          this.events.onStatusChange?.(false);
          if (!settled) {
            settled = true;
            reject(new Error('Bağlantı kapandı.'));
          }
        };
      } catch (err) {
        reject(err);
      }
    });
  }

  disconnect(): void {
    this.stopPingLoop();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.currentRoom = null;
  }

  createRoom(name: string, wizardId: WizardCharacterId): void {
    this.send({ type: 'create_room', name, wizardId });
  }

  joinRoom(roomCode: string, name: string, wizardId: WizardCharacterId): void {
    this.send({
      type: 'join_room',
      roomCode: roomCode.trim().toUpperCase(),
      name,
      wizardId,
    });
  }

  quickMatch(name: string, wizardId: WizardCharacterId): void {
    this.send({ type: 'quick_match', name, wizardId });
  }

  leaveRoom(): void {
    this.send({ type: 'leave_room' });
    this.currentRoom = null;
    this.events.onRoomState?.(null);
  }

  setReady(ready: boolean): void {
    this.send({ type: 'set_ready', ready });
  }

  setWizard(wizardId: WizardCharacterId): void {
    this.send({ type: 'set_wizard', wizardId });
  }

  notifyMatchFinished(): void {
    this.send({ type: 'match_finished' });
  }

  updateRoomSettings(settings: {
    mode: GameMode;
    terrain: TerrainArchetype;
    difficulty: MatchConfig['difficulty'];
    puzzleIndex: number;
    windEnabled: boolean;
    fillAi: boolean;
  }): void {
    this.send({ type: 'update_room_settings', ...settings });
  }

  requestStartMatch(): void {
    this.send({ type: 'start_match' });
  }

  sendSnapshot(snap: LaneSnapshot): void {
    this.send({ type: 'lane_snap', snap });
  }

  sendDarkSpell(
    fromLaneId: number,
    toLaneId: number,
    spell: DarkSpellId,
    casterName: string
  ): void {
    this.send({ type: 'cast_dark', fromLaneId, toLaneId, spell, casterName });
  }

  sendLaneEvent(
    laneId: number,
    kind: 'win' | 'eliminated',
    reason?: string,
    score?: number
  ): void {
    this.send({ type: 'lane_event', laneId, kind, reason, score });
  }

  private send(msg: ClientToServerMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(msg));
  }

  private handleMessage(msg: ServerToClientMessage): void {
    switch (msg.type) {
      case 'welcome':
        this.peerId = msg.peerId;
        break;
      case 'room_state':
        this.currentRoom = msg.room;
        this.events.onRoomState?.(msg.room);
        break;
      case 'error':
        this.events.onError?.(msg.message);
        break;
      case 'match_started':
        this.events.onMatchStart?.(msg.config, msg.yourPeerId);
        break;
      case 'lane_snap':
        this.events.onRemoteSnapshot?.(msg.peerId, msg.snap);
        break;
      case 'cast_dark':
        this.events.onRemoteDarkSpell?.(msg.fromLaneId, msg.toLaneId, msg.spell, msg.casterName);
        break;
      case 'lane_event':
        this.events.onRemoteLaneEvent?.(msg.laneId, msg.kind, msg.reason, msg.score);
        break;
      case 'pong':
        this.rttMs = Math.max(1, Math.round(performance.now() - msg.clientTime));
        this.events.onPingUpdate?.(this.rttMs);
        break;
      case 'peer_left':
        this.events.onPeerLeft?.(msg.peerId);
        break;
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    const tick = () => {
      if (this.isConnected) {
        this.send({ type: 'ping', clientTime: performance.now() });
      }
    };
    tick();
    if (typeof window !== 'undefined') {
      this.pingTimer = window.setInterval(tick, 2500);
    }
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
}
