import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzePcmFingerprint } from './sonicFingerprint';

test('analyzePcmFingerprint extracts BPM, drop timestamps, and sections from synthetic kick track', () => {
  const sampleRate = 22050;
  const durationSec = 16;
  const totalSamples = sampleRate * durationSec;
  const pcm = new Float32Array(totalSamples);

  // Synthesize a 120 BPM track: quiet intro (0..4s), loud drop (4..12s), quiet outro (12..16s)
  const beatSamples = Math.floor(sampleRate * 0.5); // 120 BPM
  let kickPhase = 0;
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const isDrop = t >= 4 && t < 12;
    const amp = isDrop ? 0.85 : 0.18;
    const phaseInBeat = (i % beatSamples) / beatSamples;
    const kickEnv = Math.exp(-phaseInBeat * 14);
    const freq = 55 + 95 * Math.exp(-phaseInBeat * 20);
    kickPhase += (2 * Math.PI * freq) / sampleRate;
    pcm[i] = Math.sin(kickPhase) * kickEnv * amp;
    if (isDrop) {
      // Add bright high-frequency shimmer during the drop
      pcm[i] += Math.sin(2 * Math.PI * 3200 * t) * 0.12 * kickEnv;
    }
  }

  const fp = analyzePcmFingerprint(pcm, sampleRate);
  assert.ok(Math.abs(fp.duration - 16) < 0.1);
  assert.ok(fp.estimatedBpm >= 110 && fp.estimatedBpm <= 130, `expected ~120 BPM, got ${fp.estimatedBpm}`);
  assert.ok(fp.bassToTrebleRatio > 0.8, `expected bass-heavy ratio, got ${fp.bassToTrebleRatio}`);
  assert.ok(fp.dynamicRangeDb > 3);
  assert.ok(fp.transientDensity > 0.5);
  assert.equal(fp.energyCurve.length, 24);
  assert.equal(fp.waveformPeaks.length, 96);
  assert.ok(fp.dropTimestamps.length > 0, 'expected at least one detected drop');
  assert.ok(fp.sections.some((s) => s.kind === 'drop'), 'expected a drop section');
});

test('analyzePcmFingerprint handles empty audio safely', () => {
  const fp = analyzePcmFingerprint(new Float32Array(0), 44100);
  assert.equal(fp.duration, 0);
  assert.equal(fp.energyCurve.length, 24);
  assert.equal(fp.waveformPeaks.length, 96);
});
