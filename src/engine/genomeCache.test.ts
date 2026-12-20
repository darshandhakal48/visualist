import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCompactFingerprint,
  computeTrackHash,
  GenomeStore,
  makeGenomeCacheKey,
} from './genomeCache';
import { synthesizeFallbackGenome } from './genome';
import { analyzePcmFingerprint } from './sonicFingerprint';

function makeFp() {
  const sr = 22050;
  const pcm = new Float32Array(sr * 6);
  for (let i = 0; i < pcm.length; i++) {
    pcm[i] = Math.sin((2 * Math.PI * 60 * i) / sr) * 0.55;
  }
  return analyzePcmFingerprint(pcm, sr);
}

test('buildCompactFingerprint emits minimal token payload with 4-band averages', () => {
  const fp = makeFp();
  const cfp = buildCompactFingerprint(fp, 'Midnight_Echo.mp3');
  assert.equal(cfp.b4.length, 4);
  assert.equal(typeof cfp.bpm, 'number');
  assert.equal(typeof cfp.cf, 'number');
  assert.equal(cfp.fn, 'Midnight_Echo.mp3');
  assert.ok(JSON.stringify(cfp).length < 180, 'compact fingerprint must stay tiny');
});

test('makeGenomeCacheKey normalizes whitespace and casing deterministically', () => {
  const fp = makeFp();
  const h = computeTrackHash(fp, 'Demo.wav');
  const k1 = makeGenomeCacheKey(h, 'prompt', '  Molten   Copper Waves ');
  const k2 = makeGenomeCacheKey(h, 'prompt', 'molten copper waves');
  assert.equal(k1, k2);
});

test('GenomeStore caches genomes and deduplicates concurrent in-flight requests', async () => {
  const store = new GenomeStore();
  const fp = makeFp();
  const g = synthesizeFallbackGenome(fp, { seed: 42 });
  store.setGenome('test-key', g);
  assert.equal(store.getGenome('test-key')?.id, g.id);

  let calls = 0;
  const p1 = store.dedupeInFlight('inflight-1', async () => {
    calls++;
    await new Promise((r) => setTimeout(r, 15));
    return 'ok';
  });
  const p2 = store.dedupeInFlight('inflight-1', async () => {
    calls++;
    return 'duplicate';
  });
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(calls, 1, 'concurrent duplicate requests must invoke factory only once');
  assert.equal(r1, 'ok');
  assert.equal(r2, 'ok');
});
