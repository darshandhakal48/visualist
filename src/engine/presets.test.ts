import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HANDCRAFTED_PRESETS,
  hexToRgb,
  lerpColor,
  normalizeHexColor,
  validateCreativePreset,
} from './presets';

test('all handcrafted presets pass strict validation', () => {
  assert.equal(HANDCRAFTED_PRESETS.length, 6);
  for (const preset of HANDCRAFTED_PRESETS) {
    const validated = validateCreativePreset(preset);
    assert.ok(validated, `Preset ${preset.id} should be valid`);
    assert.ok(validated.sceneSequence.length > 0);
    assert.match(validated.palette.bg, /^#[0-9A-F]{6}$/);
  }
});

test('normalizeHexColor expands 3-digit hex and falls back on invalid strings', () => {
  assert.equal(normalizeHexColor('#abc', '#000000'), '#AABBCC');
  assert.equal(normalizeHexColor('not-a-color', '#112233'), '#112233');
  assert.equal(normalizeHexColor(' #ff0055 ', '#000000'), '#FF0055');
});

test('hexToRgb and lerpColor interpolate accurately', () => {
  const black = hexToRgb('#000000');
  const white = hexToRgb('#FFFFFF');
  const mid = lerpColor(black, white, 0.5);
  assert.equal(Math.round(mid.r), 128);
  assert.equal(Math.round(mid.g), 128);
  assert.equal(Math.round(mid.b), 128);
});

test('validateCreativePreset clamps out-of-range shader parameters and rejects invalid scenes', () => {
  const sanitized = validateCreativePreset({
    sceneSequence: ['chrome', 'invalid-scene', 'prism'],
    palette: {
      bg: '#08080a',
      primary: '#f5f5f5',
      secondary: '#444',
      accent: 'bad',
    },
    typography: {
      headline: 'test line',
      subtext: 'artist track',
      fontStyle: 'condensed',
      motionMode: 'shear',
    },
    shaderParams: {
      distortion: 9.5,
      speed: -2,
      bloom: 0.4,
      grain: 0.25,
      aberration: 1.8,
      vignette: 0.5,
      punch: 0.7,
      trails: true,
    },
    cutSensitivity: 'high',
    vibeLabel: 'Midnight Drive',
  });

  assert.ok(sanitized);
  assert.deepEqual(sanitized.sceneSequence, ['chrome', 'prism']);
  assert.equal(sanitized.palette.secondary, '#444444');
  assert.equal(sanitized.palette.accent, HANDCRAFTED_PRESETS[0].palette.accent);
  assert.equal(sanitized.typography.headline, 'TEST LINE');
  assert.equal(sanitized.shaderParams.distortion, 1);
  assert.equal(sanitized.shaderParams.speed, 0);
  assert.equal(sanitized.shaderParams.aberration, 1);
  assert.equal(sanitized.shaderParams.trails, true);
});

test('validateCreativePreset rejects malformed input', () => {
  assert.equal(validateCreativePreset(null), null);
  assert.equal(validateCreativePreset({}), null);
  assert.equal(
    validateCreativePreset({
      sceneSequence: ['nonexistent'],
      palette: {},
      typography: {},
      shaderParams: {},
    }),
    null,
  );
});
