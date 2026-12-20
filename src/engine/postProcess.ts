import { rgbToCss, type RgbColor } from './presets';
import { shiftRgbHue, type ChromaticPaletteRgb, type GenomePostFx } from './genome';

export interface ChromaticPostContext {
  outCtx: CanvasRenderingContext2D;
  sourceCanvas: HTMLCanvasElement;
  width: number;
  height: number;
  postFx: GenomePostFx;
  palette: ChromaticPaletteRgb;
  beatPulse: number;
  dropPulse: number;
  sub: number;
  air: number;
  beatFlashHueDelta: number;
  postScale?: number; // Half-resolution ping-pong scale (default 0.5)
  grainScale?: number; // Lightweight grain opacity multiplier
  bloomEnabled?: boolean;
  deferTopFinish?: boolean; // When true, run grain after foreground typography pass
}

/**
 * Half-resolution ping-pong chromatic post-processing pipeline (zero per-frame heap churn):
 * - Half-res motion trail feedback buffer
 * - Micro camera punch & shake on kick/drop transients
 * - Half-res complementary chromatic aberration split
 * - Half-res two-pass bilinear ping-pong bloom tinted toward highlight/accent
 * - Lightweight pre-baked tiled chromatic film grain
 * - Deep shadowTint vignette & controlled drop temperature flash
 */
export class ChromaticPostProcessor {
  private trailCanvas: HTMLCanvasElement;
  private trailCtx: CanvasRenderingContext2D;
  private bloomCanvasA: HTMLCanvasElement;
  private bloomCtxA: CanvasRenderingContext2D;
  private bloomCanvasB: HTMLCanvasElement;
  private bloomCtxB: CanvasRenderingContext2D;
  private rgbCanvasA: HTMLCanvasElement;
  private rgbCtxA: CanvasRenderingContext2D;
  private rgbCanvasB: HTMLCanvasElement;
  private rgbCtxB: CanvasRenderingContext2D;
  private grainTile: HTMLCanvasElement;
  private grainPattern: CanvasPattern | null = null;
  private frameSeed = 0;

  // Pre-allocated scratch color object to eliminate per-frame allocations
  private readonly scratchTint: RgbColor = { r: 0, g: 0, b: 0 };

  constructor() {
    this.trailCanvas = document.createElement('canvas');
    this.trailCtx = this.trailCanvas.getContext('2d', { alpha: false })!;
    this.bloomCanvasA = document.createElement('canvas');
    this.bloomCtxA = this.bloomCanvasA.getContext('2d')!;
    this.bloomCanvasB = document.createElement('canvas');
    this.bloomCtxB = this.bloomCanvasB.getContext('2d')!;
    this.rgbCanvasA = document.createElement('canvas');
    this.rgbCtxA = this.rgbCanvasA.getContext('2d')!;
    this.rgbCanvasB = document.createElement('canvas');
    this.rgbCtxB = this.rgbCanvasB.getContext('2d')!;
    this.grainTile = this.createChromaticGrainTile(192);
  }

  private createChromaticGrainTile(size: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d')!;
    const img = g.createImageData(size, size);
    const d = img.data;
    let seed = 4242;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < d.length; i += 4) {
      const base = rand() * 210;
      d[i] = Math.min(255, Math.floor(base + rand() * 42));
      d[i + 1] = Math.min(255, Math.floor(base * 0.92 + rand() * 34));
      d[i + 2] = Math.min(255, Math.floor(base + rand() * 52));
      d[i + 3] = 24;
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  private ensureSize(canvas: HTMLCanvasElement, w: number, h: number): void {
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  clearTrails(): void {
    if (this.trailCanvas.width > 0 && this.trailCanvas.height > 0) {
      this.trailCtx.clearRect(0, 0, this.trailCanvas.width, this.trailCanvas.height);
    }
  }

  apply(pc: ChromaticPostContext): void {
    const {
      outCtx,
      sourceCanvas,
      width,
      height,
      postFx,
      palette,
      beatPulse,
      dropPulse,
      sub,
      air,
      beatFlashHueDelta,
    } = pc;

    const pScale = Math.max(0.3, Math.min(0.9, pc.postScale ?? 0.56));
    const gScale = pc.grainScale ?? 1.0;
    const bloomOn = pc.bloomEnabled ?? true;
    const hw = Math.max(120, Math.round(width * pScale));
    const hh = Math.max(90, Math.round(height * pScale));

    this.frameSeed++;

    // 1. Half-resolution motion trail ping-pong feedback
    let frameSource: HTMLCanvasElement = sourceCanvas;
    if (postFx.trails) {
      this.ensureSize(this.trailCanvas, hw, hh);
      this.trailCtx.globalCompositeOperation = 'source-over';
      this.trailCtx.globalAlpha = 0.34 + sub * 0.16;
      this.trailCtx.imageSmoothingEnabled = true;
      this.trailCtx.drawImage(sourceCanvas, 0, 0, hw, hh);
      this.trailCtx.globalAlpha = 1;
      frameSource = this.trailCanvas;
    }

    // 2. Micro Camera Punch & Shake on kicks/drops
    const punchAmt = postFx.punch;
    const zoom = 1 + (sub * 0.022 + beatPulse * 0.032 + dropPulse * 0.048) * punchAmt;
    const shakeAmt = (dropPulse * 8.5 + (beatPulse > 0.7 ? (beatPulse - 0.7) * 11 : 0)) * punchAmt;
    const shakeX = shakeAmt > 0.2 ? Math.sin(this.frameSeed * 12.9898) * shakeAmt : 0;
    const shakeY = shakeAmt > 0.2 ? Math.cos(this.frameSeed * 78.233) * shakeAmt : 0;

    outCtx.save();
    outCtx.globalCompositeOperation = 'source-over';
    outCtx.fillStyle = rgbToCss(palette.baseBg);
    outCtx.fillRect(0, 0, width, height);
    outCtx.translate(width * 0.5 + shakeX, height * 0.5 + shakeY);
    outCtx.scale(zoom, zoom);
    outCtx.drawImage(frameSource, -width * 0.5, -height * 0.5, width, height);
    outCtx.restore();

    // 3. Half-resolution complementary chromatic aberration split (kick/drop transients only)
    const transient = Math.max(0, beatPulse - 0.26) * 0.92 + dropPulse * 0.9;
    const splitPx = transient * postFx.aberration * (width * 0.011);
    if (splitPx >= 1.2) {
      const sw = Math.max(100, Math.round(hw * 0.85));
      const sh = Math.max(72, Math.round(hh * 0.85));
      this.ensureSize(this.rgbCanvasA, sw, sh);
      this.ensureSize(this.rgbCanvasB, sw, sh);

      const tintB = shiftRgbHue(palette.accent, 165, 1.05, 1.05);

      this.rgbCtxA.globalCompositeOperation = 'source-over';
      this.rgbCtxA.clearRect(0, 0, sw, sh);
      this.rgbCtxA.drawImage(frameSource, 0, 0, sw, sh);
      this.rgbCtxA.globalCompositeOperation = 'multiply';
      this.rgbCtxA.fillStyle = rgbToCss(palette.accent);
      this.rgbCtxA.fillRect(0, 0, sw, sh);

      this.rgbCtxB.globalCompositeOperation = 'source-over';
      this.rgbCtxB.clearRect(0, 0, sw, sh);
      this.rgbCtxB.drawImage(frameSource, 0, 0, sw, sh);
      this.rgbCtxB.globalCompositeOperation = 'multiply';
      this.rgbCtxB.fillStyle = rgbToCss(tintB);
      this.rgbCtxB.fillRect(0, 0, sw, sh);

      outCtx.save();
      outCtx.globalCompositeOperation = 'screen';
      outCtx.globalAlpha = Math.min(0.42, transient * postFx.aberration * 0.4);
      outCtx.drawImage(this.rgbCanvasA, -splitPx, -splitPx * 0.2, width, height);
      outCtx.drawImage(this.rgbCanvasB, splitPx, splitPx * 0.2, width, height);
      outCtx.restore();
    }

    // 4. Half-res ping-pong bilinear chromatic bloom
    if (bloomOn && postFx.bloom > 0.04) {
      const bw1 = Math.max(40, Math.round(hw * 0.34));
      const bh1 = Math.max(30, Math.round(hh * 0.34));
      const bw2 = Math.max(20, Math.round(hw * 0.17));
      const bh2 = Math.max(16, Math.round(hh * 0.17));
      this.ensureSize(this.bloomCanvasA, bw1, bh1);
      this.ensureSize(this.bloomCanvasB, bw2, bh2);

      this.bloomCtxA.imageSmoothingEnabled = true;
      this.bloomCtxA.imageSmoothingQuality = 'low';
      this.bloomCtxA.clearRect(0, 0, bw1, bh1);
      this.bloomCtxA.drawImage(frameSource, 0, 0, bw1, bh1);

      this.bloomCtxB.imageSmoothingEnabled = true;
      this.bloomCtxB.imageSmoothingQuality = 'low';
      this.bloomCtxB.clearRect(0, 0, bw2, bh2);
      this.bloomCtxB.drawImage(this.bloomCanvasA, 0, 0, bw2, bh2);

      outCtx.save();
      outCtx.globalCompositeOperation = 'screen';
      outCtx.imageSmoothingEnabled = true;
      outCtx.globalAlpha = Math.min(0.22, postFx.bloom * (0.12 + beatPulse * 0.10 + air * 0.05));
      outCtx.drawImage(this.bloomCanvasB, 0, 0, width, height);
      outCtx.globalAlpha = Math.min(0.11, postFx.bloom * (0.06 + beatPulse * 0.06));
      outCtx.drawImage(this.bloomCanvasA, 0, 0, width, height);
      outCtx.restore();
    }

    // 5. Lightweight tiled chromatic film grain (skipped here when foreground typography renders on top)
    if (!pc.deferTopFinish) {
      this.drawGrain(outCtx, width, height, postFx.grain, gScale, air, 0.32, 0.28, 0.16);
    }

    // 6. Deep shadowTint-colored vignette (reuses scratch RGB object)
    if (postFx.vignette > 0.02) {
      const rOuter = Math.hypot(width, height) * 0.58;
      this.scratchTint.r = palette.baseBg.r + (palette.shadowTint.r - palette.baseBg.r) * 0.32;
      this.scratchTint.g = palette.baseBg.g + (palette.shadowTint.g - palette.baseBg.g) * 0.32;
      this.scratchTint.b = palette.baseBg.b + (palette.shadowTint.b - palette.baseBg.b) * 0.32;
      const vig = outCtx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        rOuter * 0.36,
        width * 0.5,
        height * 0.5,
        rOuter,
      );
      vig.addColorStop(0, rgbToCss(this.scratchTint, 0));
      vig.addColorStop(1, rgbToCss(this.scratchTint, Math.min(0.84, postFx.vignette * 0.78)));
      outCtx.fillStyle = vig;
      outCtx.fillRect(0, 0, width, height);
    }

    // 7. Controlled chromatic hue/temperature pulse on heavy drops
    if (dropPulse > 0.06) {
      const pulseCol = shiftRgbHue(palette.accent, beatFlashHueDelta * 0.6);
      outCtx.save();
      outCtx.globalCompositeOperation = 'screen';
      outCtx.fillStyle = rgbToCss(pulseCol, dropPulse * 0.2);
      outCtx.fillRect(0, 0, width, height);
      outCtx.restore();
    }
  }

  /**
   * Restrained final finish rendered above crisp foreground typography so
   * letter edges remain razor sharp on 9:16 mobile screens while staying integrated.
   */
  applyForegroundFinish(pc: ChromaticPostContext): void {
    const gScale = pc.grainScale ?? 1.0;
    this.drawGrain(pc.outCtx, pc.width, pc.height, pc.postFx.grain, gScale, pc.air, 0.14, 0.15, 0.08);
  }

  private drawGrain(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    grain: number,
    gScale: number,
    air: number,
    maxAlpha: number,
    baseMult: number,
    airMult: number,
  ): void {
    if (grain <= 0.02 || gScale <= 0.1) return;
    if (!this.grainPattern) {
      this.grainPattern = ctx.createPattern(this.grainTile, 'repeat');
    }
    if (!this.grainPattern) return;
    const ox = Math.floor((Math.sin(this.frameSeed * 19.1) * 0.5 + 0.5) * this.grainTile.width);
    const oy = Math.floor((Math.cos(this.frameSeed * 37.7) * 0.5 + 0.5) * this.grainTile.height);
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = Math.min(maxAlpha, grain * gScale * (baseMult + air * airMult));
    ctx.translate(-ox, -oy);
    ctx.fillStyle = this.grainPattern;
    ctx.fillRect(ox, oy, width, height);
    ctx.restore();
  }

  dispose(): void {
    this.trailCanvas.width = 0;
    this.trailCanvas.height = 0;
    this.bloomCanvasA.width = 0;
    this.bloomCanvasA.height = 0;
    this.bloomCanvasB.width = 0;
    this.bloomCanvasB.height = 0;
    this.rgbCanvasA.width = 0;
    this.rgbCanvasA.height = 0;
    this.rgbCanvasB.width = 0;
    this.rgbCanvasB.height = 0;
    this.grainTile.width = 0;
    this.grainTile.height = 0;
    this.grainPattern = null;
  }
}
