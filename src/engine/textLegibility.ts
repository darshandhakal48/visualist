import type { RgbColor } from './presets';
import type { GenomeTypography, LayerType, TextBlendMode, TextOverlaySettings } from './genome';

export interface SafeZoneEllipse {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

const WIREFRAME_LAYERS: ReadonlySet<LayerType> = new Set([
  'prismSlits',
  'radialHarmonics',
  'vectorShards',
  'orbitalArcs',
  'halftoneMatrix',
  'topoContours',
]);

function srgbToLinear(channel: number): number {
  const s = Math.max(0, Math.min(255, channel)) / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/**
 * WCAG 2.x relative luminance in [0, 1].
 */
export function computeRelativeLuminance(c: RgbColor): number {
  return 0.2126 * srgbToLinear(c.r) + 0.7152 * srgbToLinear(c.g) + 0.0722 * srgbToLinear(c.b);
}

/**
 * WCAG contrast ratio in [1, 21].
 */
export function computeContrastRatio(lumA: number, lumB: number): number {
  const hi = Math.max(lumA, lumB);
  const lo = Math.min(lumA, lumB);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Computes an effective luminance metric from a downsampled RGBA pixel buffer.
 * Blends mean luminance with the upper quartile (p75) so bright plasma ribbons
 * crossing behind half the letters still trigger adequate scrim & lightness separation.
 */
export function computeEffectiveBgLuminanceFromRgba(
  data: Uint8ClampedArray | ArrayLike<number>,
  scratchLums?: Float32Array,
): number {
  const pixelCount = Math.floor(data.length / 4);
  if (pixelCount <= 0) return 0.12;

  const lums =
    scratchLums && scratchLums.length >= pixelCount ? scratchLums : new Float32Array(pixelCount);

  let sum = 0;
  for (let i = 0; i < pixelCount; i++) {
    const o = i * 4;
    const lum =
      0.2126 * srgbToLinear(data[o]) +
      0.7152 * srgbToLinear(data[o + 1]) +
      0.0722 * srgbToLinear(data[o + 2]);
    lums[i] = lum;
    sum += lum;
  }

  const view = lums.subarray(0, pixelCount);
  view.sort();
  const mean = sum / pixelCount;
  const p75 = view[Math.min(pixelCount - 1, Math.floor(pixelCount * 0.75))];
  return mean * 0.55 + p75 * 0.45;
}

/**
 * Produces a deep chromatic scrim tint derived from baseBg + shadowTint,
 * clamped to very low luminance so feathered wells stay rich obsidian rather than grey haze.
 */
export function computeScrimTint(
  baseBg: RgbColor,
  shadowTint: RgbColor,
  out: RgbColor = { r: 0, g: 0, b: 0 },
): RgbColor {
  // Grounded warm obsidian anchor blended with track baseBg & shadowTint
  const r = 11 * 0.32 + baseBg.r * 0.52 + shadowTint.r * 0.16;
  const g = 10 * 0.32 + baseBg.g * 0.52 + shadowTint.g * 0.16;
  const b = 9 * 0.32 + baseBg.b * 0.52 + shadowTint.b * 0.16;

  // Keep scrim tint genuinely dark even if a palette passes a mid-tone shadowTint
  const maxChan = Math.max(r, g, b, 1);
  const scale = maxChan > 42 ? 42 / maxChan : 1;
  out.r = Math.max(4, Math.round(r * scale));
  out.g = Math.max(4, Math.round(g * scale));
  out.b = Math.max(4, Math.round(b * scale));
  return out;
}

/**
 * Computes feathered local scrim opacity from sampled background luminance.
 * Stays light over dark obsidian zones and deepens over bright/mid-tone plasma waves.
 */
export function computeScrimOpacity(
  bgLum: number,
  dropPulse = 0,
  minAlpha = 0.42,
  maxAlpha = 0.68,
): number {
  const clamped = Math.max(0, Math.min(1, bgLum));
  // Smooth curve: dark (<0.08) stays near minAlpha; bright plasma (>=0.28) approaches maxAlpha
  const t = Math.max(0, Math.min(1, (clamped - 0.04) / 0.3));
  const curved = t * t * (3 - 2 * t);
  const dropBoost = Math.max(0, Math.min(0.08, dropPulse * 0.07));
  return Math.max(minAlpha, Math.min(maxAlpha, minAlpha + (maxAlpha - minAlpha) * curved + dropBoost));
}

/**
 * Returns a song-tinted luminous highlight target (never flat sterile #FFFFFF).
 * Keeps subtle hue identity (e.g., warm rose-white, ice-cyan, champagne) while reaching high luminance.
 */
function buildTintedHighlight(
  candidate: RgbColor,
  out: RgbColor = { r: 0, g: 0, b: 0 },
): RgbColor {
  const maxC = Math.max(candidate.r, candidate.g, candidate.b, 1);
  const minC = Math.min(candidate.r, candidate.g, candidate.b);
  const chroma = maxC - minC;

  // Normalize hue direction safely without collapsing to pure grey/white
  const nr = chroma > 6 ? (candidate.r - minC) / chroma : 1.0;
  const ng = chroma > 6 ? (candidate.g - minC) / chroma : 0.92;
  const nb = chroma > 6 ? (candidate.b - minC) / chroma : 0.78;

  // High luminance pastel-white preserving 16-24% chromatic character
  out.r = Math.round(212 + nr * 40);
  out.g = Math.round(208 + ng * 42);
  out.b = Math.round(204 + nb * 46);
  return out;
}

/**
 * Enforces minimum luminance separation between dynamic song-colored text and the
 * sampled background luminance behind it (accounting for scrim darkening).
 * Never forces flat plain white; shifts toward a brighter, gently desaturated hue-matched tint.
 */
export function computeSmartTextColor(
  candidate: RgbColor,
  effectiveBgLumAfterScrim: number,
  minContrast = 6.2,
  out: RgbColor = { r: 0, g: 0, b: 0 },
): RgbColor {
  const bgLum = Math.max(0, Math.min(1, effectiveBgLumAfterScrim));
  const candLum = computeRelativeLuminance(candidate);
  if (computeContrastRatio(candLum, bgLum) >= minContrast) {
    out.r = Math.round(Math.max(0, Math.min(255, candidate.r)));
    out.g = Math.round(Math.max(0, Math.min(255, candidate.g)));
    out.b = Math.round(Math.max(0, Math.min(255, candidate.b)));
    return out;
  }

  const target = buildTintedHighlight(candidate, { r: 0, g: 0, b: 0 });
  const targetRatio = minContrast + 0.1;
  // Binary search smallest blend ratio toward song-tinted highlight that satisfies minContrast
  let lo = 0;
  let hi = 1;
  let chosen = 1;
  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) * 0.5;
    const testR = candidate.r + (target.r - candidate.r) * mid;
    const testG = candidate.g + (target.g - candidate.g) * mid;
    const testB = candidate.b + (target.b - candidate.b) * mid;
    const ratio = computeContrastRatio(
      computeRelativeLuminance({ r: testR, g: testG, b: testB }),
      bgLum,
    );
    if (ratio >= targetRatio) {
      chosen = mid;
      hi = mid;
    } else {
      lo = mid;
    }
  }

  out.r = Math.round(candidate.r + (target.r - candidate.r) * chosen);
  out.g = Math.round(candidate.g + (target.g - candidate.g) * chosen);
  out.b = Math.round(candidate.b + (target.b - candidate.b) * chosen);
  return out;
}

/**
 * Ensures dark foreground text (used on solid bright ribbon bands) maintains strong contrast.
 */
export function computeSmartDarkTextColor(
  baseBg: RgbColor,
  ribbonFill: RgbColor,
  minContrast = 6.5,
  out: RgbColor = { r: 0, g: 0, b: 0 },
): RgbColor {
  const fillLum = computeRelativeLuminance(ribbonFill);
  if (computeContrastRatio(computeRelativeLuminance(baseBg), fillLum) >= minContrast) {
    out.r = Math.round(baseBg.r);
    out.g = Math.round(baseBg.g);
    out.b = Math.round(baseBg.b);
    return out;
  }
  out.r = Math.max(4, Math.round(baseBg.r * 0.45));
  out.g = Math.max(4, Math.round(baseBg.g * 0.45));
  out.b = Math.max(4, Math.round(baseBg.b * 0.45));
  return out;
}

/**
 * Guarantees crisp contrast on solid ribbon marquee bands by comparing dark scrim ink
 * vs. song-tinted bright ink and nudging the ribbon fill slightly brighter if dark ink wins.
 */
export function resolveRibbonContrastPair(
  scrimTint: RgbColor,
  lightInk: RgbColor,
  ribbonFill: RgbColor,
  minContrast = 6.5,
  outInk: RgbColor = { r: 0, g: 0, b: 0 },
  outFill: RgbColor = { r: 0, g: 0, b: 0 },
): { ink: RgbColor; fill: RgbColor } {
  const darkInk = computeSmartDarkTextColor(scrimTint, ribbonFill, minContrast, outInk);
  const darkLum = computeRelativeLuminance(darkInk);
  const lightLum = computeRelativeLuminance(lightInk);
  const fillLum = computeRelativeLuminance(ribbonFill);

  const darkRatio = computeContrastRatio(darkLum, fillLum);
  const lightRatio = computeContrastRatio(lightLum, fillLum);

  outFill.r = Math.round(ribbonFill.r);
  outFill.g = Math.round(ribbonFill.g);
  outFill.b = Math.round(ribbonFill.b);

  if (lightRatio >= minContrast && lightRatio > darkRatio) {
    outInk.r = Math.round(lightInk.r);
    outInk.g = Math.round(lightInk.g);
    outInk.b = Math.round(lightInk.b);
    return { ink: outInk, fill: outFill };
  }

  if (darkRatio >= minContrast) {
    return { ink: darkInk, fill: outFill };
  }

  // Push bright ribbon gently toward tinted highlight until dark ink clears minContrast (with rounding margin)
  const target = buildTintedHighlight(ribbonFill, { r: 0, g: 0, b: 0 });
  const targetRatio = minContrast + 0.15;
  let lo = 0;
  let hi = 1;
  let chosen = 1;
  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) * 0.5;
    const tr = ribbonFill.r + (target.r - ribbonFill.r) * mid;
    const tg = ribbonFill.g + (target.g - ribbonFill.g) * mid;
    const tb = ribbonFill.b + (target.b - ribbonFill.b) * mid;
    const ratio = computeContrastRatio(darkLum, computeRelativeLuminance({ r: tr, g: tg, b: tb }));
    if (ratio >= targetRatio) {
      chosen = mid;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  outFill.r = Math.round(ribbonFill.r + (target.r - ribbonFill.r) * chosen);
  outFill.g = Math.round(ribbonFill.g + (target.g - ribbonFill.g) * chosen);
  outFill.b = Math.round(ribbonFill.b + (target.b - ribbonFill.b) * chosen);
  return { ink: darkInk, fill: outFill };
}

/**
 * Estimates effective background luminance remaining behind text after applying a dark scrim well.
 */
export function applyScrimToLuminance(rawBgLum: number, scrimLum: number, scrimAlpha: number): number {
  const a = Math.max(0, Math.min(1, scrimAlpha));
  return Math.max(0, Math.min(1, rawBgLum * (1 - a) + scrimLum * a));
}

/**
 * Computes feathered elliptical safe zone behind active typography layouts (zero hard boxes).
 */
export function resolveTextSafeZone(
  width: number,
  height: number,
  layout: GenomeTypography['layout'],
  lineCount: number,
): SafeZoneEllipse {
  const minDim = Math.min(width, height);
  const clampedLines = Math.max(1, Math.min(4, lineCount));

  if (layout === 'orbital') {
    const rad = minDim * 0.42;
    return { cx: width * 0.5, cy: height * 0.5, rx: rad * 1.12, ry: rad * 1.12 };
  }

  if (layout === 'ribbon') {
    return {
      cx: width * 0.5,
      cy: height * 0.5,
      rx: width * 0.62,
      ry: minDim * 0.34,
    };
  }

  // stack / shear / glyphField
  return {
    cx: width * 0.5,
    cy: height * 0.5,
    rx: Math.min(width * 0.56, minDim * 0.58),
    ry: Math.min(height * 0.38, minDim * (0.16 + clampedLines * 0.11)),
  };
}

/**
 * Guardrail: keeps primary foreground typography alpha solidly legible (0.92–1.0).
 */
export function resolveTypographyCompositeAlpha(layerOpacity: number): number {
  return Math.max(0.92, Math.min(1, 0.9 + layerOpacity * 0.1));
}

/**
 * Gently attenuates dense wireframe / geometric layers when headline typography is active
 * so glowing octagons, rings, and grids frame the words instead of slicing straight through them.
 */
export function computeWireframeClearanceAlpha(
  layerType: LayerType,
  hasActiveHeadline: boolean,
  baseAlpha: number,
): number {
  if (!hasActiveHeadline || !WIREFRAME_LAYERS.has(layerType)) return baseAlpha;
  switch (layerType) {
    case 'prismSlits':
    case 'radialHarmonics':
      return baseAlpha * 0.62;
    case 'vectorShards':
    case 'orbitalArcs':
      return baseAlpha * 0.72;
    case 'halftoneMatrix':
    case 'topoContours':
      return baseAlpha * 0.8;
    default:
      return baseAlpha;
  }
}

export type TextBlendPresetId = 'woven' | 'spectral' | 'ghost' | 'poster';

export interface TextBlendPreset {
  id: TextBlendPresetId;
  label: string;
  blendMode: TextBlendMode;
  opacity: number;
  depth: number;
  outline: number;
  beatDucking: boolean;
}

export const TEXT_BLEND_PRESETS: ReadonlyArray<TextBlendPreset> = [
  {
    id: 'woven',
    label: 'Woven',
    blendMode: 'overlay',
    opacity: 0.78,
    depth: 0.62,
    outline: 0,
    beatDucking: true,
  },
  {
    id: 'spectral',
    label: 'Spectral',
    blendMode: 'screen',
    opacity: 0.72,
    depth: 0.56,
    outline: 0.6,
    beatDucking: true,
  },
  {
    id: 'ghost',
    label: 'Ghost',
    blendMode: 'soft-light',
    opacity: 0.55,
    depth: 0.35,
    outline: 0,
    beatDucking: true,
  },
  {
    id: 'poster',
    label: 'Poster',
    blendMode: 'normal',
    opacity: 0.96,
    depth: 0.85,
    outline: 1.5,
    beatDucking: false,
  },
];

export const TEXT_BLEND_OPTIONS: ReadonlyArray<{ id: 'auto' | TextBlendMode; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'screen', label: 'Screen' },
  { id: 'overlay', label: 'Overlay' },
  { id: 'soft-light', label: 'Soft Light' },
  { id: 'normal', label: 'Normal' },
  { id: 'difference', label: 'Difference' },
  { id: 'exclusion', label: 'Exclusion' },
  { id: 'color-dodge', label: 'Color Dodge' },
];

export function mapTextBlendModeToCompositeOp(mode: TextBlendMode): GlobalCompositeOperation {
  return mode === 'normal' ? 'source-over' : mode;
}

export function defaultOutlineForBlendMode(mode: TextBlendMode): number {
  if (
    mode === 'overlay' ||
    mode === 'soft-light' ||
    mode === 'difference' ||
    mode === 'exclusion' ||
    mode === 'color-dodge'
  ) {
    return 0;
  }
  return mode === 'normal' ? 1.2 : 0.6;
}

export interface EffectiveTextIntegration {
  blendMode: TextBlendMode;
  compositeOp: GlobalCompositeOperation;
  baseOpacity: number;
  effectiveOpacity: number;
  depth: number;
  outlinePx: number;
  scrimAlpha: number;
  haloAlpha: number;
  chromaticShiftPx: number;
  applyAutoContrastGuard: boolean;
  minContrast: number;
}

/**
 * Pure solver translating typography integration controls + live audio pulses
 * into concrete Canvas 2D compositing parameters.
 * - Defaults to balanced shader-integrated blending ('screen' on dark plasma, 'overlay' on mid/bright).
 * - Only enables the Auto contrast guard when legibility would drop below threshold in normal/screen mode
 *   at sufficient depth — never slaps an opaque sticker box over user-requested overlay/soft-light/ghost text.
 */
export function resolveEffectiveTextIntegration(
  typography: Pick<GenomeTypography, 'blendMode' | 'opacity' | 'depth' | 'outline' | 'beatDucking'>,
  rawBgLum: number,
  beatPulse: number,
  dropPulse: number,
  minDim: number,
): EffectiveTextIntegration {
  const clampedLum = Math.max(0, Math.min(1, rawBgLum));
  const blendMode: TextBlendMode =
    typography.blendMode ?? (clampedLum > 0.2 ? 'overlay' : 'screen');
  const compositeOp = mapTextBlendModeToCompositeOp(blendMode);

  const baseOpacity = Math.max(0, Math.min(1, typography.opacity ?? (blendMode === 'normal' ? 0.92 : 0.76)));
  const depth = Math.max(0, Math.min(1, typography.depth ?? 0.56));
  const outlinePx = Math.max(
    0,
    Math.min(3, typography.outline !== undefined ? typography.outline : defaultOutlineForBlendMode(blendMode)),
  );
  const beatDucking = typography.beatDucking ?? true;

  // Audio-reactive opacity breathing (gently dips alpha on heavy bass hits instead of rigid 100% fill)
  const duckAmt = beatDucking ? Math.min(0.24, beatPulse * 0.14 + dropPulse * 0.12) : 0;
  const effectiveOpacity =
    baseOpacity <= 0.01 ? 0 : Math.max(0.08, Math.min(1, baseOpacity * (1 - duckAmt)));

  // Scale feathered dark scrim by integration depth AND blend mode intent
  const isIntegratedMode =
    blendMode === 'overlay' ||
    blendMode === 'soft-light' ||
    blendMode === 'difference' ||
    blendMode === 'exclusion' ||
    blendMode === 'color-dodge';

  const rawScrimAlpha = computeScrimOpacity(clampedLum, dropPulse, 0.36, 0.62);
  const modeScrimMult = isIntegratedMode
    ? 0.32
    : blendMode === 'screen'
      ? 0.62
      : 0.92;
  // Scale smoothly down to 0 when depth approaches 0 or user drops opacity very low
  const opacityScale = Math.min(1, Math.max(0.18, baseOpacity / 0.85));
  const scrimAlpha =
    depth <= 0.02 ? 0 : Math.max(0, Math.min(0.66, rawScrimAlpha * depth * modeScrimMult * opacityScale));

  const haloAlpha =
    isIntegratedMode
      ? Math.min(0.45, (0.14 + depth * 0.24) * opacityScale)
      : Math.min(0.84, (0.34 + depth * 0.48) * opacityScale);

  // Subtle chromatic edge displacement echoing the background shader's aberration
  const chromaticShiftPx =
    depth * (0.4 + beatPulse * 0.85 + dropPulse * 0.65) * Math.max(1, minDim * 0.0022);

  // Auto contrast guard only kicks in when using normal/screen at reasonable depth & opacity
  const applyAutoContrastGuard = !isIntegratedMode && baseOpacity >= 0.45 && depth >= 0.3;
  const minContrast = blendMode === 'normal' ? 6.2 : 4.8;

  return {
    blendMode,
    compositeOp,
    baseOpacity,
    effectiveOpacity,
    depth,
    outlinePx,
    scrimAlpha,
    haloAlpha,
    chromaticShiftPx,
    applyAutoContrastGuard,
    minContrast,
  };
}

/**
 * Matches current Typography settings against one of the 4 quick preset chips.
 */
export function matchActiveTextPreset(
  settings: TextOverlaySettings,
  genomeTypography: GenomeTypography,
): TextBlendPresetId | null {
  const blend =
    settings.textBlendMode === 'auto'
      ? undefined
      : (settings.textBlendMode ?? genomeTypography.blendMode);
  const opacity = settings.textOpacity ?? genomeTypography.opacity ?? 0.78;
  const depth = settings.textDepth ?? genomeTypography.depth ?? 0.56;
  const outline =
    settings.textOutline ??
    genomeTypography.outline ??
    (blend ? defaultOutlineForBlendMode(blend) : 0.6);

  if (!blend) return null;
  for (const preset of TEXT_BLEND_PRESETS) {
    if (
      preset.blendMode === blend &&
      Math.abs(preset.opacity - opacity) <= 0.025 &&
      Math.abs(preset.depth - depth) <= 0.04 &&
      Math.abs(preset.outline - outline) <= 0.15
    ) {
      return preset.id;
    }
  }
  return null;
}

