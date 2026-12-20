import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BYOK_STORAGE_KEY,
  canExecuteAiCall,
  clearPersonalApiKey,
  consumeFreeAiCall,
  FREE_AI_CALL_LIMIT,
  getQuotaSnapshot,
  isRateLimitOrQuotaError,
  QUOTA_STORAGE_KEY,
  setPersonalApiKey,
  type StorageLike,
} from './apiQuotaManager';

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('fresh browser starts with 2 free AI calls and accurate labels', () => {
  const storage = makeMemoryStorage();
  const snap = getQuotaSnapshot(storage);
  assert.equal(snap.freeCallLimit, FREE_AI_CALL_LIMIT);
  assert.equal(snap.freeCallsUsed, 0);
  assert.equal(snap.freeCallsRemaining, 2);
  assert.equal(snap.hasPersonalKey, false);
  assert.equal(snap.isExhausted, false);
  assert.equal(snap.shortLabel, '2/2 free AI calls');
  assert.equal(snap.detailedLabel, '2 of 2 free AI calls left');
});

test('consuming free calls decrements cleanly and locks at 0/2', () => {
  const storage = makeMemoryStorage();
  assert.equal(canExecuteAiCall(storage).mode, 'free');

  const after1 = consumeFreeAiCall(storage);
  assert.equal(after1.freeCallsRemaining, 1);
  assert.equal(after1.isExhausted, false);
  assert.equal(storage.getItem(QUOTA_STORAGE_KEY), '1');

  const after2 = consumeFreeAiCall(storage);
  assert.equal(after2.freeCallsRemaining, 0);
  assert.equal(after2.isExhausted, true);
  assert.equal(after2.shortLabel, '0/2 free AI calls');
  assert.equal(canExecuteAiCall(storage).allowed, false);
  assert.equal(canExecuteAiCall(storage).mode, 'exhausted');

  // Extra consume stays clamped
  const after3 = consumeFreeAiCall(storage);
  assert.equal(after3.freeCallsUsed, 2);
  assert.equal(after3.freeCallsRemaining, 0);
});

test('personal BYOK key bypasses free cap without incrementing free counter', () => {
  const storage = makeMemoryStorage();
  consumeFreeAiCall(storage);
  consumeFreeAiCall(storage);
  assert.equal(getQuotaSnapshot(storage).isExhausted, true);

  const withKey = setPersonalApiKey('  AIzaTestKey123  ', storage);
  assert.equal(withKey.hasPersonalKey, true);
  assert.equal(withKey.isExhausted, false);
  assert.equal(withKey.shortLabel, 'Personal Key · Active');
  assert.equal(withKey.detailedLabel, 'Personal Key · Unlimited');
  assert.equal(storage.getItem(BYOK_STORAGE_KEY), 'AIzaTestKey123');

  const check = canExecuteAiCall(storage);
  assert.equal(check.allowed, true);
  assert.equal(check.mode, 'byok');
  assert.equal(check.personalKey, 'AIzaTestKey123');

  // Clearing key restores exhausted free counter honestly
  const cleared = clearPersonalApiKey(storage);
  assert.equal(cleared.hasPersonalKey, false);
  assert.equal(cleared.isExhausted, true);
  assert.equal(cleared.freeCallsRemaining, 0);
});

test('isRateLimitOrQuotaError detects 429 and quota/resource exhaustion messages', () => {
  assert.equal(isRateLimitOrQuotaError(429), true);
  assert.equal(isRateLimitOrQuotaError(500, 'RESOURCE_EXHAUSTED: quota exceeded'), true);
  assert.equal(isRateLimitOrQuotaError(500, 'Rate limit reached'), true);
  assert.equal(isRateLimitOrQuotaError(403, 'Invalid API key'), false);
});
