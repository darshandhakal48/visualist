import type { IncomingMessage, ServerResponse } from 'node:http';
import { GoogleGenAI } from '@google/genai';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const RATE_LIMIT_MAX_REQUESTS = 20;

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

export interface HttpReqLike extends IncomingMessage {
  method?: string;
  body?: unknown;
  ip?: string;
  socket: IncomingMessage['socket'];
}

export interface HttpResLike extends ServerResponse {
  status?: (code: number) => HttpResLike;
  json?: (payload: unknown) => unknown;
}

function getGeminiModel(): string {
  const configured = process.env.GEMINI_MODEL?.trim();
  return configured || DEFAULT_GEMINI_MODEL;
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'visualist-studio' },
      timeout: 18000,
      retryOptions: { attempts: 1 },
    },
  });
}

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = '';

function getClient(): GoogleGenAI | null {
  const currentKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!currentKey) return null;
  if (!cachedClient || cachedApiKey !== currentKey) {
    cachedClient = createGeminiClient();
    cachedApiKey = currentKey;
  }
  return cachedClient;
}

const CHROMATIC_PALETTE_SCHEMA = {
  type: 'object',
  properties: {
    baseBg: {
      type: 'string',
      description: 'Deep dark chromatically-tinted studio backdrop hex (e.g. #090612, #0D060B, #050C0E). Never flat pure #000000 or gray.',
    },
    shadowTint: {
      type: 'string',
      description: 'Rich chromatic shadow undertone hex (10-25% lightness, >=36% saturation).',
    },
    primary: {
      type: 'string',
      description: 'Hero mid-ground chromatic hex color (vivid, refined, major-label art direction).',
    },
    secondary: {
      type: 'string',
      description: 'Harmonizing counterpoint chromatic hex color.',
    },
    accent: {
      type: 'string',
      description: 'High-impact drop/kick emphasis chromatic hex color (high contrast against baseBg & primary).',
    },
    highlight: {
      type: 'string',
      description: 'Luminous chromatic specular sheen / air shimmer hex (72-90% lightness with real hue).',
    },
    ink: {
      type: 'string',
      description: 'High-contrast legible foreground typography hex color (lightly tinted warm/cool white, never muddy).',
    },
  },
  required: ['baseBg', 'shadowTint', 'primary', 'secondary', 'accent', 'highlight', 'ink'],
};

const COLOR_DYNAMICS_SCHEMA = {
  type: 'object',
  properties: {
    temperatureShift: {
      type: 'number',
      description: '-1.0 (cool shift) to +1.0 (warm shift).',
    },
    saturationRange: {
      type: 'array',
      items: { type: 'number' },
      description: 'Two numbers [minSat, maxSat], e.g. [0.42, 0.92].',
    },
    contrastCurve: {
      type: 'number',
      description: '0.8 to 1.6 perceptual color contrast curve.',
    },
    beatFlashHueDelta: {
      type: 'number',
      description: '8 to 95 degrees of hue pulse on heavy kicks and drops.',
    },
    harmonicDriftSpeed: {
      type: 'number',
      description: '0.05 to 1.0 real-time hue/sheen shimmer velocity.',
    },
  },
  required: ['temperatureShift', 'saturationRange', 'contrastCurve', 'beatFlashHueDelta', 'harmonicDriftSpeed'],
};

const SECTION_PALETTES_SCHEMA = {
  type: 'object',
  properties: {
    intro: CHROMATIC_PALETTE_SCHEMA,
    build: CHROMATIC_PALETTE_SCHEMA,
    drop: CHROMATIC_PALETTE_SCHEMA,
    breakdown: CHROMATIC_PALETTE_SCHEMA,
    outro: CHROMATIC_PALETTE_SCHEMA,
  },
  required: ['intro', 'build', 'drop', 'breakdown', 'outro'],
};

const GENOME_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Short evocative genome title (2-3 words, e.g. Velvet Refraction).' },
    moodLabel: { type: 'string', description: 'Concise sonic mood tag (2-3 words, e.g. 124 BPM · Nocturnal).' },
    colorMoodLabel: {
      type: 'string',
      description: 'Uppercase color arc label with arrow, e.g. VELVET AMBER → ACID VIOLET or OBSIDIAN ROSE → ARCTIC CYAN.',
    },
    rationale: {
      type: 'string',
      description: 'One concise sentence explaining how the genome reflects the track tempo, spectrum, and color arc.',
    },
    palette: CHROMATIC_PALETTE_SCHEMA,
    sectionPalettes: SECTION_PALETTES_SCHEMA,
    colorDynamics: COLOR_DYNAMICS_SCHEMA,
    symmetry: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['none', 'mirrorX', 'mirrorXY', 'radial', 'grid', 'diagonal'] },
        folds: { type: 'number', description: 'Integer 2 to 10.' },
        warp: { type: 'number', description: '0.0 to 1.0 coordinate warp intensity.' },
        projection: { type: 'string', enum: ['flat', 'perspective', 'spherical'] },
      },
      required: ['mode', 'folds', 'warp', 'projection'],
    },
    layers: {
      type: 'array',
      description: '3 to 6 composable visual layers ordered back-to-front.',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: [
              'fluidField',
              'kineticTypo',
              'radialHarmonics',
              'topoContours',
              'halftoneMatrix',
              'prismSlits',
              'vectorShards',
              'orbitalArcs',
              'feedbackEcho',
            ],
          },
          opacity: { type: 'number', description: '0.2 to 1.0.' },
          blendMode: {
            type: 'string',
            enum: ['source-over', 'screen', 'lighter', 'difference', 'exclusion', 'overlay', 'color'],
          },
          scale: { type: 'number', description: '0.45 to 1.8.' },
          speed: { type: 'number', description: '0.25 to 1.9.' },
          density: { type: 'number', description: '0.2 to 1.0.' },
          audioBand: { type: 'string', enum: ['sub', 'lowMid', 'highMid', 'air', 'transient'] },
          colorRole: { type: 'string', enum: ['primary', 'secondary', 'accent', 'highlight', 'shadowTint'] },
          seedOffset: { type: 'number', description: '0 to 1000.' },
          variant: { type: 'number', description: '0, 1, 2, or 3.' },
        },
        required: ['type', 'opacity', 'blendMode', 'scale', 'speed', 'density', 'audioBand', 'colorRole', 'seedOffset', 'variant'],
      },
    },
    typography: {
      type: 'object',
      properties: {
        headline: {
          type: 'string',
          description: '2 crisp uppercase poetic lines separated by \\n (max 3-4 words per line).',
        },
        subtext: { type: 'string', description: 'Short uppercase editorial subtitle or artist/BPM metadata.' },
        fontStyle: { type: 'string', enum: ['condensed', 'brutalist', 'serif', 'mono'] },
        layout: { type: 'string', enum: ['ribbon', 'stack', 'shear', 'orbital', 'glyphField'] },
        blendMode: {
          type: 'string',
          enum: ['normal', 'screen', 'overlay', 'soft-light', 'difference', 'exclusion', 'color-dodge'],
          description: 'Default balanced shader-integrated blend mode (prefer screen or overlay).',
        },
        opacity: { type: 'number', description: '0.55 to 0.92 balanced typography transparency.' },
        depth: { type: 'number', description: '0.25 to 0.85 local scrim, edge feather, and chromatic integration depth.' },
        outline: { type: 'number', description: '0 to 2px subtle dark separation stroke (0 for overlay/difference/soft-light).' },
        beatDucking: { type: 'boolean', description: 'True to gently breathe typography opacity on bass hits.' },
      },
      required: ['headline', 'subtext', 'fontStyle', 'layout'],
    },
    postFx: {
      type: 'object',
      properties: {
        bloom: { type: 'number', description: '0.1 to 0.9.' },
        grain: { type: 'number', description: '0.05 to 0.5.' },
        aberration: { type: 'number', description: '0.1 to 0.9.' },
        vignette: { type: 'number', description: '0.15 to 0.8.' },
        punch: { type: 'number', description: '0.1 to 0.9.' },
        trails: { type: 'boolean' },
      },
      required: ['bloom', 'grain', 'aberration', 'vignette', 'punch', 'trails'],
    },
    choreography: {
      type: 'object',
      properties: {
        introIntensity: { type: 'number', description: '0.2 to 0.65.' },
        buildIntensity: { type: 'number', description: '0.45 to 0.9.' },
        dropIntensity: { type: 'number', description: '0.75 to 1.0.' },
        breakdownIntensity: { type: 'number', description: '0.25 to 0.7.' },
        outroIntensity: { type: 'number', description: '0.2 to 0.55.' },
        colorShiftOnDrop: { type: 'boolean' },
        symmetryPulse: { type: 'boolean' },
      },
      required: [
        'introIntensity',
        'buildIntensity',
        'dropIntensity',
        'breakdownIntensity',
        'outroIntensity',
        'colorShiftOnDrop',
        'symmetryPulse',
      ],
    },
  },
  required: [
    'title',
    'moodLabel',
    'colorMoodLabel',
    'rationale',
    'palette',
    'sectionPalettes',
    'colorDynamics',
    'symmetry',
    'layers',
    'typography',
    'postFx',
    'choreography',
  ],
};

const PRESET_MANIFEST_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string', description: 'Short URL-safe slug ID, e.g. kinetic-ribbon or solar-ridges.' },
    title: { type: 'string', description: 'Short evocative direction title (2-3 words).' },
    vibeLabel: { type: 'string', description: 'Ultra-short mood tag (2 words, e.g. Brutalist · Pulse).' },
    paletteSwatches: {
      type: 'array',
      items: { type: 'string' },
      description: 'Exactly 3 vivid curated hex colors representing this direction (never grayscale).',
    },
    directionPrompt: {
      type: 'string',
      description: 'Concise 1-2 sentence art-direction prompt describing layers, symmetry, typography, and chromatic arc for deferred compilation.',
    },
    seed: { type: 'number', description: 'Unique integer seed between 100 and 999999.' },
  },
  required: ['id', 'title', 'vibeLabel', 'paletteSwatches', 'directionPrompt', 'seed'],
};

const UPLOAD_BUNDLE_SCHEMA = {
  type: 'object',
  properties: {
    hero: GENOME_RESPONSE_SCHEMA,
    presetManifest: {
      type: 'array',
      items: PRESET_MANIFEST_ITEM_SCHEMA,
      description: 'Exactly 3 metadata-only alternative creative directions tailored to the track. Do NOT include full genomes for these.',
    },
  },
  required: ['hero', 'presetManifest'],
};

const REMIX_PALETTE_SCHEMA = {
  type: 'object',
  properties: {
    colorMoodLabel: {
      type: 'string',
      description: 'Fresh uppercase chromatic arc label, e.g. CRIMSON VELVET → ARCTIC TEAL.',
    },
    palette: CHROMATIC_PALETTE_SCHEMA,
    sectionPalettes: SECTION_PALETTES_SCHEMA,
    colorDynamics: COLOR_DYNAMICS_SCHEMA,
  },
  required: ['colorMoodLabel', 'palette', 'sectionPalettes', 'colorDynamics'],
};

const GENOME_SYSTEM_INSTRUCTION = `You are a senior Creative Technologist and major-label Music Video Art Director.
Design a UNIQUE, composable, track-specific Visual Genome JSON from the uploaded audio's sonic fingerprint.

CRITICAL ART DIRECTION RULES:
1. NEVER produce black-and-white, monochrome, or grayscale palettes. Every single palette role (baseBg, shadowTint, primary, secondary, accent, highlight) must carry deliberate chromatic saturation and rich hue harmony.
   - baseBg: deep dark chromatically-tinted studio canvas (e.g. #090612, #0E060B, #050C0F, #0B0805) so glowing elements pop on Instagram Stories (9:16).
   - Give intro, build, drop, breakdown, and outro GENUINELY distinct color arcs (e.g. moody indigo/teal intro -> warming magenta build -> electric crimson/gold drop -> cool ultraviolet/cyan breakdown -> ember-violet outro).
   - Keep "ink" high-contrast and lightly tinted so foreground typography stays crisp and legible.
2. NEVER mimic a single fixed preset. Freely compose 4 to 5 synergistic layers back-to-front from: fluidField, kineticTypo, radialHarmonics, topoContours, halftoneMatrix, prismSlits, vectorShards, orbitalArcs, feedbackEcho.
   - Layer 0 should be an atmospheric ground (blendMode: "source-over", opacity 0.85-0.98).
   - Mid/foreground layers should use varied audioBand routing (sub, lowMid, highMid, air, transient), distinct colorRoles, and expressive blendModes (screen, lighter, overlay, difference, exclusion, color).
   - Include kineticTypo only once (usually upper/final layer) unless the track warrants brutalist repetition.
3. Match tempo, bass weight, brightness, dynamic range, and transient density directly to layer speed, density, warp, trails, aberration, and colorDynamics.
4. Keep copy concise, editorial, and poetic. Avoid generic cheesy buzzwords.
5. Respond strictly with valid JSON matching the schema.`;

const UPLOAD_BUNDLE_SYSTEM_INSTRUCTION = `${GENOME_SYSTEM_INSTRUCTION}

SINGLE-CALL UPLOAD CONTRACT:
Return an object with:
1. "hero": ONE full VisualGenome JSON tailored tightly to the uploaded track's tempo, spectrum, and energy contour.
2. "presetManifest": EXACTLY 3 metadata-only creative direction cards (id, title, vibeLabel, paletteSwatches[3], directionPrompt, seed).
   - Each of the 3 cards MUST contrast strongly with "hero" and with each other in both visual grammar (e.g., kinetic typography vs 3D topographic ridges vs halftone/shard echo) AND chromatic color family.
   - Do NOT return full layers/postFx/sectionPalettes for the 3 presets — metadata only.`;

const REMIX_PALETTE_SYSTEM_INSTRUCTION = `You are a world-class Colorist and Music Video Art Director.
Generate a BRAND-NEW, bold, gallery-grade chromatic color choreography arc for an existing song.
Rules:
- NEVER output black-and-white, monochrome, or desaturated grays.
- Contrast sharply against the previous color mood label so the shift feels unmistakable and exciting.
- Craft distinct tinted hues across intro, build, drop, breakdown, and outro with deep chromatically-tinted baseBg hex values (#04060E .. #12060A range).
- Keep ink crisp and legible against the dark backdrop.
- Respond strictly with valid JSON matching the schema.`;

export function clampFiniteNumber(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizeString(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

export function sanitizeFingerprint(raw: unknown) {
  const f = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const drops = Array.isArray(f.dropTimestamps)
    ? f.dropTimestamps.slice(0, 8).map((n) => clampFiniteNumber(n, 0, 0, 36000))
    : [];
  const curve = Array.isArray(f.energyCurve)
    ? f.energyCurve.slice(0, 24).map((n) => clampFiniteNumber(n, 0.5, 0, 1))
    : [];

  return {
    duration: clampFiniteNumber(f.duration, 0, 0, 36000),
    estimatedBpm: clampFiniteNumber(f.estimatedBpm, 120, 40, 260),
    spectralCentroid: clampFiniteNumber(f.spectralCentroid, 0.5, 0, 1),
    bassToTrebleRatio: clampFiniteNumber(f.bassToTrebleRatio, 1.2, 0, 10),
    dynamicRangeDb: clampFiniteNumber(f.dynamicRangeDb, 9, 0, 60),
    transientDensity: clampFiniteNumber(f.transientDensity, 1.8, 0, 25),
    dropTimestamps: drops,
    energyCurve: curve,
  };
}

export function sanitizeCompactFingerprint(rawCompact: unknown, fallbackFp: ReturnType<typeof sanitizeFingerprint>, filename: string) {
  if (rawCompact && typeof rawCompact === 'object' && !Array.isArray(rawCompact)) {
    const c = rawCompact as Record<string, unknown>;
    const b4Raw = Array.isArray(c.b4) ? c.b4.slice(0, 4) : [0.5, 0.5, 0.5, 0.5];
    while (b4Raw.length < 4) b4Raw.push(0.5);
    return {
      d: Number(clampFiniteNumber(c.d, 0, 0, 36000).toFixed(1)),
      bpm: Math.round(clampFiniteNumber(c.bpm, 120, 40, 260)),
      b4: b4Raw.map((n) => Number(clampFiniteNumber(n, 0.5, 0, 1).toFixed(2))),
      cf: Number(clampFiniteNumber(c.cf, 9, 0, 60).toFixed(1)),
      td: Number(clampFiniteNumber(c.td, 1.8, 0, 25).toFixed(1)),
      drops: Array.isArray(c.drops)
        ? c.drops.slice(0, 5).map((n) => Number(clampFiniteNumber(n, 0, 0, 36000).toFixed(1)))
        : [],
      fn: sanitizeString(c.fn ?? filename, 48),
    };
  }

  return {
    d: Number(fallbackFp.duration.toFixed(1)),
    bpm: Math.round(fallbackFp.estimatedBpm),
    b4: [
      Number(Math.min(1, 0.35 * fallbackFp.bassToTrebleRatio + 0.25).toFixed(2)),
      Number(Math.min(1, 0.4 + fallbackFp.bassToTrebleRatio * 0.14).toFixed(2)),
      Number(Math.min(1, 0.32 + fallbackFp.spectralCentroid * 0.46).toFixed(2)),
      Number(Math.min(1, fallbackFp.spectralCentroid * 0.85).toFixed(2)),
    ],
    cf: Number(fallbackFp.dynamicRangeDb.toFixed(1)),
    td: Number(fallbackFp.transientDensity.toFixed(1)),
    drops: fallbackFp.dropTimestamps.slice(0, 5).map((n) => Number(n.toFixed(1))),
    fn: filename.slice(0, 48),
  };
}

export function extractClientIp(req: HttpReqLike): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded[0]) {
    return forwarded[0].split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function checkRateLimit(
  key: string,
  nowMs = Date.now(),
  maxRequests = RATE_LIMIT_MAX_REQUESTS,
  windowMs = RATE_LIMIT_WINDOW_MS,
): { allowed: boolean; remaining: number; retryAfterSec: number } {
  // Periodic pruning so long-lived Node servers don't grow the map unboundedly
  if (rateBuckets.size > 2000) {
    for (const [k, v] of rateBuckets) {
      if (v.resetAt <= nowMs) rateBuckets.delete(k);
    }
  }

  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= nowMs) {
    rateBuckets.set(key, { count: 1, resetAt: nowMs + windowMs });
    return { allowed: true, remaining: Math.max(0, maxRequests - 1), retryAfterSec: 0 };
  }

  if (existing.count >= maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - existing.count),
    retryAfterSec: 0,
  };
}

export function resetRateLimitsForTest(): void {
  rateBuckets.clear();
}

export function sendJson(res: HttpResLike, statusCode: number, payload: unknown): void {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    const nextRes = res.status(statusCode);
    if (typeof nextRes.json === 'function') {
      nextRes.json(payload);
      return;
    }
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: HttpReqLike): Promise<{ ok: true; value: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  if (req.body !== undefined) {
    if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
      return { ok: true, value: req.body as Record<string, unknown> };
    }
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
        return { ok: false, status: 413, error: 'Request payload is too large.' };
      }
      try {
        const parsed = JSON.parse(req.body);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return { ok: true, value: parsed as Record<string, unknown> };
        }
        return { ok: false, status: 400, error: 'Request body must be a JSON object.' };
      } catch {
        return { ok: false, status: 400, error: 'Malformed JSON payload.' };
      }
    }
    return { ok: false, status: 400, error: 'Request body must be a JSON object.' };
  }

  return await new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        settled = true;
        resolve({ ok: false, status: 413, error: 'Request payload is too large.' });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({ ok: true, value: {} });
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          resolve({ ok: true, value: parsed as Record<string, unknown> });
        } else {
          resolve({ ok: false, status: 400, error: 'Request body must be a JSON object.' });
        }
      } catch {
        resolve({ ok: false, status: 400, error: 'Malformed JSON payload.' });
      }
    });

    req.on('error', () => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, status: 400, error: 'Unable to read request payload.' });
    });
  });
}

function extractStatusCode(err: unknown): number {
  if (!err || typeof err !== 'object') return 500;
  const e = err as { status?: number; code?: number; message?: string };
  if (typeof e.status === 'number' && e.status >= 400 && e.status < 600) return e.status;
  if (typeof e.code === 'number' && e.code >= 400 && e.code < 600) return e.code;
  const msg = String(e.message || '');
  if (msg.includes('API_KEY_INVALID') || msg.includes('403')) return 403;
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) return 429;
  return 500;
}

function parseInteractionJson(rawText: string | undefined): Record<string, unknown> | null {
  if (!rawText) return null;
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

export function handleHealth(req: HttpReqLike, res: HttpResLike): void {
  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }
  sendJson(res, 200, {
    ok: true,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
  });
}

export async function handleGenome(req: HttpReqLike, res: HttpResLike): Promise<void> {
  if (req.method && req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const client = getClient();
  if (!client) {
    sendJson(res, 503, {
      error: 'Gemini API key is not configured. Using local chromatic genome synthesis.',
    });
    return;
  }

  const rl = checkRateLimit(`genome:${extractClientIp(req)}`);
  res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    sendJson(res, 429, { error: 'Rate limit reached. Please wait a moment or add your own Gemini API key.' });
    return;
  }

  const parsedBody = await readJsonBody(req);
  if (!parsedBody.ok) {
    sendJson(res, parsedBody.status, { error: parsedBody.error });
    return;
  }

  const body = parsedBody.value;
  const mode = body.mode === 'upload' ? 'upload' : 'single';
  const trackTitle = sanitizeString(body.trackTitle, 64);
  const artist = sanitizeString(body.artist, 64);
  const lyrics = sanitizeString(body.lyrics, 200);
  const filename = sanitizeString(body.filename, 64);
  const directionPrompt = sanitizeString(body.directionPrompt, 320);
  const customPrompt = sanitizeString(body.customPrompt, 320);
  const avoidArchetype = sanitizeString(body.avoidArchetype, 60);
  const avoidColorMood = sanitizeString(body.avoidColorMood, 60);
  const seed = Math.floor(clampFiniteNumber(body.seed, Math.random() * 999999, 0, 99999999));

  const fallbackFp = sanitizeFingerprint(body.fingerprint);
  const compactFp = sanitizeCompactFingerprint(body.cfp, fallbackFp, filename);

  const remixSource =
    body.remixSource && typeof body.remixSource === 'object' && !Array.isArray(body.remixSource)
      ? (body.remixSource as Record<string, unknown>)
      : null;

  const metaParts: string[] = [`fp=${JSON.stringify(compactFp)}`, `seed=${seed}`];
  if (trackTitle) metaParts.push(`title=${JSON.stringify(trackTitle)}`);
  if (artist) metaParts.push(`artist=${JSON.stringify(artist)}`);
  if (lyrics) metaParts.push(`mood=${JSON.stringify(lyrics)}`);
  if (directionPrompt) metaParts.push(`dir=${JSON.stringify(directionPrompt)}`);
  if (customPrompt) metaParts.push(`prompt=${JSON.stringify(customPrompt)}`);
  if (avoidArchetype) metaParts.push(`avoid=${JSON.stringify(avoidArchetype)}`);
  if (avoidColorMood) metaParts.push(`avoidColor=${JSON.stringify(avoidColorMood)}`);
  if (remixSource) {
    metaParts.push(
      `mutate=${JSON.stringify({
        t: sanitizeString(remixSource.title, 64),
        c: sanitizeString(remixSource.colorMoodLabel, 80),
        s: sanitizeString(remixSource.symmetryMode, 32),
        l: Array.isArray(remixSource.layerTypes)
          ? remixSource.layerTypes.slice(0, 8).map((item) => sanitizeString(item, 32))
          : [],
      })}`,
    );
  }

  const userPrompt = `mode=${mode}\n${metaParts.join('\n')}`;

  try {
    const interaction = await client.interactions.create({
      model: getGeminiModel(),
      input: userPrompt,
      system_instruction: mode === 'upload' ? UPLOAD_BUNDLE_SYSTEM_INSTRUCTION : GENOME_SYSTEM_INSTRUCTION,
      generation_config: { thinking_level: 'minimal' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: mode === 'upload' ? UPLOAD_BUNDLE_SCHEMA : GENOME_RESPONSE_SCHEMA,
      },
    });

    const parsed = parseInteractionJson(interaction.output_text);
    if (!parsed) {
      sendJson(res, 502, { error: 'Gemini returned an empty or malformed Visual Genome payload.' });
      return;
    }

    if (mode === 'upload') {
      sendJson(res, 200, {
        hero: parsed.hero ?? parsed,
        presetManifest: Array.isArray(parsed.presetManifest) ? parsed.presetManifest : [],
        seed,
      });
    } else {
      sendJson(res, 200, { genome: parsed, seed });
    }
  } catch (err) {
    const status = extractStatusCode(err);
    const message =
      status === 429
        ? 'Rate limit reached. Kept the active visualizer safe.'
        : status === 403
          ? 'Gemini API key permission denied. Verify GEMINI_API_KEY in your environment variables.'
          : 'Unable to reach Gemini right now. Please try again.';
    sendJson(res, status, { error: message });
  }
}

export async function handleRemixPalette(req: HttpReqLike, res: HttpResLike): Promise<void> {
  if (req.method && req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const client = getClient();
  if (!client) {
    sendJson(res, 503, {
      error: 'Gemini API key is not configured. Using local palette shift.',
    });
    return;
  }

  const rl = checkRateLimit(`palette:${extractClientIp(req)}`);
  res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    sendJson(res, 429, { error: 'Rate limit reached while shifting colors. Applied local chromatic arc.' });
    return;
  }

  const parsedBody = await readJsonBody(req);
  if (!parsedBody.ok) {
    sendJson(res, parsedBody.status, { error: parsedBody.error });
    return;
  }

  const body = parsedBody.value;
  const fp = sanitizeFingerprint(body.fingerprint);
  const trackTitle = sanitizeString(body.trackTitle, 80);
  const artist = sanitizeString(body.artist, 80);
  const currentColorMood = sanitizeString(body.currentColorMood, 80);
  const seed = Math.floor(clampFiniteNumber(body.seed, Math.random() * 999999, 0, 99999999));

  const userPrompt = `Create a fresh, dramatically different chromatic color arc for:
- Track: ${trackTitle || 'Untitled Track'}${artist ? ` by ${artist}` : ''}
- BPM: ${fp.estimatedBpm}, brightness: ${fp.spectralCentroid}, bass/treble: ${fp.bassToTrebleRatio}, transients/sec: ${fp.transientDensity}
- Avoid repeating current color arc: "${currentColorMood || 'none'}"
- Variation seed: ${seed}

Provide rich, cohesive hex colors across palette + intro/build/drop/breakdown/outro sectionPalettes + colorDynamics + colorMoodLabel.`;

  try {
    const interaction = await client.interactions.create({
      model: getGeminiModel(),
      input: userPrompt,
      system_instruction: REMIX_PALETTE_SYSTEM_INSTRUCTION,
      generation_config: { thinking_level: 'minimal' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: REMIX_PALETTE_SCHEMA,
      },
    });

    const parsed = parseInteractionJson(interaction.output_text);
    if (!parsed) {
      sendJson(res, 502, { error: 'Gemini returned an empty or malformed palette payload.' });
      return;
    }

    sendJson(res, 200, { paletteRemix: parsed, seed });
  } catch (err) {
    const status = extractStatusCode(err);
    sendJson(res, status, {
      error:
        status === 429
          ? 'Rate limit reached while shifting colors. Applied local chromatic arc.'
          : 'Unable to reach AI colorist right now. Applied local chromatic arc.',
    });
  }
}
