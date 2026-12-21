import { hexToRgb, normalizeHexColor, type AspectRatio, type FontStyle, type RgbColor } from './presets';
import type { SongSection, SongSectionKind, SonicFingerprint } from './sonicFingerprint';

export type AudioBandRoute = 'sub' | 'lowMid' | 'highMid' | 'air' | 'transient';

export type LayerType =
  | 'fluidField'
  | 'kineticTypo'
  | 'radialHarmonics'
  | 'topoContours'
  | 'halftoneMatrix'
  | 'prismSlits'
  | 'vectorShards'
  | 'orbitalArcs'
  | 'feedbackEcho';

export type SymmetryMode = 'none' | 'mirrorX' | 'mirrorXY' | 'radial' | 'grid' | 'diagonal';
export type ProjectionMode = 'flat' | 'perspective' | 'spherical';
export type LayerBlendMode =
  | 'source-over'
  | 'screen'
  | 'lighter'
  | 'difference'
  | 'exclusion'
  | 'overlay'
  | 'color';
export type ColorRole = 'primary' | 'secondary' | 'accent' | 'highlight' | 'shadowTint';

export interface GenomeLayer {
  id: string;
  type: LayerType;
  enabled: boolean;
  opacity: number; // 0..1
  blendMode: LayerBlendMode;
  scale: number; // 0.35..2.0
  speed: number; // 0.15..2.0
  density: number; // 0.12..1.0
  audioBand: AudioBandRoute;
  colorRole: ColorRole;
  seedOffset: number; // 0..1000
  variant: number; // 0..3 sub-variant
}

export interface ChromaticPalette {
  baseBg: string; // deep tinted backdrop (never flat pure #000000)
  shadowTint: string; // colored shadow undertone
  primary: string; // mid-ground hero chromatic color
  secondary: string; // harmonizing counterpoint color
  accent: string; // high-energy drop / kick emphasis
  highlight: string; // luminous specular sheen / air shimmer
  ink: string; // high-contrast legible foreground typography color
}

export type SectionPalettes = Record<SongSectionKind, ChromaticPalette>;

export interface ColorDynamics {
  temperatureShift: number; // -1 (cool drift) .. +1 (warm drift)
  saturationRange: [number, number]; // [min 0.25..0.85, max 0.45..1.0]
  contrastCurve: number; // 0.8..1.6
  beatFlashHueDelta: number; // degrees shifted on heavy kick/drop (8..95)
  harmonicDriftSpeed: number; // 0.05..1.0 hue/sheen shimmer velocity
}

export interface GenomePostFx {
  bloom: number; // 0..1
  grain: number; // 0..1
  aberration: number; // 0..1
  vignette: number; // 0..1
  punch: number; // 0..1
  trails: boolean;
}

export type TextBlendMode =
  | 'normal'
  | 'screen'
  | 'overlay'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'color-dodge';

export type TextBlendChoice = 'auto' | TextBlendMode;

export interface GenomeTypography {
  headline: string;
  subtext: string;
  fontStyle: FontStyle;
  layout: 'ribbon' | 'stack' | 'shear' | 'orbital' | 'glyphField';
  /** Optional independent two-line typography fields (migrated from `headline` if absent). */
  line1?: string;
  line2?: string;
  /** Per-line font size scale multipliers (0.5 .. 1.6, default 1.0). */
  line1Size?: number;
  line2Size?: number;
  /** Per-line typeface overrides (default to `fontStyle`). */
  line1Font?: FontStyle;
  line2Font?: FontStyle;
  blendMode?: TextBlendMode; // default balanced shader-integrated mode ('screen' | 'overlay')
  opacity?: number; // 0..1 (default ~0.76–0.82 so glyphs sit inside the shader)
  depth?: number; // 0..1 (local scrim, edge feather, chromatic bleed/displacement)
  outline?: number; // 0..3 px (default 0 for overlay/difference/soft-light)
  beatDucking?: boolean; // gentle audio-reactive alpha breathing on bass hits
}

export interface TextOverlaySettings {
  visible: boolean;
  headline: string | null; // null = use active genome headline; '' = hide headline only
  subtext: string | null; // null = use active genome subtext; '' = hide corner caption
  showCornerMeta: boolean; // controls bottom-left caption + bottom-right section/BPM badge
  fontStyle: FontStyle | null; // null = use active genome font
  layout: GenomeTypography['layout'] | null; // null = use active genome layout
  line1: string | null; // null = inherit from base/headline line 1; '' = hide line 1
  line2: string | null; // null = inherit from base/headline line 2; '' = hide line 2
  line1Size: number | null; // null = 1.0; clamped 0.5..1.6
  line2Size: number | null; // null = 1.0; clamped 0.5..1.6
  line1Font: FontStyle | null; // null = inherit fontStyle
  line2Font: FontStyle | null; // null = inherit fontStyle
  textBlendMode: TextBlendChoice | null; // null = follow active genome; 'auto' = luminance-adaptive blend
  textOpacity: number | null; // null = follow active genome; 0..1 override
  textDepth: number | null; // null = follow active genome; 0..1 override
  textOutline: number | null; // null = follow active genome; 0..3 px override
  textBeatDucking: boolean | null; // null = follow active genome; boolean override
}

export const DEFAULT_TEXT_OVERLAY: TextOverlaySettings = {
  visible: true,
  headline: null,
  subtext: null,
  showCornerMeta: true,
  fontStyle: null,
  layout: null,
  line1: null,
  line2: null,
  line1Size: null,
  line2Size: null,
  line1Font: null,
  line2Font: null,
  textBlendMode: null,
  textOpacity: null,
  textDepth: null,
  textOutline: null,
  textBeatDucking: null,
};

/**
 * Splits a legacy single `headline` string into independent `[line1, line2]` fields
 * without dropping existing presets or saved genomes.
 */
export function splitHeadlineLines(headline: string): [string, string] {
  const parts = (headline || '')
    .replace(/\\n/gi, '\n')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return [parts[0] ?? '', parts[1] ?? ''];
}

function clampLineSize(val: number | null | undefined, fallback = 1): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(0.5, Math.min(1.6, val));
}

/**
 * Pure helper merging user text overrides onto the active genome's typography without mutation.
 */
export function resolveTypography(
  base: GenomeTypography,
  override: TextOverlaySettings | null | undefined,
): GenomeTypography {
  const [baseL1, baseL2] = splitHeadlineLines(base.headline);
  const legacyBaseL1 = base.line1 !== undefined ? base.line1 : baseL1;
  const legacyBaseL2 = base.line2 !== undefined ? base.line2 : baseL2;

  if (!override) {
    return {
      ...base,
      line1: legacyBaseL1,
      line2: legacyBaseL2,
      line1Size: clampLineSize(base.line1Size, 1),
      line2Size: clampLineSize(base.line2Size, 1),
      line1Font: base.line1Font ?? base.fontStyle,
      line2Font: base.line2Font ?? base.fontStyle,
    };
  }

  const baseFont = override.fontStyle ?? base.fontStyle;
  const hasLineOverrides = override.line1 !== null || override.line2 !== null;
  const [ovHL1, ovHL2] =
    override.headline !== null ? splitHeadlineLines(override.headline) : [legacyBaseL1, legacyBaseL2];

  const resolvedLine1 = override.line1 !== null ? override.line1 : ovHL1;
  const resolvedLine2 = override.line2 !== null ? override.line2 : ovHL2;

  const headline = hasLineOverrides
    ? [resolvedLine1.trim(), resolvedLine2.trim()].filter(Boolean).join('\n')
    : override.headline !== null
      ? override.headline
      : base.headline;

  const resolved: GenomeTypography = {
    headline,
    subtext: override.subtext !== null ? override.subtext : base.subtext,
    fontStyle: baseFont,
    layout: override.layout ?? base.layout,
    line1: resolvedLine1,
    line2: resolvedLine2,
    line1Size: clampLineSize(override.line1Size ?? base.line1Size, 1),
    line2Size: clampLineSize(override.line2Size ?? base.line2Size, 1),
    line1Font: override.line1Font ?? base.line1Font ?? baseFont,
    line2Font: override.line2Font ?? base.line2Font ?? baseFont,
  };

  const blend =
    override.textBlendMode === 'auto'
      ? undefined
      : override.textBlendMode !== null
        ? override.textBlendMode
        : base.blendMode;
  if (blend !== undefined) resolved.blendMode = blend;

  const opacity = override.textOpacity !== null ? override.textOpacity : base.opacity;
  if (opacity !== undefined) resolved.opacity = opacity;

  const depth = override.textDepth !== null ? override.textDepth : base.depth;
  if (depth !== undefined) resolved.depth = depth;

  const outline = override.textOutline !== null ? override.textOutline : base.outline;
  if (outline !== undefined) resolved.outline = outline;

  const beatDucking =
    override.textBeatDucking !== null ? override.textBeatDucking : base.beatDucking;
  if (beatDucking !== undefined) resolved.beatDucking = beatDucking;

  return resolved;
}

export interface ChoreographyCurves {
  introIntensity: number;
  buildIntensity: number;
  dropIntensity: number;
  breakdownIntensity: number;
  outroIntensity: number;
  colorShiftOnDrop: boolean;
  symmetryPulse: boolean;
}

export interface VisualGenome {
  id: string;
  title: string;
  moodLabel: string;
  colorMoodLabel: string; // e.g. "VELVET AMBER → ACID VIOLET"
  rationale: string;
  seed: number;
  source: 'ai' | 'fallback';
  palette: ChromaticPalette;
  sectionPalettes: SectionPalettes;
  colorDynamics: ColorDynamics;
  symmetry: {
    mode: SymmetryMode;
    folds: number; // 2..10
    warp: number; // 0..1
    projection: ProjectionMode;
  };
  layers: GenomeLayer[];
  typography: GenomeTypography;
  postFx: GenomePostFx;
  choreography: ChoreographyCurves;
  sections: SongSection[];
}

export interface ChromaticPaletteRgb {
  baseBg: RgbColor;
  shadowTint: RgbColor;
  primary: RgbColor;
  secondary: RgbColor;
  accent: RgbColor;
  highlight: RgbColor;
  ink: RgbColor;
}

export interface ActiveChoreography {
  section: SongSectionKind;
  intensity: number;
  sectionProgress: number;
  accentBoost: number;
  targetPalette: ChromaticPaletteRgb;
}

export const ALL_LAYER_TYPES: LayerType[] = [
  'fluidField',
  'kineticTypo',
  'radialHarmonics',
  'topoContours',
  'halftoneMatrix',
  'prismSlits',
  'vectorShards',
  'orbitalArcs',
  'feedbackEcho',
];

const VALID_LAYERS = new Set<LayerType>(ALL_LAYER_TYPES);
const VALID_BANDS = new Set<AudioBandRoute>(['sub', 'lowMid', 'highMid', 'air', 'transient']);
const VALID_SYMMETRY = new Set<SymmetryMode>(['none', 'mirrorX', 'mirrorXY', 'radial', 'grid', 'diagonal']);
const VALID_PROJECTION = new Set<ProjectionMode>(['flat', 'perspective', 'spherical']);
const VALID_BLEND = new Set<LayerBlendMode>([
  'source-over',
  'screen',
  'lighter',
  'difference',
  'exclusion',
  'overlay',
  'color',
]);
const VALID_COLOR_ROLE = new Set<ColorRole>(['primary', 'secondary', 'accent', 'highlight', 'shadowTint']);
const VALID_FONT_STYLE = new Set<FontStyle>(['condensed', 'brutalist', 'serif', 'mono']);
const VALID_TYPO_LAYOUT = new Set<GenomeTypography['layout']>(['ribbon', 'stack', 'shear', 'orbital', 'glyphField']);
const VALID_TEXT_BLEND = new Set<TextBlendMode>([
  'normal',
  'screen',
  'overlay',
  'soft-light',
  'difference',
  'exclusion',
  'color-dodge',
]);
const SECTION_KINDS: SongSectionKind[] = ['intro', 'build', 'drop', 'breakdown', 'outro'];

function clamp(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = Math.max(0, Math.min(1, r / 255));
  const gn = Math.max(0, Math.min(1, g / 255));
  const bn = Math.max(0, Math.min(1, b / 255));
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (d > 0.0005) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
        break;
      case gn:
        h = ((bn - rn) / d + 2) * 60;
        break;
      default:
        h = ((rn - gn) / d + 4) * 60;
    }
  }
  return { h: (h + 360) % 360, s, l };
}

export function hslToRgb(h: number, s: number, l: number): RgbColor {
  const hn = ((h % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(1, s));
  const ln = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hn < 60) [r, g, b] = [c, x, 0];
  else if (hn < 120) [r, g, b] = [x, c, 0];
  else if (hn < 180) [r, g, b] = [0, c, x];
  else if (hn < 240) [r, g, b] = [0, x, c];
  else if (hn < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  };
}

export function hslToHex(h: number, sPercent: number, lPercent: number): string {
  const rgb = hslToRgb(h, sPercent / 100, lPercent / 100);
  const toHex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`.toUpperCase();
}

export function shiftHexHue(hex: string, deg: number, satBoost = 0, lightBoost = 0): string {
  const { r, g, b } = hexToRgb(hex);
  const hsl = rgbToHsl(r, g, b);
  return hslToHex(
    hsl.h + deg,
    Math.max(0, Math.min(100, hsl.s * 100 + satBoost)),
    Math.max(0, Math.min(100, hsl.l * 100 + lightBoost)),
  );
}

export function shiftRgbHue(rgb: RgbColor, deg: number, satScale = 1, lightScale = 1): RgbColor {
  if (Math.abs(deg) < 0.5 && Math.abs(satScale - 1) < 0.01 && Math.abs(lightScale - 1) < 0.01) {
    return rgb;
  }
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  return hslToRgb(
    hsl.h + deg,
    Math.max(0, Math.min(1, hsl.s * satScale)),
    Math.max(0, Math.min(0.96, hsl.l * lightScale)),
  );
}

/**
 * Guarantees a returned hex color is genuinely chromatic (never collapses to pure black/white/gray).
 */
export function ensureChromaticHex(
  raw: unknown,
  fallbackHex: string,
  minSat = 0.28,
  minLight = 0.04,
  maxLight = 0.88,
  fallbackHue = 220,
): string {
  const normalized = normalizeHexColor(raw, fallbackHex);
  const { r, g, b } = hexToRgb(normalized);
  const hsl = rgbToHsl(r, g, b);
  const h = hsl.s < 0.05 ? fallbackHue : hsl.h;
  const s = Math.max(minSat, hsl.s);
  const l = Math.max(minLight, Math.min(maxLight, hsl.l));
  return hslToHex(h, s * 100, l * 100);
}

export function sanitizeChromaticPalette(
  raw: unknown,
  fallback: ChromaticPalette,
  baseHue = 220,
): ChromaticPalette {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    baseBg: ensureChromaticHex(p.baseBg, fallback.baseBg, 0.26, 0.025, 0.09, baseHue),
    shadowTint: ensureChromaticHex(p.shadowTint, fallback.shadowTint, 0.36, 0.09, 0.26, (baseHue + 18) % 360),
    primary: ensureChromaticHex(p.primary, fallback.primary, 0.42, 0.42, 0.72, baseHue),
    secondary: ensureChromaticHex(p.secondary, fallback.secondary, 0.42, 0.34, 0.68, (baseHue + 48) % 360),
    accent: ensureChromaticHex(p.accent, fallback.accent, 0.62, 0.48, 0.68, (baseHue + 150) % 360),
    highlight: ensureChromaticHex(p.highlight, fallback.highlight, 0.38, 0.72, 0.9, (baseHue + 32) % 360),
    ink: normalizeHexColor(p.ink, fallback.ink),
  };
}

export function paletteToRgb(p: ChromaticPalette): ChromaticPaletteRgb {
  return {
    baseBg: hexToRgb(p.baseBg),
    shadowTint: hexToRgb(p.shadowTint),
    primary: hexToRgb(p.primary),
    secondary: hexToRgb(p.secondary),
    accent: hexToRgb(p.accent),
    highlight: hexToRgb(p.highlight),
    ink: hexToRgb(p.ink),
  };
}

export function lerpChromaticPalette(
  current: ChromaticPaletteRgb,
  target: ChromaticPaletteRgb,
  alpha: number,
): ChromaticPaletteRgb {
  const k = Math.max(0, Math.min(1, alpha));
  const lerp = (a: RgbColor, b: RgbColor): RgbColor => ({
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k,
  });
  return {
    baseBg: lerp(current.baseBg, target.baseBg),
    shadowTint: lerp(current.shadowTint, target.shadowTint),
    primary: lerp(current.primary, target.primary),
    secondary: lerp(current.secondary, target.secondary),
    accent: lerp(current.accent, target.accent),
    highlight: lerp(current.highlight, target.highlight),
    ink: lerp(current.ink, target.ink),
  };
}

/**
 * Deterministic PRNG (Mulberry32) used for reproducible genomes and seed morphs.
 */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Curated multi-hue chromatic starting arcs for deterministic non-grayscale fallback synthesis.
 * Each arc pairs deep studio backgrounds with editorial complementary section transitions.
 */
const CURATED_COLOR_ARCS: Array<{
  moodLabel: string;
  baseHue: number;
  introHue: number;
  dropHue: number;
  breakdownHue: number;
  accentOffset: number;
}> = [
  { moodLabel: 'VELVET AMBER → ACID VIOLET', baseHue: 28, introHue: 238, dropHue: 342, breakdownHue: 266, accentOffset: 158 },
  { moodLabel: 'OBSIDIAN ROSE → ELECTRIC CYAN', baseHue: 342, introHue: 282, dropHue: 348, breakdownHue: 192, accentOffset: 162 },
  { moodLabel: 'MIDNIGHT INDIGO → MOLTEN GOLD', baseHue: 232, introHue: 222, dropHue: 34, breakdownHue: 184, accentOffset: 164 },
  { moodLabel: 'EMERALD SMOKE → SOLAR CORAL', baseHue: 162, introHue: 204, dropHue: 14, breakdownHue: 174, accentOffset: 188 },
  { moodLabel: 'CRIMSON VELVET → ARCTIC TEAL', baseHue: 352, introHue: 326, dropHue: 12, breakdownHue: 188, accentOffset: 172 },
  { moodLabel: 'ULTRA VIOLET → LIME PULSE', baseHue: 268, introHue: 252, dropHue: 78, breakdownHue: 202, accentOffset: 166 },
];

export function buildSectionPalettesFromArc(
  primaryPalette: ChromaticPalette,
  accentShiftDeg = 42,
): SectionPalettes {
  const mk = (hueShift: number, satDelta: number, lightDelta: number): ChromaticPalette => ({
    baseBg: shiftHexHue(primaryPalette.baseBg, hueShift * 0.65, satDelta * 0.4, lightDelta * 0.15),
    shadowTint: shiftHexHue(primaryPalette.shadowTint, hueShift * 0.8, satDelta * 0.6, lightDelta * 0.3),
    primary: shiftHexHue(primaryPalette.primary, hueShift, satDelta, lightDelta),
    secondary: shiftHexHue(primaryPalette.secondary, hueShift + 24, satDelta * 0.8, lightDelta * 0.6),
    accent: shiftHexHue(primaryPalette.accent, hueShift * 1.15, Math.max(8, satDelta), lightDelta * 0.8),
    highlight: shiftHexHue(primaryPalette.highlight, hueShift * 0.5, satDelta * 0.4, Math.min(8, lightDelta * 0.5)),
    ink: shiftHexHue(primaryPalette.ink, hueShift * 0.25, -4, 0),
  });

  return {
    intro: mk(-accentShiftDeg * 0.9, -10, -8),
    build: mk(accentShiftDeg * 0.35, 4, 2),
    drop: { ...primaryPalette },
    breakdown: mk(accentShiftDeg * 1.85, -6, -4),
    outro: mk(-accentShiftDeg * 1.3, -14, -10),
  };
}

export function synthesizeChromaticPaletteSet(
  fingerprint: SonicFingerprint,
  seed: number,
): {
  palette: ChromaticPalette;
  sectionPalettes: SectionPalettes;
  colorDynamics: ColorDynamics;
  colorMoodLabel: string;
} {
  const rng = createSeededRng(seed);
  const arc = CURATED_COLOR_ARCS[seed % CURATED_COLOR_ARCS.length];
  const hueJitter = Math.round((rng() - 0.5) * 28);
  const dropHue = (arc.dropHue + hueJitter + 360) % 360;
  const introHue = (arc.introHue + hueJitter + 360) % 360;
  const breakHue = (arc.breakdownHue + hueJitter + 360) % 360;
  const accentHue = (dropHue + arc.accentOffset + Math.round((rng() - 0.5) * 22)) % 360;
  const secHue = (dropHue + 46 + Math.round((rng() - 0.5) * 24)) % 360;

  const makePal = (h: number, sScale: number, lOffset: number): ChromaticPalette => ({
    baseBg: hslToHex(h, 42 * sScale, Math.max(3.2, 4.8 + lOffset * 0.2)),
    shadowTint: hslToHex((h + 16) % 360, 54 * sScale, Math.max(10, 14 + lOffset * 0.4)),
    primary: hslToHex(h, 76 * sScale, Math.min(68, 56 + lOffset)),
    secondary: hslToHex((h + (secHue - dropHue + 360) % 360) % 360, 68 * sScale, Math.min(64, 48 + lOffset)),
    accent: hslToHex((h + (accentHue - dropHue + 360) % 360) % 360, Math.min(96, 86 * sScale), 60),
    highlight: hslToHex((h + 24) % 360, 64 * sScale, 84),
    ink: hslToHex((h + 20) % 360, 26, 95),
  });

  const palette = makePal(dropHue, 1.0, 0);
  const sectionPalettes: SectionPalettes = {
    intro: makePal(introHue, 0.78, -6),
    build: makePal((introHue + dropHue) * 0.5, 0.94, 0),
    drop: palette,
    breakdown: makePal(breakHue, 0.88, -3),
    outro: makePal((introHue + 18) % 360, 0.72, -8),
  };

  const bright = fingerprint.spectralCentroid;
  const colorDynamics: ColorDynamics = {
    temperatureShift: Number(((bright - 0.45) * 1.4).toFixed(2)),
    saturationRange: [
      Number(Math.max(0.32, Math.min(0.65, 0.42 + bright * 0.14)).toFixed(2)),
      Number(Math.max(0.74, Math.min(1.0, 0.82 + fingerprint.transientDensity * 0.04)).toFixed(2)),
    ],
    contrastCurve: Number((1.02 + Math.min(0.35, fingerprint.dynamicRangeDb * 0.015)).toFixed(2)),
    beatFlashHueDelta: Math.round(18 + Math.min(54, fingerprint.transientDensity * 14)),
    harmonicDriftSpeed: Number((0.18 + bright * 0.55).toFixed(2)),
  };

  return { palette, sectionPalettes, colorDynamics, colorMoodLabel: arc.moodLabel };
}

/**
 * Evaluates section-aware choreography + target chromatic palette at playback time.
 */
export function evaluateChoreography(
  genome: VisualGenome,
  currentTimeSec: number,
  durationSec: number,
): ActiveChoreography {
  const sections = genome.sections;
  const curves = genome.choreography;

  if (!sections || sections.length === 0 || durationSec <= 0) {
    return {
      section: 'drop',
      intensity: curves.dropIntensity,
      sectionProgress: 0.5,
      accentBoost: 0.65,
      targetPalette: paletteToRgb(genome.sectionPalettes.drop || genome.palette),
    };
  }

  const t = Math.max(0, Math.min(durationSec, currentTimeSec));
  let active = sections[sections.length - 1];
  for (const s of sections) {
    if (t >= s.startSec && t <= s.endSec) {
      active = s;
      break;
    }
  }

  const segLen = Math.max(0.1, active.endSec - active.startSec);
  const progress = Math.max(0, Math.min(1, (t - active.startSec) / segLen));

  let base = curves.buildIntensity;
  let accentBoost = 0.25;
  switch (active.kind) {
    case 'intro':
      base = curves.introIntensity;
      accentBoost = 0.14 + progress * 0.24;
      break;
    case 'build':
      base = curves.buildIntensity * (0.82 + 0.32 * progress);
      accentBoost = 0.28 + progress * 0.48;
      break;
    case 'drop':
      base = curves.dropIntensity;
      accentBoost = curves.colorShiftOnDrop ? 0.96 : 0.72;
      break;
    case 'breakdown':
      base = curves.breakdownIntensity;
      accentBoost = 0.26;
      break;
    case 'outro':
      base = curves.outroIntensity * (1 - progress * 0.35);
      accentBoost = 0.15;
      break;
  }

  const targetHex = genome.sectionPalettes[active.kind] || genome.palette;
  return {
    section: active.kind,
    intensity: Math.max(0.15, Math.min(1, base)),
    sectionProgress: progress,
    accentBoost,
    targetPalette: paletteToRgb(targetHex),
  };
}

/**
 * Generates a unique, chromatic, composable Visual Genome from a track's sonic fingerprint
 * when Gemini is unreachable or unconfigured. Never grayscale.
 */
export function synthesizeFallbackGenome(
  fingerprint: SonicFingerprint,
  options: {
    trackTitle?: string;
    artist?: string;
    seed?: number;
    lyrics?: string;
  } = {},
): VisualGenome {
  const titleSeed = hashString(
    `${options.trackTitle || 'track'}:${options.artist || ''}:${fingerprint.estimatedBpm}:${fingerprint.spectralCentroid}`,
  );
  const seed = options.seed !== undefined ? options.seed >>> 0 : titleSeed;
  const rng = createSeededRng(seed);
  const chromatic = synthesizeChromaticPaletteSet(fingerprint, seed);

  const bright = fingerprint.spectralCentroid;
  const bassy = fingerprint.bassToTrebleRatio > 1.35;

  // Compose 3-5 synergistic layers tailored to sonic profile
  const pool: LayerType[] = [...ALL_LAYER_TYPES];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const chosen: LayerType[] = [];
  // Always anchor with a rich chromatic atmospheric ground
  chosen.push(bassy ? 'fluidField' : rng() > 0.45 ? 'topoContours' : 'prismSlits');
  for (const l of pool) {
    if (chosen.length >= 4) break;
    if (!chosen.includes(l)) chosen.push(l);
  }
  if (!chosen.includes('kineticTypo') && (options.trackTitle || options.lyrics || rng() > 0.35)) {
    chosen[chosen.length - 1] = 'kineticTypo';
  }

  const bandCycle: AudioBandRoute[] = ['sub', 'lowMid', 'highMid', 'air', 'transient'];
  const blends: LayerBlendMode[] = ['screen', 'lighter', 'overlay', 'difference', 'exclusion'];
  const roles: ColorRole[] = ['secondary', 'primary', 'accent', 'highlight'];

  const layers: GenomeLayer[] = chosen.map((type, idx) => ({
    id: `layer-${idx}-${type}`,
    type,
    enabled: true,
    opacity: idx === 0 ? 0.94 : Number((0.48 + rng() * 0.42).toFixed(2)),
    blendMode: idx === 0 ? 'source-over' : blends[Math.floor(rng() * blends.length)],
    scale: Number((0.78 + rng() * 0.48).toFixed(2)),
    speed: Number((0.55 + (fingerprint.estimatedBpm / 160) * 0.78 + rng() * 0.38).toFixed(2)),
    density: Number((0.38 + rng() * 0.52).toFixed(2)),
    audioBand: idx === 0 ? 'sub' : bandCycle[(idx + Math.floor(rng() * bandCycle.length)) % bandCycle.length],
    colorRole: idx === chosen.length - 1 ? 'accent' : roles[idx % roles.length],
    seedOffset: Math.round(rng() * 1000),
    variant: Math.floor(rng() * 4),
  }));

  const symModes: SymmetryMode[] = ['none', 'mirrorX', 'mirrorXY', 'radial', 'grid', 'diagonal'];
  const projections: ProjectionMode[] = ['flat', 'perspective', 'spherical'];
  const fonts: FontStyle[] = ['condensed', 'brutalist', 'serif', 'mono'];
  const typoLayouts: GenomeTypography['layout'][] = ['ribbon', 'stack', 'shear', 'orbital', 'glyphField'];

  const cleanTitle = (options.trackTitle || 'SIGNAL IN COLOR').trim().toUpperCase().slice(0, 32);
  const secondLine = options.lyrics?.trim()
    ? options.lyrics.trim().split('\n')[0].toUpperCase().slice(0, 28)
    : `${Math.round(fingerprint.estimatedBpm)} BPM · ${bassy ? 'SUB PULSE' : 'AIR DRIFT'}`;

  return {
    id: `genome-local-${seed.toString(16)}`,
    title: `${bassy ? 'Chroma' : 'Prism'} ${['Harmonic', 'Vector', 'Meridian', 'Aperture', 'Echo', 'Solstice'][seed % 6]}`,
    moodLabel: `${Math.round(fingerprint.estimatedBpm)} BPM · ${bright > 0.55 ? 'Luminous' : 'Nocturnal'}`,
    colorMoodLabel: chromatic.colorMoodLabel,
    rationale: 'Locally synthesized chromatic genome derived from your track’s tempo, spectrum, and energy contour.',
    seed,
    source: 'fallback',
    palette: chromatic.palette,
    sectionPalettes: chromatic.sectionPalettes,
    colorDynamics: chromatic.colorDynamics,
    symmetry: {
      mode: symModes[Math.floor(rng() * symModes.length)],
      folds: 3 + Math.floor(rng() * 6),
      warp: Number((0.2 + fingerprint.transientDensity * 0.08 + rng() * 0.34).toFixed(2)),
      projection: projections[Math.floor(rng() * projections.length)],
    },
    layers,
    typography: {
      headline: `${cleanTitle}\n${secondLine}`,
      subtext: (options.artist || `VISUALIST · ${fingerprint.dynamicRangeDb} DB DR`).toUpperCase().slice(0, 48),
      fontStyle: fonts[Math.floor(rng() * fonts.length)],
      layout: typoLayouts[Math.floor(rng() * typoLayouts.length)],
      blendMode: bright > 0.52 ? 'overlay' : 'screen',
      opacity: bright > 0.52 ? 0.78 : 0.76,
      depth: 0.56,
      outline: bright > 0.52 ? 0 : 0.6,
      beatDucking: true,
    },
    postFx: {
      bloom: Number((0.36 + bright * 0.3).toFixed(2)),
      grain: Number((0.16 + (1 - bright) * 0.22).toFixed(2)),
      aberration: Number((0.3 + Math.min(0.6, fingerprint.transientDensity * 0.14)).toFixed(2)),
      vignette: Number((0.38 + rng() * 0.24).toFixed(2)),
      punch: Number((0.35 + (bassy ? 0.36 : 0.18)).toFixed(2)),
      trails: fingerprint.transientDensity < 2.2,
    },
    choreography: {
      introIntensity: 0.4,
      buildIntensity: 0.7,
      dropIntensity: 0.98,
      breakdownIntensity: 0.48,
      outroIntensity: 0.32,
      colorShiftOnDrop: true,
      symmetryPulse: fingerprint.transientDensity >= 1.5,
    },
    sections: fingerprint.sections,
  };
}

/**
 * Validates and sanitizes an AI-generated Visual Genome JSON object, guaranteeing
 * chromatic color roles and valid section palettes.
 */
export function validateVisualGenome(
  raw: unknown,
  fingerprint: SonicFingerprint,
  options: { trackTitle?: string; artist?: string; seed?: number } = {},
): VisualGenome | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!obj.palette || !Array.isArray(obj.layers) || obj.layers.length === 0) return null;

  const fallback = synthesizeFallbackGenome(fingerprint, options);
  const baseHue = rgbToHsl(
    hexToRgb(fallback.palette.primary).r,
    hexToRgb(fallback.palette.primary).g,
    hexToRgb(fallback.palette.primary).b,
  ).h;

  const palette = sanitizeChromaticPalette(obj.palette, fallback.palette, baseHue);

  const rawSec = (obj.sectionPalettes && typeof obj.sectionPalettes === 'object'
    ? obj.sectionPalettes
    : {}) as Record<string, unknown>;
  const sectionPalettes = {} as SectionPalettes;
  for (const kind of SECTION_KINDS) {
    sectionPalettes[kind] = sanitizeChromaticPalette(
      rawSec[kind],
      fallback.sectionPalettes[kind],
      (baseHue + SECTION_KINDS.indexOf(kind) * 38) % 360,
    );
  }

  const cd = (obj.colorDynamics && typeof obj.colorDynamics === 'object'
    ? obj.colorDynamics
    : {}) as Record<string, unknown>;
  const satArr = Array.isArray(cd.saturationRange) ? cd.saturationRange : fallback.colorDynamics.saturationRange;
  const satMin = clamp(satArr[0], 0.25, 0.85, fallback.colorDynamics.saturationRange[0]);
  const satMax = Math.max(satMin + 0.12, clamp(satArr[1], 0.45, 1.0, fallback.colorDynamics.saturationRange[1]));

  const colorDynamics: ColorDynamics = {
    temperatureShift: clamp(cd.temperatureShift, -1, 1, fallback.colorDynamics.temperatureShift),
    saturationRange: [satMin, Math.min(1, satMax)],
    contrastCurve: clamp(cd.contrastCurve, 0.8, 1.6, fallback.colorDynamics.contrastCurve),
    beatFlashHueDelta: clamp(cd.beatFlashHueDelta, 8, 95, fallback.colorDynamics.beatFlashHueDelta),
    harmonicDriftSpeed: clamp(cd.harmonicDriftSpeed, 0.05, 1.0, fallback.colorDynamics.harmonicDriftSpeed),
  };

  const rawLayers = obj.layers.slice(0, 6);
  const layers: GenomeLayer[] = rawLayers
    .map((item, idx): GenomeLayer | null => {
      if (!item || typeof item !== 'object') return null;
      const l = item as Record<string, unknown>;
      if (typeof l.type !== 'string' || !VALID_LAYERS.has(l.type as LayerType)) return null;
      return {
        id: `ai-layer-${idx}-${l.type}`,
        type: l.type as LayerType,
        enabled: true,
        opacity: clamp(l.opacity, 0.15, 1, 0.74),
        blendMode:
          typeof l.blendMode === 'string' && VALID_BLEND.has(l.blendMode as LayerBlendMode)
            ? (l.blendMode as LayerBlendMode)
            : idx === 0
              ? 'source-over'
              : 'screen',
        scale: clamp(l.scale, 0.35, 2.0, 1.0),
        speed: clamp(l.speed, 0.15, 2.0, 0.9),
        density: clamp(l.density, 0.12, 1.0, 0.62),
        audioBand:
          typeof l.audioBand === 'string' && VALID_BANDS.has(l.audioBand as AudioBandRoute)
            ? (l.audioBand as AudioBandRoute)
            : 'sub',
        colorRole:
          typeof l.colorRole === 'string' && VALID_COLOR_ROLE.has(l.colorRole as ColorRole)
            ? (l.colorRole as ColorRole)
            : idx === 0
              ? 'secondary'
              : 'primary',
        seedOffset: Math.round(clamp(l.seedOffset, 0, 1000, (idx + 1) * 137)),
        variant: Math.floor(clamp(l.variant, 0, 3, idx % 4)),
      };
    })
    .filter((l): l is GenomeLayer => l !== null);

  if (layers.length === 0) return null;

  const sym = (obj.symmetry && typeof obj.symmetry === 'object' ? obj.symmetry : {}) as Record<string, unknown>;
  const typo = (obj.typography && typeof obj.typography === 'object' ? obj.typography : {}) as Record<string, unknown>;
  const fx = (obj.postFx && typeof obj.postFx === 'object' ? obj.postFx : {}) as Record<string, unknown>;
  const chor = (obj.choreography && typeof obj.choreography === 'object' ? obj.choreography : {}) as Record<string, unknown>;

  const seed = options.seed ?? Math.floor(Math.random() * 999999);
  const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim().slice(0, 36) : fallback.title;
  const moodLabel =
    typeof obj.moodLabel === 'string' && obj.moodLabel.trim() ? obj.moodLabel.trim().slice(0, 36) : fallback.moodLabel;
  const colorMoodLabel =
    typeof obj.colorMoodLabel === 'string' && obj.colorMoodLabel.trim()
      ? obj.colorMoodLabel.trim().toUpperCase().slice(0, 40)
      : fallback.colorMoodLabel;
  const rationale =
    typeof obj.rationale === 'string' && obj.rationale.trim()
      ? obj.rationale.trim().slice(0, 180)
      : fallback.rationale;

  return {
    id: `genome-ai-${Date.now()}-${seed % 1000}`,
    title,
    moodLabel,
    colorMoodLabel,
    rationale,
    seed,
    source: 'ai',
    palette,
    sectionPalettes,
    colorDynamics,
    symmetry: {
      mode:
        typeof sym.mode === 'string' && VALID_SYMMETRY.has(sym.mode as SymmetryMode)
          ? (sym.mode as SymmetryMode)
          : fallback.symmetry.mode,
      folds: Math.round(clamp(sym.folds, 2, 10, fallback.symmetry.folds)),
      warp: clamp(sym.warp, 0, 1, fallback.symmetry.warp),
      projection:
        typeof sym.projection === 'string' && VALID_PROJECTION.has(sym.projection as ProjectionMode)
          ? (sym.projection as ProjectionMode)
          : fallback.symmetry.projection,
    },
    layers,
    typography: {
      headline: (
        typeof typo.headline === 'string' && typo.headline.trim()
          ? typo.headline.replace(/\\n/gi, '\n').trim()
          : fallback.typography.headline
      )
        .slice(0, 64)
        .toUpperCase(),
      subtext: (
        typeof typo.subtext === 'string' && typo.subtext.trim()
          ? typo.subtext.trim()
          : fallback.typography.subtext
      )
        .slice(0, 64)
        .toUpperCase(),
      fontStyle:
        typeof typo.fontStyle === 'string' && VALID_FONT_STYLE.has(typo.fontStyle as FontStyle)
          ? (typo.fontStyle as FontStyle)
          : fallback.typography.fontStyle,
      layout:
        typeof typo.layout === 'string' && VALID_TYPO_LAYOUT.has(typo.layout as GenomeTypography['layout'])
          ? (typo.layout as GenomeTypography['layout'])
          : fallback.typography.layout,
      blendMode:
        typeof typo.blendMode === 'string' && VALID_TEXT_BLEND.has(typo.blendMode as TextBlendMode)
          ? (typo.blendMode as TextBlendMode)
          : fallback.typography.blendMode,
      opacity: clamp(typo.opacity, 0, 1, fallback.typography.opacity ?? 0.78),
      depth: clamp(typo.depth, 0, 1, fallback.typography.depth ?? 0.56),
      outline: clamp(typo.outline, 0, 3, fallback.typography.outline ?? 0.5),
      beatDucking:
        typeof typo.beatDucking === 'boolean'
          ? typo.beatDucking
          : (fallback.typography.beatDucking ?? true),
    },
    postFx: {
      bloom: clamp(fx.bloom, 0, 1, fallback.postFx.bloom),
      grain: clamp(fx.grain, 0, 1, fallback.postFx.grain),
      aberration: clamp(fx.aberration, 0, 1, fallback.postFx.aberration),
      vignette: clamp(fx.vignette, 0, 1, fallback.postFx.vignette),
      punch: clamp(fx.punch, 0, 1, fallback.postFx.punch),
      trails: typeof fx.trails === 'boolean' ? fx.trails : fallback.postFx.trails,
    },
    choreography: {
      introIntensity: clamp(chor.introIntensity, 0.15, 1, 0.4),
      buildIntensity: clamp(chor.buildIntensity, 0.25, 1, 0.7),
      dropIntensity: clamp(chor.dropIntensity, 0.55, 1, 0.96),
      breakdownIntensity: clamp(chor.breakdownIntensity, 0.15, 1, 0.46),
      outroIntensity: clamp(chor.outroIntensity, 0.15, 1, 0.32),
      colorShiftOnDrop: typeof chor.colorShiftOnDrop === 'boolean' ? chor.colorShiftOnDrop : true,
      symmetryPulse: typeof chor.symmetryPulse === 'boolean' ? chor.symmetryPulse : true,
    },
    sections: fingerprint.sections,
  };
}

/**
 * Validates a palette-only remix payload returned by Gemini and merges it onto the existing genome.
 */
export function validateColorRemixPayload(
  raw: unknown,
  currentGenome: VisualGenome,
  seed: number,
): Pick<VisualGenome, 'palette' | 'sectionPalettes' | 'colorDynamics' | 'colorMoodLabel'> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!obj.palette || typeof obj.palette !== 'object') return null;

  const fallbackHue = (hashString(`${currentGenome.id}:${seed}`) % 360);
  const fallbackPal = buildSectionPalettesFromArc(currentGenome.palette, 52);
  const palette = sanitizeChromaticPalette(obj.palette, {
    baseBg: shiftHexHue(currentGenome.palette.baseBg, 65),
    shadowTint: shiftHexHue(currentGenome.palette.shadowTint, 65),
    primary: shiftHexHue(currentGenome.palette.primary, 65),
    secondary: shiftHexHue(currentGenome.palette.secondary, 65),
    accent: shiftHexHue(currentGenome.palette.accent, 65),
    highlight: shiftHexHue(currentGenome.palette.highlight, 65),
    ink: currentGenome.palette.ink,
  }, fallbackHue);

  const rawSec = (obj.sectionPalettes && typeof obj.sectionPalettes === 'object'
    ? obj.sectionPalettes
    : {}) as Record<string, unknown>;
  const sectionPalettes = {} as SectionPalettes;
  for (const kind of SECTION_KINDS) {
    sectionPalettes[kind] = sanitizeChromaticPalette(
      rawSec[kind],
      fallbackPal[kind],
      (fallbackHue + SECTION_KINDS.indexOf(kind) * 38) % 360,
    );
  }

  const cd = (obj.colorDynamics && typeof obj.colorDynamics === 'object'
    ? obj.colorDynamics
    : {}) as Record<string, unknown>;
  const satArr = Array.isArray(cd.saturationRange) ? cd.saturationRange : currentGenome.colorDynamics.saturationRange;
  const satMin = clamp(satArr[0], 0.25, 0.85, currentGenome.colorDynamics.saturationRange[0]);
  const satMax = Math.max(satMin + 0.12, clamp(satArr[1], 0.45, 1.0, currentGenome.colorDynamics.saturationRange[1]));

  return {
    palette,
    sectionPalettes,
    colorDynamics: {
      temperatureShift: clamp(cd.temperatureShift, -1, 1, currentGenome.colorDynamics.temperatureShift),
      saturationRange: [satMin, Math.min(1, satMax)],
      contrastCurve: clamp(cd.contrastCurve, 0.8, 1.6, currentGenome.colorDynamics.contrastCurve),
      beatFlashHueDelta: clamp(cd.beatFlashHueDelta, 8, 95, currentGenome.colorDynamics.beatFlashHueDelta),
      harmonicDriftSpeed: clamp(cd.harmonicDriftSpeed, 0.05, 1.0, currentGenome.colorDynamics.harmonicDriftSpeed),
    },
    colorMoodLabel:
      typeof obj.colorMoodLabel === 'string' && obj.colorMoodLabel.trim()
        ? obj.colorMoodLabel.trim().toUpperCase().slice(0, 40)
        : currentGenome.colorMoodLabel,
  };
}

/**
 * Produces an instant micro-variation of the current Visual Genome (mutating seed,
 * symmetry folds, layer phase offsets, and subtle hue shift) with zero network latency.
 */
export function morphGenomeSeed(
  genome: VisualGenome,
  nextSeed = (genome.seed * 1664525 + 1013904223) >>> 0,
): VisualGenome {
  const rng = createSeededRng(nextSeed);
  const symModes: SymmetryMode[] = ['none', 'mirrorX', 'mirrorXY', 'radial', 'grid', 'diagonal'];
  const hueShift = Math.round(24 + rng() * 52);

  const shiftPal = (p: ChromaticPalette): ChromaticPalette => ({
    baseBg: shiftHexHue(p.baseBg, hueShift * 0.6),
    shadowTint: shiftHexHue(p.shadowTint, hueShift * 0.75),
    primary: shiftHexHue(p.primary, hueShift),
    secondary: shiftHexHue(p.secondary, hueShift + 18),
    accent: shiftHexHue(p.accent, hueShift * 1.15),
    highlight: shiftHexHue(p.highlight, hueShift * 0.5),
    ink: p.ink,
  });

  const palette = shiftPal(genome.palette);
  const sectionPalettes: SectionPalettes = {
    intro: shiftPal(genome.sectionPalettes.intro),
    build: shiftPal(genome.sectionPalettes.build),
    drop: palette,
    breakdown: shiftPal(genome.sectionPalettes.breakdown),
    outro: shiftPal(genome.sectionPalettes.outro),
  };

  return {
    ...genome,
    id: `${genome.id.split('-m')[0]}-m${nextSeed % 9999}`,
    seed: nextSeed,
    palette,
    sectionPalettes,
    symmetry: {
      ...genome.symmetry,
      mode: rng() > 0.5 ? symModes[Math.floor(rng() * symModes.length)] : genome.symmetry.mode,
      folds: 2 + Math.floor(rng() * 8),
      warp: Number(Math.max(0.08, Math.min(0.95, genome.symmetry.warp + (rng() - 0.5) * 0.3)).toFixed(2)),
    },
    layers: genome.layers.map((layer) => ({
      ...layer,
      seedOffset: Math.round((layer.seedOffset + 127 + rng() * 340) % 1000),
      variant: (layer.variant + 1 + Math.floor(rng() * 2)) % 4,
      scale: Number(Math.max(0.55, Math.min(1.65, layer.scale + (rng() - 0.5) * 0.24)).toFixed(2)),
      density: Number(Math.max(0.28, Math.min(0.98, layer.density + (rng() - 0.5) * 0.22)).toFixed(2)),
    })),
    postFx: {
      ...genome.postFx,
      trails: rng() > 0.68 ? !genome.postFx.trails : genome.postFx.trails,
    },
  };
}

export function getGenomeStageClass(ratio: AspectRatio): string {
  switch (ratio) {
    case '9:16':
      return 'aspect-[9/16] h-full max-h-full w-auto max-w-full';
    case '1:1':
      return 'aspect-square h-full max-h-full w-auto max-w-full';
    case '16:9':
    default:
      return 'aspect-video w-full max-w-full h-auto max-h-full';
  }
}

export interface PresetManifestItem {
  id: string;
  title: string;
  vibeLabel: string;
  paletteSwatches: [string, string, string];
  directionPrompt: string;
  seed: number;
}

export interface SessionGenomeEntry {
  key: string;
  label: string;
  origin: 'hero' | 'preset' | 'prompt' | 'remix' | 'morph' | 'color';
  prompt?: string;
  swatches: [string, string, string];
  genome: VisualGenome;
  createdAt: number;
}

/**
 * Generates 3 metadata-only fallback creative directions (NEVER synthesizes or compiles VisualGenome objects).
 */
export function synthesizeFallbackPresetManifest(
  fingerprint: SonicFingerprint,
  hero: VisualGenome,
  baseSeed: number,
): [PresetManifestItem, PresetManifestItem, PresetManifestItem] {
  const bpm = Math.round(fingerprint.estimatedBpm || 120);
  const bright = fingerprint.spectralCentroid >= 0.5;
  const arcOffset = Math.abs(baseSeed) % CURATED_COLOR_ARCS.length;

  const pickSwatches = (idx: number): [string, string, string] => {
    const arc = CURATED_COLOR_ARCS[(arcOffset + idx + 1) % CURATED_COLOR_ARCS.length];
    return [
      hslToHex(arc.introHue, 74, 52),
      hslToHex(arc.dropHue, 88, 58),
      hslToHex((arc.breakdownHue + 18) % 360, 82, 66),
    ];
  };

  const items: PresetManifestItem[] = [
    {
      id: `preset-kinetic-${(baseSeed + 101) % 99999}`,
      title: 'Brutalist Kinetic',
      vibeLabel: `${bpm} BPM · Editorial`,
      paletteSwatches: pickSwatches(0),
      directionPrompt: `Brutalist Swiss kinetic typography ribbons and crisp prism slits contrasting sharply against "${hero.title}". High-contrast editorial layout with bold geometric energy and distinct chromatic arcs.`,
      seed: ((baseSeed * 1103515245 + 12345) >>> 0) % 999999,
    },
    {
      id: `preset-horizon-${(baseSeed + 202) % 99999}`,
      title: bright ? 'Solar Topography' : 'Ultraviolet Ridges',
      vibeLabel: bright ? 'Horizon · Radiant' : 'Contour · Deep',
      paletteSwatches: pickSwatches(1),
      directionPrompt: `Layered 3D perspective topographic contour ridges with radial harmonics and orbital arcs, drifting through a rich multi-hue horizon glow completely distinct from "${hero.title}".`,
      seed: ((baseSeed * 1664525 + 1013904223) >>> 0) % 999999,
    },
    {
      id: `preset-aperture-${(baseSeed + 303) % 99999}`,
      title: 'Halftone Echo',
      vibeLabel: 'Isometric · Kinetic',
      paletteSwatches: pickSwatches(2),
      directionPrompt: `Hypnotic halftone dot-wave matrix layered with crisp vector shards and dreamy feedback echo trails, pulsing radially to transients with a vivid complementary color palette.`,
      seed: ((baseSeed * 214013 + 2531011) >>> 0) % 999999,
    },
  ];

  return items as [PresetManifestItem, PresetManifestItem, PresetManifestItem];
}

/**
 * Validates and guarantees an exact 3-card metadata-only presetManifest with chromatic swatches.
 * Never creates VisualGenome objects for the deferred presets.
 */
export function validatePresetManifest(
  raw: unknown,
  fingerprint: SonicFingerprint,
  hero: VisualGenome,
  baseSeed: number,
): [PresetManifestItem, PresetManifestItem, PresetManifestItem] {
  const fallback = synthesizeFallbackPresetManifest(fingerprint, hero, baseSeed);
  if (!Array.isArray(raw) || raw.length === 0) return fallback;

  const seenIds = new Set<string>();
  const validated: PresetManifestItem[] = [];

  for (let i = 0; i < Math.min(3, raw.length); i++) {
    const item = raw[i];
    const fb = fallback[i];
    if (!item || typeof item !== 'object') {
      validated.push(fb);
      seenIds.add(fb.id);
      continue;
    }
    const obj = item as Record<string, unknown>;
    const rawId =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-').slice(0, 40)
        : fb.id;
    const id = seenIds.has(rawId) ? `${rawId}-${i + 1}` : rawId;
    seenIds.add(id);

    const rawSwatches = Array.isArray(obj.paletteSwatches) ? obj.paletteSwatches : [];
    const baseHue = (baseSeed + i * 115 + 40) % 360;
    const swatches: [string, string, string] = [
      ensureChromaticHex(rawSwatches[0], fb.paletteSwatches[0], 0.45, 0.35, 0.72, baseHue),
      ensureChromaticHex(rawSwatches[1], fb.paletteSwatches[1], 0.55, 0.42, 0.74, (baseHue + 60) % 360),
      ensureChromaticHex(rawSwatches[2], fb.paletteSwatches[2], 0.48, 0.48, 0.82, (baseHue + 160) % 360),
    ];

    validated.push({
      id,
      title: typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim().slice(0, 30) : fb.title,
      vibeLabel:
        typeof obj.vibeLabel === 'string' && obj.vibeLabel.trim() ? obj.vibeLabel.trim().slice(0, 28) : fb.vibeLabel,
      paletteSwatches: swatches,
      directionPrompt:
        typeof obj.directionPrompt === 'string' && obj.directionPrompt.trim()
          ? obj.directionPrompt.trim().slice(0, 280)
          : fb.directionPrompt,
      seed: Number.isFinite(Number(obj.seed)) ? Math.abs(Math.floor(Number(obj.seed))) % 999999 : fb.seed,
    });
  }

  while (validated.length < 3) {
    const fb = fallback[validated.length];
    validated.push(fb);
  }

  return validated.slice(0, 3) as [PresetManifestItem, PresetManifestItem, PresetManifestItem];
}

/**
 * Prepends a generated genome to the session comparison strip, keeping the most recent `max` entries (default 4).
 */
export function pushSessionHistory(
  history: SessionGenomeEntry[],
  entry: SessionGenomeEntry,
  max = 4,
): SessionGenomeEntry[] {
  const deduped = history.filter((item) => item.genome.id !== entry.genome.id);
  return [entry, ...deduped].slice(0, Math.max(1, max));
}

