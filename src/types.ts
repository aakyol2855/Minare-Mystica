export type GameMode = 'race' | 'survival' | 'puzzle' | 'endless' | 'scales';

export type Difficulty = 'easy' | 'normal' | 'hard';

export type TerrainArchetype =
  | 'varied'
  | 'race_anchors'
  | 'battlements'
  | 'steps'
  | 'cradle'
  | 'classic';

export type TetrominoType = 'I' | 'O' | 'T' | 'S' | 'Z' | 'J' | 'L';

export type BrickModifier =
  | 'normal'
  | 'stone'      // Heavy high-friction anchor block (Light magic: Taşlaştırma)
  | 'ivy_seed'   // Welds itself to touching blocks on landing (Light magic: Sarmaşık)
  | 'mini'       // 0.64x compact precision block (Light magic: Mini Blok)
  | 'giant'      // 1.65x huge heavy block (Dark magic: Dev Blok)
  | 'ice'        // Slippery frost block (Dark magic: Buz Blok)
  | 'no_rotate'  // Chained block that cannot rotate (Dark magic: Döndürme Kilidi)
  | 'meteor';    // Fast-falling bouncy cursed block (Dark magic: Meteor/Zıplayan)

export type LightSpellId =
  | 'ivy'
  | 'spatula'
  | 'petrify'
  | 'platform'
  | 'vaporize'
  | 'magnet'
  | 'chrono'
  | 'mini';

export type DarkSpellId =
  | 'giant'
  | 'ice'
  | 'fog'
  | 'padlock'
  | 'meteor'
  | 'vortex'
  | 'quake';

export type SpellId = LightSpellId | DarkSpellId;

export interface SpellDefinition {
  id: SpellId;
  category: 'light' | 'dark';
  name: string;
  shortDesc: string;
  color: string;
  iconKey: string;
}

export interface SpellBeamFX {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  color: string;
  kind: 'beam' | 'lightning' | 'spatula' | 'quake';
  life: number;
  maxLife: number;
}

/** Afterimage streak left behind by an Arcane Dash (blink) of the active piece. */
export interface DashTrailFX {
  fromX: number;
  toX: number;
  y: number;
  angle: number;
  cells: ReadonlyArray<readonly [number, number]>;
  scale: number;
  color: string;
  /** True when the dash stopped flush against an obstacle (wall / tooth / brick). */
  hitWall: boolean;
  life: number;
  maxLife: number;
}

export interface PlatformSegment {
  /** Center X in meters (0 = lane center). Edges x ± width/2 lie on exact 1.0m integer grid! */
  x: number;
  /** Top surface Y in meters (exact 1.0m integer in Puzzle, 0.5m/1.0m in other modes) */
  y: number;
  /** Width in meters (exact integer for vertical-walled blocks) */
  width: number;
  /** Height/thickness in meters */
  height: number;
  /** Optional tilt angle in radians */
  angle?: number;
  /** Style of platform */
  style?: 'stone' | 'crystal' | 'wood' | 'pillar' | 'ruin';
  /** Whether this segment is an elevated tooth/protrusion on top of a base island */
  isTooth?: boolean;
}

export interface FloatingCrystal {
  id: number;
  x: number;
  y: number;
  radius: number;
  kind: 'mana' | 'sun' | 'emerald' | 'chaos' | 'heart';
  collected: boolean;
  touchTimer: number;
  phase: number;
}

export type EndlessEventId = 'gale' | 'frost' | 'gravity' | 'blessing';

export interface EndlessEventState {
  id: EndlessEventId;
  title: string;
  subtitle: string;
  color: string;
  remaining: number;
}

export interface PuzzleLevel {
  id: number;
  name: string;
  subtitle: string;
  /** Starting laser height in meters — ALWAYS an exact whole integer block height! */
  laserY: number;
  targetBricks: number;
  pieces?: TetrominoType[];
  platforms: PlatformSegment[];
  wind?: number;
}

export type WizardCharacterId = 'azure' | 'ember' | 'emerald' | 'amethyst';

export interface WizardTheme {
  id: WizardCharacterId;
  name: string;
  title: string;
  primary: string;
  secondary: string;
  glow: string;
  hatColor: string;
  robeColor: string;
}

export interface PlayerSlotConfig {
  id: number;
  name: string;
  isHuman: boolean;
  /** True when this lane is controlled over network by a remote PvP player */
  isRemote?: boolean;
  remotePeerId?: string;
  /** Online AI lanes: peer whose computer simulates this tower (everyone else mirrors it) */
  ownerPeerId?: string;
  controlScheme: 'p1_hybrid' | 'p1_wasd' | 'p2_arrows' | 'ai' | 'remote';
  gamepadIndex?: number;
  wizardId: WizardCharacterId;
  aiDifficulty?: Difficulty;
}

export interface MatchConfig {
  mode: GameMode;
  difficulty: Difficulty;
  terrain: TerrainArchetype;
  players: PlayerSlotConfig[];
  puzzleIndex?: number;
  /** Optional shared deterministic seed (used to synchronize Online/LAN PvP matches!) */
  sharedSeed?: number;
  /** Target height in meters for Race mode */
  raceTargetHeight: number;
  /** Total bricks to survive in Survival mode */
  survivalBrickQuota: number;
  /** Target crystals to harvest in extended Crystal Scales mode */
  scalesCrystalQuota: number;
  /** Enable dynamic wind waves */
  windEnabled: boolean;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  shape: 'circle' | 'spark' | 'leaf' | 'drop' | 'snowflake' | 'ring' | 'flame';
  rotation: number;
  vRot: number;
}

export interface FloatingPopup {
  x: number;
  y: number;
  text: string;
  subtext?: string;
  color: string;
  life: number;
  maxLife: number;
}
