import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TEXT_OVERLAY,
  ensureChromaticHex,
  evaluateChoreography,
  lerpChromaticPalette,
  morphGenomeSeed,
  paletteToRgb,
  pushSessionHistory,
  resolveTypography,
  rgbToHsl,
  synthesizeFallbackGenome,
  synthesizeFallbackPresetManifest,
  validatePresetManifest,
  validateVisualGenome,
} from './genome';
import { analyzePcmFingerprint } from './sonicFingerprint';
import { hexToRgb } from './presets';

function makeDummyFingerprint() {
  const sr = 22050;
  const pcm = new Float32Array(sr * 8);
  for (let i = 0; i < pcm.length; i++) {
    const t = i / sr;
    pcm[i] = Math.sin(2 * Math.PI * 65 * t) * 0.6 + Math.sin(2 * Math.PI * 1800 * t) * 0.15;
  }
  return analyzePcmFingerprint(pcm, sr);
}

test('ensureChromaticHex boosts grayscale colors to rich chromatic tones', () => {
  const res = ensureChromaticHex('#808080', '#224488', 0.4, 0.2, 0.8, 280);
  const { r, g, b } = hexToRgb(res);
  const hsl = rgbToHsl(r, g, b);
  assert.ok(hsl.s >= 0.39, `expected chromatic saturation >= 0.39, got ${hsl.s}`);
  assert.notEqual(res, '#808080');
});

test('synthesizeFallbackGenome creates unique chromatic multi-layer genomes per seed', () => {
  const fp = makeDummyFingerprint();
  const g1 = synthesizeFallbackGenome(fp, { trackTitle: 'Midnight Pulse', seed: 101 });
  const g2 = synthesizeFallbackGenome(fp, { trackTitle: 'Midnight Pulse', seed: 202 });

  assert.equal(g1.source, 'fallback');
  assert.ok(g1.layers.length >= 3);
  assert.ok(g1.sectionPalettes.intro && g1.sectionPalettes.drop && g1.sectionPalettes.breakdown);
  assert.ok(g1.colorMoodLabel.length > 0);
  assert.notEqual(g1.palette.primary, g2.palette.primary);

  // Confirm primary & accent are genuinely chromatic
  const accHsl = rgbToHsl(
    hexToRgb(g1.palette.accent).r,
    hexToRgb(g1.palette.accent).g,
    hexToRgb(g1.palette.accent).b,
  );
  assert.ok(accHsl.s > 0.35, `accent should be chromatic, got sat=${accHsl.s}`);
});

test('validateVisualGenome sanitizes grayscale AI palette colors and clamps parameters', () => {
  const fp = makeDummyFingerprint();
  const validated = validateVisualGenome(
    {
      title: 'Solar Echo',
      moodLabel: 'Velvet Acid',
      colorMoodLabel: 'amber smoke -> electric teal',
      palette: {
        baseBg: '#000000',
        shadowTint: '#111111',
        primary: '#888888',
        secondary: '#666666',
        accent: '#ffffff',
        highlight: '#eeeeee',
        ink: '#f5f2ff',
      },
      colorDynamics: {
        temperatureShift: 4,
        saturationRange: [0.1, 2.0],
        contrastCurve: 9,
        beatFlashHueDelta: 200,
        harmonicDriftSpeed: -1,
      },
      symmetry: { mode: 'radial', folds: 99, warp: 5, projection: 'spherical' },
      layers: [
        { type: 'fluidField', opacity: 0.9, blendMode: 'source-over', audioBand: 'sub', colorRole: 'secondary' },
        { type: 'radialHarmonics', opacity: 0.8, blendMode: 'screen', audioBand: 'highMid', colorRole: 'accent' },
        { type: 'invalidLayer', opacity: 0.5 },
      ],
    },
    fp,
    { trackTitle: 'Solar Echo' },
  );

  assert.ok(validated);
  assert.equal(validated.layers.length, 2);
  assert.equal(validated.symmetry.folds, 10);
  assert.equal(validated.symmetry.warp, 1);
  assert.equal(validated.colorDynamics.temperatureShift, 1);
  assert.equal(validated.colorDynamics.beatFlashHueDelta, 95);
  assert.equal(validated.colorDynamics.harmonicDriftSpeed, 0.05);
  assert.ok(validated.colorDynamics.saturationRange[0] >= 0.25);

  const primHsl = rgbToHsl(
    hexToRgb(validated.palette.primary).r,
    hexToRgb(validated.palette.primary).g,
    hexToRgb(validated.palette.primary).b,
  );
  assert.ok(primHsl.s >= 0.4, `monochrome AI primary must be boosted, got ${primHsl.s}`);
});

test('morphGenomeSeed mutates seed, hue, and layer offsets without breaking structure', () => {
  const fp = makeDummyFingerprint();
  const base = synthesizeFallbackGenome(fp, { seed: 42 });
  const morphed = morphGenomeSeed(base, 777);
  assert.notEqual(morphed.seed, base.seed);
  assert.equal(morphed.layers.length, base.layers.length);
  assert.notEqual(morphed.palette.primary, base.palette.primary);
});

test('evaluateChoreography and lerpChromaticPalette smoothly transition palettes', () => {
  const fp = makeDummyFingerprint();
  const genome = synthesizeFallbackGenome(fp, { seed: 55 });
  const c0 = evaluateChoreography(genome, 0.1, fp.duration);
  const c1 = evaluateChoreography(genome, fp.duration * 0.5, fp.duration);
  assert.ok(c0.intensity > 0 && c0.intensity <= 1);
  assert.ok(c1.targetPalette.primary);

  const pA = paletteToRgb(genome.sectionPalettes.intro);
  const pB = paletteToRgb(genome.sectionPalettes.drop);
  const mid = lerpChromaticPalette(pA, pB, 0.5);
  assert.ok(Math.abs(mid.primary.r - (pA.primary.r + pB.primary.r) * 0.5) < 1);
});

test('validatePresetManifest guarantees exactly 3 unique metadata-only chromatic directions', () => {
  const fp = makeDummyFingerprint();
  const hero = synthesizeFallbackGenome(fp, { seed: 12 });
  const manifest = validatePresetManifest(
    [
      {
        id: 'kinetic-pulse',
        title: 'Kinetic Pulse',
        vibeLabel: 'Editorial · Sharp',
        paletteSwatches: ['#000000', '#808080', '#ffffff'],
        directionPrompt: 'Bold kinetic typography with crisp prism cuts.',
        seed: 500,
      },
      {
        id: 'kinetic-pulse',
        title: 'Solar Ridges',
        vibeLabel: 'Horizon · Warm',
        paletteSwatches: ['#f59e0b', '#f43f5e', '#38bdf8'],
        directionPrompt: '3D wireframe topography.',
        seed: 600,
      },
    ],
    fp,
    hero,
    12,
  );

  assert.equal(manifest.length, 3);
  const ids = new Set(manifest.map((p) => p.id));
  assert.equal(ids.size, 3, 'preset IDs must be unique');
  for (const hex of manifest[0].paletteSwatches) {
    const hsl = rgbToHsl(hexToRgb(hex).r, hexToRgb(hex).g, hexToRgb(hex).b);
    assert.ok(hsl.s >= 0.4, `preset swatch ${hex} must be chromatic`);
  }
  const fbManifest = synthesizeFallbackPresetManifest(fp, hero, 99);
  assert.equal(fbManifest.length, 3);
});

test('validateVisualGenome unescapes literal \\n in AI typography headlines', () => {
  const fp = makeDummyFingerprint();
  const base = synthesizeFallbackGenome(fp, { seed: 88 });
  const g = validateVisualGenome(
    {
      ...base,
      typography: {
        ...base.typography,
        headline: 'MIDNIGHT\\nPULSE',
      },
    },
    fp,
  );
  assert.ok(g);
  assert.equal(g.typography.headline, 'MIDNIGHT\nPULSE');
});

test('pushSessionHistory deduplicates by genome ID and caps at 4 entries', () => {
  const fp = makeDummyFingerprint();
  let hist: ReturnType<typeof pushSessionHistory> = [];
  for (let i = 0; i < 6; i++) {
    const g = synthesizeFallbackGenome(fp, { seed: 100 + i });
    hist = pushSessionHistory(
      hist,
      {
        key: `k-${i}`,
        label: g.title,
        origin: 'prompt',
        swatches: [g.palette.primary, g.palette.accent, g.palette.secondary],
        genome: g,
        createdAt: i,
      },
      4,
    );
  }
  assert.equal(hist.length, 4);
  assert.equal(hist[0].key, 'k-5');
  // Re-adding existing genome ID moves it to front without duplicating
  const existing = hist[2];
  hist = pushSessionHistory(hist, { ...existing, key: 'k-readded' }, 4);
  assert.equal(hist.length, 4);
  assert.equal(hist[0].key, 'k-readded');
});

test('resolveTypography applies custom edits, empty-string hides, and layout/font overrides', () => {
  const base = {
    headline: 'MIDNIGHT\nPULSE',
    subtext: 'VISUALIST — 120 BPM',
    fontStyle: 'brutalist' as const,
    layout: 'stack' as const,
  };

  assert.deepEqual(resolveTypography(base, DEFAULT_TEXT_OVERLAY), {
    ...base,
    line1: 'MIDNIGHT',
    line2: 'PULSE',
    line1Size: 1,
    line2Size: 1,
    line1Font: 'brutalist',
    line2Font: 'brutalist',
  });

  const edited = resolveTypography(base, {
    ...DEFAULT_TEXT_OVERLAY,
    headline: 'NEON\nHORIZON',
    subtext: '',
    layout: 'ribbon',
    fontStyle: 'condensed',
  });
  assert.equal(edited.headline, 'NEON\nHORIZON');
  assert.equal(edited.subtext, '');
  assert.equal(edited.layout, 'ribbon');
  assert.equal(edited.fontStyle, 'condensed');
  assert.equal(edited.line1, 'NEON');
  assert.equal(edited.line2, 'HORIZON');
  assert.equal(edited.line1Font, 'condensed');
  assert.equal(edited.line2Font, 'condensed');
  // Independent per-line overrides
  const splitEdited = resolveTypography(base, {
    ...DEFAULT_TEXT_OVERLAY,
    line1: 'SOLAR',
    line2: 'DRIFT',
    line1Size: 1.3,
    line2Size: 0.75,
    line1Font: 'serif',
    line2Font: 'mono',
  });
  assert.equal(splitEdited.headline, 'SOLAR\nDRIFT');
  assert.equal(splitEdited.line1, 'SOLAR');
  assert.equal(splitEdited.line2, 'DRIFT');
  assert.equal(splitEdited.line1Size, 1.3);
  assert.equal(splitEdited.line2Size, 0.75);
  assert.equal(splitEdited.line1Font, 'serif');
  assert.equal(splitEdited.line2Font, 'mono');
  // Original base object must remain immutable
  assert.equal(base.headline, 'MIDNIGHT\nPULSE');
});


