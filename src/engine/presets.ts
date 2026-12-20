export type SceneId = 'typo' | 'chrome' | 'topo' | 'matrix' | 'prism';
export type AspectRatio = '16:9' | '1:1' | '9:16';
export type FontStyle = 'condensed' | 'brutalist' | 'serif' | 'mono';
export type MotionMode = 'ribbon' | 'stack' | 'shear' | 'radial';
export type CutSensitivity = 'low' | 'medium' | 'high';
export type AudioSourceMode = 'demo' | 'file' | 'mic';

export interface Palette {
  id?: string;
  name?: string;
  bg: string;
  primary: string;
  secondary: string;
  accent: string;
}

export interface TypographyConfig {
  headline: string;
  subtext: string;
  fontStyle: FontStyle;
  motionMode: MotionMode;
}

export interface ShaderParams {
  distortion: number; // 0..1
  speed: number; // 0..1
  bloom: number; // 0..1
  grain: number; // 0..1
  aberration: number; // 0..1
  vignette: number; // 0..1
  punch: number; // 0..1
  trails: boolean;
}

export interface CreativePreset {
  id: string;
  name: string;
  sceneSequence: SceneId[];
  palette: Palette;
  typography: TypographyConfig;
  shaderParams: ShaderParams;
  cutSensitivity: CutSensitivity;
  vibeLabel: string;
}

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export const SCENE_META: Record<
  SceneId,
  { index: string; shortLabel: string; title: string; subtitle: string }
> = {
  typo: {
    index: '01',
    shortLabel: 'TYPO',
    title: 'Kinetic Typo',
    subtitle: 'Brutalist Lyric Engine',
  },
  chrome: {
    index: '02',
    shortLabel: 'CHROME',
    title: 'Liquid Chrome',
    subtitle: 'Domain-Warped GLSL',
  },
  topo: {
    index: '03',
    shortLabel: 'TOPO',
    title: 'Sonic Topography',
    subtitle: '3D Wireframe Ridges',
  },
  matrix: {
    index: '04',
    shortLabel: 'MATRIX',
    title: 'Halftone Matrix',
    subtitle: 'Editorial Dot-Wave',
  },
  prism: {
    index: '05',
    shortLabel: 'PRISM',
    title: 'Prism Tunnel',
    subtitle: 'Strobe Architect',
  },
};

export const ALL_SCENES: SceneId[] = ['typo', 'chrome', 'topo', 'matrix', 'prism'];

export const CURATED_PALETTES: Array<Required<Pick<Palette, 'id' | 'name'>> & Palette> = [
  {
    id: 'obsidian-silver',
    name: 'Obsidian Silver',
    bg: '#060608',
    primary: '#E8ECF2',
    secondary: '#6B7280',
    accent: '#FFFFFF',
  },
  {
    id: 'crimson-velvet',
    name: 'Crimson Velvet',
    bg: '#090406',
    primary: '#F4ECEE',
    secondary: '#8A1C32',
    accent: '#E11D48',
  },
  {
    id: 'acid-lime',
    name: 'Acid Lime',
    bg: '#060806',
    primary: '#ECF4E8',
    secondary: '#3A4F22',
    accent: '#C4F82A',
  },
  {
    id: 'deep-ultraviolet',
    name: 'Deep Ultraviolet',
    bg: '#06050D',
    primary: '#ECE8FF',
    secondary: '#4C2E9E',
    accent: '#9D7BFF',
  },
  {
    id: 'molten-amber',
    name: 'Molten Amber',
    bg: '#090604',
    primary: '#F7EFE6',
    secondary: '#7C3E18',
    accent: '#F59E0B',
  },
  {
    id: 'glacier-bone',
    name: 'Glacier Bone',
    bg: '#05080B',
    primary: '#EBF4F8',
    secondary: '#264E63',
    accent: '#5EEAD4',
  },
];

export const HANDCRAFTED_PRESETS: CreativePreset[] = [
  {
    id: 'obsidian-chrome',
    name: 'Obsidian Chrome',
    sceneSequence: ['chrome', 'typo', 'prism', 'topo', 'matrix'],
    palette: { ...CURATED_PALETTES[0] },
    typography: {
      headline: 'NIGHT SIGNAL\nSTATIC PULSE',
      subtext: 'VISUALIST — STUDIO SESSION 01',
      fontStyle: 'condensed',
      motionMode: 'ribbon',
    },
    shaderParams: {
      distortion: 0.62,
      speed: 0.55,
      bloom: 0.42,
      grain: 0.28,
      aberration: 0.55,
      vignette: 0.52,
      punch: 0.55,
      trails: false,
    },
    cutSensitivity: 'medium',
    vibeLabel: 'Molten Silver',
  },
  {
    id: 'pokhara-night',
    name: 'Pokhara Midnight',
    sceneSequence: ['topo', 'chrome', 'matrix', 'typo'],
    palette: { ...CURATED_PALETTES[5] },
    typography: {
      headline: 'FEWA ECHO\nAFTER RAIN',
      subtext: 'LATE NIGHT DRIVE — 118 BPM',
      fontStyle: 'serif',
      motionMode: 'stack',
    },
    shaderParams: {
      distortion: 0.48,
      speed: 0.36,
      bloom: 0.55,
      grain: 0.34,
      aberration: 0.38,
      vignette: 0.62,
      punch: 0.35,
      trails: true,
    },
    cutSensitivity: 'low',
    vibeLabel: 'Misty Synthwave',
  },
  {
    id: 'crimson-velvet',
    name: 'Crimson Velvet',
    sceneSequence: ['typo', 'prism', 'chrome', 'topo'],
    palette: { ...CURATED_PALETTES[1] },
    typography: {
      headline: 'RED FREQUENCY\nNO SLEEP',
      subtext: 'SIDE A — DIRECTOR CUT',
      fontStyle: 'brutalist',
      motionMode: 'shear',
    },
    shaderParams: {
      distortion: 0.78,
      speed: 0.68,
      bloom: 0.48,
      grain: 0.36,
      aberration: 0.76,
      vignette: 0.6,
      punch: 0.78,
      trails: false,
    },
    cutSensitivity: 'high',
    vibeLabel: 'Dark Trap',
  },
  {
    id: 'acid-terminal',
    name: 'Acid Warehouse',
    sceneSequence: ['prism', 'matrix', 'typo', 'chrome'],
    palette: { ...CURATED_PALETTES[2] },
    typography: {
      headline: 'CONCRETE ROOM\nSUB ZERO',
      subtext: 'LIVE HARDWARE — 132 BPM',
      fontStyle: 'mono',
      motionMode: 'radial',
    },
    shaderParams: {
      distortion: 0.72,
      speed: 0.82,
      bloom: 0.36,
      grain: 0.24,
      aberration: 0.66,
      vignette: 0.45,
      punch: 0.84,
      trails: false,
    },
    cutSensitivity: 'high',
    vibeLabel: 'Minimal Techno',
  },
  {
    id: 'solar-halftone',
    name: 'Amber Sunset',
    sceneSequence: ['matrix', 'topo', 'typo', 'chrome'],
    palette: { ...CURATED_PALETTES[4] },
    typography: {
      headline: 'GOLDEN HOUR\nSLOW BURN',
      subtext: 'ANALOG TAPE — STEREO',
      fontStyle: 'serif',
      motionMode: 'stack',
    },
    shaderParams: {
      distortion: 0.42,
      speed: 0.32,
      bloom: 0.58,
      grain: 0.44,
      aberration: 0.28,
      vignette: 0.58,
      punch: 0.32,
      trails: true,
    },
    cutSensitivity: 'low',
    vibeLabel: 'Warm Indie',
  },
  {
    id: 'ultraviolet-void',
    name: 'Ultraviolet Drift',
    sceneSequence: ['chrome', 'prism', 'matrix', 'topo', 'typo'],
    palette: { ...CURATED_PALETTES[3] },
    typography: {
      headline: 'NIGHT ORBIT\nWIDE AWAKE',
      subtext: 'DEEP DUB — MASTER',
      fontStyle: 'condensed',
      motionMode: 'ribbon',
    },
    shaderParams: {
      distortion: 0.68,
      speed: 0.48,
      bloom: 0.62,
      grain: 0.3,
      aberration: 0.52,
      vignette: 0.64,
      punch: 0.5,
      trails: true,
    },
    cutSensitivity: 'medium',
    vibeLabel: 'Nocturnal Pulse',
  },
];

export const DEFAULT_PRESET: CreativePreset = HANDCRAFTED_PRESETS[0];

const HEX_COLOR_RE = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/;

export function normalizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return fallback;
  if (trimmed.length === 4) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return trimmed.toUpperCase();
}

export function hexToRgb(hex: string): RgbColor {
  const safe = normalizeHexColor(hex, '#FFFFFF');
  const num = parseInt(safe.slice(1), 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToCss(rgb: RgbColor, alpha = 1): string {
  const r = Math.max(0, Math.min(255, Math.round(rgb.r)));
  const g = Math.max(0, Math.min(255, Math.round(rgb.g)));
  const b = Math.max(0, Math.min(255, Math.round(rgb.b)));
  if (alpha >= 1) return `rgb(${r}, ${g}, ${b})`;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

export function lerpColor(a: RgbColor, b: RgbColor, t: number): RgbColor {
  const k = Math.max(0, Math.min(1, t));
  return {
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k,
  };
}

export function clamp01(value: unknown, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1, num));
}

export function getAspectDimensions(ratio: AspectRatio): { width: number; height: number } {
  switch (ratio) {
    case '9:16':
      return { width: 720, height: 1280 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '16:9':
    default:
      return { width: 1280, height: 720 };
  }
}

export function getFontFamily(style: FontStyle): string {
  switch (style) {
    case 'condensed':
      return '"Antonio", "Archivo", sans-serif';
    case 'brutalist':
      return '"Archivo", sans-serif';
    case 'serif':
      return '"Bodoni Moda", Georgia, serif';
    case 'mono':
      return '"IBM Plex Mono", monospace';
    default:
      return '"Archivo", sans-serif';
  }
}

const VALID_SCENES = new Set<SceneId>(ALL_SCENES);
const VALID_FONT_STYLES = new Set<FontStyle>(['condensed', 'brutalist', 'serif', 'mono']);
const VALID_MOTION_MODES = new Set<MotionMode>(['ribbon', 'stack', 'shear', 'radial']);
const VALID_CUT_SENSITIVITY = new Set<CutSensitivity>(['low', 'medium', 'high']);

/**
 * Validates and sanitizes an AI-generated creative preset JSON object.
 * Returns null if the top-level object is missing required structure.
 */
export function validateCreativePreset(
  raw: unknown,
  fallbackBase: CreativePreset = DEFAULT_PRESET,
): CreativePreset | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;

  if (!Array.isArray(obj.sceneSequence) || !obj.palette || !obj.typography || !obj.shaderParams) {
    return null;
  }

  const cleanSequence = obj.sceneSequence
    .filter((s): s is SceneId => typeof s === 'string' && VALID_SCENES.has(s as SceneId))
    .slice(0, 6);

  if (cleanSequence.length === 0) {
    return null;
  }

  const p = obj.palette as Record<string, unknown>;
  const palette: Palette = {
    name: typeof obj.vibeLabel === 'string' && obj.vibeLabel.trim() ? obj.vibeLabel.trim() : 'AI Palette',
    bg: normalizeHexColor(p.bg, fallbackBase.palette.bg),
    primary: normalizeHexColor(p.primary, fallbackBase.palette.primary),
    secondary: normalizeHexColor(p.secondary, fallbackBase.palette.secondary),
    accent: normalizeHexColor(p.accent, fallbackBase.palette.accent),
  };

  const t = obj.typography as Record<string, unknown>;
  const headlineRaw = typeof t.headline === 'string' ? t.headline.trim() : '';
  const subtextRaw = typeof t.subtext === 'string' ? t.subtext.trim() : '';

  const typography: TypographyConfig = {
    headline: (headlineRaw || fallbackBase.typography.headline).slice(0, 64).toUpperCase(),
    subtext: (subtextRaw || fallbackBase.typography.subtext).slice(0, 64).toUpperCase(),
    fontStyle:
      typeof t.fontStyle === 'string' && VALID_FONT_STYLES.has(t.fontStyle as FontStyle)
        ? (t.fontStyle as FontStyle)
        : fallbackBase.typography.fontStyle,
    motionMode:
      typeof t.motionMode === 'string' && VALID_MOTION_MODES.has(t.motionMode as MotionMode)
        ? (t.motionMode as MotionMode)
        : fallbackBase.typography.motionMode,
  };

  const sp = obj.shaderParams as Record<string, unknown>;
  const shaderParams: ShaderParams = {
    distortion: clamp01(sp.distortion, fallbackBase.shaderParams.distortion),
    speed: clamp01(sp.speed, fallbackBase.shaderParams.speed),
    bloom: clamp01(sp.bloom, fallbackBase.shaderParams.bloom),
    grain: clamp01(sp.grain, fallbackBase.shaderParams.grain),
    aberration: clamp01(sp.aberration, fallbackBase.shaderParams.aberration),
    vignette: clamp01(sp.vignette, fallbackBase.shaderParams.vignette),
    punch: clamp01(sp.punch, fallbackBase.shaderParams.punch),
    trails: typeof sp.trails === 'boolean' ? sp.trails : fallbackBase.shaderParams.trails,
  };

  const cutSensitivity: CutSensitivity =
    typeof obj.cutSensitivity === 'string' && VALID_CUT_SENSITIVITY.has(obj.cutSensitivity as CutSensitivity)
      ? (obj.cutSensitivity as CutSensitivity)
      : fallbackBase.cutSensitivity;

  const vibeLabel =
    typeof obj.vibeLabel === 'string' && obj.vibeLabel.trim()
      ? obj.vibeLabel.trim().slice(0, 32)
      : 'Directed Set';

  return {
    id: `ai-${Date.now()}`,
    name: vibeLabel,
    sceneSequence: cleanSequence,
    palette,
    typography,
    shaderParams,
    cutSensitivity,
    vibeLabel,
  };
}
