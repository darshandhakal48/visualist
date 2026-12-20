/**
 * Direct browser-to-Google Gemini API caller for Bring Your Own Key (BYOK).
 * The user's personal key stays exclusively in browser localStorage and is sent
 * directly to generativelanguage.googleapis.com — never to our Express server.
 */

export const DIRECT_INTERACTIONS_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/interactions';

export const DIRECT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export interface DirectGenomeRequest {
  mode: 'upload' | 'single';
  cfp: {
    d: number;
    bpm: number;
    b4: number[];
    cf: number;
    td: number;
    drops: number[];
    fn: string;
  };
  trackTitle?: string;
  artist?: string;
  lyrics?: string;
  filename?: string;
  directionPrompt?: string;
  customPrompt?: string;
  avoidArchetype?: string;
  avoidColorMood?: string;
  remixSource?: {
    title: string;
    colorMoodLabel: string;
    symmetryMode: string;
    layerTypes: string[];
  };
  seed: number;
}

export interface DirectPaletteRequest {
  fingerprint: {
    estimatedBpm: number;
    spectralCentroid: number;
    bassToTrebleRatio: number;
    transientDensity: number;
  };
  trackTitle?: string;
  artist?: string;
  currentColorMood?: string;
  seed: number;
}

export interface DirectApiResult {
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
}

const PALETTE_SPEC = `{ "baseBg": "#090612", "shadowTint": "#1E1233", "primary": "#...", "secondary": "#...", "accent": "#...", "highlight": "#...", "ink": "#F2EDE4" }`;
const DYNAMICS_SPEC = `{ "temperatureShift": -1..1, "saturationRange": [0.42, 0.92], "contrastCurve": 0.8..1.6, "beatFlashHueDelta": 8..95, "harmonicDriftSpeed": 0.05..1.0 }`;
const GENOME_JSON_SPEC = `{
  "title": "2-3 evocative words",
  "moodLabel": "e.g. 124 BPM · Nocturnal",
  "colorMoodLabel": "UPPERCASE COLOR ARC e.g. EMBER VERMILION → COBALT",
  "rationale": "One concise sentence tying visuals to audio spectrum.",
  "palette": ${PALETTE_SPEC},
  "sectionPalettes": { "intro": PALETTE, "build": PALETTE, "drop": PALETTE, "breakdown": PALETTE, "outro": PALETTE },
  "colorDynamics": ${DYNAMICS_SPEC},
  "symmetry": { "mode": "none|mirrorX|mirrorXY|radial|grid|diagonal", "folds": 2..10, "warp": 0..1, "projection": "flat|perspective|spherical" },
  "layers": [ { "type": "fluidField|kineticTypo|radialHarmonics|topoContours|halftoneMatrix|prismSlits|vectorShards|orbitalArcs|feedbackEcho", "opacity": 0.2..1, "blendMode": "source-over|screen|lighter|difference|exclusion|overlay|color", "scale": 0.45..1.8, "speed": 0.25..1.9, "density": 0.2..1, "audioBand": "sub|lowMid|highMid|air|transient", "colorRole": "primary|secondary|accent|highlight|shadowTint", "seedOffset": 0..1000, "variant": 0|1|2|3 } ],
  "typography": { "headline": "LINE ONE\\nLINE TWO", "subtext": "UPPERCASE SUBTITLE", "fontStyle": "condensed|brutalist|serif|mono", "layout": "ribbon|stack|shear|orbital|glyphField", "blendMode": "screen|overlay|soft-light|normal|difference|exclusion|color-dodge", "opacity": 0.65..0.9, "depth": 0.3..0.8, "outline": 0..2, "beatDucking": true|false },
  "postFx": { "bloom": 0.1..0.9, "grain": 0.05..0.5, "aberration": 0.1..0.9, "vignette": 0.15..0.8, "punch": 0.1..0.9, "trails": true|false },
  "choreography": { "introIntensity": 0.2..0.65, "buildIntensity": 0.45..0.9, "dropIntensity": 0.75..1, "breakdownIntensity": 0.25..0.7, "outroIntensity": 0.2..0.55, "colorShiftOnDrop": true|false, "symmetryPulse": true|false }
}`;

const BASE_SYSTEM = `You are a senior Creative Technologist and Music Video Art Director.
Rules:
1. NEVER output monochrome/grayscale palettes. Every palette role must have rich chromatic saturation and hue harmony.
2. baseBg must be deep dark chromatically-tinted (e.g. #090612, #0E060B, #050C0F). ink must be bright and legible.
3. Give intro, build, drop, breakdown, and outro genuinely distinct color arcs.
4. Compose 4 to 5 layers back-to-front (Layer 0: atmospheric source-over opacity 0.85-0.98). Include kineticTypo at most once.
5. Respond strictly with valid raw JSON matching the specified shape.`;

export function buildDirectInteractionPayload(systemInstruction: string, prompt: string) {
  return {
    model: DIRECT_GEMINI_MODEL,
    input: prompt,
    system_instruction: systemInstruction,
    generation_config: {
      thinking_level: 'minimal',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
    },
    store: false,
  };
}

export function extractInteractionText(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const data = payload as {
    output_text?: unknown;
    steps?: Array<{
      type?: string;
      content?: Array<{ type?: string; text?: unknown }>;
    }>;
    outputs?: Array<{ type?: string; text?: unknown }>;
  };

  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }

  if (Array.isArray(data.steps)) {
    const trailingParts: string[] = [];
    for (let i = data.steps.length - 1; i >= 0; i -= 1) {
      const step = data.steps[i];
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        const stepText = step.content
          .filter((block) => block?.type === 'text' && typeof block.text === 'string')
          .map((block) => block.text as string)
          .join('');
        if (stepText) {
          trailingParts.unshift(stepText);
        }
      } else if (trailingParts.length > 0) {
        break;
      }
    }
    const joined = trailingParts.join('').trim();
    if (joined) return joined;
  }

  if (Array.isArray(data.outputs)) {
    const outText = data.outputs
      .filter((block) => block?.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text as string)
      .join('')
      .trim();
    if (outText) return outText;
  }

  return null;
}

export function parseJsonPayload(rawText: string): Record<string, unknown> | null {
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

async function callDirectGemini(
  apiKey: string,
  systemInstruction: string,
  prompt: string,
  signal?: AbortSignal,
): Promise<DirectApiResult> {
  const res = await fetch(DIRECT_INTERACTIONS_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    signal,
    body: JSON.stringify(buildDirectInteractionPayload(systemInstruction, prompt)),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const apiMsg = (payload as { error?: { message?: string } })?.error?.message || '';
    const message =
      res.status === 429
        ? 'Your personal Gemini key hit a rate limit. Showing a live local visualizer instead.'
        : res.status === 400 || res.status === 403
          ? 'Your personal Gemini API key was rejected by Google. Check it in API Key settings.'
          : apiMsg || 'Could not reach Google Gemini API with your personal key.';
    return { ok: false, status: res.status, data: { error: message } };
  }

  const text = extractInteractionText(payload);
  if (!text) {
    return { ok: false, status: 502, data: { error: 'Gemini returned an empty response.' } };
  }

  const parsed = parseJsonPayload(text);
  if (!parsed) {
    return { ok: false, status: 502, data: { error: 'Gemini returned malformed JSON.' } };
  }

  return { ok: true, status: 200, data: parsed };
}

export async function requestGenomeWithPersonalKey(
  apiKey: string,
  body: DirectGenomeRequest,
  signal?: AbortSignal,
): Promise<DirectApiResult> {
  const metaParts: string[] = [`fp=${JSON.stringify(body.cfp)}`, `seed=${body.seed}`];
  if (body.trackTitle) metaParts.push(`title=${JSON.stringify(body.trackTitle)}`);
  if (body.artist) metaParts.push(`artist=${JSON.stringify(body.artist)}`);
  if (body.lyrics) metaParts.push(`mood=${JSON.stringify(body.lyrics)}`);
  if (body.directionPrompt) metaParts.push(`dir=${JSON.stringify(body.directionPrompt)}`);
  if (body.customPrompt) metaParts.push(`prompt=${JSON.stringify(body.customPrompt)}`);
  if (body.avoidArchetype) metaParts.push(`avoid=${JSON.stringify(body.avoidArchetype)}`);
  if (body.avoidColorMood) metaParts.push(`avoidColor=${JSON.stringify(body.avoidColorMood)}`);
  if (body.remixSource) {
    metaParts.push(`mutate=${JSON.stringify(body.remixSource)}`);
  }

  const system =
    body.mode === 'upload'
      ? `${BASE_SYSTEM}
Return JSON object:
{
  "hero": ${GENOME_JSON_SPEC},
  "presetManifest": [ exactly 3 objects with { "id": "url-safe-slug", "title": "2-3 words", "vibeLabel": "2 words", "paletteSwatches": ["#hex1","#hex2","#hex3"], "directionPrompt": "1-2 sentences contrasting strongly with hero", "seed": integer 100..999999 } ]
}`
      : `${BASE_SYSTEM}
Return ONE VisualGenome JSON object:
${GENOME_JSON_SPEC}`;

  const result = await callDirectGemini(
    apiKey,
    system,
    `mode=${body.mode}\n${metaParts.join('\n')}`,
    signal,
  );

  if (!result.ok) return result;
  if (body.mode === 'upload') {
    return {
      ok: true,
      status: 200,
      data: {
        hero: result.data.hero ?? result.data,
        presetManifest: Array.isArray(result.data.presetManifest) ? result.data.presetManifest : [],
        seed: body.seed,
      },
    };
  }
  return { ok: true, status: 200, data: { genome: result.data, seed: body.seed } };
}

export async function requestPaletteRemixWithPersonalKey(
  apiKey: string,
  body: DirectPaletteRequest,
): Promise<DirectApiResult> {
  const system = `You are a world-class Colorist and Music Video Art Director.
Generate a bold, fresh, non-monochrome chromatic color arc JSON:
{
  "colorMoodLabel": "UPPERCASE COLOR ARC e.g. CRIMSON VELVET → ARCTIC TEAL",
  "palette": ${PALETTE_SPEC},
  "sectionPalettes": { "intro": PALETTE, "build": PALETTE, "drop": PALETTE, "breakdown": PALETTE, "outro": PALETTE },
  "colorDynamics": ${DYNAMICS_SPEC}
}`;

  const prompt = `Track: ${body.trackTitle || 'Untitled'}${body.artist ? ` by ${body.artist}` : ''}
BPM: ${body.fingerprint.estimatedBpm}, brightness: ${body.fingerprint.spectralCentroid}, bass/treble: ${body.fingerprint.bassToTrebleRatio}, transients/sec: ${body.fingerprint.transientDensity}
Avoid repeating color arc: "${body.currentColorMood || 'none'}"
Seed: ${body.seed}`;

  const result = await callDirectGemini(apiKey, system, prompt);
  if (!result.ok) return result;
  return { ok: true, status: 200, data: { paletteRemix: result.data, seed: body.seed } };
}
