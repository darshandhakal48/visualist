import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWaveformPeaks,
  createBeatDetectorState,
  extractAudioBands,
  smoothValue,
  synthesizeDemoTelemetry,
  updateBeatDetector,
} from './audioMath';

test('extractAudioBands separates subBass, mid, and high energies cleanly', () => {
  const bins = new Uint8Array(1024);
  // 48kHz sample rate -> nyquist 24kHz -> ~23.4Hz per bin
  // Put strong energy solely in 24-117Hz (bins 1..5)
  bins[1] = 235;
  bins[2] = 245;
  bins[3] = 250;
  bins[4] = 240;
  bins[5] = 225;
  const bands = extractAudioBands(bins, 48000);
  assert.ok(bands.subBass > 0.6, `expected high subBass, got ${bands.subBass}`);
  assert.equal(bands.mid, 0);
  assert.equal(bands.high, 0);
  assert.ok(bands.energy > 0.3);
});

test('updateBeatDetector triggers beat on bass spike and respects cooldown', () => {
  const state = createBeatDetectorState(120);
  state.rollingBass = 0.2;
  state.rollingEnergy = 0.2;

  const first = updateBeatDetector(state, 0.85, 0.72, 1000, 'medium');
  assert.equal(first.isBeat, true);
  assert.ok(first.energyDelta > 0.2);

  // Immediate follow-up inside cooldown window must not double-trigger
  const second = updateBeatDetector(state, 0.9, 0.75, 1100, 'medium');
  assert.equal(second.isBeat, false);

  // After 500ms (120 BPM) another spike triggers and tracks BPM
  state.rollingBass = 0.22;
  const third = updateBeatDetector(state, 0.88, 0.72, 1500, 'medium');
  assert.equal(third.isBeat, true);
  assert.ok(third.bpm >= 110 && third.bpm <= 130, `expected ~120 bpm, got ${third.bpm}`);
});

test('computeWaveformPeaks normalizes peaks and respects minimum floor', () => {
  const pcm = new Float32Array(400);
  pcm[10] = 0.5;
  pcm[210] = 0.25;
  const peaks = computeWaveformPeaks(pcm, 4);
  assert.equal(peaks.length, 4);
  assert.equal(peaks[0], 1);
  assert.ok(Math.abs(peaks[2] - 0.5) < 0.01);
  assert.equal(peaks[1], 0.08);
});

test('smoothValue applies attack and release rates asymmetrically', () => {
  assert.ok(smoothValue(0, 1, 0.5, 0.1) > smoothValue(0, 1, 0.1, 0.5));
  assert.equal(smoothValue(1, 0, 0.5, 0.25), 0.75);
});

test('synthesizeDemoTelemetry fills frequency and time buffers within valid byte range', () => {
  const freq = new Uint8Array(1024);
  const time = new Uint8Array(1024);
  const res = synthesizeDemoTelemetry(2.5, freq, time);
  assert.ok(res.subBass >= 0 && res.subBass <= 1);
  assert.ok(res.mid >= 0 && res.mid <= 1);
  assert.ok(res.high >= 0 && res.high <= 1);
  assert.ok(freq.some((v) => v > 0));
  assert.ok(time.some((v) => v !== 128));
});
