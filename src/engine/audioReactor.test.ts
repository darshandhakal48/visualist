import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioReactor, resolveSyncedAudioTime } from './audioReactor';

function makeFftBins(fillFn: (hz: number) => number, sampleRate = 48000, bins = 1024): Uint8Array {
  const arr = new Uint8Array(bins);
  const nyquist = sampleRate * 0.5;
  for (let i = 0; i < bins; i++) {
    const hz = (i / bins) * nyquist;
    arr[i] = Math.max(0, Math.min(255, Math.round(fillFn(hz))));
  }
  return arr;
}

test('AudioReactor applies AGC so quiet tracks still register vivid band response', () => {
  const rx = new AudioReactor(1024, 120);
  const quietSub = makeFftBins((hz) => (hz >= 40 && hz <= 110 ? 52 : 2));
  let snap = rx.processFrame(quietSub, 48000, 0.016, 100, true);
  for (let i = 1; i < 40; i++) {
    snap = rx.processFrame(quietSub, 48000, 0.016, 100 + i * 16, true);
  }
  assert.ok(snap.agcGain > 1.3, `expected AGC boost on quiet audio, got ${snap.agcGain}`);
  assert.ok(snap.sub > 0.55, `expected normalized sub > 0.55, got ${snap.sub}`);
  assert.ok(snap.sub > snap.air * 2.5, 'sub band should strongly dominate air band');
});

test('AudioReactor detects spectral flux beat onset and respects cooldown', () => {
  const rx = new AudioReactor(1024, 120);
  const silent = makeFftBins(() => 6);
  const kick = makeFftBins((hz) => (hz >= 30 && hz <= 120 ? 220 : hz <= 300 ? 110 : 20));

  for (let i = 0; i < 10; i++) {
    rx.processFrame(silent, 48000, 0.016, i * 16, true);
  }

  const b1 = rx.processFrame(kick, 48000, 0.016, 300, true);
  assert.equal(b1.isBeat, true, 'expected kick onset to emit beat trigger');
  assert.equal(b1.beatPulse, 1);

  // Within 210ms cooldown, another kick must not double-trigger
  const b2 = rx.processFrame(kick, 48000, 0.016, 360, true);
  assert.equal(b2.isBeat, false, 'beat detector must honor cooldown window');
});

test('AudioReactor decays smoothly when paused and resolves synced audioTime', () => {
  const rx = new AudioReactor(1024, 120);
  const loud = makeFftBins(() => 200);
  rx.processFrame(loud, 48000, 0.016, 100, true);
  const afterPause = rx.processFrame(loud, 48000, 0.05, 200, false);
  assert.equal(afterPause.isBeat, false);
  assert.equal(resolveSyncedAudioTime(null, 12.5, 10), 2.5);
});
