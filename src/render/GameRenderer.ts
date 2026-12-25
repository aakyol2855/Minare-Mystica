import { AssetManager } from '../assets/AssetManager';
import {
  PHYSICS,
  TETROMINO_CELLS,
  TETROMINO_PALETTES,
  SPELL_DEFINITIONS,
  WIZARD_THEMES,
} from '../constants';
import { BrickEntity, LaneWorld, SinkingBrick } from '../physics/LaneWorld';
import { BrickModifier, FloatingCrystal, PlatformSegment, SpellId, TetrominoType, WizardTheme } from '../types';

const UI = {
  title: 'Bonum, Georgia, serif',
  text: 'Lato, sans-serif',
  panel: 'rgba(27, 19, 54, 0.9)',
  panelDeep: 'rgba(12, 8, 28, 0.6)',
  line: 'rgba(233, 214, 255, 0.16)',
  gold: '#f2c14e',
  cream: '#fbf1da',
  muted: '#b9add6',
  red: '#ff7d7d',
  green: '#7fe08a',
};

interface Star {
  x: number;
  y: number;
  r: number;
  phase: number;
}

interface Cloud {
  x: number;
  y: number;
  w: number;
  h: number;
  speed: number;
}

export class GameRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private assets: AssetManager;
  private stars: Star[] = [];
  private clouds: Cloud[] = [];
  private time = 0;

  showPerfHud = false;
  private fpsSmooth = 60;

  constructor(canvas: HTMLCanvasElement, assets: AssetManager) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.assets = assets;
    this.initBackdrop();
    this.resize();
  }

  private initBackdrop(): void {
    for (let i = 0; i < 95; i++) {
      this.stars.push({
        x: Math.random(),
        y: Math.random() * 0.68,
        r: 0.7 + Math.random() * 1.7,
        phase: Math.random() * Math.PI * 2,
      });
    }
    for (let i = 0; i < 8; i++) {
      this.clouds.push({
        x: Math.random(),
        y: 0.12 + Math.random() * 0.44,
        w: 150 + Math.random() * 190,
        h: 38 + Math.random() * 30,
        speed: 0.004 + Math.random() * 0.008,
      });
    }
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  render(lanes: LaneWorld[], dt: number, globalWind: number, alpha = 1, physMs = 0, countdown = 0): void {
    this.time += dt;
    if (dt > 0.0005) {
      const instFps = 1 / dt;
      this.fpsSmooth += (instFps - this.fpsSmooth) * 0.08;
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    const ctx = this.ctx;

    let maxCamAltitude = 0;
    for (const l of lanes) {
      if (l.cameraY > maxCamAltitude) maxCamAltitude = l.cameraY;
    }

    this.drawBackdrop(ctx, w, h, globalWind, dt, maxCamAltitude);

    if (lanes.length > 0) {
      const laneCount = lanes.length;
      // A single local player gets the first, wider lane; shared-keyboard matches stay equal
      const localCount = lanes.filter((l) => l.player.isHuman && !l.player.isRemote).length;
      const ordered =
        localCount === 1
          ? [...lanes].sort((a, b) => Number(this.isLocal(b)) - Number(this.isLocal(a)))
          : lanes;
      const mainWeight = localCount === 1 && laneCount >= 3 ? 1.4 : 1;
      const unit = w / (laneCount - 1 + mainWeight);

      for (let i = 0; i < laneCount; i++) {
        const lane = ordered[i];
        const laneWidth = i === 0 ? unit * mainWeight : unit;
        const lx = i === 0 ? 0 : unit * (mainWeight + i - 1);

        ctx.save();
        ctx.beginPath();
        ctx.rect(lx, 0, laneWidth, h);
        ctx.clip();

        this.drawLane(ctx, lane, lx, laneWidth, h, laneCount, alpha, lanes);

        ctx.restore();

        // Ornate glowing magic column divider between lanes
        if (i > 0) {
          const divGrad = ctx.createLinearGradient(lx, 0, lx, h);
          divGrad.addColorStop(0, 'rgba(12, 8, 28, 0.75)');
          divGrad.addColorStop(1, 'rgba(12, 8, 28, 0.45)');
          ctx.strokeStyle = divGrad;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(lx, 0);
          ctx.lineTo(lx, h);
          ctx.stroke();
        }
      }

      const activeEv = lanes.find((l) => l.activeEvent)?.activeEvent;
      if (activeEv) {
        this.drawEventBanner(ctx, w, activeEv.title, activeEv.remaining, activeEv.color);
      } else if (Math.abs(globalWind) > 0.1) {
        this.drawWindIndicator(ctx, w, globalWind);
      }
      if (countdown > 0) this.drawCountdown(ctx, w, h, countdown);
    }

    if (this.showPerfHud) {
      this.drawPerfOverlay(ctx, lanes, physMs);
    }
  }

  private isLocal(lane: LaneWorld): boolean {
    return lane.player.isHuman && !lane.player.isRemote;
  }

  /** Full-screen 3-2-1 before an online match. The last 0.6 s shows the start call. */
  private drawCountdown(ctx: CanvasRenderingContext2D, w: number, h: number, left: number): void {
    const n = Math.ceil(left - 0.6);
    const label = n > 0 ? String(n) : 'Başla!';
    const phase = n > 0 ? 1 - (left - 0.6 - (n - 1)) : 1 - left / 0.6;
    const size = Math.min(w, h) * (n > 0 ? 0.24 : 0.17) * (1.25 - 0.25 * Math.min(1, phase * 4));

    ctx.save();
    ctx.fillStyle = `rgba(12, 8, 28, ${n > 0 ? 0.45 : 0.45 * (1 - phase)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = n > 0 ? 1 : 1 - phase * phase;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = `700 ${size}px ${UI.title}`;
    ctx.lineWidth = size * 0.1;
    ctx.strokeStyle = '#1b1336';
    ctx.strokeText(label, w / 2, h * 0.46);
    ctx.fillStyle = UI.gold;
    ctx.fillText(label, w / 2, h * 0.46);
    ctx.restore();
  }

  private drawPerfOverlay(
    ctx: CanvasRenderingContext2D,
    lanes: LaneWorld[],
    physMs: number
  ): void {
    const bodyCount = lanes.reduce((acc, l) => acc + l.bricks.length, 0);
    ctx.save();
    this.roundRect(ctx, 12, window.innerHeight - 42, 280, 28, 8);
    ctx.fillStyle = 'rgba(11, 15, 33, 0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#4ade80';
    ctx.font = '700 11.5px Lato, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      `${Math.round(this.fpsSmooth)} kare/sn   fizik ${physMs.toFixed(2)} ms   ${bodyCount} blok`,
      20,
      window.innerHeight - 24
    );
    ctx.restore();
  }

  private drawBackdrop(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    wind: number,
    dt: number,
    altitude: number
  ): void {
    const customSky = this.assets.getImage('bg_sky');
    if (customSky && customSky.naturalWidth > 0) {
      // Aspect-preserving cover blit with subtle vertical altitude parallax!
      const imgAspect = customSky.naturalWidth / customSky.naturalHeight;
      const viewAspect = w / h;
      let drawW = w;
      let drawH = h;
      if (viewAspect > imgAspect) {
        drawW = w;
        drawH = w / imgAspect;
      } else {
        drawH = h;
        drawW = h * imgAspect;
      }
      const parallaxY = Math.min(40, Math.max(0, (altitude - 6) * 1.4));
      const dx = (w - drawW) * 0.5;
      const dy = (h - drawH) * 0.5 + parallaxY * 0.35;
      ctx.drawImage(customSky, dx, dy - 18, drawW, drawH + 36);

      // Atmospheric playfield contrast veil so foreground gems, lasers & text pop crisply!
      const veil = ctx.createLinearGradient(0, 0, 0, h);
      const cosmosDarken = Math.min(0.32, Math.max(0, (altitude - 16) * 0.012));
      veil.addColorStop(0, `rgba(7, 10, 26, ${(0.22 + cosmosDarken).toFixed(2)})`);
      veil.addColorStop(0.5, `rgba(12, 16, 40, ${(0.26 + cosmosDarken).toFixed(2)})`);
      veil.addColorStop(1, 'rgba(9, 18, 38, 0.38)');
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, w, h);

      // Live twinkling stars overlaid in upper sky
      for (let i = 0; i < 45; i++) {
        const s = this.stars[i];
        const a = 0.2 + 0.55 * Math.max(0, Math.sin(this.time * 2.2 + s.phase));
        ctx.fillStyle = `rgba(255, 252, 230, ${a.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h * 0.62, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Rich multi-stop painterly procedural fallback if bg_sky is disabled
      const cosmosBlend = Math.min(1, Math.max(0, (altitude - 14) / 26));
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, cosmosBlend > 0.5 ? '#040614' : '#090d26');
      sky.addColorStop(0.38, '#1b1d4e');
      sky.addColorStop(0.72, '#432c68');
      sky.addColorStop(1, '#7c4a6b');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Luminous aurora ribbons
      ctx.save();
      ctx.globalAlpha = 0.26;
      const aur = ctx.createLinearGradient(0, h * 0.06, w, h * 0.4);
      aur.addColorStop(0, 'rgba(45, 212, 191, 0)');
      aur.addColorStop(0.32, 'rgba(45, 212, 191, 0.75)');
      aur.addColorStop(0.68, 'rgba(168, 85, 247, 0.7)');
      aur.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = aur;
      ctx.beginPath();
      ctx.moveTo(0, h * 0.26);
      for (let x = 0; x <= w; x += 50) {
        ctx.lineTo(x, h * 0.2 + Math.sin(x * 0.006 + this.time * 0.9) * 32);
      }
      ctx.lineTo(w, h * 0.38);
      ctx.lineTo(0, h * 0.38);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      for (const s of this.stars) {
        const a = 0.3 + 0.55 * Math.sin(this.time * 2.1 + s.phase);
        ctx.fillStyle = `rgba(255, 250, 220, ${a.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Soft drifting foreground mist wisps
    for (const c of this.clouds) {
      c.x += (c.speed + wind * 0.012) * dt;
      if (c.x > 1.18) c.x = -0.18;
      if (c.x < -0.18) c.x = 1.18;

      const cx = c.x * w;
      const cy = c.y * h;
      const mist = ctx.createRadialGradient(cx, cy, 4, cx, cy, c.w * 0.55);
      mist.addColorStop(0, 'rgba(254, 215, 170, 0.06)');
      mist.addColorStop(0.5, 'rgba(199, 210, 254, 0.035)');
      mist.addColorStop(1, 'rgba(199, 210, 254, 0)');
      ctx.fillStyle = mist;
      ctx.beginPath();
      ctx.ellipse(cx, cy, c.w * 0.55, c.h * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dynamic wind ribbons across sky
    if (Math.abs(wind) > 0.15) {
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.22)';
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      const dir = Math.sign(wind);
      for (let i = 0; i < 14; i++) {
        const progress = ((this.time * Math.abs(wind) * 0.38 + i * 0.19) % 1 + 1) % 1;
        const sx = dir > 0 ? progress * w : (1 - progress) * w;
        const sy = ((i * 73) % Math.floor(h * 0.78)) + 60;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(
          sx - dir * 28,
          sy - 5,
          sx - dir * (52 + Math.abs(wind) * 22),
          sy + Math.sin(this.time * 4 + i) * 4
        );
        ctx.stroke();
      }
    }
  }

  private drawLane(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    lx: number,
    lw: number,
    lh: number,
    totalLanes: number,
    alpha: number,
    allLanes: LaneWorld[]
  ): void {
    const maxPpmByWidth = lw / (totalLanes >= 4 ? 15.6 : totalLanes === 3 ? 16.4 : 18.0);
    const maxPpmByHeight = lh / 28;
    const ppm = Math.max(16, Math.min(34, Math.min(maxPpmByWidth, maxPpmByHeight)));

    const shakeX = lane.screenShake > 0 ? (Math.random() - 0.5) * 10 * lane.screenShake : 0;
    const shakeY = lane.screenShake > 0 ? (Math.random() - 0.5) * 10 * lane.screenShake : 0;

    const originX = lx + lw * 0.5 + shakeX;
    const originY = lh * 0.625 + lane.cameraY * ppm + shakeY;

    const toScreenX = (wx: number) => originX + wx * ppm;
    const toScreenY = (wy: number) => originY - wy * ppm;

    const theme = WIZARD_THEMES[lane.player.wizardId];

    // Subtle soft vertical spotlight behind each tower column for visual clarity
    const spot = ctx.createRadialGradient(
      originX,
      toScreenY(3),
      ppm * 1.5,
      originX,
      toScreenY(3),
      ppm * 8.5
    );
    spot.addColorStop(0, 'rgba(56, 189, 248, 0.07)');
    spot.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = spot;
    ctx.fillRect(lx, 0, lw, lh);

    // 1. Race or Endless Milestone Lines
    if (lane.mode === 'race') {
      this.drawRaceLines(ctx, lane, lx, lw, toScreenY);
    } else if (lane.mode === 'endless') {
      this.drawEndlessLines(ctx, lane, lx, lw, toScreenY);
    }

    if (this.isLocal(lane) && (lane.mode === 'race' || lane.mode === 'endless')) {
      this.drawRivalHeights(ctx, lane, allLanes, lx, lw, toScreenY);
    }

    // 2. Active Piece Holographic Ghost Silhouette & Light Curtain
    if (lane.activePiece && !lane.isFinished && !lane.isEliminated) {
      this.drawAlignmentGuides(ctx, lane, lane.activePiece, toScreenX, toScreenY, ppm, theme);
    }

    // 3. 2.5D Sculpted Floating Islands / Crystal Scales Fulcrum
    if (lane.mode === 'scales') {
      this.drawScalesIsland(ctx, lane, toScreenX, toScreenY, ppm, alpha);
      this.drawFloatingCrystals(ctx, lane, toScreenX, toScreenY, ppm);
    } else {
      this.drawPlatforms(ctx, lane, toScreenX, toScreenY, ppm);
    }

    // 4. Illustrated Chibi Archmage Character on Runic Pedestal
    const wizX = lane.mode === 'scales' ? -5.45 : -5.15;
    this.drawWizard(ctx, lane, theme, toScreenX(wizX), toScreenY(0.1), ppm);

    // 4b. Active Chrono Clockwork / Magnet Field Background Auras
    if (lane.chronoTimer > 0 || lane.magnetTimer > 0) {
      this.drawActiveFieldAuras(ctx, lane, toScreenX, toScreenY, ppm);
    }

    // 5. All Bricks (128x128 3D beveled gem-tiles + seamless connected joins + creeping ivy!)
    for (let i = 0; i < lane.bricks.length; i++) {
      this.drawBrick(ctx, lane.bricks[i], toScreenX, toScreenY, ppm, alpha);
    }

    // 6. Magical Ivy Weld Vines with leaves & blossoms + Theatrical Spell Beams / Spatula FX!
    this.drawVineBonds(ctx, lane, toScreenX, toScreenY, ppm);
    this.drawSpellBeams(ctx, lane, toScreenX, toScreenY, ppm);
    if (lane.dashTrails.length > 0) {
      this.drawDashTrails(ctx, lane, toScreenX, toScreenY, ppm);
    }

    // 6b. Vortex Mirror-Controls Swirling Indicator over Active Piece
    if (lane.vortexTimer > 0 && lane.activePiece) {
      const ap = lane.activePiece.body.getPosition();
      this.drawVortexCurseFX(ctx, toScreenX(ap.x), toScreenY(ap.y), ppm, lane.vortexTimer);
    }

    // 7. Puzzle Mode Laser Line
    if (lane.mode === 'puzzle') {
      this.drawPuzzleLaser(ctx, lane, lx, lw, toScreenY);
    }

    // 8. Dark Fog Curse Cloud
    if (lane.fogTimer > 0) {
      this.drawFogCurse(ctx, lane, lx, lw, toScreenY, ppm);
    }

    for (const s of lane.sinking) this.drawSinkingBrick(ctx, s, toScreenX, toScreenY, ppm);

    // 9. Multi-Layered Shimmering Mystical Sea
    this.drawWater(ctx, lx, lw, lh, toScreenY(PHYSICS.WATER_SURFACE_Y));

    // 10. Particles & Popups
    this.drawParticles(ctx, lane, toScreenX, toScreenY, ppm);
    this.drawPopups(ctx, lane, toScreenX, toScreenY);

    // 11. Ornate Fantasy Lane HUD Card
    this.drawLaneHUD(ctx, lane, theme, lx, lw, totalLanes);

    if (lane.comebackTimer > 0) {
      const pw = Math.min(lw - 24, 250);
      const px = lx + (lw - pw) / 2;
      const py = 100;
      this.roundRect(ctx, px, py, pw, 26, 13);
      ctx.fillStyle = 'rgba(20, 83, 45, 0.88)';
      ctx.fill();
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#bbf7d0';
      ctx.font = '700 11.5px Lato, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`Son Umut  ${Math.ceil(lane.comebackTimer)} sn`, lx + lw / 2, py + 17);

      const sx = toScreenX(0);
      const sy = toScreenY(Math.max(1.5, lane.towerTopY * 0.5));
      ctx.save();
      ctx.globalAlpha = 0.24 + 0.1 * Math.sin(this.time * 5);
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(
        sx,
        sy,
        ppm * 4.2,
        ppm * Math.max(3, lane.towerTopY * 0.6 + 2),
        0,
        0,
        Math.PI * 2
      );
      ctx.stroke();
      ctx.restore();
    }

    if (lane.isEliminated || lane.isFinished) {
      this.drawLaneEndBanner(ctx, lane, lx, lw, lh);
    }
  }

  /** Flags on the player's own lane showing how high each rival tower currently is. */
  private drawRivalHeights(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    allLanes: LaneWorld[],
    lx: number,
    lw: number,
    toScreenY: (y: number) => number
  ): void {
    ctx.save();
    ctx.font = `900 12px ${UI.text}`;
    ctx.textAlign = 'right';
    let lastY = Infinity;
    const rivals = allLanes
      .filter((l) => l !== lane && !l.isEliminated && l.settledTopY > 0.5)
      .sort((a, b) => a.settledTopY - b.settledTopY);
    for (const r of rivals) {
      const y = toScreenY(r.settledTopY);
      if (y < 100 || y > window.innerHeight - 20) continue;
      const labelY = Math.min(y, lastY - 20); // keep labels readable when towers are level
      lastY = labelY;
      const color = WIZARD_THEMES[r.player.wizardId].primary;
      const name = this.fitText(ctx, r.player.name, 90);
      const w = ctx.measureText(name).width + 14;
      const right = lx + lw - 10;
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(right - w - 7, y);
      ctx.lineTo(right - w, labelY - 8);
      ctx.lineTo(right, labelY - 8);
      ctx.lineTo(right, labelY + 9);
      ctx.lineTo(right - w, labelY + 9);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#160f2e';
      ctx.fillText(name, right - 7, labelY + 4.5);
    }
    ctx.restore();
  }

  private drawEndlessLines(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    lx: number,
    lw: number,
    toScreenY: (y: number) => number
  ): void {
    const startM = Math.max(5, Math.floor((lane.cameraY - 16) / 5) * 5);
    const endM = startM + 35;

    for (let my = startM; my <= endM; my += 5) {
      const sy = toScreenY(my);
      if (sy < -20 || sy > window.innerHeight + 20) continue;
      const reached = lane.nextEndlessBlessingY > my + 0.1;
      const isMajorAnchor = my % 10 === 0;

      ctx.save();
      ctx.strokeStyle = reached
        ? 'rgba(148, 163, 184, 0.16)'
        : isMajorAnchor
          ? 'rgba(253, 224, 71, 0.52)'
          : 'rgba(74, 222, 128, 0.42)';
      ctx.lineWidth = isMajorAnchor ? 1.8 : 1.3;
      ctx.setLineDash([6, 7]);
      ctx.beginPath();
      ctx.moveTo(lx + 18, sy);
      ctx.lineTo(lx + lw - 18, sy);
      ctx.stroke();
      ctx.setLineDash([]);

      if (!reached) {
        ctx.fillStyle = isMajorAnchor ? '#fde047' : '#86efac';
        ctx.font = '700 10.5px Lato, sans-serif';
        ctx.fillText(
          isMajorAnchor ? `${my} m  +1 can` : `${my} m  büyü`,
          lx + 22,
          sy - 5
        );
      }
      ctx.restore();
    }

    if (lane.endlessBestRecord > 1.0) {
      const ry = toScreenY(lane.endlessBestRecord);
      if (ry >= -20 && ry <= window.innerHeight + 20) {
        ctx.save();
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([12, 6]);
        ctx.beginPath();
        ctx.moveTo(lx + 12, ry);
        ctx.lineTo(lx + lw - 12, ry);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#fde047';
        ctx.font = '800 11.5px Lato, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`Rekorun  ${lane.endlessBestRecord.toFixed(1)} m`, lx + lw - 16, ry - 6);
        ctx.restore();
      }
    }
  }

  private drawAlignmentGuides(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    piece: BrickEntity,
    toScreenX: (x: number) => number,
    toScreenY: (y: number) => number,
    ppm: number,
    theme: WizardTheme
  ): void {
    const cos = Math.cos(lane.targetAngle);
    const sin = Math.sin(lane.targetAngle);
    let minX = 999;
    let maxX = -999;
    let minY = 999;

    for (const [cx, cy] of piece.cells) {
      const rx = (cx * cos - cy * sin) * piece.scale;
      const ry = (cx * sin + cy * cos) * piece.scale;
      const half = 0.5 * piece.scale;
      if (rx - half < minX) minX = rx - half;
      if (rx + half > maxX) maxX = rx + half;
      if (ry - half < minY) minY = ry - half;
    }

    const ghostY = lane.computeGhostDropY();
    const leftX = toScreenX(lane.targetX + minX);
    const rightX = toScreenX(lane.targetX + maxX);
    const topY = toScreenY(piece.body.getPosition().y + minY);
    const bottomY = toScreenY(ghostY !== null ? ghostY + minY : -1.5);
    const pal = TETROMINO_PALETTES[piece.type];

    if (bottomY > topY) {
      const grad = ctx.createLinearGradient(0, topY, 0, bottomY);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.13)');
      grad.addColorStop(0.7, 'rgba(125, 211, 252, 0.05)');
      grad.addColorStop(1, 'rgba(125, 211, 252, 0.01)');

      ctx.fillStyle = grad;
      ctx.fillRect(leftX, topY, rightX - leftX, bottomY - topY);

      ctx.save();
      ctx.strokeStyle = theme.primary;
      ctx.globalAlpha = 0.36;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(leftX, topY);
      ctx.lineTo(leftX, bottomY);
      ctx.moveTo(rightX, topY);
      ctx.lineTo(rightX, bottomY);
      ctx.stroke();
      ctx.restore();
    }

    // Crisp Glowing Holographic Blueprint Ghost Preview (never muddy!)
    if (ghostY !== null && piece.body.getPosition().y - ghostY > 0.65) {
      const cellPx = ppm * piece.scale;
      const pulse = 0.65 + 0.25 * Math.sin(this.time * 7);

      ctx.save();
      ctx.translate(toScreenX(lane.targetX), toScreenY(ghostY));
      ctx.rotate(-lane.targetAngle);

      // Subtle translucent colored energy fill
      ctx.globalAlpha = 0.17;
      ctx.fillStyle = pal.light;
      for (const [cx, cy] of piece.cells) {
        const dx = cx * cellPx - cellPx * 0.48;
        const dy = -cy * cellPx - cellPx * 0.48;
        this.roundRect(ctx, dx, dy, cellPx * 0.96, cellPx * 0.96, 4);
        ctx.fill();
      }

      // Crisp glowing colored outline + inner white reticle frame
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = pal.light;
      ctx.lineWidth = 2.0;
      for (const [cx, cy] of piece.cells) {
        const dx = cx * cellPx - cellPx * 0.48;
        const dy = -cy * cellPx - cellPx * 0.48;
        this.roundRect(ctx, dx, dy, cellPx * 0.96, cellPx * 0.96, 4);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawPlatforms(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    toScreenX: (x: number) => number,
    toScreenY: (y: number) => number,
    ppm: number
  ): void {
    const bases = lane.platforms.filter((p) => !p.isTooth);
    const teeth = lane.platforms.filter((p) => p.isTooth);

    for (const seg of bases) {
      this.drawSinglePlatformSegment(ctx, seg, toScreenX, toScreenY, ppm, true);
    }
    for (const seg of teeth) {
      this.drawSinglePlatformSegment(ctx, seg, toScreenX, toScreenY, ppm, false);
    }

    if (lane.extraPlatformTimer > 0) {
      const pulse =
        lane.extraPlatformTimer < 5
          ? 0.45 + 0.45 * Math.sin(this.time * 14)
          : 0.88 + 0.1 * Math.sin(this.time * 4);
      for (const b of lane.extraPlatformBodies) {
        const pos = b.getPosition();
        const cx = toScreenX(pos.x);
        const cy = toScreenY(pos.y);
        const w = 2.0 * ppm;
        const h = 0.5 * ppm;

        ctx.save();
        ctx.globalAlpha = pulse;
        ctx.translate(cx, cy);
        const cGrad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
        cGrad.addColorStop(0, '#e0f2fe');
        cGrad.addColorStop(0.4, '#38bdf8');
        cGrad.addColorStop(1, '#0369a1');
        this.roundRect(ctx, -w / 2, -h / 2, w, h, 5);
        ctx.fillStyle = cGrad;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  /**
   * 2.5D Hand-Crafted Floating Fantasy Sky Island & Sculpted Masonry Battlements!
   */
  private drawSinglePlatformSegment(
    ctx: CanvasRenderingContext2D,
    seg: PlatformSegment,
    toScreenX: (x: number) => number,
    toScreenY: (y: number) => number,
    ppm: number,
    drawUndersideCliff: boolean
  ): void {
    const cx = toScreenX(seg.x);
    const cy = toScreenY(seg.y - seg.height / 2);
    const w = seg.width * ppm;
    const h = seg.height * ppm;

    ctx.save();
    ctx.translate(cx, cy);
    if (seg.angle) ctx.rotate(-seg.angle);

    if (drawUndersideCliff) {
      const rockDepth = Math.max(h * 1.95, ppm * 2.3);

      // 1. Multi-faceted 3D Craggy Floating Rock Cliff
      // Center deep rock body
      ctx.fillStyle = '#27233a';
      ctx.strokeStyle = '#110c1d';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-w * 0.47, h * 0.42);
      ctx.lineTo(w * 0.47, h * 0.42);
      ctx.lineTo(w * 0.36, rockDepth * 0.58);
      ctx.lineTo(w * 0.14, rockDepth * 0.88);
      ctx.lineTo(-w * 0.02, rockDepth * 1.08);
      ctx.lineTo(-w * 0.22, rockDepth * 0.82);
      ctx.lineTo(-w * 0.4, rockDepth * 0.54);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Lit left 3D rock facet (warm sunset rim-light matching bg_sky!)
      ctx.fillStyle = '#4a3f5c';
      ctx.beginPath();
      ctx.moveTo(-w * 0.46, h * 0.44);
      ctx.lineTo(-w * 0.06, h * 0.44);
      ctx.lineTo(-w * 0.02, rockDepth * 1.06);
      ctx.lineTo(-w * 0.22, rockDepth * 0.82);
      ctx.lineTo(-w * 0.39, rockDepth * 0.54);
      ctx.closePath();
      ctx.fill();

      // Deep indigo right shadow facet
      ctx.fillStyle = '#181426';
      ctx.beginPath();
      ctx.moveTo(w * 0.12, h * 0.44);
      ctx.lineTo(w * 0.46, h * 0.44);
      ctx.lineTo(w * 0.35, rockDepth * 0.58);
      ctx.lineTo(w * 0.14, rockDepth * 0.88);
      ctx.lineTo(-w * 0.02, rockDepth * 1.06);
      ctx.closePath();
      ctx.fill();

      // Floating detached mini rock pebbles hovering beneath island tip!
      const bob1 = Math.sin(this.time * 2.4 + seg.x) * 3.5;
      const bob2 = Math.cos(this.time * 2.9 + seg.x) * 3;
      ctx.fillStyle = '#3b334d';
      ctx.strokeStyle = '#110c1d';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(-w * 0.24, rockDepth * 1.02 + bob1, 5.5, 3.8, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(w * 0.19, rockDepth * 1.08 + bob2, 4.5, 3.2, -0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Lush hanging vine garlands with leaves
      if (w >= 44) {
        for (const vx of [-w * 0.34, w * 0.28]) {
          const sway = Math.sin(this.time * 2.1 + vx) * 3;
          ctx.strokeStyle = '#15803d';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(vx, h * 0.46);
          ctx.quadraticCurveTo(vx + sway, rockDepth * 0.65, vx + sway * 1.3, rockDepth * 0.88);
          ctx.stroke();

          ctx.fillStyle = '#4ade80';
          ctx.beginPath();
          ctx.ellipse(vx + sway * 0.7, rockDepth * 0.68, 4.5, 2.4, 0.5, 0, Math.PI * 2);
          ctx.ellipse(vx + sway * 1.1, rockDepth * 0.82, 4, 2.2, -0.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Glowing Arcane Leyline Crystal Core inside rocky alcove!
      const cPulse = 0.8 + 0.2 * Math.sin(this.time * 3.5 + seg.x);
      const coreY = rockDepth * 0.66;
      const coreGlow = ctx.createRadialGradient(0, coreY, 2, 0, coreY, ppm * 0.95);
      coreGlow.addColorStop(0, `rgba(125, 211, 252, ${(0.65 * cPulse).toFixed(2)})`);
      coreGlow.addColorStop(0.5, `rgba(56, 189, 248, ${(0.24 * cPulse).toFixed(2)})`);
      coreGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = coreGlow;
      ctx.beginPath();
      ctx.arc(0, coreY, ppm * 0.95, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, coreY - 9);
      ctx.lineTo(7, coreY);
      ctx.lineTo(0, coreY + 10);
      ctx.lineTo(-7, coreY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 2. Sculpted Chiseled Stone / Crystal / Wood Deck Blocks
    const cornerR = seg.isTooth ? 4 : 6;
    this.roundRect(ctx, -w / 2, -h / 2, w, h, cornerR);
    ctx.fillStyle = '#110c1d';
    ctx.fill();

    const grad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    if (seg.style === 'crystal') {
      grad.addColorStop(0, '#bae6fd');
      grad.addColorStop(0.28, '#0ea5e9');
      grad.addColorStop(1, '#0c4a6e');
    } else if (seg.style === 'wood') {
      grad.addColorStop(0, '#f59e0b');
      grad.addColorStop(0.32, '#b45309');
      grad.addColorStop(1, '#451a03');
    } else if (seg.style === 'pillar') {
      // Dwarven gold-trimmed battlement tooth!
      grad.addColorStop(0, '#94a3b8');
      grad.addColorStop(0.3, '#64748b');
      grad.addColorStop(1, '#334155');
    } else {
      grad.addColorStop(0, '#94a3b8');
      grad.addColorStop(0.25, '#64748b');
      grad.addColorStop(1, '#29253b');
    }

    this.roundRect(ctx, -w / 2 + 2, -h / 2 + 2, w - 4, h - 4, Math.max(2, cornerR - 1.5));
    ctx.fillStyle = grad;
    ctx.fill();

    // Individual 1.0m Masonry Block Bevels & Mortar Seams!
    const cols = Math.max(1, Math.round(seg.width));
    const colW = (w - 4) / cols;
    for (let c = 0; c < cols; c++) {
      const bx = -w / 2 + 2 + c * colW;
      // Top stone highlight per masonry block
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.fillRect(bx + 2, -h / 2 + 3, colW - 4, 3.5);

      if (c > 0) {
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.52)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(bx, -h / 2 + 3);
        ctx.lineTo(bx, h / 2 - 3);
        ctx.stroke();
      }
    }

    // Lush Emerald Grass Turf Overhang OR Golden Dwarven Capstone!
    if (seg.style === 'pillar') {
      // Ornate golden rune capstone on stabilizing protrusions!
      const capGrad = ctx.createLinearGradient(0, -h / 2, 0, -h / 2 + 8);
      capGrad.addColorStop(0, '#fef08a');
      capGrad.addColorStop(1, '#d97706');
      this.roundRect(ctx, -w / 2 + 2, -h / 2 + 2, w - 4, Math.min(7, h * 0.28), 2.5);
      ctx.fillStyle = capGrad;
      ctx.fill();

      // Carved golden diamond emblem in center of tooth
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.lineTo(4, 1);
      ctx.lineTo(0, 6);
      ctx.lineTo(-4, 1);
      ctx.closePath();
      ctx.stroke();
    } else if (seg.style === 'ruin' || seg.style === 'stone') {
      // Organic lush green turf carpet with overhanging grass tufts!
      ctx.fillStyle = '#16a34a';
      this.roundRect(ctx, -w / 2 + 1.5, -h / 2 + 1, w - 3, 6.5, 3);
      ctx.fill();
      ctx.fillStyle = '#4ade80';
      this.roundRect(ctx, -w / 2 + 2, -h / 2 + 1, w - 4, 3.5, 2);
      ctx.fill();

      // Overhanging scalloped grass tufts
      ctx.fillStyle = '#22c55e';
      const tuftCount = Math.min(16, Math.max(2, Math.floor(w / 14)));
      for (let t = 0; t < tuftCount; t++) {
        const tx = -w / 2 + 8 + (t / Math.max(1, tuftCount - 1)) * (w - 16);
        ctx.beginPath();
        ctx.arc(tx, -h / 2 + 6, 3.2, 0, Math.PI);
        ctx.fill();
      }
    }

    // Subtle 0.5-block precision ticks along top rim
    if (seg.width >= 2.0) {
      const halfUnits = Math.round(seg.width * 2);
      for (let u = 1; u < halfUnits; u++) {
        const tx = -w / 2 + u * 0.5 * ppm;
        const isWhole = u % 2 === 0;
        ctx.strokeStyle = isWhole ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.22)';
        ctx.lineWidth = isWhole ? 1.5 : 1;
        ctx.beginPath();
        ctx.moveTo(tx, -h / 2 + 1.5);
        ctx.lineTo(tx, -h / 2 + (isWhole ? 7.5 : 4.5));
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawScalesIsland(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    toScreenX: (x: number) => number,
    toScreenY: (y: number) => number,
    ppm: number,
    alpha: number
  ): void {
    const beamAngle = lane.getBeamAngle(alpha);
    const pivotX = toScreenX(0);
    const pivotY = toScreenY(-0.45);

    ctx.save();
    ctx.translate(pivotX, pivotY);

    const pedGrad = ctx.createLinearGradient(0, 0, 0, ppm * 2.5);
    pedGrad.addColorStop(0, '#64748b');
    pedGrad.addColorStop(0.5, '#334155');
    pedGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = pedGrad;
    ctx.beginPath();
    ctx.moveTo(-ppm * 0.58, 0);
    ctx.lineTo(ppm * 0.58, 0);
    ctx.lineTo(ppm * 1.18, ppm * 2.5);
    ctx.lineTo(-ppm * 1.18, ppm * 2.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.stroke();

    const gaugeR = ppm * 1.55;
    const tiltRatio = Math.min(1, Math.abs(beamAngle) / PHYSICS.SCALES_MAX_ANGLE);
    const gaugeColor =
      tiltRatio > 0.72 ? '#fb7185' : tiltRatio > 0.42 ? '#f59e0b' : '#4ade80';

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, gaugeR, Math.PI * 0.25, Math.PI * 0.75);
    ctx.stroke();

    const needleAngle = Math.PI * 0.5 - beamAngle * 1.4;
    ctx.strokeStyle = gaugeColor;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(needleAngle) * gaugeR, Math.sin(needleAngle) * gaugeR);
    ctx.stroke();

    const deg = ((-beamAngle * 180) / Math.PI).toFixed(1);
    ctx.fillStyle = gaugeColor;
    ctx.font = '800 11px Lato, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      lane.beamStabilizeTimer > 0 ? 'Kilitli' : `${Math.abs(Number(deg)).toFixed(0)}°`,
      0,
      gaugeR + 14
    );

    ctx.save();
    ctx.rotate(-beamAngle * 2.5);
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 2;
    const gearR = ppm * 0.48;
    ctx.beginPath();
    for (let t = 0; t < 8; t++) {
      const a = (t / 8) * Math.PI * 2;
      ctx.rect(Math.cos(a) * gearR - 3, Math.sin(a) * gearR - 3, 6, 6);
    }
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, gearR * 0.85, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    ctx.save();
    ctx.translate(toScreenX(0), toScreenY(0));
    ctx.rotate(-beamAngle);

    for (const seg of lane.platforms) {
      const sx = seg.x * ppm;
      const sy = -(seg.y - seg.height / 2) * ppm;
      const w = seg.width * ppm;
      const h = seg.height * ppm;

      this.roundRect(ctx, sx - w / 2, sy - h / 2, w, h, seg.isTooth ? 4 : 6);
      ctx.fillStyle = '#110c1d';
      ctx.fill();

      const grad = ctx.createLinearGradient(0, sy - h / 2, 0, sy + h / 2);
      if (seg.isTooth) {
        grad.addColorStop(0, '#fef08a');
        grad.addColorStop(0.35, '#d97706');
        grad.addColorStop(1, '#78350f');
      } else {
        grad.addColorStop(0, lane.beamStabilizeTimer > 0 ? '#86efac' : '#bae6fd');
        grad.addColorStop(0.35, '#0284c7');
        grad.addColorStop(1, '#1e293b');
      }

      this.roundRect(ctx, sx - w / 2 + 2, sy - h / 2 + 2, w - 4, h - 4, seg.isTooth ? 3 : 4.5);
      ctx.fillStyle = grad;
      ctx.fill();

      if (!seg.isTooth) {
        const halfUnits = Math.round(seg.width * 2);
        for (let u = 1; u < halfUnits; u++) {
          const tx = sx - w / 2 + u * 0.5 * ppm;
          const isWhole = u % 2 === 0;
          ctx.strokeStyle = isWhole ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.2)';
          ctx.lineWidth = isWhole ? 1.4 : 1;
          ctx.beginPath();
          ctx.moveTo(tx, sy - h / 2 + 2);
          ctx.lineTo(tx, sy - h / 2 + (isWhole ? 7.5 : 4.5));
          ctx.stroke();
        }
      }
    }

    ctx.restore();
  }

  private drawFloatingCrystals(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    toScreenX: (x: number) => number,
    toScreenY: (y: number) => number,
    ppm: number
  ): void {
    const palette: Record<
      FloatingCrystal['kind'],
      { core: string; rim: string; glow: string; badge?: string }
    > = {
      mana: { core: '#e0f2fe', rim: '#38bdf8', glow: 'rgba(56, 189, 248, 0.42)' },
      sun: { core: '#fef9c3', rim: '#f59e0b', glow: 'rgba(253, 224, 71, 0.45)' },
      emerald: { core: '#dcfce7', rim: '#22c55e', glow: 'rgba(74, 222, 128, 0.42)' },
      chaos: { core: '#f3e8ff', rim: '#c084fc', glow: 'rgba(192, 132, 252, 0.5)', badge: '×2' },
      heart: { core: '#ffe4e6', rim: '#fb7185', glow: 'rgba(251, 113, 133, 0.5)', badge: '+1' },
    };

    for (const cr of lane.crystals) {
      if (cr.collected) continue;
      const bob = Math.sin(this.time * 3.2 + cr.phase) * 4.5;
      const sx = toScreenX(cr.x);
      const sy = toScreenY(cr.y) + bob;
      const r = cr.radius * ppm;
      const pal = palette[cr.kind];

      ctx.save();
      ctx.translate(sx, sy);

      const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 2.1);
      aura.addColorStop(0, pal.glow);
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, r * 2.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.rotate(this.time * 1.8 + cr.phase);
      ctx.strokeStyle = pal.rim;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.28, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = pal.rim;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.98);
      ctx.lineTo(r * 0.72, 0);
      ctx.lineTo(0, r * 0.98);
      ctx.lineTo(-r * 0.72, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = pal.core;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.56);
      ctx.lineTo(r * 0.36, 0);
      ctx.lineTo(0, r * 0.56);
      ctx.lineTo(-r * 0.36, 0);
      ctx.closePath();
      ctx.fill();

      if (pal.badge) {
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 10px Lato, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(pal.badge, 0, -r * 1.38);
      }

      ctx.restore();
    }
  }

  private drawBrick(
    ctx: CanvasRenderingContext2D,
    brick: BrickEntity,
    toScreenX: (x: number) => number,
    toScreenY: (y: number) => number,
    ppm: number,
    alpha: number
  ): void {
    const pos = brick.body.getPosition();
    const currAngle = brick.body.getAngle();
    const ix = brick.prevX + (pos.x - brick.prevX) * alpha;
    const iy = brick.prevY + (pos.y - brick.prevY) * alpha;
    const iAngle = brick.prevAngle + (currAngle - brick.prevAngle) * alpha;

    const tile = this.assets.getBlockTile(brick.type, brick.modifier);
    const cellPx = ppm * brick.scale;
    const pal = TETROMINO_PALETTES[brick.type];

    ctx.save();
    ctx.translate(toScreenX(ix), toScreenY(iy));
    if (brick.squash > 0) {
      // Touchdown squash: flattens and springs back, anchored near the brick's underside
      const q = Math.sin(brick.squash * Math.PI) * 0.09;
      const foot = cellPx * 0.75;
      ctx.translate(0, foot);
      ctx.scale(1 + q * 0.6, 1 - q);
      ctx.translate(0, -foot);
    }
    ctx.rotate(-iAngle);

    // Subtle ground/ambient drop-shadow behind each tetromino for 2.5D pop!
    ctx.fillStyle = 'rgba(7, 10, 25, 0.32)';
    for (const [cx, cy] of brick.cells) {
      this.roundRect(
        ctx,
        cx * cellPx - cellPx * 0.49 + 2,
        -cy * cellPx - cellPx * 0.49 + 3,
        cellPx,
        cellPx,
        4
      );
      ctx.fill();
    }

    if (brick.modifier === 'giant' || brick.modifier === 'meteor' || brick.hasIvy) {
      const auraColor =
        brick.modifier === 'giant'
          ? 'rgba(217, 70, 239, 0.36)'
          : brick.modifier === 'meteor'
            ? 'rgba(251, 113, 133, 0.4)'
            : 'rgba(74, 222, 128, 0.34)';
      ctx.fillStyle = auraColor;
      for (const [cx, cy] of brick.cells) {
        this.roundRect(
          ctx,
          cx * cellPx - cellPx * 0.57,
          -cy * cellPx - cellPx * 0.57,
          cellPx * 1.14,
          cellPx * 1.14,
          7
        );
        ctx.fill();
      }
    }

    for (const [cx, cy] of brick.cells) {
      const dx = cx * cellPx - cellPx / 2;
      const dy = -cy * cellPx - cellPx / 2;
      ctx.drawImage(tile, dx, dy, cellPx, cellPx);
    }

    // Seamless Connected Bridge Joins across shared edges with 3D highlight!
    if (brick.modifier !== 'ice' && !this.assets.getImage(`block_${brick.type}`)) {
      const bridgeColor = brick.modifier === 'stone' ? '#64748b' : pal.base;
      const cells = brick.cells;
      for (let a = 0; a < cells.length; a++) {
        for (let b = a + 1; b < cells.length; b++) {
          const [x1, y1] = cells[a];
          const [x2, y2] = cells[b];
          const ddx = x2 - x1;
          const ddy = y2 - y1;
          if (Math.abs(ddx) === 1 && ddy === 0) {
            const midX = (x1 + x2) * 0.5 * cellPx;
            const cyPx = -y1 * cellPx;
            ctx.fillStyle = bridgeColor;
            ctx.fillRect(midX - cellPx * 0.1, cyPx - cellPx * 0.36, cellPx * 0.2, cellPx * 0.72);
            ctx.fillStyle = brick.modifier === 'stone' ? '#94a3b8' : pal.light;
            ctx.fillRect(midX - cellPx * 0.1, cyPx - cellPx * 0.42, cellPx * 0.2, cellPx * 0.08);
          } else if (ddx === 0 && Math.abs(ddy) === 1) {
            const cxPx = x1 * cellPx;
            const midY = -((y1 + y2) * 0.5) * cellPx;
            ctx.fillStyle = bridgeColor;
            ctx.fillRect(cxPx - cellPx * 0.36, midY - cellPx * 0.1, cellPx * 0.72, cellPx * 0.2);
          }
        }
      }
    }

    // Lush Multi-Cell Creeping Ivy Vines, Tendrils, Leaves & Golden Blossoms across Ivy-bound blocks!
    if (brick.hasIvy && !brick.isActive) {
      ctx.lineCap = 'round';
      for (let i = 0; i < brick.cells.length; i++) {
        const [cx, cy] = brick.cells[i];
        const px = cx * cellPx;
        const py = -cy * cellPx;
        const h = cellPx * 0.42;

        ctx.strokeStyle = '#052e16';
        ctx.lineWidth = Math.max(3, cellPx * 0.12);
        ctx.beginPath();
        ctx.moveTo(px - h, py + h * 0.7);
        ctx.bezierCurveTo(px - h * 0.3, py - h * 0.8, px + h * 0.4, py + h * 0.6, px + h, py - h * 0.7);
        ctx.stroke();

        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth = Math.max(1.8, cellPx * 0.065);
        ctx.stroke();

        // Shaded emerald leaf pair
        ctx.fillStyle = '#86efac';
        ctx.beginPath();
        ctx.ellipse(px - h * 0.25, py - h * 0.1, cellPx * 0.15, cellPx * 0.08, -0.6, 0, Math.PI * 2);
        ctx.ellipse(px + h * 0.35, py - h * 0.15, cellPx * 0.14, cellPx * 0.075, 0.5, 0, Math.PI * 2);
        ctx.fill();

        if (i % 2 === 0) {
          ctx.fillStyle = '#fde047';
          ctx.beginPath();
          ctx.arc(px + h * 0.1, py + h * 0.05, Math.max(2, cellPx * 0.07), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }

  private drawSinkingBrick(
    ctx: CanvasRenderingContext2D,
    s: SinkingBrick,
    toScreenX: (x: number) => number,
    toScreenY: (y: number) => number,
    ppm: number
  ): void {
    const tile = this.assets.getBlockTile(s.type, s.modifier);
    const cell = ppm * s.scale;
    ctx.save();
    ctx.globalAlpha = Math.min(1, (s.life / s.maxLife) * 1.4);
    ctx.translate(toScreenX(s.x), toScreenY(s.y));
    ctx.rotate(-s.angle);
    for (const [cx, cy] of s.cells) {
      ctx.drawImage(tile, cx * cell - cell / 2, -cy * cell - cell / 2, cell, cell);
    }
    ctx.restore();
  }

  private drawVineBonds(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    toScreenX: (x: number) => number,
    toScreenY: (y: number) => number,
    ppm: number
  ): void {
    if (lane.vineBonds.length === 0) return;

    ctx.save();
    ctx.lineCap = 'round';
    for (const vb of lane.vineBonds) {
      const wa = vb.brickA.body.getWorldPoint(vb.localA);
      const wb = vb.bodyB.getWorldPoint(vb.localB);
      const x1 = toScreenX(wa.x);
      const y1 = toScreenY(wa.y);
      const x2 = toScreenX(wb.x);
      const y2 = toScreenY(wb.y);

      const mx = (x1 + x2) * 0.5 + Math.sin(this.time * 3 + x1) * 3.5;
      const my = (y1 + y2) * 0.5 - 5;

      ctx.strokeStyle = '#052e16';
      ctx.lineWidth = Math.max(5, ppm * 0.18);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(mx, my, x2, y2);
      ctx.stroke();

      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = Math.max(2.6, ppm * 0.1);
      ctx.stroke();

      // Shaded leaf & golden fairy blossom at midpoint
      ctx.fillStyle = '#86efac';
      ctx.beginPath();
      ctx.ellipse(mx - 3, my, 5, 2.6, -0.5, 0, Math.PI * 2);
      ctx.ellipse(mx + 3, my, 5, 2.6, 0.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(mx, my, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawActiveFieldAuras(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    toScreenX: (x: number) => number,
    toScreenY: (y: number) => number,
    ppm: number
  ): void {
    const cx = toScreenX(lane.towerComX * 0.35);
    const cy = toScreenY(Math.max(2.0, lane.towerTopY * 0.5 + 1.0));

    // 1. Chrono Time-Dilation Celestial Clockwork Dome
    if (lane.chronoTimer > 0) {
      const r = ppm * 4.4;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.globalAlpha = Math.min(0.42, lane.chronoTimer * 0.18);

      const dome = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r);
      dome.addColorStop(0, 'rgba(45, 212, 191, 0.12)');
      dome.addColorStop(0.8, 'rgba(45, 212, 191, 0.28)');
      dome.addColorStop(1, 'rgba(45, 212, 191, 0)');
      ctx.fillStyle = dome;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#5eead4';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
      ctx.stroke();

      // Clockwork 12-hour ticks & rotating celestial hands!
      for (let h = 0; h < 12; h++) {
        const a = (h / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.74, Math.sin(a) * r * 0.74);
        ctx.lineTo(Math.cos(a) * r * 0.84, Math.sin(a) * r * 0.84);
        ctx.stroke();
      }
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#fde047';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(this.time * 0.9) * r * 0.62, Math.sin(this.time * 0.9) * r * 0.62);
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(this.time * 3.4) * r * 0.44, Math.sin(this.time * 3.4) * r * 0.44);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Magnet Core Inward Field Arcs
    if (lane.magnetTimer > 0) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.globalAlpha = Math.min(0.55, lane.magnetTimer * 0.22);
      for (let ring = 0; ring < 3; ring++) {
        const phase = ((this.time * 1.6 + ring * 0.33) % 1);
        const rx = ppm * (4.2 - phase * 2.8);
        const ry = ppm * Math.max(2.2, lane.towerTopY * 0.45 + 1.2);
        ctx.strokeStyle = ring % 2 === 0 ? '#60a5fa' : '#f87171';
        ctx.globalAlpha = (1 - phase) * 0.55;
        ctx.lineWidth = 2;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawVortexCurseFX(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    ppm: number,
    rem: number
  ): void {
    ctx.save();
    ctx.translate(sx, sy);

    ctx.save();
    ctx.rotate(-this.time * 5.5);
    ctx.strokeStyle = 'rgba(232, 121, 249, 0.72)';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, ppm * 2.1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#f5d0fe';
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.lineWidth = 3.5;
    ctx.font = '800 12px Lato, sans-serif';
    ctx.textAlign = 'center';
    const txt = `Yönler ters  ${Math.ceil(rem)} sn`;
    ctx.strokeText(txt, 0, -ppm * 2.3);
    ctx.fillText(txt, 0, -ppm * 2.3);
    ctx.restore();
  }

  /** Arcane Dash afterimages: 4 fading ghost copies + speed streaks + flush-impact flash. */
  private drawDashTrails(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    toScreenX: (x: number) => number,
    toScreenY: (y: number) => number,
    ppm: number
  ): void {
    for (const fx of lane.dashTrails) {
      const k = Math.max(0, fx.life / fx.maxLife);
      const cellPx = ppm * fx.scale;
      const sy = toScreenY(fx.y);
      const ghosts = 4;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let g = 0; g < ghosts; g++) {
        const t = g / ghosts; // 0 = origin, -> destination
        const gx = fx.fromX + (fx.toX - fx.fromX) * t;
        ctx.save();
        ctx.translate(toScreenX(gx), sy);
        ctx.rotate(-fx.angle);
        ctx.globalAlpha = k * (0.12 + 0.22 * t);
        ctx.fillStyle = fx.color;
        for (const [cx, cy] of fx.cells) {
          this.roundRect(ctx, cx * cellPx - cellPx * 0.47, -cy * cellPx - cellPx * 0.47, cellPx * 0.94, cellPx * 0.94, 4);
          ctx.fill();
        }
        ctx.restore();
      }

      // Speed streaks
      const x1 = toScreenX(fx.fromX);
      const x2 = toScreenX(fx.toX);
      ctx.globalAlpha = k * 0.7;
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) {
        const yy = sy + i * cellPx * 0.32;
        const shrink = Math.abs(i) * 0.12;
        ctx.moveTo(x1 + (x2 - x1) * shrink, yy);
        ctx.lineTo(x2 - (x2 - x1) * 0.08, yy);
      }
      ctx.stroke();

      // Flush impact flash on the obstacle side
      if (fx.hitWall) {
        const dir = Math.sign(fx.toX - fx.fromX) || 1;
        const ix = x2 + dir * cellPx * 1.0;
        const r = cellPx * (0.5 + (1 - k) * 0.9);
        const grad = ctx.createRadialGradient(ix, sy, 0, ix, sy, r);
        grad.addColorStop(0, 'rgba(255,255,255,0.85)');
        grad.addColorStop(0.4, fx.color);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = k;
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(ix, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawSpellBeams(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    toScreenX: (x: number) => number,
    toScreenY: (y: number) => number,
    ppm: number
  ): void {
    if (lane.spellBeams.length === 0) return;

    for (const fx of lane.spellBeams) {
      const progress = 1 - fx.life / fx.maxLife;
      const alpha = Math.min(1, (fx.life / fx.maxLife) * 1.6);
      const x1 = toScreenX(fx.fromX);
      const y1 = toScreenY(fx.fromY);
      const x2 = toScreenX(fx.toX);
      const y2 = toScreenY(fx.toY);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (fx.kind === 'spatula') {
        // Giant Animated Golden Spectral Spatula scooping & leveling the block!
        const slideX = x1 + (x2 - x1) * Math.min(1, progress * 2.2);
        const liftY = y2 - Math.sin(progress * Math.PI) * ppm * 0.35;
        ctx.translate(slideX, liftY);
        ctx.rotate(-0.12 + Math.sin(progress * Math.PI) * 0.14);

        // Wooden grip handle on the left
        ctx.fillStyle = '#110c1d';
        this.roundRect(ctx, -ppm * 3.1, -5, ppm * 1.4, 10, 4);
        ctx.fill();
        ctx.fillStyle = '#b45309';
        this.roundRect(ctx, -ppm * 3.05, -3.5, ppm * 1.3, 7, 3);
        ctx.fill();

        // Angled neck
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(-ppm * 1.75, 0);
        ctx.lineTo(-ppm * 1.1, 4);
        ctx.stroke();

        // Wide Slotted Golden Spatula Blade right under the tetromino!
        const bw = ppm * 2.5;
        const bh = 9;
        const bladeGrad = ctx.createLinearGradient(-ppm * 1.1, 0, -ppm * 1.1 + bw, 0);
        bladeGrad.addColorStop(0, '#f59e0b');
        bladeGrad.addColorStop(0.5, '#fef08a');
        bladeGrad.addColorStop(1, '#fbbf24');

        ctx.fillStyle = '#110c1d';
        this.roundRect(ctx, -ppm * 1.15, 0, bw + 3, bh + 3, 4);
        ctx.fill();
        ctx.fillStyle = bladeGrad;
        this.roundRect(ctx, -ppm * 1.1, 1.5, bw, bh, 3);
        ctx.fill();
      } else if (fx.kind === 'lightning') {
        // Crackling Jagged Golden-White Lightning Bolt from Wizard Staff to Vaporized Block!
        const segs = 8;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        const pts: Array<[number, number]> = [[x1, y1]];
        for (let s = 1; s < segs; s++) {
          const t = s / segs;
          const jx = x1 + (x2 - x1) * t + (Math.sin(this.time * 55 + s * 7) * 14);
          const jy = y1 + (y2 - y1) * t + (Math.cos(this.time * 48 + s * 5) * 14);
          pts.push([jx, jy]);
          ctx.lineTo(jx, jy);
        }
        pts.push([x2, y2]);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
        ctx.stroke();
      } else if (fx.kind === 'quake') {
        // Seismic Jagged Fault Line across Island
        ctx.strokeStyle = '#f97316';
        ctx.lineWidth = 5;
        ctx.beginPath();
        const steps = 10;
        for (let s = 0; s <= steps; s++) {
          const px = x1 + ((x2 - x1) * s) / steps;
          const py = y1 + (s % 2 === 0 ? -7 : 7) * (1 - progress);
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      } else {
        // Smooth Curved Arcane Staff Beam + Bright White Core + Impact Starburst
        const mx = (x1 + x2) * 0.5;
        const my = Math.min(y1, y2) - 26;

        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(mx, my, x2, y2);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.8;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x2, y2, 7 * alpha, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  private drawRaceLines(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    lx: number,
    lw: number,
    toScreenY: (y: number) => number
  ): void {
    // Mana Milestone Lines with glowing crystal diamonds
    for (let my = 4.2; my < lane.raceTargetHeight - 0.5; my += 4.2) {
      const sy = toScreenY(my);
      if (sy < -20 || sy > window.innerHeight + 20) continue;
      const reached = lane.nextManaLineY > my + 0.1;

      ctx.save();
      ctx.strokeStyle = reached ? 'rgba(148, 163, 184, 0.14)' : 'rgba(125, 211, 252, 0.44)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 7]);
      ctx.beginPath();
      ctx.moveTo(lx + 24, sy);
      ctx.lineTo(lx + lw - 24, sy);
      ctx.stroke();
      ctx.setLineDash([]);

      if (!reached) {
        // Mini glowing mana crystal badge on left edge
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(lx + 18, sy - 5);
        ctx.lineTo(lx + 23, sy);
        ctx.lineTo(lx + 18, sy + 5);
        ctx.lineTo(lx + 13, sy);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#bae6fd';
        ctx.font = '700 10px Lato, sans-serif';
        if (lane.nextManaLineY >= my - 0.1) ctx.fillText('Büyü', lx + 28, sy - 5);
      }
      ctx.restore();
    }

    // Ornate Fantasy Finish Line Portal & Twin Floating Obelisks!
    const fy = toScreenY(lane.raceTargetHeight);
    ctx.save();
    const holding = lane.finishHoldTimer > 0;
    const glowColor = holding ? '#4ade80' : '#fbbf24';

    // Soft golden starlight aura band along the finish beam
    const band = ctx.createLinearGradient(0, fy - 12, 0, fy + 14);
    band.addColorStop(0, 'rgba(251, 191, 36, 0)');
    band.addColorStop(0.5, holding ? 'rgba(74, 222, 128, 0.34)' : 'rgba(251, 191, 36, 0.24)');
    band.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = band;
    ctx.fillRect(lx + 14, fy - 12, lw - 28, 26);

    ctx.strokeStyle = glowColor;
    ctx.lineWidth = holding ? 4 : 2.8;
    ctx.beginPath();
    ctx.moveTo(lx + 18, fy);
    ctx.lineTo(lx + lw - 18, fy);
    ctx.stroke();

    // Royal pennant banner triangles
    const flagW = 11;
    const count = Math.min(18, Math.floor((lw - 56) / (flagW * 2)));
    const startX = lx + (lw - count * flagW * 2) / 2;
    for (let i = 0; i < count; i++) {
      ctx.fillStyle = i % 2 === 0 ? glowColor : '#fef9c3';
      const fx = startX + i * flagW * 2;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + flagW, fy);
      ctx.lineTo(fx + flagW * 0.5, fy + 9);
      ctx.closePath();
      ctx.fill();
    }

    // Twin Floating Golden Runic Obelisks on left & right edges
    for (const ox of [lx + 16, lx + lw - 16]) {
      ctx.fillStyle = '#1e1b4b';
      ctx.strokeStyle = glowColor;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(ox, fy - 13);
      ctx.lineTo(ox + 7, fy);
      ctx.lineTo(ox, fy + 13);
      ctx.lineTo(ox - 7, fy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ox, fy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#fef08a';
    ctx.font = '800 11px Lato, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`Bitiş  ${lane.raceTargetHeight} m`, lx + lw - 28, fy - 6);

    // Dramatic Arcane Sunburst Countdown Dial (while pieces are suspended!)
    if (holding) {
      const progress = Math.min(1, lane.finishHoldTimer / PHYSICS.RACE_FINISH_HOLD_SECONDS);
      const rem = Math.max(0, PHYSICS.RACE_FINISH_HOLD_SECONDS - lane.finishHoldTimer);
      const cx = lx + lw * 0.5;
      const cy = fy - 32;

      const dialGlow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 38);
      dialGlow.addColorStop(0, 'rgba(74, 222, 128, 0.55)');
      dialGlow.addColorStop(1, 'rgba(74, 222, 128, 0)');
      ctx.fillStyle = dialGlow;
      ctx.beginPath();
      ctx.arc(cx, cy, 38, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(11, 15, 33, 0.94)';
      ctx.beginPath();
      ctx.arc(cx, cy, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.35)';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 22, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 15px Lato, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(rem.toFixed(1), cx, cy);
    }

    ctx.restore();
  }

  private drawPuzzleLaser(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    lx: number,
    lw: number,
    toScreenY: (y: number) => number
  ): void {
    const ly = toScreenY(lane.laserY);
    const lowering = lane.laserY > lane.targetLaserY + 0.02;
    ctx.save();

    const danger = lane.laserZapping || lane.laserWarning || lowering;
    const color = lane.laserZapping
      ? '#ef4444'
      : lane.laserWarning || lowering
        ? '#f97316'
        : '#38bdf8';

    const heat = ctx.createLinearGradient(0, ly - 11, 0, ly + 11);
    heat.addColorStop(0, 'rgba(0,0,0,0)');
    heat.addColorStop(0.5, danger ? 'rgba(239, 68, 68, 0.3)' : 'rgba(56, 189, 248, 0.14)');
    heat.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = heat;
    ctx.fillRect(lx + 18, ly - 11, lw - 36, 22);

    ctx.strokeStyle = color;
    ctx.lineWidth = danger ? 3.5 : 2.2;

    if (!danger) {
      ctx.setLineDash([10, 8]);
    }
    ctx.beginPath();
    ctx.moveTo(lx + 22, ly);
    ctx.lineTo(lx + lw - 22, ly);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const ex of [lx + 16, lx + lw - 16]) {
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ex, ly, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex, ly, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = color;
    ctx.font = '700 11.5px Lato, sans-serif';
    ctx.textAlign = 'left';
    const statusLabel = lane.laserZapping
      ? 'Lazer yakıyor'
      : lowering
        ? 'Lazer alçalıyor'
        : lane.laserWarning
          ? 'Sınırdasın!'
          : `Lazer sınırı  ${Math.round(lane.laserY)} blok`;
    ctx.fillText(statusLabel, lx + 30, ly - 8);

    if (lane.puzzleLevel && lw > 880) {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.font = '600 11px Lato, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(lane.puzzleLevel.subtitle, lx + lw - 30, ly - 8);
    }

    ctx.restore();
  }

  private drawWizard(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    theme: WizardTheme,
    sx: number,
    sy: number,
    ppm: number
  ): void {
    const sprite = this.assets.getWizardSprite(theme.id, lane.wizardMood);
    const scale = Math.max(0.42, Math.min(0.76, ppm / 42));

    ctx.save();
    const bob =
      lane.wizardMood === 'cheer'
        ? -Math.abs(Math.sin(this.time * 9)) * 11
        : lane.wizardMood === 'panic'
          ? Math.sin(this.time * 28) * 2.5
          : Math.sin(this.time * 2.6 + lane.id) * 3.5;

    ctx.translate(sx, sy + bob);

    // Ornate Levitating Runic Stone Pedestal beneath Wizard!
    const discScale = scale * 1.35;
    ctx.save();
    ctx.scale(discScale, discScale);

    // Spinning glowing arcane ring
    const ringPulse = 0.4 + 0.25 * Math.sin(this.time * 4 + lane.id);
    ctx.strokeStyle = theme.primary;
    ctx.globalAlpha = ringPulse;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, 8, 30, 8, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Carved floating stone disc
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#110c1d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-22, 4);
    ctx.lineTo(22, 4);
    ctx.lineTo(12, 16);
    ctx.lineTo(0, 22);
    ctx.lineTo(-12, 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.ellipse(0, 4, 23, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Casting magic circle halo behind wizard
    if (lane.wizardMood === 'cast') {
      ctx.save();
      ctx.translate(0, -45 * scale);
      ctx.rotate(this.time * 3);
      ctx.strokeStyle = theme.primary;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, 48 * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Blit our HiDPI 160x192 illustrated Chibi Archmage with subtle breathing squash-stretch!
    const breathY = 1 + Math.sin(this.time * 3.2 + lane.id) * 0.02;
    const breathX = 1 - Math.sin(this.time * 3.2 + lane.id) * 0.015;
    ctx.scale(scale * breathX, scale * breathY);
    ctx.drawImage(sprite, -76, -165, 160, 192);

    ctx.restore();
  }

  private drawFogCurse(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    lx: number,
    lw: number,
    toScreenY: (y: number) => number,
    ppm: number
  ): void {
    const centerFogY = toScreenY(Math.max(2.5, lane.towerTopY * 0.55));
    const alpha = Math.min(0.92, lane.fogTimer * 0.4);

    ctx.save();
    ctx.globalAlpha = alpha;
    for (let i = 0; i < 7; i++) {
      const ox = lx + lw * (0.18 + (i % 4) * 0.22) + Math.sin(this.time * 1.4 + i) * 18;
      const oy = centerFogY + ((i % 3) - 1) * ppm * 1.25;
      const rx = lw * 0.28;
      const ry = ppm * 1.55;

      const grad = ctx.createRadialGradient(ox, oy, 8, ox, oy, rx);
      grad.addColorStop(0, 'rgba(88, 28, 135, 0.96)');
      grad.addColorStop(0.65, 'rgba(107, 33, 168, 0.85)');
      grad.addColorStop(1, 'rgba(88, 28, 135, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(ox, oy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * Multi-Layered Shimmering Mystical Sea with Parallax Swells & Foam!
   */
  private drawWater(
    ctx: CanvasRenderingContext2D,
    lx: number,
    lw: number,
    lh: number,
    waterY: number
  ): void {
    if (waterY > lh + 30) return;
    const clampedY = Math.max(0, waterY);

    ctx.save();

    // Layer 1: Deep twilight back swell
    ctx.fillStyle = 'rgba(15, 38, 78, 0.72)';
    ctx.beginPath();
    ctx.moveTo(lx, lh);
    ctx.lineTo(lx, clampedY - 5);
    const step = 20;
    for (let x = lx; x <= lx + lw + step; x += step) {
      const wy = clampedY - 5 + Math.sin(x * 0.032 - this.time * 2.1) * 4.5;
      ctx.lineTo(x, wy);
    }
    ctx.lineTo(lx + lw, lh);
    ctx.closePath();
    ctx.fill();

    // Layer 2: Foreground bioluminescent cerulean sea
    const grad = ctx.createLinearGradient(0, clampedY, 0, lh);
    grad.addColorStop(0, 'rgba(56, 189, 248, 0.76)');
    grad.addColorStop(0.32, 'rgba(2, 132, 199, 0.88)');
    grad.addColorStop(1, 'rgba(8, 22, 48, 0.98)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(lx, lh);
    ctx.lineTo(lx, clampedY);
    for (let x = lx; x <= lx + lw + step; x += step) {
      const wy = clampedY + Math.sin(x * 0.048 + this.time * 3.4) * 4.2;
      ctx.lineTo(x, wy);
    }
    ctx.lineTo(lx + lw, lh);
    ctx.closePath();
    ctx.fill();

    // Crisp sparkling sea-foam crest
    ctx.strokeStyle = 'rgba(240, 249, 255, 0.78)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let x = lx; x <= lx + lw + step; x += step) {
      const wy = clampedY + Math.sin(x * 0.048 + this.time * 3.4) * 4.2;
      if (x === lx) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();

    // Subtle horizontal moonlight shimmer bars under the water surface
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.22)';
    ctx.lineWidth = 1.6;
    for (let r = 0; r < 3; r++) {
      const ry = clampedY + 12 + r * 9;
      if (ry > lh) break;
      const rx = lx + lw * 0.5 + Math.sin(this.time * 2 + r * 1.7) * 26;
      const rw = 36 - r * 8;
      ctx.beginPath();
      ctx.moveTo(rx - rw, ry);
      ctx.lineTo(rx + rw, ry);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawParticles(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    toScreenX: (x: number) => number,
    toScreenY: (y: number) => number,
    ppm: number
  ): void {
    for (let i = 0; i < lane.particles.length; i++) {
      const p = lane.particles[i];
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.translate(toScreenX(p.x), toScreenY(p.y));
      ctx.rotate(p.rotation);
      const r = Math.max(2, p.size * ppm);

      if (p.shape === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.shape === 'flame') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.4);
        ctx.quadraticCurveTo(r, 0, 0, r);
        ctx.quadraticCurveTo(-r, 0, 0, -r * 1.4);
        ctx.fill();
      } else if (p.shape === 'leaf') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.3, r * 0.65, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'spark') {
        ctx.fillStyle = p.color;
        ctx.fillRect(-r, -r * 0.35, r * 2, r * 0.7);
        ctx.fillRect(-r * 0.35, -r, r * 0.7, r * 2);
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawPopups(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    toScreenX: (x: number) => number,
    toScreenY: (y: number) => number
  ): void {
    ctx.save();
    ctx.textAlign = 'center';
    for (const pop of lane.popups) {
      const alpha = Math.min(1, (pop.life / pop.maxLife) * 1.5);
      ctx.globalAlpha = alpha;
      const sx = toScreenX(pop.x);
      const sy = toScreenY(pop.y);

      // Pops in slightly oversized, then settles
      const pop01 = Math.min(1, (pop.maxLife - pop.life) / 0.16);
      ctx.lineJoin = 'round';
      ctx.font = `700 ${(19 * (1.35 - 0.35 * pop01)).toFixed(1)}px ${UI.title}`;
      ctx.strokeStyle = 'rgba(27, 19, 54, 0.95)';
      ctx.lineWidth = 5;
      ctx.strokeText(pop.text, sx, sy);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, sx, sy);

      if (pop.subtext) {
        ctx.font = `700 12.5px ${UI.text}`;
        ctx.lineWidth = 4;
        ctx.strokeText(pop.subtext, sx, sy + 17);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(pop.subtext, sx, sy + 17);
      }
    }
    ctx.restore();
  }

  private drawLaneHUD(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    theme: WizardTheme,
    lx: number,
    lw: number,
    totalLanes: number
  ): void {
    const local = this.isLocal(lane);
    const compact = lw < 400;
    const pad = compact ? 6 : 12;
    const cardW = Math.min(lw - pad * 2, 500);
    const cardX = lx + (lw - cardW) * 0.5;
    const cardY = 10;
    const cardH = compact ? 66 : 78;
    const slot = compact ? 36 : 46;
    const gap = compact ? 5 : 7;

    ctx.save();
    ctx.textBaseline = 'alphabetic';

    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    this.roundRect(ctx, cardX, cardY, cardW, cardH, 12);
    ctx.fillStyle = UI.panel;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = local && totalLanes > 1 ? 2 : 1;
    ctx.strokeStyle = local && totalLanes > 1 ? UI.gold : UI.line;
    ctx.stroke();

    // Slots, laid out from the right edge: spells, next pieces, pocket
    const slotY = cardY + cardH - slot - (compact ? 8 : 9);
    let right = cardX + cardW - (compact ? 8 : 11);
    const caption = (text: string, cx: number) => {
      ctx.fillStyle = UI.muted;
      ctx.font = `700 ${compact ? 9.5 : 10.5}px ${UI.text}`;
      ctx.textAlign = 'center';
      ctx.fillText(text, cx, slotY - 5);
    };

    const scheme = lane.player.controlScheme;
    if (lane.mode !== 'puzzle') {
      const key = !local ? '' : scheme === 'p1_wasd' ? 'F' : scheme === 'p2_arrows' ? 'Shift' : 'R';
      right -= slot;
      this.drawSpellSlot(ctx, right, slotY, slot, lane.darkSpell, 'dark', key);
      if (!compact) caption('Lanet', right + slot / 2);
      right -= gap;
    }
    right -= slot;
    this.drawSpellSlot(
      ctx,
      right,
      slotY,
      slot,
      lane.lightSpell,
      'light',
      !local ? '' : scheme === 'p2_arrows' ? 'Enter' : 'E'
    );
    if (!compact) caption('Büyü', right + slot / 2);
    right -= gap * 1.6;

    const nextCount = compact ? 1 : 2;
    const nextW = compact ? slot : 74;
    right -= nextW;
    this.drawWell(ctx, right, slotY, nextW, slot);
    for (let p = 0; p < Math.min(nextCount, lane.nextPieces.length); p++) {
      const cx = compact ? right + nextW / 2 : right + (p === 0 ? 24 : 56);
      this.drawMiniTetromino(
        ctx,
        lane.nextPieces[p],
        cx,
        slotY + slot / 2 + 2,
        p === 0 ? (compact ? 7 : 8.6) : 5.6
      );
    }
    if (!compact) caption('Sıradaki', right + nextW / 2);

    if (!compact && local) {
      right -= gap + slot;
      this.drawWell(ctx, right, slotY, slot, slot);
      if (lane.holdType) {
        this.drawMiniTetromino(ctx, lane.holdType, right + slot / 2, slotY + slot / 2 - 2, 8);
      }
      this.drawKeyCap(ctx, right + slot, slotY + slot, scheme === 'p2_arrows' ? 'L' : 'C');
      caption('Cep', right + slot / 2);
    }

    // Name and match progress on the left
    const tx = cardX + (compact ? 11 : 16);
    const textW = right - tx - 8;
    ctx.textAlign = 'left';
    ctx.fillStyle = theme.primary;
    ctx.beginPath();
    ctx.arc(tx + 4, cardY + (compact ? 16 : 19), 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = UI.cream;
    ctx.font = `900 ${compact ? 13 : 15}px ${UI.text}`;
    ctx.fillText(
      this.fitText(ctx, lane.player.name, textW - 14),
      tx + 14,
      cardY + (compact ? 20 : 24)
    );

    const valueY = cardY + (compact ? 41 : 51);
    const big = (value: string, rest: string, color: string) => {
      ctx.font = `700 ${compact ? 17 : 22}px ${UI.title}`;
      ctx.fillStyle = color;
      ctx.fillText(value, tx, valueY);
      const w = ctx.measureText(value).width;
      ctx.font = `700 ${compact ? 11 : 13}px ${UI.text}`;
      ctx.fillStyle = UI.muted;
      // A cut-off label reads as a glitch: on narrow lanes keep only the short part before '|'
      const room = textW - w - 5;
      const full = rest.replace('|', '');
      const label = ctx.measureText(full).width <= room ? full : rest.split('|')[0].trimEnd();
      ctx.fillText(this.fitText(ctx, label, room), tx + w + 5, valueY);
    };
    const barY = cardY + cardH - (compact ? 14 : 16);
    const bar = (ratio: number, color: string) => {
      this.roundRect(ctx, tx, barY, textW, 6, 3);
      ctx.fillStyle = UI.panelDeep;
      ctx.fill();
      const w = Math.max(0, Math.min(1, ratio)) * textW;
      if (w > 6) {
        this.roundRect(ctx, tx, barY, w, 6, 3);
        ctx.fillStyle = color;
        ctx.fill();
      }
    };

    if (lane.mode === 'race') {
      big(lane.settledTopY.toFixed(1), `|/ ${lane.raceTargetHeight} m`, UI.cream);
      bar(lane.settledTopY / lane.raceTargetHeight, lane.finishHoldTimer > 0 ? UI.green : UI.gold);
    } else if (lane.mode === 'puzzle') {
      const goal = lane.puzzleLevel?.targetBricks ?? 10;
      const done = lane.puzzleScore >= goal;
      big(String(lane.puzzleScore), `/ ${goal}| blok`, done ? UI.green : UI.cream);
      bar(lane.puzzleScore / goal, done ? UI.green : UI.gold);
    } else {
      if (lane.mode === 'endless') {
        big(lane.settledTopY.toFixed(1), `m|   en yüksek ${lane.endlessPeakHeight.toFixed(1)}`, UI.cream);
      } else if (lane.mode === 'survival') {
        big(String(Math.max(0, lane.survivalQuota - lane.bricksPlaced)), 'blok kaldı', UI.cream);
      } else {
        big(String(lane.crystalsCollected), `/ ${lane.scalesCrystalQuota}| kristal`, UI.cream);
      }
      for (let i = 0; i < lane.maxHearts; i++) {
        this.drawHeart(ctx, tx + 6 + i * (compact ? 14 : 17), barY + 2, compact ? 5.5 : 6.5, i < lane.hearts);
      }
    }

    // Special state of the piece in play
    const mod = lane.activePiece?.modifier;
    const modLabel: Partial<Record<BrickModifier, string>> = {
      stone: 'Taş blok',
      ivy_seed: 'Sarmaşıklı blok',
      mini: 'Mini blok',
      giant: 'Dev blok',
      ice: 'Buz blok',
      no_rotate: 'Döndürülemez',
      meteor: 'Meteor',
    };
    const label = mod ? modLabel[mod] : undefined;
    if (label) {
      const cursed = mod === 'giant' || mod === 'ice' || mod === 'no_rotate' || mod === 'meteor';
      this.drawChip(ctx, lx + lw / 2, cardY + cardH + 8, label, cursed ? '#e9a6ff' : UI.green);
    }

    ctx.restore();
  }

  private fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
    if (ctx.measureText(text).width <= maxW) return text;
    let t = text;
    while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  }

  private drawWell(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
    this.roundRect(ctx, x, y, w, h, 8);
    ctx.fillStyle = UI.panelDeep;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = UI.line;
    ctx.stroke();
  }

  /** Key hint pinned to the bottom-right corner of a slot. */
  private drawKeyCap(ctx: CanvasRenderingContext2D, right: number, bottom: number, key: string): void {
    if (!key) return;
    ctx.save();
    ctx.font = `900 10px ${UI.text}`;
    const w = Math.max(16, ctx.measureText(key).width + 8);
    this.roundRect(ctx, right - w + 3, bottom - 12, w, 15, 4);
    ctx.fillStyle = UI.cream;
    ctx.fill();
    ctx.fillStyle = '#2a1d4f';
    ctx.textAlign = 'center';
    ctx.fillText(key, right - w / 2 + 3, bottom - 0.8);
    ctx.restore();
  }

  private drawHeart(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    full: boolean
  ): void {
    ctx.beginPath();
    ctx.moveTo(cx, cy + r);
    ctx.bezierCurveTo(cx - r * 1.7, cy - r * 0.15, cx - r * 0.85, cy - r * 1.35, cx, cy - r * 0.4);
    ctx.bezierCurveTo(cx + r * 0.85, cy - r * 1.35, cx + r * 1.7, cy - r * 0.15, cx, cy + r);
    ctx.closePath();
    ctx.fillStyle = full ? UI.red : UI.panelDeep;
    ctx.fill();
    if (!full) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = UI.line;
      ctx.stroke();
    }
  }

  /** Small pill label centred on x. */
  private drawChip(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    text: string,
    color: string
  ): void {
    ctx.save();
    ctx.font = `700 12.5px ${UI.text}`;
    const w = ctx.measureText(text).width + 26;
    this.roundRect(ctx, x - w / 2, y, w, 24, 12);
    ctx.fillStyle = UI.panel;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.fillText(text, x, y + 16.5);
    ctx.restore();
  }

  private drawSpellSlot(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    spell: SpellId | null,
    category: 'light' | 'dark',
    keyLabel: string
  ): void {
    this.drawWell(ctx, x, y, size, size);
    if (spell) {
      const color = SPELL_DEFINITIONS[spell].color;
      ctx.drawImage(this.assets.getSpellIcon(spell), x + 2, y + 2, size - 4, size - 4);
      this.roundRect(ctx, x, y, size, size, 8);
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.7 + 0.3 * Math.sin(this.time * 4);
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.globalAlpha = 1;
      this.drawKeyCap(ctx, x + size, y + size, keyLabel);
      return;
    }
    // Empty: a faint sun or crescent shows which kind of magic goes here
    const cx = x + size / 2;
    const cy = y + size / 2;
    const r = size * 0.17;
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = UI.cream;
    ctx.strokeStyle = UI.cream;
    ctx.beginPath();
    if (category === 'light') {
      ctx.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.moveTo(cx + Math.cos(a) * r * 1.2, cy + Math.sin(a) * r * 1.2);
        ctx.lineTo(cx + Math.cos(a) * r * 1.6, cy + Math.sin(a) * r * 1.6);
      }
      ctx.stroke();
    } else {
      ctx.arc(cx, cy, r * 1.3, Math.PI * 0.3, Math.PI * 1.7);
      ctx.quadraticCurveTo(cx - r * 0.7, cy, cx + Math.cos(Math.PI * 0.3) * r * 1.3, cy + Math.sin(Math.PI * 0.3) * r * 1.3);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawMiniTetromino(
    ctx: CanvasRenderingContext2D,
    type: TetrominoType,
    cx: number,
    cy: number,
    cellSize: number
  ): void {
    const cells = TETROMINO_CELLS[type];
    const pal = TETROMINO_PALETTES[type];
    for (const [x, y] of cells) {
      const px = cx + x * cellSize - cellSize * 0.47;
      const py = cy - y * cellSize - cellSize * 0.47;
      const s = cellSize * 0.94;
      ctx.fillStyle = pal.base;
      this.roundRect(ctx, px, py, s, s, 2);
      ctx.fill();
      ctx.fillStyle = pal.light;
      ctx.fillRect(px + 1, py + 1, s - 2, s * 0.28);
    }
  }

  private drawLaneEndBanner(
    ctx: CanvasRenderingContext2D,
    lane: LaneWorld,
    lx: number,
    lw: number,
    lh: number
  ): void {
    const cx = lx + lw * 0.5;
    const cy = lh * 0.44;
    ctx.save();
    ctx.fillStyle = lane.isFinished ? 'rgba(12, 8, 28, 0.25)' : 'rgba(12, 8, 28, 0.6)';
    ctx.fillRect(lx, 0, lw, lh);

    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.font = `700 ${Math.min(38, lw * 0.11)}px ${UI.title}`;
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#1b1336';
    const title = lane.isFinished ? 'Kazandı!' : 'Elendi';
    ctx.strokeText(title, cx, cy);
    ctx.fillStyle = lane.isFinished ? UI.gold : UI.red;
    ctx.fillText(title, cx, cy);

    if (lane.eliminationReason) {
      ctx.font = `700 14px ${UI.text}`;
      ctx.lineWidth = 4;
      const reason = this.fitText(ctx, lane.eliminationReason, lw - 24);
      ctx.strokeText(reason, cx, cy + 26);
      ctx.fillStyle = UI.cream;
      ctx.fillText(reason, cx, cy + 26);
    }
    ctx.restore();
  }

  private drawEventBanner(
    ctx: CanvasRenderingContext2D,
    w: number,
    title: string,
    remaining: number,
    color: string
  ): void {
    this.drawChip(ctx, w * 0.5, window.innerHeight - 40, `${title}  ${Math.ceil(remaining)} sn`, color);
  }

  private drawWindIndicator(ctx: CanvasRenderingContext2D, w: number, wind: number): void {
    const strength = Math.abs(wind) > 1.8 ? 'Sert rüzgâr' : 'Rüzgâr';
    const text = wind > 0 ? `${strength}  →` : `←  ${strength}`;
    this.drawChip(ctx, w * 0.5, window.innerHeight - 40, text, '#bfe6ff');
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}
