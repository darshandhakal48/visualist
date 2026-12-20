import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkRateLimit,
  clampFiniteNumber,
  resetRateLimitsForTest,
  sanitizeCompactFingerprint,
  sanitizeFingerprint,
  sanitizeString,
} from './genomeService';

test('clampFiniteNumber bounds extremes and replaces non-finite inputs', () => {
  assert.equal(clampFiniteNumber(180, 120, 40, 260), 180);
  assert.equal(clampFiniteNumber(999, 120, 40, 260), 260);
  assert.equal(clampFiniteNumber(-12, 120, 40, 260), 40);
  assert.equal(clampFiniteNumber(Number.NaN, 120, 40, 260), 120);
  assert.equal(clampFiniteNumber(Number.POSITIVE_INFINITY, 120, 40, 260), 120);
  assert.equal(clampFiniteNumber('not-a-number', 120, 40, 260), 120);
});

test('sanitizeString trims and truncates untrusted text', () => {
  assert.equal(sanitizeString('  hello world  ', 5), 'hello');
  assert.equal(sanitizeString(42, 10), '');
  assert.equal(sanitizeString(null, 10), '');
});

test('sanitizeFingerprint and sanitizeCompactFingerprint clamp arrays and values', () => {
  const fp = sanitizeFingerprint({
    duration: 999999,
    estimatedBpm: 5,
    spectralCentroid: 2.5,
    dropTimestamps: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    energyCurve: new Array(40).fill(5),
  });
  assert.equal(fp.duration, 36000);
  assert.equal(fp.estimatedBpm, 40);
  assert.equal(fp.spectralCentroid, 1);
  assert.equal(fp.dropTimestamps.length, 8);
  assert.equal(fp.energyCurve.length, 24);
  assert.ok(fp.energyCurve.every((v) => v === 1));

  const compact = sanitizeCompactFingerprint({ bpm: 128.4, b4: [0.2, 2], fn: 'song.mp3' }, fp, 'fallback.mp3');
  assert.equal(compact.bpm, 128);
  assert.deepEqual(compact.b4, [0.2, 1, 0.5, 0.5]);
  assert.equal(compact.fn, 'song.mp3');
});

test('checkRateLimit enforces per-key window cap and resets cleanly', () => {
  resetRateLimitsForTest();
  const t0 = 1_000_000;
  assert.equal(checkRateLimit('ip-1', t0, 2, 1000).allowed, true);
  assert.equal(checkRateLimit('ip-1', t0 + 10, 2, 1000).allowed, true);
  const blocked = checkRateLimit('ip-1', t0 + 20, 2, 1000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSec >= 1);

  // Other key is independent
  assert.equal(checkRateLimit('ip-2', t0 + 20, 2, 1000).allowed, true);

  // Window expiration allows requests again
  assert.equal(checkRateLimit('ip-1', t0 + 1001, 2, 1000).allowed, true);
  resetRateLimitsForTest();
});
