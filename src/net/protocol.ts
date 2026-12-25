import { DARK_SPELLS, LIGHT_SPELLS, TETROMINO_TYPES } from '../constants';
import {
  BrickModifier,
  DarkSpellId,
  GameMode,
  LightSpellId,
  MatchConfig,
  TerrainArchetype,
  TetrominoType,
  WizardCharacterId,
} from '../types';

export const MODIFIER_LIST: BrickModifier[] = [
  'normal',
  'stone',
  'ivy_seed',
  'mini',
  'giant',
  'ice',
  'no_rotate',
  'meteor',
];

export const ALL_SPELLS_LIST = [...LIGHT_SPELLS, ...DARK_SPELLS];

/**
 * Ultra-compact quantized brick tuple:
 * [id, typeIdx, modIdx, scale*100, x*100, y*100, angle*1000, flags(bit0=isActive, bit1=hasIvy)]
 */
export type PackedBrick = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export interface LaneSnapshot {
  laneId: number;
  t: number;
  topYQ: number;
  hearts: number;
  placed: number;
  lost: number;
  crystals: number;
  stage: number;
  laserYQ: number;
  holdIdx: number;
  nextIdxs: number[];
  lightIdx: number;
  darkIdx: number;
  beamAngQ: number;
  statusBits: number;
  finishTimerQ: number;
  targetXQ: number;
  targetAngQ: number;
  /** Uncollected crystals (Scales mode only): [id, x*100, y*100, kindIdx] */
  gems?: Array<[number, number, number, number]>;
  bricks: PackedBrick[];
}

export interface RoomMemberInfo {
  peerId: string;
  name: string;
  wizardId: WizardCharacterId;
  ready: boolean;
  isHost: boolean;
}

export interface RoomStatePayload {
  roomCode: string;
  hostId: string;
  mode: GameMode;
  terrain: TerrainArchetype;
  difficulty: MatchConfig['difficulty'];
  puzzleIndex: number;
  windEnabled: boolean;
  fillAi: boolean;
  inMatch: boolean;
  members: RoomMemberInfo[];
}

export type ClientToServerMessage =
  | { type: 'hello'; name: string; wizardId: WizardCharacterId }
  | { type: 'create_room'; name: string; wizardId: WizardCharacterId }
  | { type: 'join_room'; roomCode: string; name: string; wizardId: WizardCharacterId }
  | { type: 'quick_match'; name: string; wizardId: WizardCharacterId }
  | { type: 'leave_room' }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'set_wizard'; wizardId: WizardCharacterId }
  | { type: 'match_finished' }
  | {
      type: 'update_room_settings';
      mode: GameMode;
      terrain: TerrainArchetype;
      difficulty: MatchConfig['difficulty'];
      puzzleIndex: number;
      windEnabled: boolean;
      fillAi: boolean;
    }
  | { type: 'start_match' }
  | { type: 'lane_snap'; snap: LaneSnapshot }
  | { type: 'cast_dark'; fromLaneId: number; toLaneId: number; spell: DarkSpellId; casterName: string }
  | { type: 'lane_event'; laneId: number; kind: 'win' | 'eliminated'; reason?: string; score?: number }
  | { type: 'ping'; clientTime: number };

export type ServerToClientMessage =
  | { type: 'welcome'; peerId: string }
  | { type: 'room_state'; room: RoomStatePayload }
  | { type: 'error'; message: string }
  | { type: 'match_started'; config: MatchConfig; yourPeerId: string }
  | { type: 'lane_snap'; peerId: string; snap: LaneSnapshot }
  | { type: 'cast_dark'; fromLaneId: number; toLaneId: number; spell: DarkSpellId; casterName: string }
  | { type: 'lane_event'; laneId: number; kind: 'win' | 'eliminated'; reason?: string; score?: number }
  | { type: 'peer_left'; peerId: string }
  | { type: 'pong'; clientTime: number; serverTime: number };

export function encodeType(t: TetrominoType): number {
  return TETROMINO_TYPES.indexOf(t);
}

export function decodeType(idx: number): TetrominoType {
  return TETROMINO_TYPES[idx] ?? 'O';
}

export function encodeModifier(m: BrickModifier): number {
  return MODIFIER_LIST.indexOf(m);
}

export function decodeModifier(idx: number): BrickModifier {
  return MODIFIER_LIST[idx] ?? 'normal';
}

export function encodeLightSpell(s: LightSpellId | null): number {
  return s ? LIGHT_SPELLS.indexOf(s) : -1;
}

export function decodeLightSpell(idx: number): LightSpellId | null {
  return idx >= 0 && idx < LIGHT_SPELLS.length ? LIGHT_SPELLS[idx] : null;
}

export function encodeDarkSpell(s: DarkSpellId | null): number {
  return s ? DARK_SPELLS.indexOf(s) : -1;
}

export function decodeDarkSpell(idx: number): DarkSpellId | null {
  return idx >= 0 && idx < DARK_SPELLS.length ? DARK_SPELLS[idx] : null;
}
