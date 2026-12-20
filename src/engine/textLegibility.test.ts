import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyScrimToLuminance,
  computeContrastRatio,
  computeEffectiveBgLuminanceFromRgba,
  computeRelativeLuminance,
  computeScrimOpacity,
  computeScrimTint,
  computeSmartTextColor,
  computeWireframeClearanceAlpha,
  defaultOutlineForBlendMode,
  mapTextBlendModeToCompositeOp,
  matchActiveTextPreset,
  resolveEffectiveTextIntegration,
  resolveRibbonContrastPair,
  resolveTextSafeZone,
  resolveTypographyCompositeAlpha,
  TEXT_BLEND_PRESETS,
} from './textLegibility.ts';
import { DEFAULT_TEXT_OVERLAY } from './genome.ts';

test('computeRelativeLuminance and computeContrastRatio match WCAG bounds', () => {
  const black = computeRelativeLuminance({ r: 0, g: 0, b: 0 });
  const white = computeRelativeLuminance({ r: 255, g: 255, b: 255 });
  assert.equal(black, 0);
  assert.ok(Math.abs(white - 1) < 1e-6);
  assert.ok(Math.abs(computeContrastRatio(white, black) - 21) < 1e-5);
});

test('computeEffectiveBgLuminanceFromRgba biases upward for bright plasma streaks', () => {
  // 3 dark pixels + 1 bright magenta streak pixel
  const rgba = new Uint8ClampedArray([
    16, 8, 22, 255,
    18, 10, 24, 255,
    20, 10, 26, 255,
    240, 40, 180, 255,
  ]);
  const eff = computeEffectiveBgLuminanceFromRgba(rgba);
  const darkOnly = computeRelativeLuminance({ r: 18, g: 10, b: 24 });
  assert.ok(eff > darkOnly * 4, `expected effective luminance (${eff}) to react to bright streak`);
});

test('computeSmartTextColor pushes mid-tone magenta text to tinted luminous highlight behind scrim without forcing plain white', () => {
  // Vivid magenta/purple plasma behind feathered obsidian scrim well
  const rawBgLum = 0.24;
  const scrimTint = computeScrimTint({ r: 14, g: 6, b: 18 }, { r: 120, g: 20, b: 140 });
  const scrimAlpha = computeScrimOpacity(rawBgLum, 0.25, 0.42, 0.66);
  const effBgLum = applyScrimToLuminance(rawBgLum, computeRelativeLuminance(scrimTint), scrimAlpha);

  const magentaText = { r: 215, g: 52, b: 175 };
  const result = computeSmartTextColor(magentaText, effBgLum, 4.8);

  const ratio = computeContrastRatio(computeRelativeLuminance(result), effBgLum);
  assert.ok(ratio >= 4.8, `expected contrast ratio >= 4.8, got ${ratio.toFixed(2)}`);

  // Should retain warm magenta/rose hue tint rather than collapsing to flat 255,255,255
  assert.ok(result.r >= result.g, 'expected hue tint preserved (r >= g)');
  assert.ok(!(result.r === 255 && result.g === 255 && result.b === 255), 'should not force flat pure white');
});

test('computeSmartTextColor preserves original song color when contrast is already strong', () => {
  const bgLum = 0.03;
  const cyanHighlight = { r: 140, g: 240, b: 255 };
  const result = computeSmartTextColor(cyanHighlight, bgLum, 6.2);
  assert.deepEqual(result, cyanHighlight);
});

test('computeScrimOpacity deepens smoothly over bright plasma and computeScrimTint stays deep obsidian', () => {
  const darkAlpha = computeScrimOpacity(0.02, 0);
  const brightAlpha = computeScrimOpacity(0.36, 0.2);
  assert.ok(darkAlpha >= 0.42 && darkAlpha <= 0.46);
  assert.ok(brightAlpha > darkAlpha + 0.14);
  assert.ok(brightAlpha <= 0.68);

  const tint = computeScrimTint({ r: 14, g: 6, b: 18 }, { r: 120, g: 20, b: 140 });
  assert.ok(computeRelativeLuminance(tint) < 0.04, 'scrim tint must stay genuinely dark');
  assert.ok(tint.b >= tint.g, 'scrim tint preserves subtle track hue');
});

test('resolveRibbonContrastPair guarantees >= 6.5:1 contrast for both bright and dark ribbon fills', () => {
  const scrimTint = { r: 14, g: 8, b: 18 };
  const lightInk = { r: 242, g: 237, b: 228 };

  const brightPair = resolveRibbonContrastPair(scrimTint, lightInk, { r: 235, g: 92, b: 165 }, 6.5);
  const brightRatio = computeContrastRatio(
    computeRelativeLuminance(brightPair.ink),
    computeRelativeLuminance(brightPair.fill),
  );
  assert.ok(brightRatio >= 6.5, `expected bright ribbon contrast >= 6.5, got ${brightRatio.toFixed(2)}`);

  const deepPair = resolveRibbonContrastPair(scrimTint, lightInk, { r: 42, g: 16, b: 78 }, 6.5);
  const deepRatio = computeContrastRatio(
    computeRelativeLuminance(deepPair.ink),
    computeRelativeLuminance(deepPair.fill),
  );
  assert.ok(deepRatio >= 6.5, `expected deep ribbon contrast >= 6.5, got ${deepRatio.toFixed(2)}`);
});

test('applyScrimToLuminance, resolveTextSafeZone, and guardrails enforce clean visual hierarchy', () => {
  const after = applyScrimToLuminance(0.35, 0.01, 0.52);
  assert.ok(after < 0.18);

  const zone = resolveTextSafeZone(720, 1280, 'stack', 2);
  assert.equal(zone.cx, 360);
  assert.equal(zone.cy, 640);
  assert.ok(zone.rx > 280 && zone.ry > 200);

  assert.equal(resolveTypographyCompositeAlpha(0.2), 0.92);
  assert.equal(resolveTypographyCompositeAlpha(1.0), 1.0);

  const base = 0.9;
  assert.ok(computeWireframeClearanceAlpha('prismSlits', true, base) < 0.65);
  assert.ok(computeWireframeClearanceAlpha('radialHarmonics', true, base) < 0.65);
  assert.equal(computeWireframeClearanceAlpha('prismSlits', false, base), base);
  assert.equal(computeWireframeClearanceAlpha('fluidField', true, base), base);
});

test('resolveEffectiveTextIntegration picks balanced Auto modes and skips thick sticker boxes in overlay/soft-light', () => {
  const autoDark = resolveEffectiveTextIntegration({}, 0.08, 0, 0, 720);
  assert.equal(autoDark.blendMode, 'screen');
  assert.equal(autoDark.compositeOp, 'screen');
  assert.equal(autoDark.applyAutoContrastGuard, true);
  assert.ok(autoDark.effectiveOpacity >= 0.72 && autoDark.effectiveOpacity <= 0.82);

  const autoBright = resolveEffectiveTextIntegration({}, 0.34, 0, 0, 720);
  assert.equal(autoBright.blendMode, 'overlay');
  assert.equal(autoBright.outlinePx, 0);
  assert.equal(autoBright.applyAutoContrastGuard, false);

  const ghost = resolveEffectiveTextIntegration(
    { blendMode: 'soft-light', opacity: 0.55, depth: 0.35, outline: 0, beatDucking: true },
    0.25,
    0.8,
    0.4,
    720,
  );
  assert.equal(ghost.compositeOp, 'soft-light');
  assert.equal(ghost.applyAutoContrastGuard, false);
  assert.ok(ghost.scrimAlpha < 0.1, 'soft-light ghost mode should have minimal scrim');
  assert.ok(ghost.effectiveOpacity < 0.55, 'beatDucking should gently breathe alpha on bass hits');

  const poster = resolveEffectiveTextIntegration(
    { blendMode: 'normal', opacity: 0.96, depth: 0.85, outline: 1.5, beatDucking: false },
    0.28,
    0.9,
    0.9,
    720,
  );
  assert.equal(poster.compositeOp, 'source-over');
  assert.equal(poster.effectiveOpacity, 0.96);
  assert.equal(poster.applyAutoContrastGuard, true);
  assert.ok(poster.scrimAlpha > 0.35);

  assert.equal(mapTextBlendModeToCompositeOp('normal'), 'source-over');
  assert.equal(mapTextBlendModeToCompositeOp('color-dodge'), 'color-dodge');
  assert.equal(defaultOutlineForBlendMode('difference'), 0);
  assert.equal(defaultOutlineForBlendMode('overlay'), 0);
});

test('matchActiveTextPreset detects all 4 quick typography presets accurately', () => {
  const base = {
    headline: 'A\nB',
    subtext: 'C',
    fontStyle: 'brutalist' as const,
    layout: 'stack' as const,
  };
  for (const preset of TEXT_BLEND_PRESETS) {
    const matched = matchActiveTextPreset(
      {
        ...DEFAULT_TEXT_OVERLAY,
        textBlendMode: preset.blendMode,
        textOpacity: preset.opacity,
        textDepth: preset.depth,
        textOutline: preset.outline,
        textBeatDucking: preset.beatDucking,
      },
      base,
    );
    assert.equal(matched, preset.id);
  }
  assert.equal(
    matchActiveTextPreset({ ...DEFAULT_TEXT_OVERLAY, textBlendMode: 'auto' }, base),
    null,
  );
});

