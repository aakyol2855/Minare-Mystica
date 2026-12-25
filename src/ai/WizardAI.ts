import { BrickEntity, LaneWorld } from '../physics/LaneWorld';
import { Difficulty } from '../types';

interface AIPlan {
  pieceId: number;
  desiredRotation: number;
  desiredX: number;
}

export class WizardAI {
  private lane: LaneWorld;
  private difficulty: Difficulty;
  private plan: AIPlan | null = null;
  private actionTimer = 0;
  private spellTimer = 1.2;

  /** Routes a curse to its target (over the network when the target is an online rival) */
  private castDark: (target: LaneWorld) => void;

  constructor(
    lane: LaneWorld,
    difficulty: Difficulty,
    castDark: (target: LaneWorld) => void = (target) => lane.castDarkSpellOn(target)
  ) {
    this.castDark = castDark;
    this.lane = lane;
    this.difficulty = difficulty;
  }

  update(dt: number, allLanes: LaneWorld[]): void {
    if (this.lane.isFinished || this.lane.isEliminated) return;

    this.spellTimer -= dt;
    if (this.spellTimer <= 0) {
      this.spellTimer = this.difficulty === 'hard' ? 0.85 : this.difficulty === 'normal' ? 1.5 : 2.5;
      if (this.lane.lightSpell) {
        // In Puzzle mode, wait until at least 2 bricks placed so Ivy binds overhangs meaningfully
        if (this.lane.mode !== 'puzzle' || this.lane.bricksPlaced >= 2) {
          this.lane.castLightSpell();
        }
      } else if (this.lane.darkSpell) {
        const target = this.pickBestTarget(allLanes);
        if (target) {
          this.castDark(target);
        }
      }
    }

    const piece = this.lane.activePiece;
    if (!piece) {
      this.plan = null;
      this.lane.setFastDrop(false);
      return;
    }

    if (!this.plan || this.plan.pieceId !== piece.id) {
      this.plan = this.computeBestPlacement(piece);
      this.lane.setFastDrop(false);
    }

    this.actionTimer -= dt;
    if (this.actionTimer > 0) return;

    const stepDelay =
      this.difficulty === 'hard' ? 0.06 : this.difficulty === 'normal' ? 0.115 : 0.2;
    this.actionTimer = stepDelay;

    if (piece.modifier !== 'no_rotate') {
      const currentMod = ((this.lane.rotationQuarter % 4) + 4) % 4;
      const targetMod = ((this.plan.desiredRotation % 4) + 4) % 4;
      if (currentMod !== targetMod) {
        const diff = (targetMod - currentMod + 4) % 4;
        this.lane.rotate(diff === 3 ? -1 : 1);
        return;
      }
    }

    const dx = this.plan.desiredX - this.lane.targetX;
    if (Math.abs(dx) >= 0.24) {
      this.lane.moveHorizontal(dx > 0 ? 1 : -1, false);
      return;
    }

    const pos = piece.body.getPosition();
    const shouldDrop =
      this.difficulty === 'hard'
        ? pos.y > this.lane.towerTopY + 1.8
        : this.difficulty === 'normal'
          ? pos.y > this.lane.towerTopY + 3.2
          : false;
    this.lane.setFastDrop(shouldDrop);
  }

  private pickBestTarget(allLanes: LaneWorld[]): LaneWorld | null {
    const opponents = allLanes.filter(
      (l) => l.id !== this.lane.id && !l.isFinished && !l.isEliminated && !l.isShielded
    );
    if (opponents.length === 0) return null;
    if (this.lane.mode === 'scales') {
      opponents.sort((a, b) => b.crystalsCollected - a.crystalsCollected);
    } else if (this.lane.mode === 'puzzle') {
      opponents.sort((a, b) => b.puzzleScore - a.puzzleScore);
    } else {
      opponents.sort((a, b) => b.settledTopY - a.settledTopY);
    }
    return opponents[0];
  }

  private computeBestPlacement(piece: BrickEntity): AIPlan {
    const scanRange =
      this.lane.mode === 'puzzle' ? 5.5 : this.lane.mode === 'scales' ? 4.0 : 3.5;
    const step = 0.5;
    const cols: number[] = [];
    for (let x = -scanRange; x <= scanRange + 0.001; x += step) {
      cols.push(Math.round(x * 2) / 2);
    }

    const beamAngle = this.lane.scalesBeamBody ? this.lane.scalesBeamBody.getAngle() : 0;
    const heightMap = new Map<number, number>();

    for (const c of cols) {
      let h = -99;
      for (const plat of this.lane.platforms) {
        if (c >= plat.x - plat.width / 2 + 0.1 && c <= plat.x + plat.width / 2 - 0.1) {
          const tiltedY = plat.y + c * Math.sin(beamAngle);
          h = Math.max(h, tiltedY);
        }
      }
      if (this.lane.extraPlatformTimer > 0 && Math.abs(c) <= 5.0) {
        h = Math.max(h, 0);
      }
      heightMap.set(c, h);
    }

    for (const b of this.lane.bricks) {
      if (b.isActive) continue;
      for (let ci = 0; ci < b.localVertsCache.length; ci++) {
        const verts = b.localVertsCache[ci];
        let fMinX = 999;
        let fMaxX = -999;
        let fMaxY = -999;
        for (let vi = 0; vi < verts.length; vi++) {
          const wv = b.body.getWorldPoint(verts[vi]);
          if (wv.x < fMinX) fMinX = wv.x;
          if (wv.x > fMaxX) fMaxX = wv.x;
          if (wv.y > fMaxY) fMaxY = wv.y;
        }
        for (const c of cols) {
          if (c >= fMinX - 0.15 && c <= fMaxX + 0.15) {
            const prev = heightMap.get(c) ?? -99;
            if (fMaxY > prev) heightMap.set(c, fMaxY);
          }
        }
      }
    }

    const currentComX = this.lane.towerComX;
    const maxRotations = piece.modifier === 'no_rotate' ? 1 : 4;
    const activeCrystals =
      this.lane.mode === 'scales' ? this.lane.crystals.filter((cr) => !cr.collected) : [];

    let bestScore = -1e9;
    let bestRot = 0;
    let bestX = 0;

    for (let rot = 0; rot < maxRotations; rot++) {
      const angle = rot * (Math.PI / 2);
      const cos = Math.round(Math.cos(angle));
      const sin = Math.round(Math.sin(angle));

      const rotatedCells = piece.cells.map(([cx, cy]) => {
        const rx = (cx * cos - cy * sin) * piece.scale;
        const ry = (cx * sin + cy * cos) * piece.scale;
        return [rx, ry] as const;
      });

      let localMinY = 999;
      let localMaxY = -999;
      let localMinX = 999;
      let localMaxX = -999;
      for (const [rx, ry] of rotatedCells) {
        if (ry < localMinY) localMinY = ry;
        if (ry > localMaxY) localMaxY = ry;
        if (rx < localMinX) localMinX = rx;
        if (rx > localMaxX) localMaxX = rx;
      }

      for (let tx = -scanRange + 0.5; tx <= scanRange - 0.5 + 0.001; tx += 0.5) {
        const candX = Math.round(tx * 2) / 2;

        // Prefer integer-aligned cell edges when scale === 1.0 so bricks lock flush with 1.0m teeth!
        const firstEdge = candX + rotatedCells[0][0] - 0.5;
        const isIntegerAligned = Math.abs(firstEdge - Math.round(firstEdge)) < 0.05;

        let requiredPivotY = -99;
        let supportedCells = 0;

        for (const [rx, ry] of rotatedCells) {
          const sampleCol = Math.round((candX + rx) * 2) / 2;
          const colH = heightMap.get(sampleCol) ?? -99;
          if (colH > -50) {
            supportedCells++;
            const cellBottomOffset = ry - 0.5 * piece.scale;
            requiredPivotY = Math.max(requiredPivotY, colH - cellBottomOffset);
          }
        }

        // Need at least 2 cells over existing support (allows cantilevering 2 cells outward in Puzzle/Scales!)
        const minSupported = this.lane.mode === 'puzzle' ? 2 : 3;
        if (supportedCells < minSupported || requiredPivotY < -40) continue;

        let totalGap = 0;
        let solidContacts = 0;
        let notchLockWalls = 0;

        for (const [rx, ry] of rotatedCells) {
          const sampleCol = Math.round((candX + rx) * 2) / 2;
          const colH = heightMap.get(sampleCol) ?? -99;
          const cellBottom = requiredPivotY + ry - 0.5 * piece.scale;
          const cellTop = cellBottom + piece.scale;

          if (colH > -50) {
            const gap = Math.max(0, cellBottom - colH);
            if (gap < 0.14) solidContacts++;
            else totalGap += Math.min(gap, 2.5);
          } else {
            // Overhanging over sea/gap
            totalGap += 0.45;
          }

          const leftWallH = heightMap.get(Math.round((sampleCol - 0.5) * 2) / 2) ?? -99;
          const rightWallH = heightMap.get(Math.round((sampleCol + 0.5) * 2) / 2) ?? -99;
          if (leftWallH > cellBottom + 0.25 && leftWallH <= cellTop + 0.6) notchLockWalls++;
          if (rightWallH > cellBottom + 0.25 && rightWallH <= cellTop + 0.6) notchLockWalls++;
        }

        if (solidContacts === 0) continue;

        const resultingTop = requiredPivotY + localMaxY + 0.5 * piece.scale;
        const widthSpan = localMaxX - localMinX + piece.scale;
        const newComBias = Math.abs(currentComX * 0.75 + candX * 0.25);

        let score = isIntegerAligned ? 2.2 : 0;

        if (this.lane.mode === 'puzzle') {
          // CRITICAL PUZZLE AI RULE: Keep tower strictly BELOW laserY!
          const laserMargin = this.lane.laserY - resultingTop;
          if (laserMargin < 0.08) {
            score -= 200 + Math.abs(laserMargin) * 80;
          } else {
            score += Math.min(laserMargin, 2.5) * 4.5;
          }
          score += solidContacts * 3.8 + notchLockWalls * 3.2;
          score -= totalGap * 2.4;
          score -= resultingTop * 3.6;
          score += widthSpan * 1.8; // Favor horizontal orientations!
          score -= newComBias * 2.8;
        } else if (this.lane.mode === 'scales') {
          const torqueCorrection = beamAngle * candX * 15.0;
          let crystalBonus = 0;
          for (const cr of activeCrystals) {
            for (const [rx, ry] of rotatedCells) {
              const wx = candX + rx;
              const wy = requiredPivotY + ry;
              const dist = Math.hypot(wx - cr.x, wy - cr.y);
              const weight = cr.kind === 'chaos' || cr.kind === 'heart' ? 1.35 : 1.0;
              if (dist < 1.1) crystalBonus += 18.0 * weight;
              else if (dist < 2.8) crystalBonus += (2.8 - dist) * 3.8 * weight;
            }
          }
          score += solidContacts * 3.6 + notchLockWalls * 2.4;
          score -= totalGap * 3.0;
          score += torqueCorrection;
          score += crystalBonus;
          score -= Math.abs(beamAngle - candX * 0.035) * 8.5;
        } else if (this.lane.mode === 'race' || this.lane.mode === 'endless') {
          const nearFinish =
            this.lane.mode === 'race' && resultingTop >= this.lane.raceTargetHeight - 2.4;
          score += solidContacts * 3.6 + notchLockWalls * 2.4;
          score -= totalGap * 3.0;
          score -= newComBias * 4.2;
          score -= Math.abs(candX) * 0.85;
          score += nearFinish ? resultingTop * 3.4 : resultingTop * 0.6 + widthSpan * 0.95;
        } else {
          // Survival
          score += solidContacts * 4.2 + notchLockWalls * 2.8;
          score -= totalGap * 3.6;
          score -= resultingTop * 2.4;
          score -= newComBias * 4.0;
          score += widthSpan * 1.1;
        }

        const jitter =
          this.difficulty === 'easy'
            ? (Math.random() - 0.5) * 4.5
            : this.difficulty === 'normal'
              ? (Math.random() - 0.5) * 1.3
              : (Math.random() - 0.5) * 0.2;
        score += jitter;

        if (score > bestScore) {
          bestScore = score;
          bestRot = rot;
          bestX = candX;
        }
      }
    }

    return {
      pieceId: piece.id,
      desiredRotation: bestRot,
      desiredX: bestX,
    };
  }
}
