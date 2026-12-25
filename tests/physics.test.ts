import * as planck from 'planck';
import { WizardAI } from '../src/ai/WizardAI';
import { PHYSICS } from '../src/constants';
import { PUZZLE_LEVELS } from '../src/levels/PuzzleLevels';
import { buildScalesBeamSegments, buildTerrainSegments } from '../src/levels/TerrainPresets';
import { LaneWorld } from '../src/physics/LaneWorld';
import { PlatformSegment, PlayerSlotConfig, TerrainArchetype } from '../src/types';

type PuzzlePieces = (typeof PUZZLE_LEVELS)[number]['pieces'];

function assert(cond: boolean, message: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

function verifyIntegerGridSegments(segments: PlatformSegment[], label: string): void {
  for (const s of segments) {
    if (s.angle) continue;
    const left = s.x - s.width / 2;
    const right = s.x + s.width / 2;
    assert(
      Math.abs(left - Math.round(left)) < 1e-6 && Math.abs(right - Math.round(right)) < 1e-6,
      `${label}: segment [${left}, ${right}] must lie on exact 1.0m integer grid!`
    );
    assert(
      Math.abs(s.y * 2 - Math.round(s.y * 2)) < 1e-6,
      `${label}: topY (${s.y}) must lie on exact 0.5m grid!`
    );
  }
}

const dummyHuman: PlayerSlotConfig = {
  id: 0,
  name: 'Test Wizard',
  isHuman: true,
  controlScheme: 'p1_hybrid',
  wizardId: 'azure',
};

const dummyAI: PlayerSlotConfig = {
  id: 1,
  name: 'AI Wizard',
  isHuman: false,
  controlScheme: 'ai',
  wizardId: 'ember',
  aiDifficulty: 'hard',
};

console.log('1. Verifying 100% exact 1.0m integer-grid terrain & zero-gap slotting even under wind...');
{
  const archetypes: TerrainArchetype[] = [
    'varied',
    'race_anchors',
    'classic',
    'battlements',
    'steps',
    'cradle',
  ];
  for (let seed = 0; seed < 8; seed++) {
    for (const arch of archetypes) {
      const raceSegs = buildTerrainSegments(arch, seed, 'race');
      verifyIntegerGridSegments(raceSegs, `Race(${arch}, seed=${seed})`);
      if (arch === 'varied' || arch === 'race_anchors') {
        const hasFullBase = raceSegs.some((s) => !s.isTooth && s.width >= 6);
        const teethCount = raceSegs.filter((s) => s.isTooth).length;
        assert(hasFullBase && teethCount <= 2, 'Race terrain must be gap-free 6m flat base with <=2 anchors');
      }
    }
  }
  verifyIntegerGridSegments(buildScalesBeamSegments(), 'ScalesBeam');
  for (const lvl of PUZZLE_LEVELS) {
    verifyIntegerGridSegments(lvl.platforms, `Puzzle(${lvl.id})`);
    assert(
      Math.abs(lvl.laserY - Math.round(lvl.laserY)) < 1e-6,
      `Puzzle(${lvl.id}) laserY (${lvl.laserY}) must be an exact whole-block integer!`
    );
    for (const seg of lvl.platforms) {
      assert(
        Math.abs(seg.y - Math.round(seg.y)) < 1e-6,
        `Puzzle(${lvl.id}) platform topY (${seg.y}) must be an exact whole-block integer!`
      );
    }
  }

  // Verify Puzzle 1 default un-rotated first piece drop NEVER burns prematurely!
  {
    const p1 = new LaneWorld(0, dummyHuman, 'puzzle', 101, {
      raceTargetHeight: 10,
      survivalQuota: 10,
      puzzleLevel: PUZZLE_LEVELS[0],
    });
    while (!p1.activePiece) p1.step(PHYSICS.FIXED_DT);
    p1.setFastDrop(true);
    for (let i = 0; i < 480; i++) p1.step(PHYSICS.FIXED_DT);
    assert(
      p1.bricksPlaced >= 1 && !p1.isEliminated && !p1.laserZapping,
      'Dropping first block on Puzzle 1 must NOT trigger premature laser burn!'
    );
  }

  // Puzzle 1 has exact 1.0m socket at [0, +1] (center x = +0.5, shoulders at [-3, 0] and [+1, +3], top y = 0.5)
  const pLane = new LaneWorld(0, dummyHuman, 'puzzle', 101, {
    raceTargetHeight: 10,
    survivalQuota: 10,
    puzzleLevel: PUZZLE_LEVELS[0],
  });
  pLane.windForce = 2.2; // Strong wind must NOT drift controlled active piece off the 0.5m grid!

  while (!pLane.activePiece) pLane.step(PHYSICS.FIXED_DT);
  // First piece is 'T'; rotate 180 deg so stem points down, step +0.5m right -> center x = +0.5m!
  pLane.rotate(1);
  pLane.rotate(1);
  pLane.moveHorizontal(1, false); // targetX = +0.5m -> stem occupies [0.0, +1.0]!
  pLane.setFastDrop(true);

  for (let i = 0; i < 360 && pLane.bricksPlaced === 0; i++) {
    pLane.step(PHYSICS.FIXED_DT);
  }
  for (let i = 0; i < 40; i++) pLane.step(PHYSICS.FIXED_DT);

  const landedPos = pLane.bricks[0].body.getPosition();
  assert(
    Math.abs(landedPos.x - 0.5) < 0.025,
    `T-piece must land flush at x=0.50m with zero wind offset! Got x=${landedPos.x.toFixed(4)}`
  );
  assert(
    pLane.towerTopY < 2.15,
    `T-stem must drop all the way inside [0, +1] socket (shoulders at y=1.0 -> crossbar top at y=2.0)! Got topY=${pLane.towerTopY.toFixed(2)}m`
  );

  // --- Arcane Dash: slides flush against the landed T crossbar (left edge at x = -1.0) ---
  {
    while (!pLane.activePiece) pLane.step(PHYSICS.FIXED_DT);
    const ap = pLane.activePiece!;
    // Measure piece extents (rotation 0)
    let minCx = 99;
    let maxCx = -99;
    let minCy = 99;
    for (const [cx, cy] of ap.cells) {
      minCx = Math.min(minCx, cx - 0.5);
      maxCx = Math.max(maxCx, cx + 0.5);
      minCy = Math.min(minCy, cy - 0.5);
    }
    // Hover the piece so its bottom sits 0.1m above the left shoulder (y=1.0) => overlaps crossbar height band [1,2]
    const hoverY = 1.1 - minCy;
    const startX = -6.0 - minCx; // left edge at x = -6 (beyond island)
    const body = ap.body;
    body.setPosition({ x: startX, y: hoverY } as never);
    pLane.targetX = startX;
    const crossbarLeft = pLane.bricks[0].body.getPosition().x - 1.5;

    const moved = pLane.dash(1);
    const afterX = body.getPosition().x;
    const rightEdge = afterX + maxCx;
    assert(moved, 'Dash must move the active piece when the path is clear');
    assert(
      Math.abs(afterX - startX) <= PHYSICS.DASH_MAX_DISTANCE + 1e-6,
      `Dash must respect DASH_MAX_DISTANCE (moved ${(afterX - startX).toFixed(2)}m)`
    );
    // With 4m max from x=-6 the piece either stops flush at the crossbar or at max distance before it
    assert(
      rightEdge <= crossbarLeft + 0.02,
      `Dash must NEVER penetrate the obstacle! rightEdge=${rightEdge.toFixed(3)} crossbarLeft=${crossbarLeft.toFixed(3)}`
    );
    // Second dash (after cooldown) must end exactly flush (<= 0.5m grid gap) against the crossbar
    pLane.dashCooldown = 0;
    body.setPosition({ x: afterX, y: hoverY } as never);
    pLane.dash(1);
    const flushEdge = body.getPosition().x + maxCx;
    assert(
      crossbarLeft - flushEdge < 0.03 && crossbarLeft - flushEdge > -0.02,
      `Dash must stop FLUSH against the crossbar! gap=${(crossbarLeft - flushEdge).toFixed(3)}m`
    );
    pLane.dashCooldown = 0;
    assert(pLane.dash(1) === false, 'Dashing again while already flush must be a no-op');
  }
}

console.log('1b. Verifying Puzzle Ivy is NEVER auto-applied without pressing [E]...');
{
  const lane = new LaneWorld(0, dummyHuman, 'puzzle', 77, {
    raceTargetHeight: 10,
    survivalQuota: 10,
    puzzleLevel: PUZZLE_LEVELS[0],
  });
  let ivySpawns = 0;
  let seenIds = new Set<number>();
  for (let i = 0; i < 120 * 40; i++) {
    lane.step(PHYSICS.FIXED_DT);
    const ap = lane.activePiece;
    if (ap && !seenIds.has(ap.id)) {
      seenIds.add(ap.id);
      if (ap.modifier === 'ivy_seed') ivySpawns++;
      lane.setFastDrop(true);
    }
    if (lane.isEliminated) break;
  }
  seenIds = new Set();
  assert(ivySpawns === 0, `Puzzle pieces must not be silently ivy-blessed (got ${ivySpawns})`);
}

console.log('2. Testing Authentic Puzzle Mechanics: Casual Ivy, Laser Lowering on drop, and Block Incineration...');
{
  let laserLowered = false;
  let laserZapped = false;
  const pLane = new LaneWorld(0, dummyHuman, 'puzzle', 303, {
    raceTargetHeight: 10,
    survivalQuota: 10,
    puzzleLevel: PUZZLE_LEVELS[1], // Level 2: laserY = 4.3m
    events: {
      onLaserLower: () => {
        laserLowered = true;
      },
      onLaserZap: () => {
        laserZapped = true;
      },
    },
  });

  assert(pLane.lightSpell === 'ivy', 'Puzzle mode must start with Casual Ivy spell ready');
  const startLaser = pLane.laserY;

  // Drop first piece intentionally into the sea (far right x = +7.0m)
  while (!pLane.activePiece) pLane.step(PHYSICS.FIXED_DT);
  for (let m = 0; m < 14; m++) pLane.moveHorizontal(1, false);
  pLane.setFastDrop(true);
  for (let i = 0; i < 480 && pLane.bricksLost === 0; i++) {
    pLane.step(PHYSICS.FIXED_DT);
  }

  assert(!pLane.isEliminated, 'Dropping 1 brick in Puzzle mode must NOT immediately eliminate player!');
  assert(
    laserLowered && Math.abs(pLane.targetLaserY - (startLaser - PHYSICS.PUZZLE_LASER_DROP_STEP)) < 1e-5,
    'Dropping a brick into water must lower targetLaserY!'
  );

  // Now stack tall bricks at x=0 until a brick exceeds the lowered laser by > PUZZLE_BURN_THRESHOLD and gets burned/destroyed!
  for (let pieceNum = 0; pieceNum < 4 && !laserZapped; pieceNum++) {
    while (!pLane.activePiece && !pLane.isEliminated) pLane.step(PHYSICS.FIXED_DT);
    if (!pLane.activePiece) break;
    pLane.rotate(1);
    pLane.setFastDrop(true);
    const prevPlaced = pLane.bricksPlaced;
    for (let i = 0; i < 450 && pLane.bricksPlaced === prevPlaced && !laserZapped; i++) {
      pLane.step(PHYSICS.FIXED_DT);
    }
    for (let i = 0; i < 140 && !laserZapped; i++) {
      pLane.step(PHYSICS.FIXED_DT);
    }
  }
  // If not yet exceeding laser, drop bricks into water to lower laser onto the placed tower!
  while (!laserZapped && !pLane.isEliminated) {
    while (!pLane.activePiece) pLane.step(PHYSICS.FIXED_DT);
    for (let m = 0; m < 14; m++) pLane.moveHorizontal(1, false);
    pLane.setFastDrop(true);
    const prevLost = pLane.bricksLost;
    for (let i = 0; i < 480 && pLane.bricksLost === prevLost && !laserZapped; i++) {
      pLane.step(PHYSICS.FIXED_DT);
    }
    for (let i = 0; i < 200 && !laserZapped; i++) {
      pLane.step(PHYSICS.FIXED_DT);
    }
  }

  assert(
    laserZapped && pLane.isEliminated,
    'Laser lowering onto placed bricks must incinerate offending brick and end puzzle run!'
  );
  // Surviving bricks should still remain while the burned top brick was destroyed!
  assert(
    pLane.bricks.length < pLane.bricksPlaced,
    'Burned brick must be vaporized/destroyed on laser zap!'
  );
}

console.log('3. Testing Multi-Lane Puzzle AI competition (AI stays below laser & weaves horizontally)...');
{
  const aiPuzzleLane = new LaneWorld(1, dummyAI, 'puzzle', 808, {
    raceTargetHeight: 10,
    survivalQuota: 10,
    puzzleLevel: PUZZLE_LEVELS[0],
  });
  const ai = new WizardAI(aiPuzzleLane, 'hard');
  for (let t = 0; t < 1800 && !aiPuzzleLane.isEliminated; t++) {
    ai.update(PHYSICS.FIXED_DT, [aiPuzzleLane]);
    aiPuzzleLane.step(PHYSICS.FIXED_DT);
  }
  assert(
    aiPuzzleLane.puzzleScore >= 3,
    `Puzzle AI should place multiple bricks horizontally below laser (got ${aiPuzzleLane.puzzleScore})`
  );
}

console.log('4. Testing Endless Mode (5m blessings, progressive speed acceleration, altitude wind)...');
{
  let milestoneHit = false;
  const eLane = new LaneWorld(0, dummyAI, 'endless', 2030, {
    terrain: 'race_anchors',
    raceTargetHeight: 30,
    survivalQuota: 50,
    endlessBestRecord: 12.5,
    events: {
      onMilestone: () => {
        milestoneHit = true;
      },
    },
  });
  const ai = new WizardAI(eLane, 'hard');
  for (let t = 0; t < 2600; t++) {
    ai.update(PHYSICS.FIXED_DT, [eLane]);
    eLane.step(PHYSICS.FIXED_DT);
    if (milestoneHit) break;
  }
  assert(milestoneHit, `Endless AI should climb past 5.0m blessing milestone (reached ${eLane.endlessPeakHeight.toFixed(2)}m)`);
  assert(eLane.endlessSpeedMultiplier > 1.1, 'Endless fall speed multiplier must escalate with height');
}

console.log('5. Testing Extended 4-Stage Kristal Terazisi (5 hearts, stage transition, +2 chaos crystal)...');
{
  const sLane = new LaneWorld(0, dummyHuman, 'scales', 4040, {
    raceTargetHeight: 20,
    survivalQuota: 20,
    scalesCrystalQuota: 26,
  });
  assert(sLane.hearts === 5, 'Extended Crystal Scales must start with 5 hearts');

  while (!sLane.activePiece) sLane.step(PHYSICS.FIXED_DT);
  sLane.setFastDrop(true);
  for (let i = 0; i < 420 && sLane.bricksPlaced === 0; i++) {
    sLane.step(PHYSICS.FIXED_DT);
  }

  // Simulate harvesting 6 crystals to trigger Stage 2 upgrade & Chaos crystal (+2)!
  const bPos = sLane.bricks[0].body.getPosition();
  sLane.crystalsCollected = 5;
  for (const cr of sLane.crystals) cr.y = 60;
  sLane.crystals[0].kind = 'chaos';
  sLane.crystals[0].x = bPos.x;
  sLane.crystals[0].y = bPos.y;
  for (let i = 0; i < 40; i++) sLane.step(PHYSICS.FIXED_DT);

  assert(sLane.crystalsCollected === 7, 'Chaos crystal must grant +2 crystal progress (5 -> 7)');
  assert(sLane.scalesStage === 2, 'Reaching >=6 crystals must advance Scales mode to Stage 2');
}

console.log('6. Testing Race comeback (Son Umut) + anti-abuse guards...');
{
  const mk = () => {
    const l = new LaneWorld(0, dummyHuman, 'race', 99, { raceTargetHeight: 30, survivalQuota: 10 });
    return l as unknown as Record<string, unknown> & LaneWorld;
  };
  const priv = (l: LaneWorld) => l as unknown as Record<string, number | boolean>;

  // Legit collapse: verified peak, 2 bricks lost, played 3 bricks since, rival far ahead
  const a = mk();
  priv(a).validPeak = 10; priv(a).lostAtPeak = 0; a.bricksLost = 3;
  a.settledTopY = 3; a.rivalMaxHeight = 12;
  (a as unknown as { updateComeback(d: number): void }).updateComeback(0.01);
  assert(priv(a).collapsed === true, 'Real collapse must be detected');
  priv(a).placedSinceCollapse = 3; priv(a).timeSincePlace = 2;
  (a as unknown as { updateComeback(d: number): void }).updateComeback(0.01);
  assert(a.comebackTimer > 0 && a.isShielded, 'Active player after real collapse gets buff + shield');

  // Abuse 1: waiting without placing -> no buff
  const b = mk();
  priv(b).collapsed = true; priv(b).validPeak = 10; priv(b).placedSinceCollapse = 3; priv(b).timeSincePlace = 20;
  b.settledTopY = 3; b.rivalMaxHeight = 12;
  (b as unknown as { updateComeback(d: number): void }).updateComeback(0.01);
  assert(b.comebackTimer === 0, 'Stalling must not earn a buff');

  // Abuse 2: thin tower (1 brick, 4m) never becomes a verified peak
  const c = mk();
  c.settledTopY = 8; // no bricks present -> not dense
  for (let i = 0; i < 400; i++) (c as unknown as { updateComeback(d: number): void }).updateComeback(0.01);
  assert(priv(c).validPeak === 0, 'Thin/low-brick tower must not set a verified peak');

  // Abuse 3: charges cap & cooldown
  const d = mk();
  priv(d).collapsed = true; priv(d).validPeak = 10; priv(d).placedSinceCollapse = 3; priv(d).timeSincePlace = 1;
  d.settledTopY = 3; d.rivalMaxHeight = 12;
  (d as unknown as { updateComeback(d: number): void }).updateComeback(0.01);
  const first = d.comebackTimer;
  priv(d).collapsed = true; priv(d).placedSinceCollapse = 3; priv(d).timeSincePlace = 1; d.comebackTimer = 0;
  (d as unknown as { updateComeback(d: number): void }).updateComeback(0.01);
  assert(first > 0 && d.comebackTimer === 0, 'Cooldown must block immediate second buff');
}

console.log('7. Testing Race Finish Countdown piece suspension (no falling bricks during 3s hold)...');
{
  let raceWon = false;
  const rLane = new LaneWorld(0, dummyAI, 'race', 2026, {
    terrain: 'classic',
    raceTargetHeight: 3.5, // Low finish line so 1-2 bricks trigger countdown quickly
    survivalQuota: 20,
    events: {
      onLaneWin: () => {
        raceWon = true;
      },
    },
  });
  const ai = new WizardAI(rLane, 'hard');

  let countdownSeenTicks = 0;
  for (let tick = 0; tick < 2400 && !raceWon; tick++) {
    ai.update(PHYSICS.FIXED_DT, [rLane]);
    rLane.step(PHYSICS.FIXED_DT);
    if (rLane.finishHoldTimer > 0 && !rLane.isFinished) {
      countdownSeenTicks++;
      assert(
        rLane.activePiece === null,
        'No falling piece may exist while Race Finish Countdown is active!'
      );
    }
  }
  assert(
    raceWon && countdownSeenTicks > 300,
    `Race countdown must run for 3s with zero falling pieces (ticks=${countdownSeenTicks})`
  );
}

console.log('8. Testing new signature spells (Spatula, Magnet, Chrono, Vortex, Quake) & PvP Snapshot Sync...');
{
  const laneLocal = new LaneWorld(0, dummyHuman, 'race', 5150, {
    terrain: 'classic',
    raceTargetHeight: 20,
    survivalQuota: 20,
  });
  while (!laneLocal.activePiece) laneLocal.step(PHYSICS.FIXED_DT);
  laneLocal.setFastDrop(true);
  for (let i = 0; i < 420 && laneLocal.bricksPlaced === 0; i++) {
    laneLocal.step(PHYSICS.FIXED_DT);
  }

  // Tilt the landed brick at 25 degrees (0.44 rad), then cast Golden Spatula!
  const brick = laneLocal.bricks[0];
  brick.body.setAngle(0.44);
  laneLocal.lightSpell = 'spatula';
  assert(laneLocal.castLightSpell(), 'Spatula cast must succeed');
  assert(
    Math.abs(brick.body.getAngle()) < 0.01,
    `Spatula must level tilted brick to 0 rad (got ${brick.body.getAngle()})`
  );
  assert(
    laneLocal.spellBeams.some((b) => b.kind === 'spatula'),
    'Spatula must spawn animated golden spatula FX'
  );

  // Test Vortex Mirror Curse (inverts Left/Right movement)
  while (!laneLocal.activePiece) laneLocal.step(PHYSICS.FIXED_DT);
  laneLocal.receiveDarkCurse('vortex', 'Rival');
  assert(laneLocal.vortexTimer > 7.0, 'Vortex timer must activate');
  const prevTargetX = laneLocal.targetX;
  laneLocal.moveHorizontal(1, false); // Pressing Right under Vortex must move Left (-0.5m)!
  assert(
    Math.abs(laneLocal.targetX - (prevTargetX - 0.5)) < 1e-6,
    'Vortex curse must invert horizontal movement direction'
  );

  // Test Chrono & Magnet
  laneLocal.lightSpell = 'chrono';
  laneLocal.castLightSpell();
  laneLocal.lightSpell = 'magnet';
  laneLocal.castLightSpell();
  assert(laneLocal.chronoTimer > 8.5 && laneLocal.magnetTimer > 9.5, 'Chrono & Magnet timers active');

  // Test Quantized PvP Snapshot Export -> Remote Lane Interpolation
  const snap = laneLocal.exportNetworkSnapshot();
  const remotePlayer: PlayerSlotConfig = {
    id: 1,
    name: 'Remote Rival',
    isHuman: true,
    isRemote: true,
    remotePeerId: 'peer_abc',
    controlScheme: 'remote',
    wizardId: 'ember',
  };
  const laneRemote = new LaneWorld(1, remotePlayer, 'race', 5150, {
    terrain: 'classic',
    raceTargetHeight: 20,
    survivalQuota: 20,
  });
  laneRemote.applyNetworkSnapshot(snap);
  for (let i = 0; i < 15; i++) laneRemote.step(PHYSICS.FIXED_DT);
  assert(
    laneRemote.bricks.length === laneLocal.bricks.length,
    'Remote PvP lane must mirror quantized brick entities cleanly'
  );
}

console.log('Touchdown, buffered input and rotation kick...');
{
  const newLane = () =>
    new LaneWorld(0, dummyHuman, 'race', 42, {
      terrain: 'classic',
      raceTargetHeight: 60,
      survivalQuota: 50,
    });
  const waitPiece = (l: LaneWorld) => {
    for (let i = 0; i < 600 && !l.activePiece; i++) l.step(PHYSICS.FIXED_DT);
    assert(l.activePiece !== null, 'A piece must spawn');
    return l.activePiece!;
  };

  // A fast drop must not hit the tower at full speed
  const lane = newLane();
  const first = waitPiece(lane);
  lane.targetX = 0;
  for (let i = 0; i < 2000 && lane.activePiece === first; i++) lane.step(PHYSICS.FIXED_DT);
  const second = waitPiece(lane);
  lane.targetX = 0;
  let peak = 0;
  for (let i = 0; i < 2000 && lane.activePiece === second; i++) {
    lane.setFastDrop(true);
    lane.step(PHYSICS.FIXED_DT);
    peak = Math.max(peak, first.body.getLinearVelocity().length());
  }
  assert(lane.activePiece !== second, 'The fast-dropped piece must land');
  assert(peak < 1.5, `Fast drop must not launch the brick below (peak ${peak.toFixed(2)} m/s)`);

  // Taps between two pieces carry over to the next piece
  assert(lane.activePiece === null, 'There must be a gap between pieces');
  lane.moveHorizontal(1);
  lane.rotate(1);
  const third = waitPiece(lane);
  assert(lane.targetX === 0.5, `Buffered move must apply (targetX ${lane.targetX})`);
  if (third.modifier !== 'no_rotate') {
    assert(lane.rotationQuarter === 1, 'Buffered rotation must apply');
  }

  // Turning a vertical bar flush against a wall slides it to a free column
  const kick = newLane();
  waitPiece(kick);
  const internals = kick as unknown as {
    pieceOverlapsAt: (p: unknown, x: number, y: number, a: number) => boolean;
  };
  internals.pieceOverlapsAt = (_p, x) => x < 0.5;
  kick.targetX = 0;
  kick.rotate(1);
  assert(kick.targetX === 0.5, 'Rotation must kick to the nearest free column');
}

console.log('Snug slots and ivy on flat sides...');
{
  const start = (pieces: PuzzlePieces) =>
    new LaneWorld(0, dummyHuman, 'puzzle', 5, {
      raceTargetHeight: 10,
      survivalQuota: 10,
      puzzleLevel: { ...PUZZLE_LEVELS[3], pieces },
    });
  const drop = (l: LaneWorld, turns: number, x: number, fast: boolean, ivy = false) => {
    while (!l.activePiece) l.step(PHYSICS.FIXED_DT);
    const piece = l.activePiece;
    if (ivy) piece.modifier = 'ivy_seed';
    for (let i = 0; i < turns; i++) l.rotate(1);
    for (let i = 0; i < 40 && Math.abs(l.targetX - x) > 0.01; i++) l.moveHorizontal(x > l.targetX ? 1 : -1, false);
    l.setFastDrop(fast);
    for (let i = 0; i < 1500 && l.activePiece === piece; i++) l.step(PHYSICS.FIXED_DT);
    for (let i = 0; i < 150; i++) l.step(PHYSICS.FIXED_DT);
    return piece;
  };

  for (const fast of [false, true]) {
    for (const neighbour of ['L', 'J'] as const) {
      for (const shift of [0, 0.01, -0.015, 0.03]) {
        // I bridges the gap, the neighbour leaves a one-cell slot, and the foot of J belongs in it
        const l = start(['I', neighbour, 'J', 'O', 'O']);
        drop(l, 0, -1, fast);
        const side = drop(l, 2, 3.5, fast).body;
        side.setPosition(new planck.Vec2(side.getPosition().x + shift, side.getPosition().y));
        const y = drop(l, 2, 0.5, fast).body.getPosition().y;
        assert(Math.abs(y - 1.5) < 0.08, `Block must reach the bottom of its slot (${neighbour}, ${shift}, fast=${fast}): y=${y.toFixed(2)}`);
      }
    }
    for (const type of ['J', 'L', 'T', 'S', 'O'] as const) {
      const l = start(['O', type, 'O', 'O']);
      drop(l, 0, 3, fast);
      const ivy = drop(l, 0, type === 'O' ? 5 : 5.5, fast, true);
      assert(l.bricks.includes(ivy) && l.vineBonds.some((v) => v.brickA === ivy), `Ivy ${type} must grip the flat side (fast=${fast})`);
      for (let i = 0; i < 360; i++) l.step(PHYSICS.FIXED_DT);
      assert(ivy.body.getPosition().y > -2.5, `Ivy ${type} must keep holding`);
    }
  }
  // With solid ground below, ivy still lands where the player puts it, next to a wall or not
  const l = start(['O', 'O', 'O', 'O']);
  const y = drop(l, 0, 2, false, true).body.getPosition().y;
  assert(Math.abs(y - 1) < 0.08, `Ivy must not stop beside a wall above the ground: y=${y.toFixed(2)}`);
}

console.log('✅ ALL V4 INTEGER-GRID, PUZZLE LASER-BURN, ENDLESS & EXTENDED SCALES TESTS PASSED!');
