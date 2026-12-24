import { WizardAI } from '../ai/WizardAI';
import { AssetManager } from '../assets/AssetManager';
import { SoundEngine } from '../audio/SoundEngine';
import { DARK_SPELLS, LIGHT_SPELLS, PHYSICS } from '../constants';
import { InputManager } from '../input/InputManager';
import { PUZZLE_LEVELS } from '../levels/PuzzleLevels';
import { LaneSnapshot } from '../net/protocol';
import { PvpClient } from '../net/PvpClient';
import { LaneWorld } from '../physics/LaneWorld';
import { GameRenderer } from '../render/GameRenderer';
import { DarkSpellId, LightSpellId, MatchConfig } from '../types';

export interface MatchResult {
  winnerLane: LaneWorld | null;
  mode: MatchConfig['mode'];
  elapsedSeconds: number;
  puzzleIndex?: number;
  isNewEndlessRecord?: boolean;
  allLanes: LaneWorld[];
}

export class GameController {
  readonly assets: AssetManager;
  readonly sound: SoundEngine;
  readonly renderer: GameRenderer;
  readonly input: InputManager;

  lanes: LaneWorld[] = [];
  ais: WizardAI[] = [];
  currentConfig: MatchConfig | null = null;

  // Online / LAN PvP session state
  pvpClient: PvpClient | null = null;
  localPeerId = '';
  private snapTimer = 0;

  state: 'menu' | 'playing' | 'paused' | 'ended' = 'menu';
  elapsedSeconds = 0;
  globalWind = 0;
  private windWaveTimer = 0;
  private targetWind = 0;

  private accumulator = 0;
  private lastTimestamp = 0;
  private lastPhysMs = 0;
  private rafId = 0;

  private onMatchEnd?: (result: MatchResult) => void;
  private onPauseChange?: (paused: boolean) => void;

  constructor(
    canvas: HTMLCanvasElement,
    callbacks?: {
      onMatchEnd?: (result: MatchResult) => void;
      onPauseChange?: (paused: boolean) => void;
    }
  ) {
    this.assets = new AssetManager();
    this.sound = new SoundEngine();
    this.renderer = new GameRenderer(canvas, this.assets);
    this.onMatchEnd = callbacks?.onMatchEnd;
    this.onPauseChange = callbacks?.onPauseChange;

    this.input = new InputManager({
      onPauseToggle: () => {
        if (this.pvpClient?.currentRoom) return; // Don't freeze real-time online match on pause
        if (this.state === 'playing') this.setPaused(true);
        else if (this.state === 'paused') this.setPaused(false);
      },
      onQuickRestart: () => {
        if (this.pvpClient?.currentRoom) return;
        if (this.state === 'playing' || this.state === 'paused') {
          this.onPauseChange?.(false);
          this.restartMatch();
        }
      },
      onPerfToggle: () => {
        this.renderer.showPerfHud = !this.renderer.showPerfHud;
      },
    });

    window.addEventListener('resize', () => this.renderer.resize());
  }

  async init(): Promise<void> {
    await this.assets.init();
    this.lastTimestamp = performance.now();
    this.loop(this.lastTimestamp);
  }

  attachPvpSession(client: PvpClient | null, localPeerId = ''): void {
    this.pvpClient = client;
    this.localPeerId = localPeerId;
  }

  applyRemoteSnapshot(peerId: string, snap: LaneSnapshot): void {
    if (this.state !== 'playing') return;
    const lane =
      this.lanes.find((l) => l.player.remotePeerId === peerId) ?? this.lanes[snap.laneId];
    if (lane && lane.player.isRemote) {
      lane.applyNetworkSnapshot(snap);
    }
  }

  applyRemoteDarkSpell(
    _fromLaneId: number,
    toLaneId: number,
    spell: DarkSpellId,
    casterName: string
  ): void {
    if (this.state !== 'playing') return;
    const target = this.lanes[toLaneId];
    if (target && !target.player.isRemote) {
      target.receiveDarkCurse(spell, casterName);
      this.sound.playSpell('dark');
    }
  }

  applyRemoteLaneEvent(
    laneId: number,
    kind: 'win' | 'eliminated',
    reason?: string,
    score?: number
  ): void {
    if (this.state !== 'playing') return;
    const lane = this.lanes[laneId];
    if (!lane) return;
    if (typeof score === 'number') lane.puzzleScore = score;

    if (kind === 'win') {
      lane.isFinished = true;
      this.finishMatch(lane);
    } else if (kind === 'eliminated') {
      lane.isEliminated = true;
      lane.eliminationReason = reason || 'Elendi';
      this.checkEliminationOutcome();
    }
  }

  startMatch(config: MatchConfig): void {
    this.sound.unlock();
    this.sound.setMusicDuck(1);
    this.sound.startMusic();

    // Configure local vs remote slots if running an Online/LAN PvP session
    const preparedPlayers = config.players.map((p) => {
      if (p.remotePeerId && this.localPeerId) {
        const isMe = p.remotePeerId === this.localPeerId;
        return {
          ...p,
          isHuman: true,
          isRemote: !isMe,
          controlScheme: isMe ? ('p1_hybrid' as const) : ('remote' as const),
        };
      }
      return { ...p };
    });

    this.currentConfig = { ...config, players: preparedPlayers };
    this.lanes = [];
    this.ais = [];
    this.elapsedSeconds = 0;
    this.accumulator = 0;
    this.snapTimer = 0;
    this.globalWind = 0;
    this.targetWind = 0;
    this.windWaveTimer = 10.0;

    const sharedSeed = (config.sharedSeed ?? (Date.now() ^ 0x9e3779b9)) >>> 0;
    const puzzleLevel =
      config.mode === 'puzzle'
        ? PUZZLE_LEVELS[config.puzzleIndex ?? 0] ?? PUZZLE_LEVELS[0]
        : undefined;

    if (puzzleLevel?.wind) {
      this.globalWind = puzzleLevel.wind;
      this.targetWind = puzzleLevel.wind;
    }

    const endlessRecord = this.getEndlessBestRecord();

    preparedPlayers.forEach((player, idx) => {
      const lane = new LaneWorld(idx, player, config.mode, sharedSeed, {
        terrain: config.terrain,
        raceTargetHeight: config.raceTargetHeight,
        survivalQuota: config.survivalBrickQuota,
        scalesCrystalQuota: config.scalesCrystalQuota,
        endlessBestRecord: endlessRecord,
        puzzleLevel,
        events: {
          onMove: (laneId) => {
            const l = this.lanes[laneId];
            if (l?.player.isHuman && !l.player.isRemote) this.sound.playMove();
          },
          onRotate: (laneId, blocked) => {
            const l = this.lanes[laneId];
            if (l?.player.isHuman && !l.player.isRemote) {
              if (blocked) this.sound.playLockedBuzz();
              else this.sound.playRotate();
            }
          },
          onDash: (laneId, hitWall) => {
            const l = this.lanes[laneId];
            if (l?.player.isHuman && !l.player.isRemote) this.sound.playDash(hitWall);
          },
          onHold: (laneId, blocked) => {
            const l = this.lanes[laneId];
            if (l?.player.isHuman && !l.player.isRemote) {
              if (blocked) this.sound.playLockedBuzz();
              else this.sound.playHoldSwap();
            }
          },
          onLand: (laneId, intensity) => {
            const l = this.lanes[laneId];
            const isLocal = l?.player.isHuman && !l.player.isRemote;
            this.sound.playLand(isLocal ? intensity : intensity * 0.35);
          },
          onInterlock: (laneId) => {
            const l = this.lanes[laneId];
            if (l?.player.isHuman && !l.player.isRemote) this.sound.playInterlock();
          },
          onCrystalCollect: () => {
            this.sound.playCrystalCollect();
          },
          onChaosCrystalAttack: (casterId) => {
            this.fireChaosCurseFrom(casterId);
          },
          onMilestone: () => {
            this.sound.playMilestone();
          },
          onComeback: () => {
            this.sound.playMilestone();
          },
          onSplash: () => {
            this.sound.playSplash();
          },
          onSpellCast: (_laneId, spell) => {
            const isLight = (LIGHT_SPELLS as readonly string[]).includes(spell);
            this.sound.playSpell(isLight ? 'light' : 'dark');
          },
          onCountdownTick: (_laneId, sec) => {
            this.sound.playCountdownTick(sec === 1);
          },
          onLaserLower: () => {
            this.sound.playLaserLower();
          },
          onLaserZap: () => {
            this.sound.playLaserZap();
          },
          onLaneWin: (laneId) => {
            const winner = this.lanes[laneId];
            if (this.pvpClient?.isConnected && winner && !winner.player.isRemote) {
              this.pvpClient.sendLaneEvent(laneId, 'win', undefined, winner.puzzleScore);
            }
            this.finishMatch(winner);
          },
          onLaneEliminated: (laneId, reason) => {
            const elim = this.lanes[laneId];
            if (this.pvpClient?.isConnected && elim && !elim.player.isRemote) {
              this.pvpClient.sendLaneEvent(laneId, 'eliminated', reason, elim.puzzleScore);
            }
            this.checkEliminationOutcome();
          },
        },
      });

      this.lanes.push(lane);
      if (!player.isHuman && !player.isRemote) {
        this.ais.push(new WizardAI(lane, player.aiDifficulty ?? config.difficulty));
      }
    });

    this.state = 'playing';
  }

  private fireChaosCurseFrom(casterId: number): void {
    const caster = this.lanes[casterId];
    if (!caster) return;
    const opponents = this.lanes.filter(
      (l) => l.id !== casterId && !l.isFinished && !l.isEliminated && !l.isShielded
    );
    if (opponents.length === 0) return;
    opponents.sort((a, b) => b.crystalsCollected - a.crystalsCollected);
    const target = opponents[0];
    const spell = DARK_SPELLS[Math.floor(Math.random() * DARK_SPELLS.length)];

    if (target.player.isRemote && this.pvpClient?.isConnected) {
      this.pvpClient.sendDarkSpell(caster.id, target.id, spell, caster.player.name);
    } else {
      target.receiveDarkCurse(spell, caster.player.name);
    }
    this.sound.playSpell('dark');
  }

  restartMatch(): void {
    if (this.currentConfig) {
      this.startMatch(this.currentConfig);
    }
  }

  returnToMenu(): void {
    this.state = 'menu';
    this.lanes = [];
    this.ais = [];
    this.sound.setMusicDuck(0.5);
  }

  setPaused(paused: boolean): void {
    if (paused && this.state === 'playing') {
      this.state = 'paused';
      this.sound.setMusicDuck(0.35);
      this.onPauseChange?.(true);
    } else if (!paused && this.state === 'paused') {
      this.state = 'playing';
      this.sound.setMusicDuck(1);
      this.lastTimestamp = performance.now();
      this.onPauseChange?.(false);
    }
  }

  private castDarkFromHuman(casterLane: LaneWorld): void {
    if (!casterLane.darkSpell) return;
    const opponents = this.lanes.filter(
      (l) => l.id !== casterLane.id && !l.isFinished && !l.isEliminated && !l.isShielded
    );
    if (opponents.length === 0) {
      if (this.lanes.some((l) => l.id !== casterLane.id && !l.isFinished && !l.isEliminated)) {
        casterLane.addPopup(0, Math.max(3, casterLane.towerTopY + 1), 'Rakipler korumada!', '#4ade80');
        return;
      }
      casterLane.darkSpell = null;
      casterLane.lightSpell = (casterLane.lightSpell ?? 'ivy') as LightSpellId;
      casterLane.addPopup(0, Math.max(3, casterLane.towerTopY + 1), 'MANA DÖNÜŞÜMÜ!', '#4ade80');
      this.sound.playSpell('light');
      return;
    }

    if (this.currentConfig?.mode === 'scales') {
      opponents.sort((a, b) => b.crystalsCollected - a.crystalsCollected);
    } else if (this.currentConfig?.mode === 'puzzle') {
      opponents.sort((a, b) => b.puzzleScore - a.puzzleScore);
    } else {
      opponents.sort((a, b) => b.settledTopY - a.settledTopY);
    }

    const target = opponents[0];
    const spell = casterLane.darkSpell;

    if (target.player.isRemote && this.pvpClient?.isConnected) {
      casterLane.darkSpell = null;
      casterLane.wizardMood = 'cast';
      casterLane.wizardAnimTimer = 1.1;
      this.pvpClient.sendDarkSpell(casterLane.id, target.id, spell, casterLane.player.name);
      this.sound.playSpell('dark');
    } else {
      casterLane.castDarkSpellOn(target);
    }
  }

  private checkEliminationOutcome(): void {
    if (this.state !== 'playing' || !this.currentConfig) return;
    const mode = this.currentConfig.mode;
    const alive = this.lanes.filter((l) => !l.isEliminated);

    if (this.lanes.length === 1) {
      if (alive.length === 0) {
        const solo = this.lanes[0];
        if (mode === 'puzzle' && solo.puzzleTargetReached) {
          solo.isFinished = true;
          this.finishMatch(solo);
        } else if (mode === 'endless' && solo.endlessPeakHeight >= 5.0) {
          this.finishMatch(solo);
        } else {
          this.finishMatch(null);
        }
      }
      return;
    }

    if (mode === 'puzzle') {
      if (alive.length === 0) {
        const sorted = [...this.lanes].sort(
          (a, b) => b.puzzleScore - a.puzzleScore || a.bricksLost - b.bricksLost
        );
        sorted[0].isFinished = true;
        this.finishMatch(sorted[0]);
      } else if (alive.length === 1) {
        const survivor = alive[0];
        const maxElimScore = Math.max(
          0,
          ...this.lanes.filter((l) => l !== survivor).map((l) => l.puzzleScore)
        );
        const goal = survivor.puzzleLevel?.targetBricks ?? 10;
        if (survivor.puzzleScore > maxElimScore && survivor.puzzleScore >= goal) {
          survivor.isFinished = true;
          this.finishMatch(survivor);
        }
      }
      return;
    }

    if (
      (mode === 'survival' || mode === 'scales' || mode === 'endless') &&
      alive.length === 1
    ) {
      alive[0].isFinished = true;
      this.finishMatch(alive[0]);
    } else if (alive.length === 0) {
      this.finishMatch(null);
    }
  }

  private finishMatch(winner: LaneWorld | null): void {
    if (this.state === 'ended') return;
    this.state = 'ended';
    if (winner && winner.player.isHuman && !winner.player.isRemote) {
      this.sound.playVictory();
    }

    let isNewEndlessRecord = false;
    if (this.currentConfig?.mode === 'endless') {
      const humanBest = Math.max(
        0,
        ...this.lanes
          .filter((l) => l.player.isHuman && !l.player.isRemote)
          .map((l) => l.endlessPeakHeight)
      );
      if (humanBest > this.getEndlessBestRecord()) {
        isNewEndlessRecord = true;
        try {
          localStorage.setItem('arcane_towers_endless_best', humanBest.toFixed(2));
        } catch {
          // ignore
        }
      }
    }

    if (
      this.currentConfig?.mode === 'puzzle' &&
      winner &&
      winner.player.isHuman &&
      !winner.player.isRemote
    ) {
      const idx = this.currentConfig.puzzleIndex ?? 0;
      const unlocked = Math.max(this.getUnlockedPuzzleLevel(), idx + 2);
      try {
        localStorage.setItem('arcane_towers_puzzle_unlocked', String(unlocked));
      } catch {
        // ignore
      }
    }

    this.onMatchEnd?.({
      winnerLane: winner,
      mode: this.currentConfig?.mode ?? 'race',
      elapsedSeconds: this.elapsedSeconds,
      puzzleIndex: this.currentConfig?.puzzleIndex,
      isNewEndlessRecord,
      allLanes: this.lanes,
    });
  }

  getUnlockedPuzzleLevel(): number {
    try {
      const val = Number(localStorage.getItem('arcane_towers_puzzle_unlocked') || '1');
      return Number.isFinite(val) && val >= 1 ? val : 1;
    } catch {
      return 1;
    }
  }

  getEndlessBestRecord(): number {
    try {
      const val = Number(localStorage.getItem('arcane_towers_endless_best') || '0');
      return Number.isFinite(val) && val >= 0 ? val : 0;
    } catch {
      return 0;
    }
  }

  private updateWind(dt: number): void {
    if (!this.currentConfig) return;
    if (this.currentConfig.mode === 'puzzle') {
      const pWind = this.lanes[0]?.puzzleLevel?.wind ?? 0;
      this.globalWind = pWind;
      for (const l of this.lanes) l.windForce = pWind;
      return;
    }

    if (!this.currentConfig.windEnabled) {
      this.globalWind = 0;
      for (const l of this.lanes) l.windForce = 0;
      return;
    }

    if (this.currentConfig.mode === 'scales') {
      const maxStage = Math.max(1, ...this.lanes.map((l) => l.scalesStage));
      if (maxStage < 3) {
        this.globalWind = 0;
        for (const l of this.lanes) l.windForce = 0;
        return;
      }
    }

    this.windWaveTimer -= dt;
    if (this.windWaveTimer <= 0) {
      this.windWaveTimer = 9 + Math.random() * 7;
      if (Math.abs(this.targetWind) > 0.2 && Math.random() < 0.45) {
        this.targetWind = 0;
      } else {
        const dir = Math.random() < 0.5 ? -1 : 1;
        const mag =
          this.currentConfig.difficulty === 'hard'
            ? 1.4 + Math.random() * 1.0
            : 0.75 + Math.random() * 0.8;
        this.targetWind = dir * mag;
      }
    }

    this.globalWind += (this.targetWind - this.globalWind) * Math.min(1, dt * 1.2);
    for (const l of this.lanes) {
      l.windForce = this.globalWind;
    }
  }

  private loop = (timestamp: number): void => {
    const rawDt = Math.min(0.05, Math.max(0, (timestamp - this.lastTimestamp) / 1000));
    this.lastTimestamp = timestamp;

    if (this.state === 'playing') {
      const t0 = performance.now();
      this.elapsedSeconds += rawDt;
      this.updateWind(rawDt);
      this.input.update(rawDt, this.lanes, (caster) => this.castDarkFromHuman(caster));

      if (this.currentConfig?.mode === 'puzzle' && this.lanes.length > 1) {
        const alive = this.lanes.filter((l) => !l.isEliminated);
        if (alive.length === 1) {
          const survivor = alive[0];
          const maxElimScore = Math.max(
            0,
            ...this.lanes.filter((l) => l !== survivor).map((l) => l.puzzleScore)
          );
          const goal = survivor.puzzleLevel?.targetBricks ?? 10;
          if (survivor.puzzleScore > maxElimScore && survivor.puzzleScore >= goal) {
            survivor.isFinished = true;
            this.finishMatch(survivor);
          }
        }
      }

      for (const ai of this.ais) {
        ai.update(rawDt, this.lanes);
      }

      if (this.currentConfig?.mode === 'race') {
        for (const l of this.lanes) {
          let m = 0;
          for (const o of this.lanes) {
            if (o !== l && !o.isEliminated && o.settledTopY > m) m = o.settledTopY;
          }
          l.rivalMaxHeight = m;
        }
      }

      this.accumulator += rawDt;
      const fixedDt = PHYSICS.FIXED_DT;
      let steps = 0;
      while (this.accumulator >= fixedDt && steps < 8) {
        for (let i = 0; i < this.lanes.length; i++) {
          this.lanes[i].step(fixedDt);
        }
        this.accumulator -= fixedDt;
        steps++;
      }

      // Throttled 20Hz quantized PvP snapshot broadcast for our local lane
      if (this.pvpClient?.isConnected) {
        this.snapTimer += rawDt;
        if (this.snapTimer >= 0.05) {
          this.snapTimer = 0;
          const myLane = this.lanes.find((l) => l.player.isHuman && !l.player.isRemote);
          if (myLane) {
            this.pvpClient.sendSnapshot(myLane.exportNetworkSnapshot());
          }
        }
      }

      const pMs = performance.now() - t0;
      this.lastPhysMs += (pMs - this.lastPhysMs) * 0.15;
    }

    const alpha =
      this.state === 'playing' ? Math.min(1, Math.max(0, this.accumulator / PHYSICS.FIXED_DT)) : 1;
    this.renderer.render(
      this.lanes,
      rawDt,
      this.state === 'menu' ? 0.35 : this.globalWind,
      alpha,
      this.lastPhysMs
    );
    this.rafId = requestAnimationFrame(this.loop);
  };

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    this.input.destroy();
    this.sound.stopMusic();
    this.pvpClient?.disconnect();
  }
}
