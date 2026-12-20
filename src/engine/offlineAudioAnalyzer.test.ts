import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFLINE_BIN_COUNT,
  mixdownToMono,
  precomputeAudioFrames,
  sliceAudioChannels,
} from './offlineAudioAnalyzer';

test('precomputeAudioFrames produces exact frame count and monotonic timestamps', () => {
  const sampleRate = 48000;
  const durationSec = 2;
  const pcm = new Float32Array(sampleRate * durationSec);
  // 80 Hz sub-bass sine wave
  for (let i = 0; i < pcm.length; i++) {
    pcm[i] = Math.sin((2 * Math.PI * 80 * i) / sampleRate) * 0.7;
  }

  const analysis = precomputeAudioFrames(pcm, sampleRate, 0.5, 1.5, 60, 120);
  assert.equal(analysis.totalFrames, 60);
  assert.equal(analysis.frames.length, 60);
  assert.equal(analysis.frames[0].frameIndex, 0);
  assert.equal(analysis.frames[59].frameIndex, 59);
  assert.equal(analysis.frames[0].freqData.length, OFFLINE_BIN_COUNT);
  assert.ok(analysis.frames[30].sub > analysis.frames[30].air, '80 Hz sine should dominate sub band');
});

test('precomputeAudioFrames detects high-frequency air energy over silence', () => {
  const sampleRate = 48000;
  const pcm = new Float32Array(sampleRate);
  // Multi-tone high-frequency shimmer (4.5 kHz - 14 kHz) like a hi-hat / air texture
  for (let i = 0; i < pcm.length; i++) {
    const t = i / sampleRate;
    pcm[i] =
      (Math.sin(2 * Math.PI * 5200 * t) +
        Math.sin(2 * Math.PI * 7600 * t) +
        Math.sin(2 * Math.PI * 10400 * t) +
        Math.sin(2 * Math.PI * 13200 * t)) *
      0.2;
  }

  const analysis = precomputeAudioFrames(pcm, sampleRate, 0, 1, 30, 120);
  assert.equal(analysis.totalFrames, 30);
  const mid = analysis.frames[15];
  assert.ok(mid.air > mid.sub, 'high-frequency tones should dominate air band');
  assert.ok(mid.air > 0.05, 'air band should register meaningful energy');
  assert.ok(mid.energy > 0.01, 'overall energy should be non-zero');
});

test('mixdownToMono and sliceAudioChannels preserve sample accuracy', () => {
  const left = new Float32Array([1, 1, 1, 1]);
  const right = new Float32Array([0, 0, 0, 0]);
  const mono = mixdownToMono([left, right]);
  assert.deepEqual(Array.from(mono), [0.5, 0.5, 0.5, 0.5]);

  const sliced = sliceAudioChannels([left, right], 2, 0.5, 1.5);
  assert.equal(sliced[0].length, 2);
  assert.equal(sliced[1].length, 2);
});
