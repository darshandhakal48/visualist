export const FREE_AI_CALL_LIMIT = 2;

export const QUOTA_STORAGE_KEY = 'kinoform:free-calls-used:v1';
export const BYOK_STORAGE_KEY = 'kinoform:gemini-personal-key:v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ApiQuotaSnapshot {
  freeCallsUsed: number;
  freeCallsRemaining: number;
  freeCallLimit: number;
  hasPersonalKey: boolean;
  isExhausted: boolean;
  shortLabel: string;
  detailedLabel: string;
}

function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Storage disabled / private mode sandbox
  }
  return null;
}

function clampUsed(raw: string | null): number {
  const n = Number.parseInt(raw ?? '0', 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(FREE_AI_CALL_LIMIT, Math.floor(n));
}

export function normalizeApiKey(raw: string | null | undefined): string {
  return String(raw ?? '').trim();
}

export function getFreeCallsUsed(storage: StorageLike | null = getBrowserStorage()): number {
  if (!storage) return 0;
  try {
    return clampUsed(storage.getItem(QUOTA_STORAGE_KEY));
  } catch {
    return 0;
  }
}

export function getPersonalApiKey(storage: StorageLike | null = getBrowserStorage()): string {
  if (!storage) return '';
  try {
    return normalizeApiKey(storage.getItem(BYOK_STORAGE_KEY));
  } catch {
    return '';
  }
}

export function setPersonalApiKey(
  rawKey: string,
  storage: StorageLike | null = getBrowserStorage(),
): ApiQuotaSnapshot {
  const key = normalizeApiKey(rawKey);
  if (storage) {
    try {
      if (key) {
        storage.setItem(BYOK_STORAGE_KEY, key);
      } else {
        storage.removeItem(BYOK_STORAGE_KEY);
      }
    } catch {
      // Ignore quota / sandbox write errors
    }
  }
  return getQuotaSnapshot(storage);
}

export function clearPersonalApiKey(storage: StorageLike | null = getBrowserStorage()): ApiQuotaSnapshot {
  if (storage) {
    try {
      storage.removeItem(BYOK_STORAGE_KEY);
    } catch {
      // Ignore sandbox errors
    }
  }
  return getQuotaSnapshot(storage);
}

export function canExecuteAiCall(storage: StorageLike | null = getBrowserStorage()): {
  allowed: boolean;
  mode: 'byok' | 'free' | 'exhausted';
  personalKey: string;
} {
  const personalKey = getPersonalApiKey(storage);
  if (personalKey) {
    return { allowed: true, mode: 'byok', personalKey };
  }
  const used = getFreeCallsUsed(storage);
  if (used < FREE_AI_CALL_LIMIT) {
    return { allowed: true, mode: 'free', personalKey: '' };
  }
  return { allowed: false, mode: 'exhausted', personalKey: '' };
}

/**
 * Decrements the free-tier counter by exactly 1 when an actual built-in Gemini API request
 * is dispatched. Never call this for cached hits, local fallbacks, or BYOK calls.
 */
export function consumeFreeAiCall(storage: StorageLike | null = getBrowserStorage()): ApiQuotaSnapshot {
  if (getPersonalApiKey(storage)) {
    return getQuotaSnapshot(storage);
  }
  const nextUsed = Math.min(FREE_AI_CALL_LIMIT, getFreeCallsUsed(storage) + 1);
  if (storage) {
    try {
      storage.setItem(QUOTA_STORAGE_KEY, String(nextUsed));
    } catch {
      // Ignore storage write errors
    }
  }
  return getQuotaSnapshot(storage);
}

export function getQuotaSnapshot(storage: StorageLike | null = getBrowserStorage()): ApiQuotaSnapshot {
  const hasPersonalKey = Boolean(getPersonalApiKey(storage));
  const freeCallsUsed = getFreeCallsUsed(storage);
  const freeCallsRemaining = Math.max(0, FREE_AI_CALL_LIMIT - freeCallsUsed);
  const isExhausted = !hasPersonalKey && freeCallsRemaining === 0;

  return {
    freeCallsUsed,
    freeCallsRemaining,
    freeCallLimit: FREE_AI_CALL_LIMIT,
    hasPersonalKey,
    isExhausted,
    shortLabel: hasPersonalKey
      ? 'Personal Key · Active'
      : `${freeCallsRemaining}/${FREE_AI_CALL_LIMIT} free AI calls`,
    detailedLabel: hasPersonalKey
      ? 'Personal Key · Unlimited'
      : `${freeCallsRemaining} of ${FREE_AI_CALL_LIMIT} free AI calls left`,
  };
}

export function isRateLimitOrQuotaError(status: number, message?: string): boolean {
  if (status === 429) return true;
  const text = String(message ?? '').toLowerCase();
  return (
    text.includes('429') ||
    text.includes('rate limit') ||
    text.includes('resource_exhausted') ||
    text.includes('quota')
  );
}
