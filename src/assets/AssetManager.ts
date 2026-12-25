import { TETROMINO_PALETTES, TETROMINO_TYPES, WIZARD_THEMES } from '../constants';
import { BrickModifier, SpellId, TetrominoType, WizardCharacterId, WizardTheme } from '../types';

interface ManifestEntry {
  path: string;
  enabled: boolean;
}

interface AssetManifest {
  assets: Record<string, ManifestEntry>;
}

export class AssetManager {
  private images = new Map<string, HTMLImageElement>();
  private bakedTiles = new Map<string, HTMLCanvasElement>();
  private bakedSpellIcons = new Map<SpellId, HTMLCanvasElement>();
  private bakedWizards = new Map<string, HTMLCanvasElement>();

  async init(): Promise<void> {
    this.bakeProceduralAssets();
    await this.loadManifestAssets();
  }

  getImage(key: string): HTMLImageElement | undefined {
    return this.images.get(key);
  }

  getWizardSprite(
    id: WizardCharacterId,
    mood: 'idle' | 'cast' | 'cheer' | 'panic'
  ): HTMLImageElement | HTMLCanvasElement {
    const custom = this.images.get(`wizard_${id}`);
    if (custom) return custom;
    const key = `${id}_${mood === 'panic' ? 'panic' : mood === 'cast' ? 'cast' : 'idle'}`;
    return this.bakedWizards.get(key) ?? this.bakedWizards.get(`${id}_idle`)!;
  }

  getBlockTile(type: TetrominoType, modifier: BrickModifier): HTMLImageElement | HTMLCanvasElement {
    if (modifier === 'stone') {
      const customStone = this.images.get('block_stone');
      if (customStone) return customStone;
      return this.bakedTiles.get('stone')!;
    }
    if (modifier === 'ice') {
      const customIce = this.images.get('block_ice');
      if (customIce) return customIce;
      return this.bakedTiles.get('ice')!;
    }
    const customBlock = this.images.get(`block_${type}`);
    if (customBlock) return customBlock;
    return this.bakedTiles.get(`${type}_${modifier}`) ?? this.bakedTiles.get(`${type}_normal`)!;
  }

  getSpellIcon(spellId: SpellId): HTMLImageElement | HTMLCanvasElement {
    const custom = this.images.get(`spell_${spellId}`);
    if (custom) return custom;
    return this.bakedSpellIcons.get(spellId)!;
  }

  private async loadManifestAssets(): Promise<void> {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') return;
    try {
      const res = await fetch('./assets/manifest.json', { cache: 'no-cache' });
      if (!res.ok) return;
      const manifest = (await res.json()) as AssetManifest;
      if (!manifest?.assets) return;

      const tasks: Promise<void>[] = [];
      for (const [key, entry] of Object.entries(manifest.assets)) {
        if (!entry.enabled || !entry.path) continue;
        tasks.push(
          new Promise<void>((resolve) => {
            const img = new Image();
            img.onload = () => {
              this.images.set(key, img);
              resolve();
            };
            img.onerror = () => resolve();
            img.src = `./${entry.path.replace(/^\.?\//, '')}`;
          })
        );
      }
      await Promise.all(tasks);
    } catch {
      // Fallback cleanly to procedural assets
    }
  }

  private bakeProceduralAssets(): void {
    if (typeof document === 'undefined') return;

    const size = 128;
    for (const type of TETROMINO_TYPES) {
      this.bakedTiles.set(`${type}_normal`, this.bakeColoredBlock(size, type, 'normal'));
      this.bakedTiles.set(`${type}_ivy_seed`, this.bakeColoredBlock(size, type, 'ivy_seed'));
      this.bakedTiles.set(`${type}_mini`, this.bakeColoredBlock(size, type, 'mini'));
      this.bakedTiles.set(`${type}_giant`, this.bakeColoredBlock(size, type, 'giant'));
      this.bakedTiles.set(`${type}_no_rotate`, this.bakeColoredBlock(size, type, 'no_rotate'));
      this.bakedTiles.set(`${type}_meteor`, this.bakeColoredBlock(size, type, 'meteor'));
    }
    this.bakedTiles.set('stone', this.bakeStoneBlock(size));
    this.bakedTiles.set('ice', this.bakeIceBlock(size));

    const spells: SpellId[] = [
      'ivy',
      'spatula',
      'petrify',
      'platform',
      'vaporize',
      'magnet',
      'chrono',
      'mini',
      'giant',
      'ice',
      'fog',
      'padlock',
      'meteor',
      'vortex',
      'quake',
    ];
    for (const s of spells) {
      this.bakedSpellIcons.set(s, this.bakeSpellIcon(96, s));
    }

    const wizIds: WizardCharacterId[] = ['azure', 'ember', 'emerald', 'amethyst'];
    for (const wid of wizIds) {
      const theme = WIZARD_THEMES[wid];
      this.bakedWizards.set(`${wid}_idle`, this.bakeWizardSprite(theme, 'idle'));
      this.bakedWizards.set(`${wid}_cast`, this.bakeWizardSprite(theme, 'cast'));
      this.bakedWizards.set(`${wid}_panic`, this.bakeWizardSprite(theme, 'panic'));
    }
  }

  private bakeColoredBlock(size: number, type: TetrominoType, mod: BrickModifier): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const p = TETROMINO_PALETTES[type];
    const pad = 2;
    const w = size - pad * 2;
    const r = 13;

    // 1. Thick painterly ink border
    this.roundRect(ctx, pad, pad, w, w, r);
    ctx.fillStyle = '#110c1d';
    ctx.fill();

    // 2. Base block body fill
    const bx = pad + 4;
    const bw = w - 8;
    const bevel = 13;

    this.roundRect(ctx, bx, bx, bw, bw, r - 3);
    ctx.fillStyle = p.base;
    ctx.fill();

    // 3. True 4-Plane 3D Chiseled Bevel Facets (Top lit, Left soft-lit, Bottom/Right deep shadow!)
    ctx.save();
    this.roundRect(ctx, bx, bx, bw, bw, r - 3);
    ctx.clip();

    // Top bright sunlit bevel
    ctx.fillStyle = p.light;
    ctx.beginPath();
    ctx.moveTo(bx, bx);
    ctx.lineTo(bx + bw, bx);
    ctx.lineTo(bx + bw - bevel, bx + bevel);
    ctx.lineTo(bx + bevel, bx + bevel);
    ctx.closePath();
    ctx.fill();

    // Left warm bevel
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.beginPath();
    ctx.moveTo(bx, bx);
    ctx.lineTo(bx + bevel, bx + bevel);
    ctx.lineTo(bx + bevel, bx + bw - bevel);
    ctx.lineTo(bx, bx + bw);
    ctx.closePath();
    ctx.fill();

    // Right shaded bevel
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    ctx.beginPath();
    ctx.moveTo(bx + bw, bx);
    ctx.lineTo(bx + bw, bx + bw);
    ctx.lineTo(bx + bw - bevel, bx + bw - bevel);
    ctx.lineTo(bx + bw - bevel, bx + bevel);
    ctx.closePath();
    ctx.fill();

    // Bottom deep shaded bevel
    ctx.fillStyle = p.dark;
    ctx.beginPath();
    ctx.moveTo(bx, bx + bw);
    ctx.lineTo(bx + bevel, bx + bw - bevel);
    ctx.lineTo(bx + bw - bevel, bx + bw - bevel);
    ctx.lineTo(bx + bw, bx + bw);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 4. Recessed Enamel / Gem Inner Face
    const ix = bx + bevel;
    const iw = bw - bevel * 2;
    const innerGrad = ctx.createLinearGradient(ix, ix, ix + iw, ix + iw);
    innerGrad.addColorStop(0, p.light);
    innerGrad.addColorStop(0.38, p.base);
    innerGrad.addColorStop(1, p.dark);

    this.roundRect(ctx, ix, ix, iw, iw, 7);
    ctx.fillStyle = innerGrad;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(17, 12, 29, 0.42)';
    ctx.stroke();

    // Curved glossy specular reflection across upper half of inner jewel
    ctx.save();
    this.roundRect(ctx, ix + 2, ix + 2, iw - 4, iw - 4, 6);
    ctx.clip();
    const gloss = ctx.createLinearGradient(0, ix, 0, ix + iw * 0.55);
    gloss.addColorStop(0, 'rgba(255, 255, 255, 0.46)');
    gloss.addColorStop(1, 'rgba(255, 255, 255, 0.02)');
    ctx.fillStyle = gloss;
    ctx.beginPath();
    ctx.moveTo(ix, ix);
    ctx.lineTo(ix + iw, ix);
    ctx.lineTo(ix + iw, ix + iw * 0.34);
    ctx.quadraticCurveTo(ix + iw * 0.45, ix + iw * 0.56, ix, ix + iw * 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 5. Four Ornate Golden Corner Rivets
    const rivetOff = ix + 8;
    const rivetFar = ix + iw - 8;
    for (const [rx, ry] of [
      [rivetOff, rivetOff],
      [rivetFar, rivetOff],
      [rivetOff, rivetFar],
      [rivetFar, rivetFar],
    ]) {
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath();
      ctx.arc(rx, ry + 1, 3.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(rx, ry, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef9c3';
      ctx.beginPath();
      ctx.arc(rx - 0.8, ry - 0.8, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Luminous Arcane Medallion & Carved Elemental Glyph in Center
    const cx = size / 2;
    const cy = size / 2;
    const medGlow = ctx.createRadialGradient(cx, cy, 2, cx, cy, size * 0.22);
    medGlow.addColorStop(0, 'rgba(255, 255, 255, 0.35)');
    medGlow.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = medGlow;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.22, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    this.drawRuneSymbol(ctx, type, size * 0.16);

    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = 0.88;
    ctx.lineWidth = 2.8;
    this.drawRuneSymbol(ctx, type, size * 0.16);
    ctx.restore();

    // 7. Special Modifier Overlays
    if (mod === 'ivy_seed') {
      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = 6;
      this.roundRect(ctx, ix + 2, ix + 2, iw - 4, iw - 4, 8);
      ctx.stroke();
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 3;
      ctx.stroke();
      // Little corner leaves
      for (const [lx, ly, rot] of [
        [ix + 6, ix + 6, 0.6],
        [ix + iw - 6, ix + iw - 6, -2.5],
      ]) {
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(rot);
        ctx.fillStyle = '#86efac';
        ctx.beginPath();
        ctx.ellipse(0, 0, 9, 4.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else if (mod === 'no_rotate') {
      // Crossed metallic iron chains + glowing red padlock
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(16, 16);
      ctx.lineTo(size - 16, size - 16);
      ctx.moveTo(size - 16, 16);
      ctx.lineTo(16, size - 16);
      ctx.stroke();

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 4.5;
      ctx.setLineDash([8, 5]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Padlock body
      ctx.fillStyle = '#110c1d';
      this.roundRect(ctx, cx - 14, cy - 10, 28, 24, 6);
      ctx.fill();
      ctx.fillStyle = '#f43f5e';
      this.roundRect(ctx, cx - 12, cy - 8, 24, 20, 5);
      ctx.fill();
      ctx.fillStyle = '#110c1d';
      ctx.beginPath();
      ctx.arc(cx, cy + 1, 3.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (mod === 'meteor') {
      // Molten volcanic rim
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 4.5;
      this.roundRect(ctx, bx + 2, bx + 2, bw - 4, bw - 4, 10);
      ctx.stroke();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    return c;
  }

  private bakeStoneBlock(size: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const pad = 2;
    const w = size - pad * 2;
    const bevel = 13;

    this.roundRect(ctx, pad, pad, w, w, 12);
    ctx.fillStyle = '#0f172a';
    ctx.fill();

    const bx = pad + 4;
    const bw = w - 8;
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#94a3b8');
    grad.addColorStop(0.45, '#64748b');
    grad.addColorStop(1, '#334155');
    this.roundRect(ctx, bx, bx, bw, bw, 9);
    ctx.fillStyle = grad;
    ctx.fill();

    // 3D chiseled granite bevels
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(bx + 4, bx + 3, bw - 8, bevel * 0.65);
    ctx.fillStyle = 'rgba(15,23,42,0.45)';
    ctx.fillRect(bx + 4, bx + bw - bevel * 0.7, bw - 8, bevel * 0.65);

    // Chiseled cracks
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(22, 32);
    ctx.lineTo(40, 44);
    ctx.lineTo(34, 66);
    ctx.moveTo(96, 26);
    ctx.lineTo(80, 52);
    ctx.lineTo(98, 78);
    ctx.stroke();

    // Lush moss patches on top corners
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.ellipse(26, 14, 14, 5, -0.1, 0, Math.PI * 2);
    ctx.ellipse(94, 13, 11, 4.5, 0.15, 0, Math.PI * 2);
    ctx.fill();

    // Glowing molten-gold anchor rune in center
    const cx = size / 2;
    const cy = size / 2;
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    this.drawAnchorSigil(ctx, cx, cy);
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 3.2;
    this.drawAnchorSigil(ctx, cx, cy);

    return c;
  }

  private drawAnchorSigil(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    ctx.beginPath();
    ctx.arc(cx, cy - 8, 8, 0, Math.PI * 2);
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx, cy + 19);
    ctx.moveTo(cx - 14, cy + 10);
    ctx.quadraticCurveTo(cx, cy + 26, cx + 14, cy + 10);
    ctx.stroke();
  }

  private bakeIceBlock(size: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const pad = 2;
    const w = size - pad * 2;

    this.roundRect(ctx, pad, pad, w, w, 13);
    ctx.fillStyle = '#082f49';
    ctx.fill();

    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#f0f9ff');
    grad.addColorStop(0.35, '#7dd3fc');
    grad.addColorStop(0.75, '#38bdf8');
    grad.addColorStop(1, '#0284c7');
    this.roundRect(ctx, pad + 4, pad + 4, w - 8, w - 8, 10);
    ctx.fillStyle = grad;
    ctx.fill();

    // Inner ice crystal prism facets
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 2.4;
    this.roundRect(ctx, 18, 18, size - 36, size - 36, 6);
    ctx.stroke();

    // Crisp diagonal glass reflections
    ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
    ctx.beginPath();
    ctx.moveTo(16, 38);
    ctx.lineTo(38, 16);
    ctx.lineTo(56, 16);
    ctx.lineTo(16, 56);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(30, 108);
    ctx.lineTo(108, 30);
    ctx.lineTo(112, 44);
    ctx.lineTo(44, 112);
    ctx.closePath();
    ctx.fill();

    // Etched frost snowflake center
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 3);
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.lineTo(0, 16);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    return c;
  }

  /**
   * Hand-painted-style Chibi Fantasy Archmage Sprite (160x192 HiDPI)
   * Complete with billowing cape, gold-embroidered robe, expressive eyes, fluffy beard,
   * crooked stitched wizard hat with golden star buckle, and ornate glowing crystal staff!
   */
  private bakeWizardSprite(
    theme: WizardTheme,
    mood: 'idle' | 'cast' | 'panic'
  ): HTMLCanvasElement {
    const c = document.createElement('canvas');
    // 3x so the title screen can show it large without blur; drawing below stays in 160x192 units
    c.width = 480;
    c.height = 576;
    const ctx = c.getContext('2d')!;
    ctx.scale(3, 3);

    ctx.save();
    ctx.translate(76, 166);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 1. Billowing Back Cape
    ctx.fillStyle = theme.hatColor;
    ctx.strokeStyle = '#110c1d';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-16, -54);
    ctx.quadraticCurveTo(-38, -26, -34, -2);
    ctx.quadraticCurveTo(-16, 6, 4, -2);
    ctx.lineTo(8, -52);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 2. Little Wizard Boots
    ctx.fillStyle = '#451a03';
    ctx.beginPath();
    ctx.ellipse(-10, 0, 9, 5.5, 0, 0, Math.PI * 2);
    ctx.ellipse(11, 0, 9, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 3. Layered Silk Robe with Gold Trim
    const robeGrad = ctx.createLinearGradient(0, -60, 0, 0);
    robeGrad.addColorStop(0, theme.primary);
    robeGrad.addColorStop(0.28, theme.robeColor);
    robeGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = robeGrad;
    ctx.beginPath();
    ctx.moveTo(-18, -54);
    ctx.quadraticCurveTo(-26, -20, -24, -3);
    ctx.quadraticCurveTo(0, 4, 24, -3);
    ctx.quadraticCurveTo(25, -22, 18, -54);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Gold vertical embroidery & hem trim
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(2, -52);
    ctx.lineTo(2, -1);
    ctx.moveTo(-22, -6);
    ctx.quadraticCurveTo(0, 0, 22, -6);
    ctx.stroke();

    // Leather belt & golden buckle
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-19, -30, 38, 7);
    ctx.fillStyle = '#fde047';
    this.roundRect(ctx, -4, -32, 11, 11, 2.5);
    ctx.fill();

    // 4. Head & Rosy Face
    ctx.fillStyle = '#fed7aa';
    ctx.strokeStyle = '#110c1d';
    ctx.lineWidth = 3.8;
    ctx.beginPath();
    ctx.arc(1, -68, 19, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rosy cheeks
    ctx.fillStyle = 'rgba(244, 63, 94, 0.34)';
    ctx.beginPath();
    ctx.ellipse(-7, -63, 4.5, 2.8, 0, 0, Math.PI * 2);
    ctx.ellipse(14, -63, 4.5, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Expressive Cartoon Eyes with Iris & Specular Catchlights
    for (const ex of [-2, 11]) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(ex, -70, 4.8, mood === 'panic' ? 6.2 : 5.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#110c1d';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = mood === 'cast' ? theme.primary : '#0f172a';
      ctx.beginPath();
      ctx.arc(ex + 1, -70, mood === 'panic' ? 2.2 : 3.0, 0, Math.PI * 2);
      ctx.fill();

      // White specular eye glint
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex + 2, -71.8, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fluffy White Mustache & Pointed Beard!
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-12, -59);
    ctx.quadraticCurveTo(-2, -64, 4, -59);
    ctx.quadraticCurveTo(10, -64, 19, -59);
    ctx.quadraticCurveTo(16, -42, 4, -37);
    ctx.quadraticCurveTo(-9, -42, -12, -59);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cute bushy eyebrows
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.ellipse(-3, -77, 5.5, 2.3, mood === 'panic' ? -0.35 : -0.1, 0, Math.PI * 2);
    ctx.ellipse(12, -77, 5.5, 2.3, mood === 'panic' ? 0.35 : 0.1, 0, Math.PI * 2);
    ctx.fill();

    // 5. Iconic Crooked Bent-Tip Wizard Hat!
    const hatGrad = ctx.createLinearGradient(-20, -142, 20, -80);
    hatGrad.addColorStop(0, theme.primary);
    hatGrad.addColorStop(0.45, theme.hatColor);
    hatGrad.addColorStop(1, '#0f172a');

    ctx.fillStyle = hatGrad;
    ctx.strokeStyle = '#110c1d';
    ctx.lineWidth = 4;

    // Cone with whimsical curved tip bending left
    ctx.beginPath();
    ctx.moveTo(-24, -82);
    ctx.quadraticCurveTo(-18, -118, -34, -138);
    ctx.quadraticCurveTo(-14, -142, 4, -118);
    ctx.lineTo(24, -82);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Hat ribbon band & gold star buckle
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(-23, -88);
    ctx.quadraticCurveTo(0, -82, 23, -88);
    ctx.lineTo(21, -81);
    ctx.quadraticCurveTo(0, -75, -21, -81);
    ctx.closePath();
    ctx.fill();

    // Wide curved Wizard Hat Brim
    ctx.fillStyle = hatGrad;
    ctx.beginPath();
    ctx.ellipse(0, -82, 33, 8.5, -0.04, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Hanging glowing star charm from bent hat tip
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-33, -137);
    ctx.lineTo(-35, -125);
    ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(-35, -123, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // 6. Gnarled Archmage Staff & Levitating Crystal Gem
    ctx.save();
    ctx.translate(27, -34);
    ctx.rotate(mood === 'cast' ? 0.28 : 0.08);

    // Carved wooden staff shaft with curled claw top
    ctx.strokeStyle = '#110c1d';
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    ctx.moveTo(0, 32);
    ctx.lineTo(0, -46);
    ctx.quadraticCurveTo(0, -64, 12, -62);
    ctx.stroke();

    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 4.5;
    ctx.stroke();

    // Levitating multifaceted mana orb
    const orbGlow = ctx.createRadialGradient(5, -52, 2, 5, -52, 22);
    orbGlow.addColorStop(0, '#ffffff');
    orbGlow.addColorStop(0.35, theme.primary);
    orbGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = orbGlow;
    ctx.beginPath();
    ctx.arc(5, -52, 22, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = theme.primary;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(5, -62);
    ctx.lineTo(13, -52);
    ctx.lineTo(5, -42);
    ctx.lineTo(-3, -52);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Wizard Sleeve & Hand gripping staff
    ctx.fillStyle = theme.robeColor;
    ctx.strokeStyle = '#110c1d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(-4, -8, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fed7aa';
    ctx.beginPath();
    ctx.arc(0, -8, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
    ctx.restore();
    return c;
  }

  private bakeSpellIcon(size: number, spell: SpellId): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const cx = size / 2;
    const cy = size / 2;

    const isLight = [
      'ivy',
      'spatula',
      'petrify',
      'platform',
      'vaporize',
      'magnet',
      'chrono',
      'mini',
    ].includes(spell);
    const bgGrad = ctx.createRadialGradient(cx, cy - 6, 4, cx, cy, size * 0.46);
    if (isLight) {
      bgGrad.addColorStop(0, '#fef08a');
      bgGrad.addColorStop(0.45, '#0284c7');
      bgGrad.addColorStop(1, '#0f172a');
    } else {
      bgGrad.addColorStop(0, '#f5d0fe');
      bgGrad.addColorStop(0.48, '#7e22ce');
      bgGrad.addColorStop(1, '#1e1b4b');
    }

    // Ornate metallic medallion frame
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.46, 0, Math.PI * 2);
    ctx.fillStyle = '#110c1d';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = bgGrad;
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = isLight ? '#fbbf24' : '#e879f9';
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#ffffff';
    ctx.lineWidth = 3.6;
    ctx.lineCap = 'round';

    switch (spell) {
      case 'ivy': {
        ctx.strokeStyle = '#4ade80';
        ctx.beginPath();
        ctx.moveTo(-16, 16);
        ctx.bezierCurveTo(-10, -14, 12, 12, 16, -16);
        ctx.stroke();
        ctx.fillStyle = '#86efac';
        ctx.beginPath();
        ctx.ellipse(-5, -2, 8.5, 4.8, -0.5, 0, Math.PI * 2);
        ctx.ellipse(8, 3, 8.5, 4.8, 0.5, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'spatula': {
        // Golden Arcane Spatula / Trowel blade & handle
        ctx.save();
        ctx.rotate(-0.55);
        ctx.fillStyle = '#b45309';
        this.roundRect(ctx, -4, 4, 8, 18, 3);
        ctx.fill();
        ctx.fillStyle = '#fde047';
        this.roundRect(ctx, -12, -21, 24, 24, 5);
        ctx.fill();
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-6, -15);
        ctx.lineTo(-6, -3);
        ctx.moveTo(0, -15);
        ctx.lineTo(0, -3);
        ctx.moveTo(6, -15);
        ctx.lineTo(6, -3);
        ctx.stroke();
        ctx.restore();
        break;
      }
      case 'magnet': {
        // U-shaped Blue/Red Arcane Horseshoe Magnet + sparks
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(0, 2, 13, Math.PI, 0, true);
        ctx.stroke();
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(-16.5, -6, 7, 9);
        ctx.fillRect(9.5, -6, 7, 9);
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(-7, -14);
        ctx.lineTo(-3, -19);
        ctx.moveTo(7, -14);
        ctx.lineTo(3, -19);
        ctx.stroke();
        break;
      }
      case 'chrono': {
        // Turquoise Celestial Clock / Hourglass dial
        ctx.strokeStyle = '#5eead4';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 17, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#fde047';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -11);
        ctx.moveTo(0, 0);
        ctx.lineTo(9, 4);
        ctx.stroke();
        break;
      }
      case 'petrify': {
        ctx.fillStyle = '#cbd5e1';
        this.roundRect(ctx, -16, -16, 32, 32, 6);
        ctx.fill();
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        break;
      }
      case 'platform': {
        ctx.fillStyle = '#38bdf8';
        this.roundRect(ctx, -22, -6, 44, 12, 5);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
        break;
      }
      case 'vaporize': {
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.moveTo(5, -20);
        ctx.lineTo(-10, 2);
        ctx.lineTo(2, 2);
        ctx.lineTo(-5, 20);
        ctx.lineTo(12, -2);
        ctx.lineTo(0, -2);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'mini': {
        ctx.fillStyle = '#bef264';
        this.roundRect(ctx, -10, -10, 20, 20, 4);
        ctx.fill();
        break;
      }
      case 'giant': {
        ctx.fillStyle = '#e879f9';
        this.roundRect(ctx, -19, -19, 38, 38, 6);
        ctx.fill();
        break;
      }
      case 'ice': {
        ctx.strokeStyle = '#e0f2fe';
        for (let i = 0; i < 3; i++) {
          ctx.save();
          ctx.rotate((i * Math.PI) / 3);
          ctx.beginPath();
          ctx.moveTo(0, -18);
          ctx.lineTo(0, 18);
          ctx.stroke();
          ctx.restore();
        }
        break;
      }
      case 'fog': {
        ctx.strokeStyle = '#f3e8ff';
        ctx.lineWidth = 4.5;
        for (let y = -10; y <= 10; y += 10) {
          ctx.beginPath();
          ctx.moveTo(-16, y);
          ctx.quadraticCurveTo(-6, y - 6, 0, y);
          ctx.quadraticCurveTo(8, y + 6, 16, y);
          ctx.stroke();
        }
        break;
      }
      case 'padlock': {
        ctx.strokeStyle = '#fda4af';
        ctx.beginPath();
        ctx.arc(0, -6, 9, Math.PI, 0);
        ctx.stroke();
        ctx.fillStyle = '#fb7185';
        this.roundRect(ctx, -13, -4, 26, 19, 5);
        ctx.fill();
        break;
      }
      case 'meteor': {
        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.arc(-3, 5, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fde047';
        ctx.beginPath();
        ctx.moveTo(5, -3);
        ctx.lineTo(17, -17);
        ctx.moveTo(-2, -8);
        ctx.lineTo(10, -20);
        ctx.stroke();
        break;
      }
      case 'vortex': {
        // Swirling Mirror Vortex Spiral
        ctx.strokeStyle = '#f5d0fe';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        for (let a = 0; a < Math.PI * 3.6; a += 0.25) {
          const rad = 2 + a * 1.65;
          const vx = Math.cos(a) * rad;
          const vy = Math.sin(a) * rad;
          if (a === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.stroke();
        break;
      }
      case 'quake': {
        // Seismic Jagged Shockwave Split
        ctx.strokeStyle = '#fb923c';
        ctx.lineWidth = 3.8;
        ctx.beginPath();
        ctx.moveTo(-18, 8);
        ctx.lineTo(-9, -6);
        ctx.lineTo(-2, 10);
        ctx.lineTo(6, -12);
        ctx.lineTo(13, 6);
        ctx.lineTo(19, -2);
        ctx.stroke();
        break;
      }
    }
    ctx.restore();
    return c;
  }

  private drawRuneSymbol(ctx: CanvasRenderingContext2D, type: TetrominoType, r: number): void {
    ctx.beginPath();
    switch (type) {
      case 'I':
        ctx.moveTo(0, -r);
        ctx.lineTo(0, r);
        ctx.moveTo(-r * 0.55, -r * 0.45);
        ctx.lineTo(0, -r);
        ctx.lineTo(r * 0.55, -r * 0.45);
        break;
      case 'O':
        ctx.moveTo(0, -r);
        ctx.lineTo(r, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r, 0);
        ctx.closePath();
        break;
      case 'T':
        ctx.moveTo(-r, -r * 0.55);
        ctx.lineTo(r, -r * 0.55);
        ctx.moveTo(0, -r * 0.55);
        ctx.lineTo(0, r);
        break;
      case 'S':
        ctx.moveTo(r * 0.75, -r * 0.8);
        ctx.lineTo(-r * 0.55, -r * 0.1);
        ctx.lineTo(r * 0.55, r * 0.2);
        ctx.lineTo(-r * 0.75, r * 0.8);
        break;
      case 'Z':
        ctx.moveTo(-r * 0.75, -r * 0.8);
        ctx.lineTo(r * 0.75, -r * 0.8);
        ctx.lineTo(-r * 0.75, r * 0.8);
        ctx.lineTo(r * 0.75, r * 0.8);
        break;
      case 'J':
        ctx.moveTo(r * 0.42, -r);
        ctx.lineTo(r * 0.42, r * 0.48);
        ctx.arc(0, r * 0.48, r * 0.42, 0, Math.PI, false);
        break;
      case 'L':
        ctx.moveTo(-r * 0.5, -r);
        ctx.lineTo(-r * 0.5, r * 0.8);
        ctx.lineTo(r * 0.75, r * 0.8);
        break;
    }
    ctx.stroke();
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
