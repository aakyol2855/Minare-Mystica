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

export interface RoomSettings {
  mode: GameMode;
  terrain: TerrainArchetype;
  difficulty: MatchConfig['difficulty'];
  puzzleIndex: number;
  windEnabled: boolean;
  fillAi: boolean;
}

export interface RoomStatePayload extends RoomSettings {
  roomCode: string;
  title: string;
  locked: boolean;
  hostId: string;
  inMatch: boolean;
  members: RoomMemberInfo[];
}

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
