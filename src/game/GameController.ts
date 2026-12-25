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
  online: boolean;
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
  /** Online: eliminations in the order the server confirmed them (identical on every screen) */
  private confirmedOut = new Set<number>();
  /** Seconds left of the 3-2-1 intro; lanes are frozen while it runs */
  countdown = 0;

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
  private onMatchMenu?: () => void;
  private rng: () => number = Math.random;

  constructor(
    canvas: HTMLCanvasElement,
    callbacks?: {
      onMatchEnd?: (result: MatchResult) => void;
      onPauseChange?: (paused: boolean) => void;
      /** Esc during an online match: show the menu without stopping the game */
      onMatchMenu?: () => void;
    }
  ) {
    this.assets = new AssetManager();
    this.sound = new SoundEngine();
    this.renderer = new GameRenderer(canvas, this.assets);
    this.onMatchEnd = callbacks?.onMatchEnd;
    this.onPauseChange = callbacks?.onPauseChange;
    this.onMatchMenu = callbacks?.onMatchMenu;

    this.input = new InputManager({
      isCapturing: () => this.state === 'playing',
      onPauseToggle: () => {
        if (this.isOnline) {
          // A shared match cannot be frozen for everyone
          if (this.state === 'playing') this.onMatchMenu?.();
          return;
        }
        if (this.state === 'playing') this.setPaused(true);
        else if (this.state === 'paused') this.setPaused(false);
      },
      onQuickRestart: () => {
        if (this.isOnline) return;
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
    const loaded = this.assets.init();
    this.lastTimestamp = performance.now();
    this.loop(this.lastTimestamp);
    await loaded;
  }

  attachPvpSession(client: PvpClient | null, localPeerId = ''): void {
    this.pvpClient = client;
    this.localPeerId = localPeerId;
  }

  applyRemoteSnapshot(peerId: string, snap: LaneSnapshot): void {
    if (this.state !== 'playing') return;
    const lane = this.lanes[snap.laneId];
    const owner = lane?.player.remotePeerId ?? lane?.player.ownerPeerId;
    if (lane?.player.isRemote && owner === peerId) {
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
      this.confirmElimination(lane, reason || 'Elendi');
    }
  }

  private confirmElimination(lane: LaneWorld, reason: string): void {
    lane.isEliminated = true;
    lane.eliminationReason = reason;
    this.confirmedOut.add(lane.id);
    this.checkEliminationOutcome();
  }

  /** A player disconnected mid-match: their tower (and any AI they were running) is out. */
  handlePeerLeft(peerId: string): string | null {
    if (this.state !== 'playing' || !this.isOnline) return null;
    let name: string | null = null;
    for (const lane of this.lanes) {
      if (lane.player.remotePeerId === peerId) name = lane.player.name;
      else if (lane.player.ownerPeerId !== peerId) continue;
      if (!lane.isEliminated && this.state === 'playing') {
        this.confirmElimination(lane, 'Bağlantısı koptu');
      }
    }
    return name;
  }

  get isOnline(): boolean {
    return this.pvpClient !== null;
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
      if (p.ownerPeerId && this.localPeerId) {
        const mine = p.ownerPeerId === this.localPeerId;
        return { ...p, isRemote: !mine, controlScheme: mine ? ('ai' as const) : ('remote' as const) };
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
    this.confirmedOut.clear();
    this.countdown = this.isOnline ? 3.6 : 0;

    const sharedSeed = (config.sharedSeed ?? (Date.now() ^ 0x9e3779b9)) >>> 0;
    // Wind is drawn from the shared seed so online rivals face the same gusts
    let windSeed = sharedSeed;
    this.rng = () => {
      windSeed = (windSeed + 0x6d2b79f5) >>> 0;
      let t = Math.imul(windSeed ^ (windSeed >>> 15), windSeed | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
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
              // The server echoes the first win back to everyone; that echo ends the match
              this.pvpClient.sendLaneEvent(laneId, 'win', undefined, winner.puzzleScore);
              return;
            }
            this.finishMatch(winner);
          },
          onLaneEliminated: (laneId, reason) => {
            const elim = this.lanes[laneId];
            if (this.pvpClient?.isConnected && elim && !elim.player.isRemote) {
              this.pvpClient.sendLaneEvent(laneId, 'eliminated', reason, elim.puzzleScore);
              return;
            }
            this.checkEliminationOutcome();
          },
        },
      });

      this.lanes.push(lane);
      if (!player.isHuman && !player.isRemote) {
        this.ais.push(
          new WizardAI(lane, player.aiDifficulty ?? config.difficulty, (target) =>
            this.castDark(lane, target)
          )
        );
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
    this.countdown = 0;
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
        casterLane.addPopup(0, Math.max(3, casterLane.towerTopY + 1), 'Rakipler korumada', '#4ade80');
        return;
      }
      casterLane.darkSpell = null;
      casterLane.lightSpell = (casterLane.lightSpell ?? 'ivy') as LightSpellId;
      casterLane.addPopup(0, Math.max(3, casterLane.towerTopY + 1), 'Lanet kutsamaya dönüştü', '#4ade80');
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

    this.castDark(casterLane, opponents[0]);
  }

  private castDark(casterLane: LaneWorld, target: LaneWorld): void {
    const spell = casterLane.darkSpell;
    if (!spell) return;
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
    const alive = this.lanes.filter((l) =>
      this.isOnline ? !this.confirmedOut.has(l.id) : !l.isEliminated
    );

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
      (mode === 'survival' || mode === 'scales' || mode === 'endless' || this.isOnline) &&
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
    this.countdown = 0;
    if (this.isOnline) {
      this.pvpClient?.notifyMatchFinished();
      // We may have crossed the line a moment after the confirmed winner
      for (const l of this.lanes) if (l !== winner) l.isFinished = false;
    }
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
      online: this.isOnline,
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
      this.windWaveTimer = 9 + this.rng() * 7;
      if (Math.abs(this.targetWind) > 0.2 && this.rng() < 0.45) {
        this.targetWind = 0;
      } else {
        const dir = this.rng() < 0.5 ? -1 : 1;
        const mag =
          this.currentConfig.difficulty === 'hard'
            ? 1.4 + this.rng() * 1.0
            : 0.75 + this.rng() * 0.8;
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

    if (this.state === 'playing' && this.countdown > 0) {
      const before = Math.ceil(this.countdown - 0.6);
      this.countdown = Math.max(0, this.countdown - rawDt);
      const after = Math.ceil(this.countdown - 0.6);
      if (after < before && after >= 0) this.sound.playCountdownTick(after === 0);
      this.input.discardPending();
    } else if (this.state === 'playing') {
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
      // Never carry a backlog into the next frame: that turns one hitch into a slow-motion stretch
      if (this.accumulator >= fixedDt) this.accumulator %= fixedDt;

      // Throttled 20Hz quantized PvP snapshot broadcast for our local lane
      if (this.pvpClient?.isConnected) {
        this.snapTimer += rawDt;
        if (this.snapTimer >= 0.05) {
          this.snapTimer = 0;
          for (const lane of this.lanes) {
            if (!lane.player.isRemote) this.pvpClient.sendSnapshot(lane.exportNetworkSnapshot());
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
      this.lastPhysMs,
      this.countdown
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
