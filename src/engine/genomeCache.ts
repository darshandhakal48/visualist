import { hashString, type PresetManifestItem, type VisualGenome } from './genome';
import type { SonicFingerprint } from './sonicFingerprint';

/**
 * Tiny compressed fingerprint sent to Gemini to minimize input tokens & latency.
 * Zero raw buffers, zero redundant essays.
 */
export interface CompactFingerprintPayload {
  d: number; // duration sec
  bpm: number; // estimated BPM
  b4: [number, number, number, number]; // [sub, lowMid, highMid, air] normalized averages
  cf: number; // crest factor / dynamic range dB
  td: number; // transient density onsets/sec
  drops: number[]; // up to 5 key drop timestamps (sec)
  fn: string; // concise filename
}

export function buildCompactFingerprint(
  fp: SonicFingerprint,
  filename = '',
): CompactFingerprintPayload {
  const bright = Math.max(0, Math.min(1, fp.spectralCentroid));
  const bassBias = Math.max(0.2, Math.min(2.2, fp.bassToTrebleRatio));
  const sub = Number(Math.max(0.12, Math.min(1, 0.35 * bassBias + (1 - bright) * 0.35)).toFixed(2));
  const lowMid = Number(Math.max(0.12, Math.min(1, 0.42 + bassBias * 0.14)).toFixed(2));
  const highMid = Number(Math.max(0.1, Math.min(1, 0.32 + bright * 0.46)).toFixed(2));
  const air = Number(Math.max(0.08, Math.min(1, bright * 0.85)).toFixed(2));

  return {
    d: Number(fp.duration.toFixed(1)),
    bpm: Math.round(fp.estimatedBpm),
    b4: [sub, lowMid, highMid, air],
    cf: Number(fp.dynamicRangeDb.toFixed(1)),
    td: Number(fp.transientDensity.toFixed(1)),
    drops: fp.dropTimestamps.slice(0, 5).map((t) => Number(t.toFixed(1))),
    fn: filename.trim().slice(0, 48),
  };
}

export function computeTrackHash(fp: SonicFingerprint, filename = ''): string {
  const sig = `${filename.toLowerCase().trim()}|${fp.duration.toFixed(1)}|${Math.round(fp.estimatedBpm)}|${fp.spectralCentroid.toFixed(2)}|${fp.bassToTrebleRatio.toFixed(2)}|${fp.dynamicRangeDb.toFixed(1)}`;
  return hashString(sig).toString(36);
}

export function makeGenomeCacheKey(
  trackHash: string,
  mode: string,
  normalizedPrompt = '',
): string {
  const cleanPrompt = normalizedPrompt.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 120);
  const pHash = cleanPrompt ? hashString(cleanPrompt).toString(36) : '0';
  return `kf:g:${trackHash}:${mode}:${pHash}`;
}

export interface UploadBundleCacheEntry {
  hero: VisualGenome;
  presetManifest: [PresetManifestItem, PresetManifestItem, PresetManifestItem];
}

const SESSION_INDEX_KEY = 'kf:index:v1';
const MAX_SESSION_ENTRIES = 18;

/**
 * Dual-layer cache (memory Map + safe sessionStorage) with in-flight request deduplication
 * so repeated uploads, preset switches, and identical prompts cost 0 Gemini tokens.
 */
export class GenomeStore {
  private readonly mem = new Map<string, VisualGenome>();
  private readonly bundles = new Map<string, UploadBundleCacheEntry>();
  private readonly inFlight = new Map<string, Promise<unknown>>();

  private readStorage<T>(key: string): T | null {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    try {
      const raw = window.sessionStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }

  private writeStorage(key: string, value: unknown): void {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    try {
      window.sessionStorage.setItem(key, JSON.stringify(value));
      const idxRaw = window.sessionStorage.getItem(SESSION_INDEX_KEY);
      const idx: string[] = idxRaw ? (JSON.parse(idxRaw) as string[]) : [];
      const next = [key, ...idx.filter((k) => k !== key)];
      while (next.length > MAX_SESSION_ENTRIES) {
        const evicted = next.pop();
        if (evicted) window.sessionStorage.removeItem(evicted);
      }
      window.sessionStorage.setItem(SESSION_INDEX_KEY, JSON.stringify(next));
    } catch {
      // Ignore QuotaExceededError / private browsing restrictions cleanly
    }
  }

  getGenome(key: string): VisualGenome | null {
    const hit = this.mem.get(key);
    if (hit) return hit;
    const stored = this.readStorage<VisualGenome>(key);
    if (stored && stored.palette && Array.isArray(stored.layers)) {
      this.mem.set(key, stored);
      return stored;
    }
    return null;
  }

  setGenome(key: string, genome: VisualGenome): void {
    this.mem.set(key, genome);
    this.writeStorage(key, genome);
  }

  getBundle(key: string): UploadBundleCacheEntry | null {
    const hit = this.bundles.get(key);
    if (hit) return hit;
    const stored = this.readStorage<UploadBundleCacheEntry>(key);
    if (stored && stored.hero && Array.isArray(stored.presetManifest) && stored.presetManifest.length === 3) {
      this.bundles.set(key, stored);
      return stored;
    }
    return null;
  }

  setBundle(key: string, bundle: UploadBundleCacheEntry): void {
    this.bundles.set(key, bundle);
    this.writeStorage(key, bundle);
  }

  /**
   * Deduplicates concurrent identical requests by key so rapid clicks never trigger duplicate API calls.
   */
  dedupeInFlight<T>(key: string, factory: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(key) as Promise<T> | undefined;
    if (existing) return existing;
    const promise = factory().finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, promise);
    return promise;
  }

  clearMemory(): void {
    this.mem.clear();
    this.bundles.clear();
  }
}
