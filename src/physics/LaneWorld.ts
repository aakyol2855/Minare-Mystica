import * as planck from 'planck';
import {
  DARK_SPELLS,
  LIGHT_SPELLS,
  PHYSICS,
  SPELL_DEFINITIONS,
  TETROMINO_CELLS,
  TETROMINO_PALETTES,
  TETROMINO_TYPES,
} from '../constants';
import { buildScalesBeamSegments, buildTerrainSegments } from '../levels/TerrainPresets';
import {
  decodeDarkSpell,
  decodeLightSpell,
  decodeModifier,
  decodeType,
  encodeDarkSpell,
  encodeLightSpell,
  encodeModifier,
  encodeType,
  LaneSnapshot,
  PackedBrick,
} from '../net/protocol';
import {
  BrickModifier,
  DarkSpellId,
  EndlessEventId,
  EndlessEventState,
  FloatingCrystal,
  FloatingPopup,
  GameMode,
  LightSpellId,
  Particle,
  PlatformSegment,
  PlayerSlotConfig,
  PuzzleLevel,
  SpellBeamFX,
  DashTrailFX,
  SpellId,
  TerrainArchetype,
  TetrominoType,
} from '../types';

export interface BrickEntity {
  id: number;
  type: TetrominoType;
  modifier: BrickModifier;
  scale: number;
  targetDensity: number;
  body: planck.Body;
  cells: ReadonlyArray<readonly [number, number]>;
  localVertsCache: planck.Vec2[][];
  isActive: boolean;
  landedAge: number;
  hasIvy: boolean;
  /** 1 right after touchdown, eases to 0 — drives the landing squash animation */
  squash: number;
  prevX: number;
  prevY: number;
  prevAngle: number;
}

/** A lost brick drifting down beneath the water surface (visual only, no physics body). */
export interface SinkingBrick {
  type: TetrominoType;
  modifier: BrickModifier;
  scale: number;
  cells: ReadonlyArray<readonly [number, number]>;
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  omega: number;
  life: number;
  maxLife: number;
}

interface RemoteFrame {
  t: number;
  beam: number;
  bricks: Map<number, readonly [number, number, number]>;
}

const CRYSTAL_KINDS: FloatingCrystal['kind'][] = ['mana', 'sun', 'emerald', 'chaos', 'heart'];

export interface VineBond {
  brickA: BrickEntity;
  brickB: BrickEntity | null;
  bodyB: planck.Body;
  localA: planck.Vec2;
  localB: planck.Vec2;
  joint: planck.Joint;
}

export interface LaneEvents {
  onMove?: (laneId: number) => void;
  onRotate?: (laneId: number, blocked: boolean) => void;
  onDash?: (laneId: number, hitWall: boolean) => void;
  onHold?: (laneId: number, blocked: boolean) => void;
  onLand?: (laneId: number, intensity: number, modifier: BrickModifier) => void;
  onInterlock?: (laneId: number) => void;
  onCrystalCollect?: (laneId: number, kind: FloatingCrystal['kind']) => void;
  onChaosCrystalAttack?: (casterLaneId: number) => void;
  onMilestone?: (laneId: number, height: number) => void;
  onComeback?: (laneId: number, tier: number) => void;
  onSplash?: (laneId: number, x: number) => void;
  onSpellCast?: (laneId: number, spell: SpellId, targetLaneId: number) => void;
  onCountdownTick?: (laneId: number, second: number) => void;
  onLaserLower?: (laneId: number, newLaserY: number) => void;
  onLaserZap?: (laneId: number) => void;
  onLaneWin?: (laneId: number) => void;
  onLaneEliminated?: (laneId: number, reason: string) => void;
}

/** Sideways corrections tried when a piece meets the edge of a slot, nearest first (m) */
const SLOT_NUDGES = [0, 0.02, -0.02, 0.04, -0.04, 0.06, -0.06];
/** Collision skin of a block (m) */
const BRICK_SKIN = 0.005;
/** Gap (m) that ivy still bridges: flush blocks sit 1-3 cm apart */
const IVY_REACH = 0.06;

export class LaneWorld {
  readonly id: number;
  readonly player: PlayerSlotConfig;
  readonly mode: GameMode;
  readonly world: planck.World;

  platforms: PlatformSegment[] = [];
  platformBodies: planck.Body[] = [];
  extraPlatformBodies: planck.Body[] = [];
  extraPlatformTimer = 0;

  // "Kristal Terazisi" (Extended 4-Stage Scales mode) state
  scalesBeamBody: planck.Body | null = null;
  scalesFulcrumBody: planck.Body | null = null;
  prevBeamAngle = 0;
  beamStabilizeTimer = 0;
  private wasTiltedHard = false;
  crystals: FloatingCrystal[] = [];
  crystalsCollected = 0;
  scalesCrystalQuota = 26;
  scalesStage = 1;
  private nextCrystalId = 1;

  // "Sonsuz Kule" (Endless mode) state
  endlessBestRecord = 0;
  endlessPeakHeight = 0;
  endlessSpeedMultiplier = 1.0;
  nextEndlessBlessingY = 5.0;
  nextEndlessAnchorY = 10.0;
  activeEvent: EndlessEventState | null = null;
  private eventCooldown = 14.0;

  bricks: BrickEntity[] = [];
  activePiece: BrickEntity | null = null;
  vineBonds: VineBond[] = [];

  // Wizard's Reserve Pocket (Hold mechanic)
  holdType: TetrominoType | null = null;
  canHoldThisTurn = true;

  // Control state for active falling piece
  targetX = 0;
  targetAngle = 0;
  rotationQuarter = 0;
  fastDropping = false;
  private supportTimer = 0;
  private stuckTimer = 0;
  private lastCheckY = 999;
  private spawnCooldown = 0;
  private nextEntityId = 1;
  private totalSpawned = 0;

  // Deterministic / bag piece generator + modifier queue
  private bag: TetrominoType[] = [];
  private rngSeed: number;
  puzzleOpenerQueue: TetrominoType[] = [];
  nextPieces: TetrominoType[] = [];
  modifierQueue: BrickModifier[] = [];

  // Spells & status effects
  lightSpell: LightSpellId | null = null;
  darkSpell: DarkSpellId | null = null;
  fogTimer = 0;
  magnetTimer = 0;
  chronoTimer = 0;
  vortexTimer = 0;
  windForce = 0;
  wizardAnimTimer = 0;
  wizardMood: 'idle' | 'cast' | 'cheer' | 'panic' = 'idle';
  spellBeams: SpellBeamFX[] = [];

  // Arcane Dash (Blink): instant flush slide of the active piece until it hits a wall/tooth/brick
  dashCooldown = 0;
  dashTrails: DashTrailFX[] = [];
  private dashAabb = new planck.AABB();
  private dashDistInput = new planck.Distance.Input();
  private dashDistOutput = new planck.Distance.Output();
  private dashDistCache = new planck.Distance.Cache();

  // Remote PvP playback: snapshots are buffered and replayed slightly in the past, so network
  // jitter never shows up as stutter. Times are in the sender's clock (ms).
  private remoteFrames: RemoteFrame[] = [];
  private remoteClock = 0;
  private remoteFrameAge = 0;

  sinking: SinkingBrick[] = [];

  // Taps made during the short gap between two pieces are applied to the next piece
  private bufferedMove = 0;
  private bufferedTurns = 0;

  // Mode progression metrics
  towerTopY = 0;
  settledTopY = 0;
  towerComX = 0;
  interlockCount = 0;
  raceTargetHeight = 18;
  finishHoldTimer = 0;
  private lastCountdownWhole = 4;
  nextManaLineY = 4.2;

  // ---- "Son Umut" comeback (catch-up) system for Race mode, with anti-abuse guards ----
  /** Set every frame by GameController: highest settled tower among living rivals. */
  rivalMaxHeight = 0;
  comebackTimer = 0;
  comebackDuration = 1;
  comebackCharges = 2;
  private comebackCooldown = 0;
  private validPeak = 0;
  private peakHoldTimer = 0;
  private lostAtPeak = 0;
  private collapsed = false;
  private placedSinceCollapse = 0;
  private timeSincePlace = 0;
  get isShielded(): boolean {
    return this.comebackTimer > 0;
  }

  hearts = 3;
  maxHearts = 3;
  bricksPlaced = 0;
  bricksLost = 0;
  survivalQuota = 55;
  private nextSurvivalSpellAt = 6;

  // Authentic Tricky Towers Puzzle mode state
  puzzleLevel: PuzzleLevel | null = null;
  laserY = 4.2;
  targetLaserY = 4.2;
  laserWarning = false;
  laserZapping = false;
  puzzleTargetReached = false;
  puzzleScore = 0;

  isFinished = false;
  isEliminated = false;
  eliminationReason = '';

  // Visual FX local to lane (in world coordinates)
  particles: Particle[] = [];
  popups: FloatingPopup[] = [];
  cameraY = 5.5;
  screenShake = 0;
  private ambientTimer = 0;

  /** The piece only brushes the edges of a slot and is guided further down */
  private slotFit = false;
  private slotNudge = 0;
  private probes: { piece: BrickEntity; exact: planck.Polygon[]; slim: planck.Polygon[] } | null = null;

  private readonly scratchForce = new planck.Vec2(0, 0);
  private readonly scratchVel = new planck.Vec2(0, 0);

  private events: LaneEvents;

  constructor(
    id: number,
    player: PlayerSlotConfig,
    mode: GameMode,
    seed: number,
    options: {
      terrain?: TerrainArchetype;
      raceTargetHeight: number;
      survivalQuota: number;
      scalesCrystalQuota?: number;
      endlessBestRecord?: number;
      puzzleLevel?: PuzzleLevel;
      events?: LaneEvents;
    }
  ) {
    this.id = id;
    this.player = player;
    this.mode = mode;
    this.rngSeed = seed >>> 0;
    this.raceTargetHeight = options.raceTargetHeight;
    this.survivalQuota = options.survivalQuota;
    this.scalesCrystalQuota = options.scalesCrystalQuota ?? 26;
    this.endlessBestRecord = options.endlessBestRecord ?? 0;
    this.events = options.events ?? {};

    this.world = new planck.World({
      gravity: new planck.Vec2(0, PHYSICS.GRAVITY_Y),
      allowSleep: true,
    });

    if (mode === 'puzzle') {
      const lvl = options.puzzleLevel;
      if (lvl) {
        this.puzzleLevel = lvl;
        this.laserY = lvl.laserY;
        this.targetLaserY = lvl.laserY;
        this.windForce = lvl.wind ?? 0;
        this.puzzleOpenerQueue = lvl.pieces ? [...lvl.pieces] : [];
        this.buildStaticPlatforms(lvl.platforms);
      } else {
        this.buildStaticPlatforms(buildTerrainSegments('battlements', seed, 'puzzle'));
      }
      // Casual Tricky Towers Puzzle Ivy: start with a ready Ivy spell!
      this.lightSpell = 'ivy';
    } else if (mode === 'scales') {
      this.hearts = 5;
      this.maxHearts = 5;
      this.buildScalesIsland();
      this.ensureCrystalWave();
    } else if (mode === 'endless') {
      this.hearts = 3;
      this.maxHearts = 5;
      const segments = buildTerrainSegments(options.terrain ?? 'varied', seed, 'endless');
      this.buildStaticPlatforms(segments);
    } else {
      const segments = buildTerrainSegments(options.terrain ?? 'varied', seed, mode);
      this.buildStaticPlatforms(segments);
    }

    // The controlled piece slides past walls without friction, so a snug slot cannot hold it up.
    // Friction comes back as soon as the piece is released.
    this.world.on('pre-solve', (contact) => {
      const piece = this.activePiece?.body;
      if (contact.getFixtureA().getBody() !== piece && contact.getFixtureB().getBody() !== piece) {
        contact.resetFriction();
        return;
      }
      const wm = contact.getWorldManifold(null);
      if (wm && Math.abs(wm.normal.x) > 0.6) contact.setFriction(0);
      else contact.resetFriction();
    });

    this.refillPreviewQueue();
  }

  private random(): number {
    let t = (this.rngSeed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private drawFromBag(): TetrominoType {
    if (this.puzzleOpenerQueue.length > 0) {
      return this.puzzleOpenerQueue.shift()!;
    }
    if (this.bag.length === 0) {
      this.bag = [...TETROMINO_TYPES];
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        const tmp = this.bag[i];
        this.bag[i] = this.bag[j];
        this.bag[j] = tmp;
      }
    }
    return this.bag.pop()!;
  }

  private refillPreviewQueue(): void {
    while (this.nextPieces.length < 3) {
      this.nextPieces.push(this.drawFromBag());
    }
  }

  private buildStaticPlatforms(segments: PlatformSegment[]): void {
    this.platforms = segments.map((s) => ({ ...s }));
    for (const seg of this.platforms) {
      const centerY = seg.y - seg.height / 2;
      const body = this.world.createBody({
        type: 'static',
        position: new planck.Vec2(seg.x, centerY),
        angle: seg.angle ?? 0,
      });
      // Exact 8mm micro-margin on teeth so 1.0m blocks slot flush with zero visible gap!
      const hw = seg.width / 2 - (seg.isTooth ? 0.008 : 0.002);
      const hh = seg.height / 2;
      const bevel = seg.isTooth ? Math.min(0.032, hw * 0.1) : 0.018;
      const verts = [
        new planck.Vec2(-hw, -hh),
        new planck.Vec2(hw, -hh),
        new planck.Vec2(hw, hh - bevel),
        new planck.Vec2(hw - bevel, hh),
        new planck.Vec2(-hw + bevel, hh),
        new planck.Vec2(-hw, hh - bevel),
      ];
      body.createFixture({
        shape: new planck.Polygon(verts),
        friction: 0.84,
        restitution: 0.01,
      });
      body.setUserData({ kind: 'platform', isTooth: Boolean(seg.isTooth) });
      this.platformBodies.push(body);
    }
  }

  private buildScalesIsland(): void {
    const segs = buildScalesBeamSegments();
    this.platforms = segs.map((s) => ({ ...s }));

    this.scalesFulcrumBody = this.world.createBody({
      type: 'static',
      position: new planck.Vec2(0, -0.55),
    });

    const beam = this.world.createBody({
      type: 'dynamic',
      position: new planck.Vec2(0, 0),
      angle: 0,
      angularDamping: 2.0,
      linearDamping: 2.0,
      allowSleep: false,
    });

    for (const seg of this.platforms) {
      const cy = seg.y - seg.height / 2;
      const hw = seg.width / 2 - (seg.isTooth ? 0.008 : 0.002);
      const hh = seg.height / 2;
      const bevel = seg.isTooth ? 0.032 : 0.018;
      const verts = [
        new planck.Vec2(seg.x - hw, cy - hh),
        new planck.Vec2(seg.x + hw, cy - hh),
        new planck.Vec2(seg.x + hw, cy + hh - bevel),
        new planck.Vec2(seg.x + hw - bevel, cy + hh),
        new planck.Vec2(seg.x - hw + bevel, cy + hh),
        new planck.Vec2(seg.x - hw, cy + hh - bevel),
      ];
      beam.createFixture({
        shape: new planck.Polygon(verts),
        density: 7.0,
        friction: 0.86,
        restitution: 0.01,
      });
    }

    beam.setUserData({ kind: 'platform', isScalesBeam: true });

    this.world.createJoint(
      new planck.RevoluteJoint(
        {
          enableLimit: true,
          lowerAngle: -PHYSICS.SCALES_MAX_ANGLE,
          upperAngle: PHYSICS.SCALES_MAX_ANGLE,
        },
        this.scalesFulcrumBody,
        beam,
        new planck.Vec2(0, -0.45)
      )
    );

    this.scalesBeamBody = beam;
    this.platformBodies.push(beam);
  }

  private ensureCrystalWave(): void {
    // Update Scales stage (1..4) based on crystals collected
    const newStage =
      this.crystalsCollected >= 22
        ? 4
        : this.crystalsCollected >= 14
          ? 3
          : this.crystalsCollected >= 6
            ? 2
            : 1;
    if (newStage > this.scalesStage) {
      this.scalesStage = newStage;
      this.anchorLowestTowerLayer();
      if (this.hearts < this.maxHearts) this.hearts++;
      this.lightSpell = this.lightSpell ?? 'ivy';
      this.addPopup(
        0,
        Math.max(4.5, this.towerTopY + 1.5),
        `Aşama ${newStage}`,
        '#fde047',
        '+1 can, temel sağlamlaştı'
      );
      this.events.onMilestone?.(this.id, newStage);
    }

    const activeUncollected = this.crystals.filter((c) => !c.collected);
    const desiredActive = this.scalesStage >= 3 ? 4 : 3;

    while (
      activeUncollected.length < desiredActive &&
      this.crystalsCollected + activeUncollected.length < this.scalesCrystalQuota
    ) {
      const idx = this.nextCrystalId;
      const band = idx % 3;
      const minH = 1.6 + (this.scalesStage - 1) * 2.1;
      const maxH = minH + 3.2 + this.scalesStage * 0.85;
      const wingSpread = 1.4 + Math.min(2.4, this.scalesStage * 0.55);

      let cx = 0;
      if (band === 0) cx = -(1.2 + this.random() * wingSpread);
      else if (band === 1) cx = 1.2 + this.random() * wingSpread;
      else cx = (this.random() - 0.5) * 2.6;

      const cy = Math.min(17.5, Math.max(minH, this.towerTopY * 0.65 + 1.8) + this.random() * (maxH - minH) * 0.55);

      let kind: FloatingCrystal['kind'] = 'mana';
      if (this.hearts < this.maxHearts && idx % 6 === 0) {
        kind = 'heart';
      } else if (this.scalesStage >= 3 && idx % 4 === 0) {
        kind = 'chaos';
      } else if (idx % 3 === 0) {
        kind = 'sun';
      } else if (idx % 2 === 0) {
        kind = 'emerald';
      }

      const crystal: FloatingCrystal = {
        id: this.nextCrystalId++,
        x: Math.round(cx * 2) / 2,
        y: Math.round(cy * 2) / 2,
        radius: kind === 'chaos' ? 0.52 : 0.46,
        kind,
        collected: false,
        touchTimer: 0,
        phase: this.random() * Math.PI * 2,
      };
      this.crystals.push(crystal);
      activeUncollected.push(crystal);
    }
  }

  private anchorLowestTowerLayer(): void {
    // Reinforce up to 2 lowest non-stone settled bricks so tall towers in Endless / Stage 3-4 Scales stay enjoyable!
    const settled = this.bricks
      .filter((b) => !b.isActive && b.modifier !== 'stone')
      .sort((a, b) => a.body.getPosition().y - b.body.getPosition().y);

    for (let i = 0; i < Math.min(2, settled.length); i++) {
      const b = settled[i];
      b.modifier = 'stone';
      b.targetDensity = 2.8;
      b.body.setLinearDamping(0.85);
      b.body.setAngularDamping(2.8);
      for (let f = b.body.getFixtureList(); f; f = f.getNext()) {
        f.setFriction(0.95);
        f.setDensity(2.8);
      }
      b.body.resetMassData();
      const p = b.body.getPosition();
      this.spawnSparks(p.x, p.y, '#fde047', 12);
    }
  }

  getBeamAngle(alpha = 1): number {
    if (!this.scalesBeamBody) return 0;
    const curr = this.scalesBeamBody.getAngle();
    return this.prevBeamAngle + (curr - this.prevBeamAngle) * alpha;
  }

  /** Step physics & game rules by fixed timestep dt */
  step(dt: number): void {
    for (let i = 0; i < this.bricks.length; i++) {
      const b = this.bricks[i];
      const p = b.body.getPosition();
      b.prevX = p.x;
      b.prevY = p.y;
      b.prevAngle = b.body.getAngle();
    }
    if (this.scalesBeamBody) {
      this.prevBeamAngle = this.scalesBeamBody.getAngle();
    }

    if (this.isFinished || this.isEliminated) {
      this.updateParticles(dt);
      return;
    }

    if (this.fogTimer > 0) this.fogTimer = Math.max(0, this.fogTimer - dt);
    if (this.magnetTimer > 0) this.magnetTimer = Math.max(0, this.magnetTimer - dt);
    if (this.chronoTimer > 0) this.chronoTimer = Math.max(0, this.chronoTimer - dt);
    if (this.vortexTimer > 0) this.vortexTimer = Math.max(0, this.vortexTimer - dt);
    if (this.beamStabilizeTimer > 0) this.beamStabilizeTimer = Math.max(0, this.beamStabilizeTimer - dt);
    if (this.wizardAnimTimer > 0) {
      this.wizardAnimTimer = Math.max(0, this.wizardAnimTimer - dt);
      if (this.wizardAnimTimer === 0) this.wizardMood = 'idle';
    }
    if (this.screenShake > 0) this.screenShake = Math.max(0, this.screenShake - dt * 3.5);

    // Remote PvP lane: skip local Box2D collision solver (saves 75% CPU in 4P!) and smoothly interpolate!
    if (this.player.isRemote) {
      this.stepRemoteInterpolation(dt);
      this.updateParticles(dt);
      return;
    }

    if (this.extraPlatformTimer > 0) {
      this.extraPlatformTimer -= dt;
      if (this.extraPlatformTimer <= 0) {
        this.removeExtraPlatforms();
      }
    }

    // Smoothly lower laser in Puzzle mode when a brick was dropped into the sea!
    if (this.mode === 'puzzle' && this.laserY > this.targetLaserY) {
      this.laserY = Math.max(this.targetLaserY, this.laserY - dt * 1.85);
    }

    // Endless mode timed events & gravity surge updates
    if (this.mode === 'endless') {
      this.updateEndlessEvents(dt);
    }

    // Ambient floating mana fireflies
    this.ambientTimer -= dt;
    if (this.ambientTimer <= 0 && this.particles.length < 70) {
      this.ambientTimer = 0.35;
      this.particles.push({
        x: (Math.random() - 0.5) * 10.5,
        y: -1.5 + Math.random() * (this.towerTopY + 6),
        vx: (Math.random() - 0.5) * 0.35 + this.windForce * 0.25,
        vy: 0.45 + Math.random() * 0.55,
        size: 0.06 + Math.random() * 0.05,
        color: Math.random() < 0.5 ? '#fde047' : '#38bdf8',
        alpha: 0.55,
        life: 1.8,
        maxLife: 1.8,
        gravity: 0,
        shape: 'circle',
        rotation: 0,
        vRot: 0,
      });
    }

    const isHoldingRaceFinish =
      this.mode === 'race' && this.settledTopY >= this.raceTargetHeight;

    if (isHoldingRaceFinish && this.activePiece) {
      this.suspendActivePieceForFinishCountdown();
    }

    if (!this.activePiece && !isHoldingRaceFinish) {
      if (this.spawnCooldown > 0) {
        this.spawnCooldown -= dt;
      } else {
        this.trySpawnNextPiece();
      }
    }

    if (this.activePiece) {
      this.driveActivePiece(this.activePiece, dt);
    }

    // Crystal Scales seesaw restoring torque + Counter-Torque Combo check
    if (this.scalesBeamBody) {
      const ang = this.scalesBeamBody.getAngle();
      const omega = this.scalesBeamBody.getAngularVelocity();
      const stiffness = this.beamStabilizeTimer > 0 ? 4200 : 2100;
      const damping = this.beamStabilizeTimer > 0 ? 920 : 480;
      this.scalesBeamBody.applyTorque(-ang * stiffness - omega * damping, true);

      if (Math.abs(ang) > 0.145) {
        this.wasTiltedHard = true;
      } else if (this.wasTiltedHard && Math.abs(ang) < 0.035 && Math.abs(omega) < 0.25) {
        this.wasTiltedHard = false;
        this.beamStabilizeTimer = Math.max(this.beamStabilizeTimer, 2.5);
        if (!this.lightSpell) this.lightSpell = 'ivy';
        this.addPopup(0, Math.max(3.5, this.towerTopY + 1), 'Denge ustası!', '#4ade80');
      }
    }

    // Apply aerodynamic wind force ONLY to placed/settled tower bricks (blocked during Chrono Time-Warp!)
    const effectiveWind =
      this.chronoTimer > 0
        ? 0
        : this.windForce + (this.activeEvent?.id === 'gale' ? (this.id % 2 === 0 ? 1.6 : -1.6) : 0);
    if (Math.abs(effectiveWind) > 0.01) {
      for (let i = 0; i < this.bricks.length; i++) {
        const b = this.bricks[i];
        if (b.isActive || b.modifier === 'stone') continue;
        const py = Math.max(0, b.body.getPosition().y);
        const altitudeShear = 1 + py * 0.032;
        this.scratchForce.set(effectiveWind * 0.72 * b.scale * altitudeShear, 0);
        b.body.applyForceToCenter(this.scratchForce, true);
      }
    }

    // Magnet Core & Chrono Time-Warp active stabilizing fields!
    if (this.magnetTimer > 0 || this.chronoTimer > 0) {
      for (let i = 0; i < this.bricks.length; i++) {
        const b = this.bricks[i];
        if (b.isActive) continue;
        if (this.magnetTimer > 0 && b.modifier !== 'stone') {
          const bp = b.body.getPosition();
          const bv = b.body.getLinearVelocity();
          const pullX = (this.towerComX * 0.35 - bp.x) * 4.8 - bv.x * 1.6;
          this.scratchForce.set(Math.max(-18, Math.min(18, pullX)), -1.5);
          b.body.applyForceToCenter(this.scratchForce, true);
        }
        if (this.chronoTimer > 0) {
          b.body.setAngularVelocity(b.body.getAngularVelocity() * 0.92);
        }
      }
    }

    this.world.step(dt, PHYSICS.VELOCITY_ITERS, PHYSICS.POSITION_ITERS);

    if (this.activePiece) {
      this.checkActivePieceLanding(this.activePiece, dt);
    }

    this.updateBricksAndMetrics(dt);
    this.evaluateModeRules(dt);

    // Zoomed-out smooth camera tracking with generous sky headroom!
    const desiredCamY =
      this.mode === 'puzzle'
        ? Math.max(3.6, this.laserY * 0.65 + 1.4)
        : this.mode === 'scales'
          ? Math.max(5.5, this.towerTopY * 0.78 + 3.6)
          : this.mode === 'endless'
            ? Math.max(6.2, this.towerTopY + 4.4)
            : Math.max(6.0, Math.min(this.raceTargetHeight - 0.5, this.towerTopY + 4.2));
    this.cameraY += (desiredCamY - this.cameraY) * Math.min(1, dt * 3.6);

    this.updateParticles(dt);
  }

  private updateEndlessEvents(dt: number): void {
    // Progressive fall speed multiplier as tower climbs & bricks accumulate
    this.endlessSpeedMultiplier = Math.min(
      2.55,
      1.0 + this.settledTopY * 0.028 + this.bricksPlaced * 0.008
    );

    if (this.activeEvent) {
      this.activeEvent.remaining -= dt;
      if (this.activeEvent.remaining <= 0) {
        if (this.activeEvent.id === 'gravity') {
          this.world.setGravity(new planck.Vec2(0, PHYSICS.GRAVITY_Y));
        }
        this.activeEvent = null;
        this.eventCooldown = 16 + this.random() * 6;
      }
      return;
    }

    if (this.settledTopY < 5.0) return;
    this.eventCooldown -= dt;
    if (this.eventCooldown > 0) return;

    const pool: EndlessEventId[] = ['gale', 'frost', 'gravity', 'blessing'];
    const chosen = pool[Math.floor(this.random() * pool.length)];

    switch (chosen) {
      case 'gale':
        this.activeEvent = {
          id: 'gale',
          title: 'İrtifa Fırtınası',
          subtitle: 'Yükseklerde sert rüzgâr',
          color: '#7dd3fc',
          remaining: 11.0,
        };
        break;
      case 'frost':
        this.modifierQueue.unshift('ice', 'ice');
        this.activeEvent = {
          id: 'frost',
          title: 'Ayaz Cephesi',
          subtitle: 'Sıradaki 2 blok buz tuttu',
          color: '#bae6fd',
          remaining: 8.0,
        };
        break;
      case 'gravity':
        this.world.setGravity(new planck.Vec2(0, PHYSICS.GRAVITY_Y * 1.28));
        this.activeEvent = {
          id: 'gravity',
          title: 'Ağır Çekim',
          subtitle: 'Bloklar daha ağır',
          color: '#f43f5e',
          remaining: 10.0,
        };
        break;
      case 'blessing':
        this.modifierQueue.unshift('ivy_seed', 'ivy_seed');
        this.activeEvent = {
          id: 'blessing',
          title: 'Mana Tutulması',
          subtitle: 'Sıradaki 2 blok sarmaşıklı',
          color: '#4ade80',
          remaining: 9.0,
        };
        break;
    }
    this.addPopup(0, this.towerTopY + 2.5, this.activeEvent.title, this.activeEvent.color, this.activeEvent.subtitle);
  }

  private trySpawnNextPiece(forcedType?: TetrominoType): void {
    let nextType: TetrominoType | undefined = forcedType;
    if (!nextType) {
      if (this.mode === 'survival' && this.bricksPlaced >= this.survivalQuota) {
        return;
      }
      this.refillPreviewQueue();
      nextType = this.nextPieces.shift()!;
      this.refillPreviewQueue();
    }

    this.totalSpawned++;
    let modifier: BrickModifier = forcedType ? 'normal' : this.modifierQueue.shift() ?? 'normal';

    // NOTE: Puzzle Ivy is now ONLY applied when the player explicitly presses [E].
    // (Previously every 6th piece was silently ivy-blessed, which felt like the
    //  E spell was being cast on its own.)

    const scale = modifier === 'giant' ? 1.65 : modifier === 'mini' ? 0.64 : 1.0;

    // Higher spawn altitude so players enjoy seeing & maneuvering the falling block much longer!
    const spawnY =
      this.mode === 'puzzle'
        ? Math.max(this.laserY + 9.2, 12.6)
        : Math.max(this.towerTopY + 11.8, 14.4);

    const body = this.world.createBody({
      type: 'dynamic',
      position: new planck.Vec2(0, spawnY),
      angle: 0,
      gravityScale: 0,
      bullet: modifier === 'meteor',
      linearDamping: 0.12,
      angularDamping: 0.25,
    });

    const cells = TETROMINO_CELLS[nextType];
    const friction =
      modifier === 'ice'
        ? 0.025
        : modifier === 'stone'
          ? 0.95
          : 0.68;
    const restitution =
      modifier === 'meteor'
        ? 0.4
        : modifier === 'stone'
          ? 0.0
          : 0.02;
    const targetDensity =
      modifier === 'stone'
        ? 3.2
        : modifier === 'giant'
          ? 1.5
          : 1.0;

    const controlledDensity = 0.24;
    const localVertsCache: planck.Vec2[][] = [];

    for (const [cx, cy] of cells) {
      const verts = this.createChamferedCellVertices(cx * scale, cy * scale, scale);
      localVertsCache.push(verts);
      const shape = new planck.Polygon(verts);
      // The solver keeps polygons apart by their skin. The default (1 cm per side) is wider than the
      // slip-fit above, so a block in a one-cell slot would be clamped by both neighbours.
      shape.m_radius = BRICK_SKIN;
      body.createFixture({
        shape,
        density: controlledDensity,
        friction,
        restitution,
      });
    }

    const entity: BrickEntity = {
      id: this.nextEntityId++,
      type: nextType,
      modifier,
      scale,
      targetDensity,
      body,
      cells,
      localVertsCache,
      isActive: true,
      landedAge: 0,
      hasIvy: modifier === 'ivy_seed',
      squash: 0,
      prevX: 0,
      prevY: spawnY,
      prevAngle: 0,
    };
    body.setUserData({ kind: 'brick', entity });

    this.bricks.push(entity);
    this.activePiece = entity;
    this.canHoldThisTurn = forcedType === undefined;
    this.targetX = 0;
    this.targetAngle = 0;
    this.rotationQuarter = 0;
    this.supportTimer = 0;
    this.slotFit = false;
    this.slotNudge = 0;
    this.stuckTimer = 0;
    this.lastCheckY = spawnY;

    if (this.bufferedMove !== 0) this.targetX = this.bufferedMove;
    if (this.bufferedTurns !== 0 && modifier !== 'no_rotate') {
      this.rotationQuarter = this.bufferedTurns;
      this.targetAngle = this.rotationQuarter * (Math.PI / 2);
    }
    this.bufferedMove = 0;
    this.bufferedTurns = 0;
  }

  private createChamferedCellVertices(cx: number, cy: number, scale: number): planck.Vec2[] {
    // 0.494 * 2 = 0.988m physical width (visual width = 1.00m) -> 6mm flush slip-fit into 1.0m integer notches!
    const h = 0.494 * scale;
    const b = 0.032 * scale;
    return [
      new planck.Vec2(cx - h + b, cy - h),
      new planck.Vec2(cx + h - b, cy - h),
      new planck.Vec2(cx + h, cy - h + b),
      new planck.Vec2(cx + h, cy + h - b),
      new planck.Vec2(cx + h - b, cy + h),
      new planck.Vec2(cx - h + b, cy + h),
      new planck.Vec2(cx - h, cy + h - b),
      new planck.Vec2(cx - h, cy - h + b),
    ];
  }

  private driveActivePiece(piece: BrickEntity, dt: number): void {
    const pos = piece.body.getPosition();
    const angle = piece.body.getAngle();

    // Prevent targetX wind-up if blocked laterally against a tower wall
    if (Math.abs(this.targetX - pos.x) > 0.95) {
      const sign = Math.sign(this.targetX - pos.x);
      for (let ce = piece.body.getContactList(); ce; ce = ce.next ?? null) {
        if (!ce.contact.isTouching()) continue;
        const wm = ce.contact.getWorldManifold(null);
        if (!wm) continue;
        const bodyA = ce.contact.getFixtureA().getBody();
        const nxIntoPiece = bodyA === piece.body ? -wm.normal.x : wm.normal.x;
        if (nxIntoPiece * sign < -0.5) {
          this.targetX = Math.round((pos.x + sign * 0.35) * 4) / 4;
          break;
        }
      }
    }

    // Crisp zero-bias servo toward exact 0.5m/0.25m grid targetX!
    const dx = this.targetX + this.slotNudge - pos.x;
    const vx = Math.max(-18, Math.min(18, dx * 36));

    let baseFall = PHYSICS.NORMAL_FALL_SPEED;
    if (this.comebackTimer > 0) baseFall *= 0.72;
    if (this.chronoTimer > 0) baseFall *= 0.48;
    if (this.mode === 'endless') {
      baseFall *= this.endlessSpeedMultiplier;
      if (this.activeEvent?.id === 'gravity') baseFall *= 1.18;
    }

    let fallSpeed = this.fastDropping ? Math.max(PHYSICS.FAST_FALL_SPEED, baseFall * 2.2) : baseFall;
    if (piece.modifier === 'meteor') {
      fallSpeed = Math.max(fallSpeed, PHYSICS.METEOR_FALL_SPEED);
    }
    // Once the piece is resting on something, stop driving it down at full speed: otherwise a
    // fast drop keeps ramming the tower until the piece locks.
    if (this.slotFit) {
      fallSpeed = Math.min(fallSpeed, PHYSICS.TOUCHDOWN_SPEED);
    } else if (this.supportTimer > 0) {
      fallSpeed = Math.min(fallSpeed, PHYSICS.CONTACT_PRESS_SPEED);
    } else if (
      fallSpeed > PHYSICS.TOUCHDOWN_SPEED &&
      piece.modifier !== 'meteor' &&
      this.pieceOverlapsAt(piece, pos.x, pos.y - fallSpeed * dt * 1.5, angle)
    ) {
      // Brake just before impact. The solver treats the driven piece as if it had endless push,
      // so hitting at full fast-drop speed would launch the bricks underneath.
      fallSpeed = PHYSICS.TOUCHDOWN_SPEED;
    }

    this.scratchVel.set(vx, -fallSpeed);
    piece.body.setLinearVelocity(this.scratchVel);

    const angleDiff = this.targetAngle - angle;
    const angVel = Math.max(-26, Math.min(26, angleDiff * 34));
    piece.body.setAngularVelocity(angVel);

    if (Math.abs(this.lastCheckY - pos.y) < 0.007) {
      this.stuckTimer += dt;
    } else {
      this.stuckTimer = 0;
      this.lastCheckY = pos.y;
    }
  }

  private checkActivePieceLanding(piece: BrickEntity, dt: number): void {
    let hasUpwardSupport = false;
    let hasLateralWall = false;

    for (let ce = piece.body.getContactList(); ce; ce = ce.next ?? null) {
      const contact = ce.contact;
      if (!contact.isTouching()) continue;

      const wm = contact.getWorldManifold(null);
      if (!wm) continue;

      const bodyA = contact.getFixtureA().getBody();
      const nyIntoPiece = bodyA === piece.body ? -wm.normal.y : wm.normal.y;
      const nxIntoPiece = bodyA === piece.body ? -wm.normal.x : wm.normal.x;

      if (nyIntoPiece > 0.32) {
        hasUpwardSupport = true;
      }
      if (Math.abs(nxIntoPiece) > 0.62) {
        hasLateralWall = true;
      }
    }

    if (piece.modifier === 'ivy_seed') {
      const hold = this.ivyHoldY(piece);
      const pos = piece.body.getPosition();
      if (hold !== null && pos.y - hold < 0.04) {
        piece.body.setPosition(new planck.Vec2(this.targetX, hold));
        piece.body.setAngle(this.targetAngle);
        piece.body.setLinearVelocity(new planck.Vec2(0, 0));
        this.releaseActivePiece(piece, false);
        return;
      }
    }

    // Touching something is not the same as standing on it. While the way down is open the piece
    // only brushes the edges of a slot, so it keeps sinking instead of locking half way.
    const touching = hasUpwardSupport || hasLateralWall;
    const nudge = touching && this.stuckTimer < 0.16 ? this.findWayDown(piece) : null;
    this.slotFit = nudge !== null;
    this.slotNudge = nudge ?? 0;
    if (this.slotFit) {
      this.supportTimer = 0;
      return;
    }

    if (hasUpwardSupport) {
      this.supportTimer += dt;
      const lockThreshold = this.fastDropping ? 0.038 : 0.07;
      if (this.supportTimer >= lockThreshold) {
        this.releaseActivePiece(piece, hasLateralWall);
        return;
      }
    } else {
      this.supportTimer = Math.max(0, this.supportTimer - dt * 2.5);
    }

    if (this.stuckTimer >= 0.16) {
      this.releaseActivePiece(piece, hasLateralWall);
      return;
    }

    if (piece.body.getPosition().y < PHYSICS.WATER_SURFACE_Y + 0.5) {
      this.releaseActivePiece(piece, false);
    }
  }

  /** Slightly narrower copies of the piece's cells: neighbours a few millimetres off still count as a slot. */
  private slotProbes(piece: BrickEntity, half: number): planck.Polygon[] {
    return piece.cells.map(([cx, cy]) => {
      const s = piece.scale;
      return new planck.Polygon([
        new planck.Vec2((cx - half) * s, (cy - half) * s),
        new planck.Vec2((cx + half) * s, (cy - half) * s),
        new planck.Vec2((cx + half) * s, (cy + half) * s),
        new planck.Vec2((cx - half) * s, (cy + half) * s),
      ]);
    });
  }

  /** Sideways correction (m) with which the piece can sink further, or null when it really rests. */
  private findWayDown(piece: BrickEntity): number | null {
    const pos = piece.body.getPosition();
    if (Math.abs(this.targetAngle - piece.body.getAngle()) > 0.12) return null;
    if (Math.abs(this.targetX - pos.x) > 0.15) return null;
    if (this.probes?.piece !== piece) {
      this.probes = { piece, exact: this.slotProbes(piece, 0.49), slim: this.slotProbes(piece, 0.465) };
    }
    for (const shapes of [this.probes.exact, this.probes.slim]) {
      for (const dx of SLOT_NUDGES) {
        // 9 cm down: clearly deeper than the few millimetres a resting piece presses into its support
        if (!this.shapesOverlapAt(piece, shapes, this.targetX + dx, pos.y - 0.09, this.targetAngle)) return dx;
      }
    }
    return null;
  }

  /**
   * Height at which an ivy piece grabs a flat side beside it, or null when it has solid ground below.
   * It takes the first row where a whole cell lies flush; with fast drop held it goes to the lowest one.
   */
  private ivyHoldY(piece: BrickEntity): number | null {
    if (piece.scale !== 1 || this.scalesBeamBody || this.landingY() !== null) return null;
    const pos = piece.body.getPosition();
    const cos = Math.cos(this.targetAngle);
    const sin = Math.sin(this.targetAngle);
    let best: number | null = null;
    const offer = (cellX: number, cellY: number, x: number, y: number) => {
      const gap = Math.abs(cellX - x);
      if (gap < 0.9 || gap > 1.1) return;
      const holdY = pos.y + (y - cellY);
      if (holdY > pos.y + 0.02 || holdY < PHYSICS.WATER_SURFACE_Y + 0.6) return;
      if (best === null || (this.fastDropping ? holdY < best : holdY > best)) best = holdY;
    };
    for (const [cx, cy] of piece.cells) {
      const cellX = this.targetX + cx * cos - cy * sin;
      const cellY = pos.y + cx * sin + cy * cos;
      for (const b of this.bricks) {
        if (b.isActive || b.scale !== 1) continue;
        for (const [ox, oy] of b.cells) {
          const p = b.body.getWorldPoint(new planck.Vec2(ox, oy));
          offer(cellX, cellY, p.x, p.y);
        }
      }
      for (const seg of this.platforms) {
        if (seg.angle) continue;
        for (let row = seg.y - 0.5; row > seg.y - seg.height; row--) {
          offer(cellX, cellY, seg.x - seg.width / 2 + 0.5, row);
          offer(cellX, cellY, seg.x + seg.width / 2 - 0.5, row);
        }
      }
    }
    return best;
  }

  private releaseActivePiece(piece: BrickEntity, interlockedInNotch: boolean): void {
    if (!piece.isActive) return;
    piece.isActive = false;
    this.activePiece = null;
    const wasFastDrop = this.fastDropping;
    this.fastDropping = false;
    this.spawnCooldown = 0.16;

    const body = piece.body;
    body.setGravityScale(1.0);

    for (let f = body.getFixtureList(); f; f = f.getNext()) {
      f.setDensity(piece.targetDensity);
    }
    body.resetMassData();

    // Precision grid-lock on release if piece is within 3cm of targetX (ensures 0.00m flush fit against teeth!)
    const pos = body.getPosition();
    const restX = this.targetX + this.slotNudge;
    if (Math.abs(restX - pos.x) < 0.032) {
      body.setPosition(new planck.Vec2(restX, pos.y));
    }
    if (Math.abs(this.targetAngle - body.getAngle()) < 0.085) {
      body.setAngle(this.targetAngle);
    }

    const vel = body.getLinearVelocity();
    const clampedVy = Math.max(vel.y, -3.6);
    this.scratchVel.set(vel.x * 0.12, clampedVy);
    body.setLinearVelocity(this.scratchVel);
    body.setAngularVelocity(body.getAngularVelocity() * 0.1);

    if (piece.modifier === 'stone') {
      body.setLinearDamping(0.75);
      body.setAngularDamping(2.5);
      this.screenShake = Math.max(this.screenShake, 0.35);
    } else if (piece.modifier === 'ice') {
      body.setLinearDamping(0.05);
      body.setAngularDamping(0.15);
    } else if (interlockedInNotch) {
      body.setLinearDamping(0.38);
      body.setAngularDamping(1.0);
    } else {
      body.setLinearDamping(0.25);
      body.setAngularDamping(0.68);
    }

    const finalPos = body.getPosition();
    if (finalPos.y > PHYSICS.WATER_SURFACE_Y + 0.6) {
      this.bricksPlaced++;
      this.timeSincePlace = 0;
      if (this.collapsed) this.placedSinceCollapse++;
      const impactIntensity = wasFastDrop || piece.modifier === 'stone' ? 0.95 : 0.55;
      this.events.onLand?.(this.id, impactIntensity, piece.modifier);
      this.spawnLandingDust(finalPos.x, finalPos.y - 0.4, piece);
      piece.squash = wasFastDrop ? 1 : 0.55;

      if (interlockedInNotch) {
        this.interlockCount++;
        this.events.onInterlock?.(this.id);
        this.spawnRing(finalPos.x, finalPos.y, '#fde047');
        if (this.interlockCount % 2 === 1 || this.mode === 'puzzle') {
          this.addPopup(finalPos.x, finalPos.y + 0.85, 'Kenetlendi!', '#fde047');
        }
      }

      if (piece.modifier === 'ivy_seed') {
        this.bindBrickWithIvy(piece);
      }

      // Casual Puzzle Ivy recharge every 4 placed bricks!
      if (this.mode === 'puzzle' && this.bricksPlaced % 4 === 0 && !this.lightSpell) {
        this.lightSpell = 'ivy';
        this.addPopup(finalPos.x, finalPos.y + 1.2, 'Sarmaşık hazır', '#4ade80');
      }

      if (this.mode === 'survival' && this.bricksPlaced >= this.nextSurvivalSpellAt) {
        this.nextSurvivalSpellAt += 6;
        this.grantRandomSpell();
      }
    }
  }

  computeGhostDropY(): number | null {
    const landing = this.landingY();
    if (landing !== null || this.activePiece?.modifier !== 'ivy_seed') return landing;
    return this.ivyHoldY(this.activePiece);
  }

  /** Where the piece comes to rest on something solid, or null when only the sea is below. */
  private landingY(): number | null {
    const piece = this.activePiece;
    if (!piece) return null;

    const pos = piece.body.getPosition();
    const cos = Math.cos(this.targetAngle);
    const sin = Math.sin(this.targetAngle);
    const half = 0.485 * piece.scale;

    let minDropDist = pos.y - (PHYSICS.WATER_SURFACE_Y - 1);

    const beamAngle = this.scalesBeamBody ? this.scalesBeamBody.getAngle() : 0;
    const beamCos = Math.cos(beamAngle);
    const beamSin = Math.sin(beamAngle);

    for (const [cx, cy] of piece.cells) {
      const rx = (cx * cos - cy * sin) * piece.scale;
      const ry = (cx * sin + cy * cos) * piece.scale;
      const cellBottomY = pos.y + ry - half;

      for (const offset of [-half * 0.84, 0, half * 0.84]) {
        const rayX = this.targetX + rx + offset;

        for (const seg of this.platforms) {
          if (this.scalesBeamBody) {
            const localX = rayX * beamCos;
            if (localX >= seg.x - seg.width / 2 + 0.01 && localX <= seg.x + seg.width / 2 - 0.01) {
              const surfY = seg.y * beamCos + localX * beamSin;
              const dist = cellBottomY - surfY;
              if (dist >= -0.15 && dist < minDropDist) {
                minDropDist = Math.max(0, dist);
              }
            }
          } else if (!seg.angle) {
            if (rayX >= seg.x - seg.width / 2 + 0.01 && rayX <= seg.x + seg.width / 2 - 0.01) {
              const dist = cellBottomY - seg.y;
              if (dist >= -0.15 && dist < minDropDist) {
                minDropDist = Math.max(0, dist);
              }
            }
          } else {
            const dx = rayX - seg.x;
            const c = Math.cos(seg.angle);
            if (Math.abs(dx) <= (seg.width / 2) * c) {
              const surfY = seg.y + dx * Math.tan(seg.angle);
              const dist = cellBottomY - surfY;
              if (dist >= -0.15 && dist < minDropDist) {
                minDropDist = Math.max(0, dist);
              }
            }
          }
        }

        if (this.extraPlatformTimer > 0) {
          const halfBase = PHYSICS.DEFAULT_BASE_WIDTH / 2;
          if (
            (rayX >= -halfBase - 2.0 && rayX <= -halfBase) ||
            (rayX >= halfBase && rayX <= halfBase + 2.0)
          ) {
            const dist = cellBottomY - 0;
            if (dist >= -0.15 && dist < minDropDist) {
              minDropDist = Math.max(0, dist);
            }
          }
        }

        for (let bi = 0; bi < this.bricks.length; bi++) {
          const b = this.bricks[bi];
          if (b.isActive) continue;
          const bp = b.body.getPosition();
          if (Math.abs(bp.x - rayX) > 2.6 * b.scale) continue;

          for (let ci = 0; ci < b.localVertsCache.length; ci++) {
            const verts = b.localVertsCache[ci];
            let vMinX = 999;
            let vMaxX = -999;
            let vMaxY = -999;
            for (let vi = 0; vi < verts.length; vi++) {
              const wv = b.body.getWorldPoint(verts[vi]);
              if (wv.x < vMinX) vMinX = wv.x;
              if (wv.x > vMaxX) vMaxX = wv.x;
              if (wv.y > vMaxY) vMaxY = wv.y;
            }
            if (rayX >= vMinX && rayX <= vMaxX) {
              const dist = cellBottomY - vMaxY;
              if (dist >= -0.1 && dist < minDropDist) {
                minDropDist = Math.max(0, dist);
              }
            }
          }
        }
      }
    }

    const ghostY = pos.y - minDropDist;
    if (ghostY < PHYSICS.WATER_SURFACE_Y) return null;
    return ghostY;
  }

  private bindBrickWithIvy(brick: BrickEntity): void {
    brick.hasIvy = true;
    const posA = brick.body.getPosition();
    const candidates: Array<{ other: BrickEntity | null; bodyB: planck.Body; dist: number }> = [];

    // Everything the brick lies against, on any side. Contacts alone miss flush neighbours, because
    // blocks are a few millimetres narrower than their grid cell.
    const xf = brick.body.getTransform();
    for (let f = brick.body.getFixtureList(); f; f = f.getNext()) {
      const shape = f.getShape();
      shape.computeAABB(this.dashAabb, xf, 0);
      this.dashAabb.lowerBound.x -= IVY_REACH;
      this.dashAabb.lowerBound.y -= IVY_REACH;
      this.dashAabb.upperBound.x += IVY_REACH;
      this.dashAabb.upperBound.y += IVY_REACH;
      this.world.queryAABB(this.dashAabb, (other) => {
        const bodyB = other.getBody();
        if (bodyB === brick.body || other.isSensor()) return true;
        const ud = bodyB.getUserData() as { kind?: string; entity?: BrickEntity } | null;
        const isBrick = ud?.kind === 'brick' && ud.entity && !ud.entity.isActive;
        if (!isBrick && ud?.kind !== 'platform') return true;
        if (this.shapeDistance(shape, xf, other) > IVY_REACH) return true;
        candidates.push(
          isBrick
            ? { other: ud.entity!, bodyB, dist: planck.Vec2.distance(posA, bodyB.getPosition()) }
            : { other: null, bodyB, dist: 0 }
        );
        return true;
      });
    }

    candidates.sort((a, b) => a.dist - b.dist);
    const seen = new Set<planck.Body>();
    let boundCount = 0;

    for (const c of candidates) {
      if (seen.has(c.bodyB)) continue;
      seen.add(c.bodyB);
      const posB = c.bodyB.getPosition();
      const anchor = new planck.Vec2((posA.x + posB.x) * 0.5, (posA.y + posB.y) * 0.5);
      const joint = this.world.createJoint(
        new planck.WeldJoint(
          {
            frequencyHz: 0,
            dampingRatio: 1.0,
          },
          brick.body,
          c.bodyB,
          anchor
        )
      );
      if (joint) {
        if (c.other) c.other.hasIvy = true;
        this.vineBonds.push({
          brickA: brick,
          brickB: c.other,
          bodyB: c.bodyB,
          localA: brick.body.getLocalPoint(posA),
          localB: c.bodyB.getLocalPoint(c.other ? posB : anchor),
          joint,
        });
        boundCount++;
      }
      if (boundCount >= 3) break;
    }

    this.spawnLeavesBurst(posA.x, posA.y);
  }

  private updateBricksAndMetrics(dt: number): void {
    let highestAll = 0;
    let highestSettled = 0;
    let maxTiltOmega = 0;
    let massSum = 0;
    let weightedX = 0;
    let settledBrickCount = 0;

    for (let i = this.bricks.length - 1; i >= 0; i--) {
      const b = this.bricks[i];
      const pos = b.body.getPosition();

      if (pos.y < PHYSICS.WATER_SURFACE_Y) {
        this.handleBrickLostToAbyss(i);
        continue;
      }

      if (!b.isActive) {
        b.landedAge += dt;
        settledBrickCount++;
        const topY = this.computeBrickMaxY(b);
        if (topY > highestAll) highestAll = topY;

        const m = b.body.getMass();
        massSum += m;
        weightedX += pos.x * m;

        const vel = b.body.getLinearVelocity();
        const omega = Math.abs(b.body.getAngularVelocity());
        if (omega > maxTiltOmega) maxTiltOmega = omega;

        // Resting bricks shed solver noise so a balanced tower does not slowly creep apart.
        // Real motion (leaning, sliding, ice, a tilting scale) is well above this speed.
        if (
          b.landedAge > 0.5 &&
          b.modifier !== 'ice' &&
          !this.scalesBeamBody &&
          omega < PHYSICS.REST_SPEED &&
          Math.abs(vel.x) < PHYSICS.REST_SPEED &&
          Math.abs(vel.y) < PHYSICS.REST_SPEED
        ) {
          this.scratchVel.set(vel.x * 0.9, vel.y);
          b.body.setLinearVelocity(this.scratchVel);
          b.body.setAngularVelocity(b.body.getAngularVelocity() * 0.9);
        }

        if (omega > 2.2 && Math.random() < 0.25) {
          this.particles.push({
            x: pos.x + (Math.random() - 0.5) * 0.6,
            y: pos.y,
            vx: (Math.random() - 0.5) * 1.4,
            vy: 0.4,
            size: 0.06,
            color: '#cbd5e1',
            alpha: 0.7,
            life: 0.4,
            maxLife: 0.4,
            gravity: -9.0,
            shape: 'circle',
            rotation: 0,
            vRot: 0,
          });
        }

        if (b.landedAge >= 0.25 && Math.abs(vel.y) < 2.2) {
          if (topY > highestSettled) highestSettled = topY;
        }
      }
    }

    this.towerTopY = highestAll;
    this.settledTopY = highestSettled;
    this.towerComX = massSum > 0 ? weightedX / massSum : 0;
    if (this.mode === 'puzzle') {
      this.puzzleScore = settledBrickCount;
    }
    if (this.mode === 'endless' && highestSettled > this.endlessPeakHeight) {
      this.endlessPeakHeight = highestSettled;
    }

    if (this.wizardAnimTimer <= 0) {
      const beamDanger =
        this.scalesBeamBody &&
        Math.abs(this.scalesBeamBody.getAngle()) > PHYSICS.SCALES_MAX_ANGLE * 0.68;
      this.wizardMood = maxTiltOmega > 1.8 || beamDanger ? 'panic' : 'idle';
    }
  }

  computeBrickMaxY(brick: BrickEntity): number {
    let maxY = -999;
    for (let ci = 0; ci < brick.localVertsCache.length; ci++) {
      const verts = brick.localVertsCache[ci];
      for (let vi = 0; vi < verts.length; vi++) {
        const wv = brick.body.getWorldPoint(verts[vi]);
        if (wv.y > maxY) maxY = wv.y;
      }
    }
    return maxY;
  }

  private handleBrickLostToAbyss(index: number): void {
    const brick = this.bricks[index];
    const pos = brick.body.getPosition();
    if (brick.isActive) {
      this.activePiece = null;
      this.spawnCooldown = 0.2;
    }

    this.sinkBrick(brick);
    this.destroyBrickAtIndex(index);
    this.bricksLost++;
    this.spawnSplash(pos.x, PHYSICS.WATER_SURFACE_Y);
    this.events.onSplash?.(this.id, pos.x);

    if (this.mode === 'survival' || this.mode === 'scales' || this.mode === 'endless') {
      this.hearts = Math.max(0, this.hearts - 1);
      this.screenShake = 0.55;
      this.addPopup(pos.x, 1.5, '-1 can', '#fb7185');
      if (this.hearts <= 0) {
        this.eliminate('Canları tükendi');
      }
    } else if (this.mode === 'puzzle') {
      // Authentic Tricky Towers Puzzle Mechanic:
      // Dropping a brick into the sea does NOT immediately eliminate you —
      // instead it LOWERS the Laser Line! If the lowered laser hits settled blocks, they burn!
      this.targetLaserY = Math.max(0.6, this.targetLaserY - PHYSICS.PUZZLE_LASER_DROP_STEP);
      this.screenShake = 0.45;
      this.events.onLaserLower?.(this.id, this.targetLaserY);
      this.addPopup(
        0,
        this.laserY - 0.3,
        'Lazer alçaldı',
        '#f97316'
      );
    }
  }

  private sinkBrick(brick: BrickEntity): void {
    const pos = brick.body.getPosition();
    const vel = brick.body.getLinearVelocity();
    this.sinking.push({
      type: brick.type,
      modifier: brick.modifier,
      scale: brick.scale,
      cells: brick.cells,
      x: pos.x,
      y: pos.y,
      angle: brick.body.getAngle(),
      vx: vel.x * 0.4,
      vy: Math.max(-6, vel.y),
      omega: Math.max(-2, Math.min(2, brick.body.getAngularVelocity() * 0.5)),
      life: 1.3,
      maxLife: 1.3,
    });
  }

  private destroyBrickAtIndex(index: number): void {
    const brick = this.bricks[index];
    for (let i = this.vineBonds.length - 1; i >= 0; i--) {
      const vb = this.vineBonds[i];
      if (vb.brickA === brick || vb.brickB === brick) {
        this.vineBonds.splice(i, 1);
      }
    }
    this.world.destroyBody(brick.body);
    this.bricks.splice(index, 1);
  }

  private evaluateModeRules(dt: number): void {
    if (this.mode === 'race') {
      this.updateComeback(dt);
      if (this.settledTopY >= this.nextManaLineY && this.nextManaLineY < this.raceTargetHeight - 0.5) {
        this.nextManaLineY += 4.2;
        this.grantRandomSpell();
      }

      if (this.settledTopY >= this.raceTargetHeight) {
        if (this.activePiece) {
          this.suspendActivePieceForFinishCountdown();
        }
        this.finishHoldTimer += dt;
        const rem = Math.max(0, PHYSICS.RACE_FINISH_HOLD_SECONDS - this.finishHoldTimer);
        const whole = Math.ceil(rem);
        if (whole < this.lastCountdownWhole && whole >= 1) {
          this.lastCountdownWhole = whole;
          this.events.onCountdownTick?.(this.id, whole);
          this.addPopup(0, this.raceTargetHeight + 0.6, `${whole}...`, '#fde047');
        }
        if (this.finishHoldTimer >= PHYSICS.RACE_FINISH_HOLD_SECONDS) {
          this.winLane();
        }
      } else if (this.finishHoldTimer > 0) {
        this.finishHoldTimer = 0;
        this.lastCountdownWhole = 4;
      }
    } else if (this.mode === 'survival') {
      if (this.bricksPlaced >= this.survivalQuota && !this.activePiece) {
        this.finishHoldTimer += dt;
        if (this.finishHoldTimer >= 1.8 && this.hearts > 0) {
          this.winLane();
        }
      }
    } else if (this.mode === 'endless') {
      // Milestone Blessings every 5.0m climbed!
      if (this.settledTopY >= this.nextEndlessBlessingY) {
        const reachedH = this.nextEndlessBlessingY;
        this.nextEndlessBlessingY += 5.0;
        this.grantRandomSpell(false); // Always helpful Light Magic in Endless blessings!
        this.events.onMilestone?.(this.id, reachedH);
        this.addPopup(0, reachedH + 0.8, `${reachedH} metre!`, '#4ade80');
      }
      // Foundation Rune Anchoring + Bonus Heart every 10.0m climbed!
      if (this.settledTopY >= this.nextEndlessAnchorY) {
        const anchorH = this.nextEndlessAnchorY;
        this.nextEndlessAnchorY += 10.0;
        this.anchorLowestTowerLayer();
        if (this.hearts < this.maxHearts) {
          this.hearts++;
          this.addPopup(0, anchorH + 1.6, '+1 can', '#fde047', 'Kulenin temeli sağlamlaştı');
        }
      }
    } else if (this.mode === 'scales') {
      for (const crystal of this.crystals) {
        if (crystal.collected) continue;
        let touchedByBrick: BrickEntity | null = null;

        for (let bi = 0; bi < this.bricks.length; bi++) {
          const b = this.bricks[bi];
          if (b.isActive || b.landedAge < 0.08) continue;
          const bp = b.body.getPosition();
          if (Math.abs(bp.x - crystal.x) > 2.6 * b.scale || Math.abs(bp.y - crystal.y) > 2.6 * b.scale) {
            continue;
          }
          const cos = Math.cos(b.body.getAngle());
          const sin = Math.sin(b.body.getAngle());
          const reach = 0.55 * b.scale + crystal.radius;
          for (const [cx, cy] of b.cells) {
            const wx = bp.x + (cx * cos - cy * sin) * b.scale;
            const wy = bp.y + (cx * sin + cy * cos) * b.scale;
            const dx = wx - crystal.x;
            const dy = wy - crystal.y;
            if (dx * dx + dy * dy <= reach * reach) {
              touchedByBrick = b;
              break;
            }
          }
          if (touchedByBrick) break;
        }

        if (touchedByBrick) {
          crystal.touchTimer += dt;
          if (crystal.touchTimer >= 0.14) {
            this.collectCrystal(crystal, touchedByBrick);
          }
        } else {
          crystal.touchTimer = Math.max(0, crystal.touchTimer - dt * 2);
        }
      }

      if (this.crystalsCollected >= this.scalesCrystalQuota && this.hearts > 0) {
        this.winLane();
      }
    } else if (this.mode === 'puzzle') {
      this.laserWarning = false;
      this.laserZapping = false;

      const targetGoal = this.puzzleLevel?.targetBricks ?? 10;
      if (!this.puzzleTargetReached && this.puzzleScore >= targetGoal) {
        this.puzzleTargetReached = true;
        this.events.onMilestone?.(this.id, targetGoal);
        this.addPopup(
          0,
          this.laserY - 0.5,
          'Hedef tamam!',
          '#4ade80',
          'Daha fazlası için dizmeye devam et'
        );
      }

      // Check settled bricks against the Laser Line!
      const isLaserDescending = this.laserY > this.targetLaserY + 0.02;
      for (let i = this.bricks.length - 1; i >= 0; i--) {
        const b = this.bricks[i];
        if (b.isActive) continue;

        const vel = b.body.getLinearVelocity().length();
        // If laser lowered onto an already placed brick, check immediately (`landedAge >= 0.35`);
        // if newly dropped brick is settling, give `0.95s` to settle below laser!
        const readyForLaserCheck =
          (isLaserDescending && b.landedAge >= 0.35) ||
          (b.landedAge >= 0.95 && (vel < 0.85 || b.landedAge >= 2.1));
        if (!readyForLaserCheck) continue;

        const topY = this.computeBrickMaxY(b);
        const overlap = topY - this.laserY;

        if (overlap > 0.04 && overlap <= PHYSICS.PUZZLE_BURN_THRESHOLD) {
          // Grazing warning sparks!
          this.laserWarning = true;
          if (Math.random() < 0.3) {
            this.spawnSparks(b.body.getPosition().x, this.laserY, '#f97316', 2);
          }
        } else if (overlap > PHYSICS.PUZZLE_BURN_THRESHOLD) {
          // BURN & INCINERATE the offending brick and finish this lane's puzzle run!
          this.laserZapping = true;
          this.screenShake = 0.7;
          this.incinerateBrickWithFire(i);
          if (this.activePiece) {
            const actIdx = this.bricks.indexOf(this.activePiece);
            this.activePiece = null;
            if (actIdx >= 0) this.destroyBrickAtIndex(actIdx);
          }
          this.puzzleScore = this.bricks.filter((br) => !br.isActive).length;
          this.events.onLaserZap?.(this.id);
          this.eliminate(`Lazer bloğa değdi, ${this.puzzleScore} blok kaldı`);
          return;
        }
      }
    }
  }

  private incinerateBrickWithFire(index: number): void {
    const b = this.bricks[index];
    const pos = b.body.getPosition();
    const cos = Math.cos(b.body.getAngle());
    const sin = Math.sin(b.body.getAngle());

    for (const [cx, cy] of b.cells) {
      const wx = pos.x + (cx * cos - cy * sin) * b.scale;
      const wy = pos.y + (cx * sin + cy * cos) * b.scale;
      this.spawnRing(wx, wy, '#ef4444');
      for (let f = 0; f < 10; f++) {
        this.particles.push({
          x: wx + (Math.random() - 0.5) * 0.7,
          y: wy + (Math.random() - 0.5) * 0.7,
          vx: (Math.random() - 0.5) * 3.2,
          vy: 1.5 + Math.random() * 3.8,
          size: 0.16 + Math.random() * 0.14,
          color: f % 3 === 0 ? '#fde047' : f % 2 === 0 ? '#f97316' : '#ef4444',
          alpha: 1,
          life: 0.55 + Math.random() * 0.3,
          maxLife: 0.85,
          gravity: 2.5, // Flames rise upward!
          shape: 'flame',
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 6,
        });
      }
    }
    this.destroyBrickAtIndex(index);
  }

  private collectCrystal(crystal: FloatingCrystal, capturingBrick: BrickEntity): void {
    crystal.collected = true;
    const gain = crystal.kind === 'chaos' ? 2 : 1;
    this.crystalsCollected = Math.min(this.scalesCrystalQuota, this.crystalsCollected + gain);
    this.events.onCrystalCollect?.(this.id, crystal.kind);

    const colors: Record<FloatingCrystal['kind'], string> = {
      mana: '#38bdf8',
      sun: '#fde047',
      emerald: '#4ade80',
      chaos: '#c084fc',
      heart: '#fb7185',
    };
    const color = colors[crystal.kind];
    this.spawnSparks(crystal.x, crystal.y, color, 22);
    this.spawnRing(crystal.x, crystal.y, color);

    if (crystal.kind === 'emerald') {
      this.bindBrickWithIvy(capturingBrick);
      this.addPopup(crystal.x, crystal.y + 0.6, 'Zümrüt sarmaşık', '#4ade80');
    } else if (crystal.kind === 'sun') {
      this.beamStabilizeTimer = Math.max(this.beamStabilizeTimer, 5.5);
      this.grantRandomSpell();
      this.addPopup(crystal.x, crystal.y + 0.6, 'Denge kilidi', '#fde047');
    } else if (crystal.kind === 'heart') {
      this.hearts = Math.min(this.maxHearts, this.hearts + 1);
      this.addPopup(crystal.x, crystal.y + 0.6, '+1 can', '#fb7185');
    } else if (crystal.kind === 'chaos') {
      this.events.onChaosCrystalAttack?.(this.id);
      this.addPopup(crystal.x, crystal.y + 0.6, 'Kaos kristali +2', '#c084fc', 'Rakibe lanet gitti');
    } else {
      this.grantRandomSpell();
      this.addPopup(
        crystal.x,
        crystal.y + 0.6,
        `Kristal ${this.crystalsCollected}/${this.scalesCrystalQuota}`,
        '#38bdf8'
      );
    }

    this.ensureCrystalWave();
  }

  /**
   * Catch-up "Son Umut" buff. Anti-abuse rules:
   *  1. Only a VERIFIED peak counts: tower must be dense (>= 1 brick per 1.5m, so 1-2 vertical blocks
   *     can't fake a tall tower) and held stable for 3s.
   *  2. A real collapse = peak - now >= 3m AND >= 2 bricks actually fell in the sea since the peak.
   *  3. Must be >= 4m behind the best living rival (no buff when merely trailing by choice).
   *  4. Must PLAY to earn it: >= 3 bricks placed since the collapse and no stalling (>10s idle cancels).
   *  5. Max 2 per match (second one weaker), 35s cooldown, and a fresh verified peak is needed again.
   */
  private updateComeback(dt: number): void {
    this.timeSincePlace += dt;
    if (this.comebackCooldown > 0) this.comebackCooldown -= dt;
    if (this.comebackTimer > 0) {
      this.comebackTimer -= dt;
      if (this.comebackTimer <= 0) this.comebackTimer = 0;
    }

    const h = this.settledTopY;
    const settledCount = this.bricks.reduce((n, b) => n + (b.isActive ? 0 : 1), 0);
    const dense = settledCount >= Math.ceil(h / 1.5);

    if (!this.collapsed) {
      if (h > this.validPeak + 0.2 && dense) {
        this.peakHoldTimer += dt;
        if (this.peakHoldTimer >= 3.0) {
          this.validPeak = h;
          this.lostAtPeak = this.bricksLost;
          this.peakHoldTimer = 0;
        }
      } else {
        this.peakHoldTimer = 0;
      }
      if (this.validPeak - h >= 3.0 && this.bricksLost - this.lostAtPeak >= 2) {
        this.collapsed = true;
        this.placedSinceCollapse = 0;
      }
      return;
    }

    // Collapsed state: recovered by own effort -> no buff needed.
    if (h >= this.validPeak - 1.0) {
      this.collapsed = false;
      return;
    }
    // Stalling guard: idle too long means no buff until they play again.
    if (this.timeSincePlace > 10) {
      this.placedSinceCollapse = 0;
      return;
    }
    if (
      this.comebackCharges > 0 &&
      this.comebackCooldown <= 0 &&
      this.placedSinceCollapse >= 3 &&
      this.rivalMaxHeight - h >= 4.0
    ) {
      this.grantComeback(this.comebackCharges === 2 ? 0 : 1);
    }
  }

  private grantComeback(tier: 0 | 1): void {
    this.comebackCharges--;
    this.comebackCooldown = 35;
    this.collapsed = false;
    this.validPeak = this.settledTopY;
    this.lostAtPeak = this.bricksLost;
    this.comebackDuration = tier === 0 ? 16 : 9;
    this.comebackTimer = this.comebackDuration;
    this.lightSpell = tier === 0 ? 'platform' : 'petrify';
    if (tier === 0) this.modifierQueue.unshift('ivy_seed', 'ivy_seed');
    this.wizardMood = 'cheer';
    this.wizardAnimTimer = 1.5;
    this.addPopup(
      0,
      Math.max(4, this.towerTopY + 2),
      'Son Umut!',
      '#4ade80',
      'Yavaş iniş ve lanet kalkanı'
    );
    this.spawnSparks(0, Math.max(2, this.towerTopY), '#4ade80', 26);
    this.events.onComeback?.(this.id, tier);
  }

  private suspendActivePieceForFinishCountdown(): void {
    if (!this.activePiece) return;
    const piece = this.activePiece;
    const pos = piece.body.getPosition();
    this.nextPieces.unshift(piece.type);
    if (piece.modifier !== 'normal') {
      this.modifierQueue.unshift(piece.modifier);
    }
    const idx = this.bricks.indexOf(piece);
    this.activePiece = null;
    this.fastDropping = false;
    this.bufferedMove = 0;
    this.bufferedTurns = 0;
    this.spawnCooldown = 0.25;
    if (idx >= 0) {
      this.destroyBrickAtIndex(idx);
    }
    this.spawnSparks(pos.x, pos.y, '#fde047', 10);
  }

  private winLane(): void {
    if (this.isFinished) return;
    this.isFinished = true;
    this.wizardMood = 'cheer';
    this.wizardAnimTimer = 10;
    this.addPopup(0, Math.max(4, this.towerTopY), 'Zafer!', '#4ade80');
    this.events.onLaneWin?.(this.id);
  }

  private eliminate(reason: string): void {
    if (this.isEliminated || this.isFinished) return;
    this.isEliminated = true;
    this.eliminationReason = reason;
    this.wizardMood = 'panic';
    this.events.onLaneEliminated?.(this.id, reason);
  }

  // =========================================================================
  // Player & AI Control Actions
  // =========================================================================

  moveHorizontal(dir: -1 | 1, micro = false): void {
    if (this.isFinished || this.isEliminated) return;
    const actualDir: -1 | 1 = this.vortexTimer > 0 ? (-dir as -1 | 1) : dir;
    if (!this.activePiece) {
      if (this.player.isHuman && this.bricksPlaced > 0) {
        const step = micro ? PHYSICS.MICRO_STEP : PHYSICS.SNAP_STEP;
        this.bufferedMove = Math.max(-1.5, Math.min(1.5, this.bufferedMove + actualDir * step));
      }
      return;
    }
    const pos = this.activePiece.body.getPosition();
    if ((this.targetX - pos.x) * actualDir < -0.55) {
      this.targetX = Math.round(pos.x * 4) / 4;
    }
    const step = micro ? PHYSICS.MICRO_STEP : PHYSICS.SNAP_STEP;
    this.targetX = Math.max(
      -PHYSICS.MAX_TARGET_X,
      Math.min(PHYSICS.MAX_TARGET_X, Math.round((this.targetX + actualDir * step) * 4) / 4)
    );
    this.events.onMove?.(this.id);
  }

  /**
   * Arcane Dash (Blink): instantly slides the active piece sideways in 0.5m grid steps
   * until it is FLUSH against the first obstacle (terrain tooth, wall, settled brick)
   * or DASH_MAX_DISTANCE is reached. Perfect for snapping into notches / against teeth.
   * Returns true if the piece actually moved.
   */
  dash(dir: -1 | 1): boolean {
    const piece = this.activePiece;
    if (!piece || this.isFinished || this.isEliminated) return false;
    if (this.dashCooldown > 0) return false;
    const actualDir: -1 | 1 = this.vortexTimer > 0 ? (-dir as -1 | 1) : dir;

    const body = piece.body;
    const pos = body.getPosition();
    // Start from the grid-snapped target if the piece is already near it, else from its real x
    const startX =
      Math.abs(this.targetX - pos.x) < 0.3 ? this.targetX : Math.round(pos.x * 2) / 2;
    const step = PHYSICS.SNAP_STEP;
    const maxSteps = Math.round(PHYSICS.DASH_MAX_DISTANCE / step);
    const angle = this.targetAngle;

    let bestX = startX;
    let hitWall = false;
    for (let i = 1; i <= maxSteps; i++) {
      const candX = Math.round((startX + actualDir * step * i) * 4) / 4;
      if (Math.abs(candX) > PHYSICS.MAX_TARGET_X) {
        hitWall = true;
        break;
      }
      if (this.pieceOverlapsAt(piece, candX, pos.y, angle)) {
        hitWall = true;
        break;
      }
      bestX = candX;
    }

    if (Math.abs(bestX - startX) < 0.01) {
      // Already flush against an obstacle — tiny feedback only, no cooldown burned
      this.events.onRotate?.(this.id, true);
      return false;
    }

    const pal = TETROMINO_PALETTES[piece.type];
    this.dashTrails.push({
      fromX: pos.x,
      toX: bestX,
      y: pos.y,
      angle,
      cells: piece.cells,
      scale: piece.scale,
      color: pal?.light ?? '#a5f3fc',
      hitWall,
      life: 0.32,
      maxLife: 0.32,
    });
    if (this.dashTrails.length > 4) this.dashTrails.shift();

    body.setPosition(new planck.Vec2(bestX, pos.y));
    body.setAngle(angle);
    body.setLinearVelocity(new planck.Vec2(0, body.getLinearVelocity().y));
    piece.prevX = bestX; // no interpolation smear across the blink
    this.targetX = bestX;
    this.stuckTimer = 0;
    this.lastCheckY = pos.y;
    this.dashCooldown = PHYSICS.DASH_COOLDOWN;

    if (hitWall) {
      this.spawnSparks(bestX + actualDir * 0.6, pos.y, pal?.light ?? '#a5f3fc', 8);
    }
    this.events.onDash?.(this.id, hitWall);
    return true;
  }

  /** Precise polygon overlap test of the active piece placed at (x, y, angle) against all other solid fixtures. */
  private pieceOverlapsAt(piece: BrickEntity, x: number, y: number, angle: number): boolean {
    const shapes: planck.Shape[] = [];
    for (let f = piece.body.getFixtureList(); f; f = f.getNext()) shapes.push(f.getShape());
    // Lift 3cm so a piece resting on a ledge can still slide along it (contact penetration ≈ 5–10mm)
    return this.shapesOverlapAt(piece, shapes, x, y + 0.03, angle);
  }

  private shapesOverlapAt(piece: BrickEntity, shapes: planck.Shape[], x: number, y: number, angle: number): boolean {
    const xf = new planck.Transform(new planck.Vec2(x, y), angle);
    const aabb = this.dashAabb;
    let hit = false;
    for (const shape of shapes) {
      shape.computeAABB(aabb, xf, 0);
      this.world.queryAABB(aabb, (other) => {
        if (other.getBody() === piece.body || other.isSensor()) return true;
        hit = this.shapeDistance(shape, xf, other) < 0.002;
        return !hit;
      });
      if (hit) return true;
    }
    return false;
  }

  /** Distance between the bare polygons; their skin radius is ignored, so 6mm slip-fits are not overlaps. */
  private shapeDistance(shape: planck.Shape, xf: planck.Transform, other: planck.Fixture): number {
    const input = this.dashDistInput;
    input.useRadii = false;
    input.proxyA.set(shape, 0);
    input.proxyB.set(other.getShape(), 0);
    input.transformA.setTransform(xf);
    input.transformB.setTransform(other.getBody().getTransform());
    this.dashDistCache.count = 0;
    planck.Distance(this.dashDistOutput, this.dashDistCache, input);
    return this.dashDistOutput.distance;
  }

  /**
   * If turning in place would drive the piece into the tower or a wall, slide it to the nearest
   * free half-block column instead, so rotating beside the tower no longer knocks it over.
   */
  private kickAfterRotation(piece: BrickEntity): void {
    const y = piece.body.getPosition().y;
    if (!this.pieceOverlapsAt(piece, this.targetX, y, this.targetAngle)) return;
    for (const dx of [0.5, -0.5, 1, -1]) {
      const x = this.targetX + dx;
      if (Math.abs(x) > PHYSICS.MAX_TARGET_X) continue;
      if (!this.pieceOverlapsAt(piece, x, y, this.targetAngle)) {
        this.targetX = x;
        return;
      }
    }
  }

  rotate(dir: -1 | 1): void {
    if (this.isFinished || this.isEliminated) return;
    if (!this.activePiece) {
      if (this.player.isHuman && this.bricksPlaced > 0) {
        this.bufferedTurns = Math.max(-2, Math.min(2, this.bufferedTurns + dir));
      }
      return;
    }
    if (this.activePiece.modifier === 'no_rotate') {
      this.events.onRotate?.(this.id, true);
      this.addPopup(
        this.activePiece.body.getPosition().x,
        this.activePiece.body.getPosition().y + 0.8,
        'Kilitli!',
        '#fb7185'
      );
      return;
    }
    this.rotationQuarter += dir;
    this.targetAngle = this.rotationQuarter * (Math.PI / 2);
    this.kickAfterRotation(this.activePiece);
    this.events.onRotate?.(this.id, false);
  }

  holdActivePiece(): boolean {
    if (!this.activePiece || this.isFinished || this.isEliminated) {
      return false;
    }
    const isCursed = ['giant', 'ice', 'no_rotate', 'meteor'].includes(this.activePiece.modifier);
    if (!this.canHoldThisTurn || isCursed) {
      this.events.onHold?.(this.id, true);
      if (isCursed) {
        const p = this.activePiece.body.getPosition();
        this.addPopup(p.x, p.y + 0.7, 'Lanetli blok saklanamaz', '#fb7185');
      }
      return false;
    }

    const currentType = this.activePiece.type;
    const idx = this.bricks.indexOf(this.activePiece);
    this.activePiece = null;
    if (idx >= 0) this.destroyBrickAtIndex(idx);

    const prevHold = this.holdType;
    this.holdType = currentType;
    this.trySpawnNextPiece(prevHold ?? undefined);
    this.canHoldThisTurn = false;
    this.events.onHold?.(this.id, false);
    return true;
  }

  setFastDrop(enabled: boolean): void {
    this.fastDropping = enabled;
  }

  // =========================================================================
  // Magic System (Aydınlık & Karanlık Büyüler)
  // =========================================================================

  grantRandomSpell(allowDark = true): void {
    if (this.mode === 'puzzle') {
      this.lightSpell = 'ivy';
      return;
    }
    const wantDark = allowDark && this.lightSpell !== null && this.darkSpell === null;
    const pickDark = allowDark && (wantDark || (this.darkSpell === null && this.random() < 0.48));

    if (pickDark) {
      const s = DARK_SPELLS[Math.floor(this.random() * DARK_SPELLS.length)];
      this.darkSpell = s;
      this.addPopup(0, Math.max(3, this.towerTopY + 1.2), `+ ${SPELL_DEFINITIONS[s].name}`, '#d8b4fe');
    } else {
      const s = LIGHT_SPELLS[Math.floor(this.random() * LIGHT_SPELLS.length)];
      this.lightSpell = s;
      this.addPopup(0, Math.max(3, this.towerTopY + 1.2), `+ ${SPELL_DEFINITIONS[s].name}`, '#fde047');
    }
  }

  castLightSpell(): boolean {
    if (!this.lightSpell || this.isFinished || this.isEliminated) return false;
    const spell = this.lightSpell;
    this.lightSpell = null;
    this.wizardMood = 'cast';
    this.wizardAnimTimer = 1.1;

    const staffX = this.mode === 'scales' ? -4.9 : -4.6;
    const staffY = 1.35;

    switch (spell) {
      case 'ivy': {
        const settled = this.bricks.filter((b) => !b.isActive);
        if (settled.length >= 1) {
          const topBrick = settled[settled.length - 1];
          const tp = topBrick.body.getPosition();
          this.addSpellBeam(staffX, staffY, tp.x, tp.y, '#4ade80', 'beam', 0.55);
          this.bindBrickWithIvy(topBrick);
        }
        if (this.activePiece && this.activePiece.modifier === 'normal') {
          const ap = this.activePiece.body.getPosition();
          this.addSpellBeam(staffX, staffY, ap.x, ap.y, '#4ade80', 'beam', 0.5);
          this.activePiece.modifier = 'ivy_seed';
          this.activePiece.hasIvy = true;
        } else {
          this.modifierQueue.unshift('ivy_seed');
        }
        break;
      }
      case 'spatula': {
        // Golden Arcane Spatula scoops & levels the latest crooked/tilted settled brick!
        const settled = this.bricks.filter((b) => !b.isActive);
        if (settled.length > 0) {
          // Pick top crooked brick (or latest settled brick)
          let target = settled[settled.length - 1];
          for (let i = settled.length - 1; i >= Math.max(0, settled.length - 4); i--) {
            const cand = settled[i];
            const rem = Math.abs(cand.body.getAngle() % (Math.PI / 2));
            if (rem > 0.08 && rem < Math.PI / 2 - 0.08) {
              target = cand;
              break;
            }
          }
          const tp = target.body.getPosition();
          const snappedAngle = Math.round(target.body.getAngle() / (Math.PI / 2)) * (Math.PI / 2);
          const centeredX = Math.round((tp.x * 0.6 + this.towerComX * 0.4) * 2) / 2;
          target.body.setPosition(new planck.Vec2(centeredX, tp.y + 0.08));
          target.body.setAngle(snappedAngle);
          target.body.setLinearVelocity(new planck.Vec2(0, 0));
          target.body.setAngularVelocity(0);
          target.body.setAngularDamping(1.8);
          this.addSpellBeam(centeredX - 2.4, tp.y - 0.35, centeredX, tp.y - 0.35, '#fbbf24', 'spatula', 0.75);
          this.spawnRing(centeredX, tp.y, '#fde047');
          this.spawnSparks(centeredX, tp.y, '#fde047', 22);
        } else {
          // If no settled bricks yet, refund as stone fortification!
          this.modifierQueue.unshift('stone');
        }
        break;
      }
      case 'magnet': {
        this.magnetTimer = 10.0;
        this.addSpellBeam(staffX, staffY, 0, Math.max(1.5, this.towerTopY * 0.6), '#60a5fa', 'beam', 0.6);
        this.spawnRing(0, Math.max(1.5, this.towerTopY * 0.6), '#60a5fa');
        break;
      }
      case 'chrono': {
        this.chronoTimer = 9.0;
        this.addSpellBeam(staffX, staffY, 0, Math.max(2.0, this.towerTopY * 0.5 + 1), '#2dd4bf', 'beam', 0.65);
        this.spawnRing(0, Math.max(2.0, this.towerTopY * 0.5 + 1), '#5eead4');
        break;
      }
      case 'petrify': {
        const settled = this.bricks.filter((b) => !b.isActive);
        if (settled.length > 0) {
          const last = settled[settled.length - 1];
          last.modifier = 'stone';
          last.targetDensity = 3.2;
          last.body.setLinearDamping(0.8);
          last.body.setAngularDamping(2.6);
          for (let f = last.body.getFixtureList(); f; f = f.getNext()) {
            f.setFriction(0.95);
            f.setDensity(3.2);
          }
          last.body.resetMassData();
          const p = last.body.getPosition();
          this.addSpellBeam(staffX, staffY, p.x, p.y, '#e2e8f0', 'beam', 0.55);
          this.spawnRing(p.x, p.y, '#cbd5e1');
          this.spawnSparks(p.x, p.y, '#fde047', 18);
        }
        this.modifierQueue.unshift('stone');
        break;
      }
      case 'platform': {
        if (this.mode === 'scales') {
          this.beamStabilizeTimer = 10.0;
          this.addSpellBeam(staffX, staffY, 0, -0.4, '#38bdf8', 'beam', 0.6);
        } else {
          this.summonExtraPlatforms(28);
          this.addSpellBeam(staffX, staffY, -4.0, 0, '#38bdf8', 'beam', 0.55);
          this.addSpellBeam(staffX, staffY, 4.0, 0, '#38bdf8', 'beam', 0.55);
        }
        break;
      }
      case 'vaporize': {
        if (
          this.activePiece &&
          ['giant', 'ice', 'no_rotate', 'meteor'].includes(this.activePiece.modifier)
        ) {
          const p = this.activePiece.body.getPosition();
          const idx = this.bricks.indexOf(this.activePiece);
          this.activePiece = null;
          if (idx >= 0) this.destroyBrickAtIndex(idx);
          this.addSpellBeam(staffX, staffY, p.x, p.y, '#fde047', 'lightning', 0.5);
          this.spawnRing(p.x, p.y, '#fde047');
          this.spawnSparks(p.x, p.y, '#fde047', 28);
          this.spawnCooldown = 0.1;
        } else {
          const settled = this.bricks.filter((b) => !b.isActive);
          if (settled.length > 0) {
            const target = settled[settled.length - 1];
            const p = target.body.getPosition();
            const idx = this.bricks.indexOf(target);
            if (idx >= 0) this.destroyBrickAtIndex(idx);
            this.addSpellBeam(staffX, staffY, p.x, p.y, '#fde047', 'lightning', 0.5);
            this.spawnRing(p.x, p.y, '#fde047');
            this.spawnSparks(p.x, p.y, '#fde047', 28);
          }
        }
        break;
      }
      case 'mini': {
        this.modifierQueue.unshift('mini');
        if (this.activePiece) {
          const ap = this.activePiece.body.getPosition();
          this.addSpellBeam(staffX, staffY, ap.x, ap.y, '#a3e635', 'beam', 0.45);
        }
        break;
      }
    }

    const def = SPELL_DEFINITIONS[spell];
    this.addPopup(0, Math.max(3.5, this.towerTopY + 1.5), def.name, def.color);
    this.events.onSpellCast?.(this.id, spell, this.id);
    return true;
  }

  castDarkSpellOn(targetLane: LaneWorld): boolean {
    if (!this.darkSpell || this.isFinished || this.isEliminated) return false;
    const spell = this.darkSpell;
    this.darkSpell = null;
    this.wizardMood = 'cast';
    this.wizardAnimTimer = 1.1;

    targetLane.receiveDarkCurse(spell, this.player.name);
    this.events.onSpellCast?.(this.id, spell, targetLane.id);
    return true;
  }

  receiveDarkCurse(spell: DarkSpellId, casterName: string): void {
    if (this.isFinished || this.isEliminated) return;
    if (this.comebackTimer > 0) {
      this.addPopup(0, Math.max(3, this.towerTopY + 1.5), 'Kalkan!', '#4ade80', 'Lanet engellendi');
      this.spawnRing(0, Math.max(2, this.towerTopY), '#4ade80');
      return;
    }
    this.screenShake = Math.max(this.screenShake, 0.45);
    this.wizardMood = 'panic';
    this.wizardAnimTimer = 1.4;

    switch (spell) {
      case 'giant':
        this.modifierQueue.unshift('giant');
        break;
      case 'ice':
        this.modifierQueue.unshift('ice', 'ice');
        break;
      case 'fog':
        this.fogTimer = Math.max(this.fogTimer, 11.0);
        break;
      case 'padlock':
        this.modifierQueue.unshift('no_rotate', 'no_rotate');
        break;
      case 'meteor':
        this.modifierQueue.unshift('meteor');
        break;
      case 'vortex':
        this.vortexTimer = Math.max(this.vortexTimer, 7.5);
        break;
      case 'quake': {
        this.screenShake = 0.85;
        this.addSpellBeam(-3.5, 0, 3.5, 0, '#f97316', 'quake', 0.65);
        this.spawnRing(0, 0.2, '#f97316');
        const dir = this.random() < 0.5 ? -1 : 1;
        for (const b of this.bricks) {
          if (b.isActive || b.modifier === 'stone' || b.hasIvy) continue;
          const mass = b.body.getMass();
          b.body.applyLinearImpulse(
            new planck.Vec2(dir * mass * 1.15, mass * 0.9),
            b.body.getWorldCenter(),
            true
          );
        }
        break;
      }
    }

    const def = SPELL_DEFINITIONS[spell];
    this.addPopup(
      0,
      Math.max(4, this.towerTopY + 1.8),
      `${def.name}!`,
      def.color,
      `${casterName} gönderdi`
    );
    this.spawnSparks(0, Math.max(3, this.towerTopY + 1), def.color, 22);
  }

  private summonExtraPlatforms(duration: number): void {
    this.removeExtraPlatforms();
    this.extraPlatformTimer = duration;
    const halfBase = PHYSICS.DEFAULT_BASE_WIDTH / 2;
    const extWidth = 2.0; // Exact 2.0m integer extension [-5,-3] and [+3,+5]!
    const extHeight = 0.5;

    for (const side of [-1, 1]) {
      const cx = side * (halfBase + extWidth / 2);
      const cy = -extHeight / 2;
      const body = this.world.createBody({
        type: 'static',
        position: new planck.Vec2(cx, cy),
      });
      body.createFixture({
        shape: new planck.Box(extWidth / 2, extHeight / 2),
        friction: 0.85,
        restitution: 0.01,
      });
      body.setUserData({ kind: 'platform' });
      this.extraPlatformBodies.push(body);
      this.spawnSparks(cx, 0, '#38bdf8', 14);
    }
  }

  private removeExtraPlatforms(): void {
    for (const b of this.extraPlatformBodies) {
      this.world.destroyBody(b);
    }
    this.extraPlatformBodies = [];
    this.extraPlatformTimer = 0;
  }

  addPopup(x: number, y: number, text: string, color: string, subtext?: string): void {
    this.popups.push({
      x,
      y,
      text,
      subtext,
      color,
      life: 1.65,
      maxLife: 1.65,
    });
  }

  private spawnRing(x: number, y: number, color: string): void {
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 0.35,
      color,
      alpha: 0.95,
      life: 0.45,
      maxLife: 0.45,
      gravity: 0,
      shape: 'ring',
      rotation: 0,
      vRot: 0,
    });
  }

  private spawnLandingDust(x: number, y: number, piece: BrickEntity): void {
    const color =
      piece.modifier === 'ice'
        ? '#bae6fd'
        : piece.modifier === 'stone'
          ? '#cbd5e1'
          : TETROMINO_PALETTES[piece.type].light;
    for (let i = 0; i < 9; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 1.2,
        y,
        vx: side * (0.8 + Math.random() * 2.2),
        vy: 0.4 + Math.random() * 1.6,
        size: 0.1 + Math.random() * 0.11,
        color,
        alpha: 0.85,
        life: 0.42 + Math.random() * 0.2,
        maxLife: 0.62,
        gravity: -4.5,
        shape: piece.modifier === 'ice' ? 'snowflake' : 'circle',
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 6,
      });
    }
  }

  private spawnLeavesBurst(x: number, y: number): void {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + Math.random() * 0.3;
      const sp = 1.4 + Math.random() * 2.6;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp + 1.0,
        size: 0.16,
        color: i % 2 === 0 ? '#4ade80' : '#86efac',
        alpha: 1,
        life: 0.75,
        maxLife: 0.75,
        gravity: -4.0,
        shape: 'leaf',
        rotation: a,
        vRot: (Math.random() - 0.5) * 8,
      });
    }
  }

  private spawnSplash(x: number, y: number): void {
    this.spawnRing(x, y, '#7dd3fc');
    for (let i = 0; i < 22; i++) {
      const vx = (Math.random() - 0.5) * 4.8;
      const vy = 3.2 + Math.random() * 5.5;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 0.8,
        y,
        vx,
        vy,
        size: 0.11 + Math.random() * 0.12,
        color: i % 3 === 0 ? '#e0f2fe' : '#38bdf8',
        alpha: 0.95,
        life: 0.7 + Math.random() * 0.3,
        maxLife: 1.0,
        gravity: -14.0,
        shape: 'drop',
        rotation: 0,
        vRot: 0,
      });
    }
  }

  spawnSparks(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 4.5;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: 0.12 + Math.random() * 0.1,
        color,
        alpha: 1,
        life: 0.55 + Math.random() * 0.25,
        maxLife: 0.8,
        gravity: -2.0,
        shape: 'spark',
        rotation: a,
        vRot: (Math.random() - 0.5) * 10,
      });
    }
  }

  private updateParticles(dt: number): void {
    if (this.dashCooldown > 0) this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    for (const b of this.bricks) {
      if (b.squash > 0) b.squash = Math.max(0, b.squash - dt * 5.5);
    }
    for (let i = this.sinking.length - 1; i >= 0; i--) {
      const s = this.sinking[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.sinking.splice(i, 1);
        continue;
      }
      // Water drag: the brick loses its fall speed quickly, then drifts down
      s.vy += (-1.1 - s.vy) * Math.min(1, dt * 5);
      s.vx *= 1 - Math.min(1, dt * 2);
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.angle += s.omega * dt;
    }
    for (let i = this.dashTrails.length - 1; i >= 0; i--) {
      this.dashTrails[i].life -= dt;
      if (this.dashTrails[i].life <= 0) this.dashTrails.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      if (p.shape === 'ring') {
        p.size += dt * 4.2;
      } else {
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rotation += p.vRot * dt;
      }
      p.alpha = Math.max(0, p.life / p.maxLife);
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life -= dt;
      if (pop.life <= 0) {
        this.popups.splice(i, 1);
        continue;
      }
      pop.y += dt * 0.9;
    }

    for (let i = this.spellBeams.length - 1; i >= 0; i--) {
      this.spellBeams[i].life -= dt;
      if (this.spellBeams[i].life <= 0) {
        this.spellBeams.splice(i, 1);
      }
    }
  }

  private addSpellBeam(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    color: string,
    kind: SpellBeamFX['kind'],
    duration: number
  ): void {
    this.spellBeams.push({
      fromX,
      fromY,
      toX,
      toY,
      color,
      kind,
      life: duration,
      maxLife: duration,
    });
  }

  // =========================================================================
  // High-Performance Quantized PvP Network Serialization & 120Hz Interpolation
  // =========================================================================

  exportNetworkSnapshot(): LaneSnapshot {
    const packedBricks: PackedBrick[] = new Array(this.bricks.length);
    for (let i = 0; i < this.bricks.length; i++) {
      const b = this.bricks[i];
      const p = b.body.getPosition();
      const flags = (b.isActive ? 1 : 0) | (b.hasIvy ? 2 : 0);
      packedBricks[i] = [
        b.id,
        encodeType(b.type),
        encodeModifier(b.modifier),
        Math.round(b.scale * 100),
        Math.round(p.x * 100),
        Math.round(p.y * 100),
        Math.round(b.body.getAngle() * 1000),
        flags,
      ];
    }

    const statusBits =
      (this.isFinished ? 1 : 0) |
      (this.isEliminated ? 2 : 0) |
      (this.isShielded ? 4 : 0) |
      (this.chronoTimer > 0 ? 8 : 0) |
      (this.magnetTimer > 0 ? 16 : 0) |
      (this.vortexTimer > 0 ? 32 : 0) |
      (this.fogTimer > 0 ? 64 : 0) |
      (this.extraPlatformTimer > 0 ? 128 : 0);

    return {
      laneId: this.id,
      t: Math.round(performance.now()),
      topYQ: Math.round(this.settledTopY * 10),
      hearts: this.hearts,
      placed: this.bricksPlaced,
      lost: this.bricksLost,
      crystals: this.crystalsCollected,
      stage: this.scalesStage,
      laserYQ: Math.round(this.laserY * 10),
      holdIdx: this.holdType ? encodeType(this.holdType) : -1,
      nextIdxs: this.nextPieces.slice(0, 2).map(encodeType),
      lightIdx: encodeLightSpell(this.lightSpell),
      darkIdx: encodeDarkSpell(this.darkSpell),
      beamAngQ: this.scalesBeamBody ? Math.round(this.scalesBeamBody.getAngle() * 1000) : 0,
      statusBits,
      finishTimerQ: Math.round(this.finishHoldTimer * 100),
      targetXQ: Math.round(this.targetX * 100),
      targetAngQ: Math.round(this.targetAngle * 1000),
      gems:
        this.mode === 'scales'
          ? this.crystals
              .filter((c) => !c.collected)
              .map((c) => [
                c.id,
                Math.round(c.x * 100),
                Math.round(c.y * 100),
                CRYSTAL_KINDS.indexOf(c.kind),
              ])
          : undefined,
      bricks: packedBricks,
    };
  }

  applyNetworkSnapshot(snap: LaneSnapshot): void {
    this.settledTopY = snap.topYQ / 10;
    this.towerTopY = this.settledTopY;
    this.hearts = snap.hearts;
    this.bricksPlaced = snap.placed;
    this.bricksLost = snap.lost;
    this.crystalsCollected = snap.crystals;
    this.scalesStage = snap.stage;
    this.laserY = snap.laserYQ / 10;
    this.targetLaserY = this.laserY;
    if (this.settledTopY > this.endlessPeakHeight) this.endlessPeakHeight = this.settledTopY;
    this.puzzleScore = snap.bricks.reduce((n, b) => n + (b[7] & 1 ? 0 : 1), 0);
    this.holdType = snap.holdIdx >= 0 ? decodeType(snap.holdIdx) : null;
    this.nextPieces = snap.nextIdxs.map(decodeType);
    const light = decodeLightSpell(snap.lightIdx);
    const dark = decodeDarkSpell(snap.darkIdx);
    if ((this.lightSpell && !light) || (this.darkSpell && !dark)) {
      this.wizardMood = 'cast';
      this.wizardAnimTimer = 1.1;
    }
    this.lightSpell = light;
    this.darkSpell = dark;
    this.finishHoldTimer = snap.finishTimerQ / 100;
    this.targetX = snap.targetXQ / 100;
    this.targetAngle = snap.targetAngQ / 1000;

    if (snap.statusBits & 4) this.comebackTimer = Math.max(this.comebackTimer, 1.0);
    if (snap.statusBits & 8) this.chronoTimer = Math.max(this.chronoTimer, 0.5);
    if (snap.statusBits & 16) this.magnetTimer = Math.max(this.magnetTimer, 0.5);
    if (snap.statusBits & 32) this.vortexTimer = Math.max(this.vortexTimer, 0.5);
    if (snap.statusBits & 64) this.fogTimer = Math.max(this.fogTimer, 0.5);
    const hasExtra = (snap.statusBits & 128) !== 0;
    if (hasExtra && this.extraPlatformBodies.length === 0) this.summonExtraPlatforms(28);
    else if (!hasExtra && this.extraPlatformBodies.length > 0) this.removeExtraPlatforms();

    if (snap.gems) {
      const live = new Set(snap.gems.map((g) => g[0]));
      for (const c of this.crystals) {
        if (!live.has(c.id) && c.y < this.towerTopY + 2) this.spawnSparks(c.x, c.y, '#fde047', 12);
      }
      const phases = new Map(this.crystals.map((c) => [c.id, c.phase]));
      this.crystals = snap.gems.map(([id, x, y, kind]) => ({
        id,
        x: x / 100,
        y: y / 100,
        radius: 0.46,
        kind: CRYSTAL_KINDS[kind] ?? 'mana',
        collected: false,
        touchTimer: 0,
        phase: phases.get(id) ?? id,
      }));
    }

    const frame: RemoteFrame = { t: snap.t, beam: snap.beamAngQ / 1000, bricks: new Map() };

    const seenIds = new Set<number>();
    const existingById = new Map<number, BrickEntity>();
    for (const b of this.bricks) existingById.set(b.id, b);

    this.activePiece = null;

    for (const tuple of snap.bricks) {
      const [id, typeIdx, modIdx, qScale, qx, qy, qAngle, flags] = tuple;
      seenIds.add(id);
      const tx = qx / 100;
      const ty = qy / 100;
      const tang = qAngle / 1000;
      const scale = qScale / 100;
      const type = decodeType(typeIdx);
      const mod = decodeModifier(modIdx);
      const isActive = (flags & 1) !== 0;
      const hasIvy = (flags & 2) !== 0;

      frame.bricks.set(id, [tx, ty, tang]);

      let ent = existingById.get(id);
      if (!ent) {
        const body = this.world.createBody({
          type: 'kinematic',
          position: new planck.Vec2(tx, ty),
          angle: tang,
        });
        const cells = TETROMINO_CELLS[type];
        const localVertsCache = cells.map(([cx, cy]) =>
          this.createChamferedCellVertices(cx * scale, cy * scale, scale)
        );
        ent = {
          id,
          type,
          modifier: mod,
          scale,
          targetDensity: 1,
          body,
          cells,
          localVertsCache,
          isActive,
          landedAge: isActive ? 0 : 1,
          hasIvy,
          squash: 0,
          prevX: tx,
          prevY: ty,
          prevAngle: tang,
        };
        this.bricks.push(ent);
      } else {
        ent.modifier = mod;
        if (ent.isActive && !isActive) {
          ent.squash = 0.7;
          this.spawnLandingDust(tx, ty - 0.4, ent);
          this.events.onLand?.(this.id, 0.6, mod);
        }
        ent.isActive = isActive;
        ent.hasIvy = hasIvy;
      }

      if (isActive) this.activePiece = ent;
    }

    for (let i = this.bricks.length - 1; i >= 0; i--) {
      const b = this.bricks[i];
      if (!seenIds.has(b.id)) {
        const p = b.body.getPosition();
        if (p.y < PHYSICS.WATER_SURFACE_Y + 1.8) {
          this.sinkBrick(b);
          this.spawnSplash(p.x, PHYSICS.WATER_SURFACE_Y);
          this.events.onSplash?.(this.id, p.x);
        }
        this.destroyBrickAtIndex(i);
      }
    }

    if (this.remoteFrames.length === 0) this.remoteClock = frame.t;
    this.remoteFrames.push(frame);
    if (this.remoteFrames.length > 20) this.remoteFrames.shift();
    this.remoteFrameAge = 0;
  }

  private stepRemoteInterpolation(dt: number): void {
    const frames = this.remoteFrames;
    if (frames.length > 0) {
      const ms = dt * 1000;
      this.remoteFrameAge += ms;
      const ideal = frames[frames.length - 1].t + this.remoteFrameAge - PHYSICS.REMOTE_DELAY_MS;
      const drift = ideal - this.remoteClock;
      if (Math.abs(drift) > 400) this.remoteClock = ideal;
      else this.remoteClock += ms + drift * 0.03;

      while (frames.length > 2 && frames[1].t <= this.remoteClock) frames.shift();
      const from = frames[0];
      const to = frames[1] ?? from;
      const span = to.t - from.t;
      const k = span > 0 ? Math.max(0, Math.min(1, (this.remoteClock - from.t) / span)) : 1;

      for (const b of this.bricks) {
        const next = to.bricks.get(b.id);
        const prev = from.bricks.get(b.id) ?? next;
        if (!prev) continue;
        const end = next ?? prev;
        this.scratchVel.set(prev[0] + (end[0] - prev[0]) * k, prev[1] + (end[1] - prev[1]) * k);
        b.body.setPosition(this.scratchVel);
        b.body.setAngle(prev[2] + (end[2] - prev[2]) * k);
      }
      this.scalesBeamBody?.setAngle(from.beam + (to.beam - from.beam) * k);
    }

    const desiredCamY =
      this.mode === 'puzzle'
        ? Math.max(3.6, this.laserY * 0.65 + 1.4)
        : Math.max(6.0, this.settledTopY + 4.2);
    this.cameraY += (desiredCamY - this.cameraY) * Math.min(1, dt * 3.6);
  }
}
