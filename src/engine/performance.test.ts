import test from 'node:test';
import assert from 'node:assert/strict';
import { AdaptivePerfMonitor, computeRenderProfile, detectDeviceTier, resolveQualityLabel } from './performance';

test('detectDeviceTier classifies high, mid, and low hardware accurately', () => {
  assert.equal(detectDeviceTier({ cores: 12, memoryGb: 16, dpr: 2, isMobile: false }), 'high');
  assert.equal(detectDeviceTier({ cores: 4, memoryGb: 4, dpr: 2, isMobile: true }), 'low');
  assert.equal(detectDeviceTier({ cores: 2, memoryGb: 8, dpr: 1, isMobile: false }), 'low');
  assert.equal(detectDeviceTier({ cores: 6, memoryGb: 6, dpr: 2, isMobile: true }), 'mid');
});

test('computeRenderProfile maps AUTO, LOW, MEDIUM, and HIGH with full shader fidelity on HIGH', () => {
  const high = computeRenderProfile('low', 'high', 0);
  assert.equal(high.dprCap, 2.0);
  assert.equal(high.shaderScale, 1.0);
  assert.equal(high.detailScale, 1.0);
  assert.equal(high.resolvedTier, 'high');
  assert.ok(high.postScale >= 0.75);

  const med = computeRenderProfile('high', 'medium', 0);
  assert.equal(med.dprCap, 1.5);
  assert.equal(med.resolvedTier, 'medium');
  assert.ok(med.shaderScale > 0.6 && med.shaderScale < 0.85);

  const low = computeRenderProfile('high', 'low', 0);
  assert.equal(low.dprCap, 1.0);
  assert.equal(low.resolvedTier, 'low');
  assert.ok(low.shaderScale <= 0.5);
  assert.ok(low.detailScale < 0.7);

  const autoMid = computeRenderProfile('mid', 'auto', 0);
  assert.equal(autoMid.resolvedTier, 'medium');
  assert.equal(resolveQualityLabel('auto', autoMid.resolvedTier), 'Auto (Medium)');
  assert.equal(resolveQualityLabel('high', 'high'), 'High');
});

test('AdaptivePerfMonitor steps down smoothly after sustained <45 FPS only in AUTO mode', () => {
  const mon = new AdaptivePerfMonitor();
  let stepped = false;
  for (let i = 0; i < 95; i++) {
    if (mon.recordFrame(0.033, 'auto')) stepped = true;
  }
  assert.equal(stepped, true, 'expected AUTO monitor to step down under sustained 30 FPS');
  assert.ok(mon.currentStep >= 1);

  for (const fixed of ['low', 'medium', 'high'] as const) {
    const fixedMon = new AdaptivePerfMonitor();
    let fixedStepped = false;
    for (let i = 0; i < 95; i++) {
      if (fixedMon.recordFrame(0.033, fixed)) fixedStepped = true;
    }
    assert.equal(fixedStepped, false, `${fixed} mode must never auto-downgrade`);
  }
});
