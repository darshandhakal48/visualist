/**
 * Deterministic offline audio analysis for frame-accurate video export.
 *
 * Uses a pure-TypeScript 2048-point Hann-windowed radix-2 Cooley–Tukey FFT
 * scaled to match Web Audio's AnalyserNode byte frequency range (-100 dB .. -30 dB),
 * then drives the exact same `AudioReactor` instance used during live preview.
 *
 * This guarantees zero audio-visual drift and identical punchiness regardless of
 * whether rendering runs faster or slower than real time.
 */

import { AudioReactor, type ReactorSnapshot } from './audioReactor';

export const OFFLINE_FFT_SIZE = 2048;
export const OFFLINE_BIN_COUNT = OFFLINE_FFT_SIZE >> 1; // 1024 bins

const MIN_DB = -100;
const MAX_DB = -30;
const INV_DB_RANGE = 1 / (MAX_DB - MIN_DB);

export interface OfflineAudioFrame extends ReactorSnapshot {
  /** Frame index within the exported window (0 .. totalFrames - 1). */
  frameIndex: number;
  /** Offset in seconds from the start of the exported window. */
  localTimeSec: number;
  /** Byte magnitudes (0..255, length 1024) matching AnalyserNode.getByteFrequencyData(). */
  freqData: Uint8Array;
}

export interface OfflineAudioAnalysis {
  totalFrames: number;
  fps: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  frames: OfflineAudioFrame[];
}

// Lazily initialized reusable FFT lookup tables (zero allocation across frames)
let fftHann: Float32Array | null = null;
let fftBitRev: Uint32Array | null = null;
let fftCos: Float32Array | null = null;
let fftSin: Float32Array | null = null;

function ensureFftTables(): void {
  if (fftHann && fftBitRev && fftCos && fftSin) return;

  const n = OFFLINE_FFT_SIZE;
  const hann = new Float32Array(n);
  const invNm1 = 1 / (n - 1);
  for (let i = 0; i < n; i++) {
    hann[i] = 0.5 * (1 - Math.cos(2 * Math.PI * i * invNm1));
  }

  const bits = Math.round(Math.log2(n));
  const bitRev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let x = i;
    let r = 0;
    for (let b = 0; b < bits; b++) {
      r = (r << 1) | (x & 1);
      x >>= 1;
    }
    bitRev[i] = r;
  }

  const half = n >> 1;
  const cos = new Float32Array(half);
  const sin = new Float32Array(half);
  for (let i = 0; i < half; i++) {
    const angle = (-2 * Math.PI * i) / n;
    cos[i] = Math.cos(angle);
    sin[i] = Math.sin(angle);
  }

  fftHann = hann;
  fftBitRev = bitRev;
  fftCos = cos;
  fftSin = sin;
}

/**
 * Computes an in-place iterative radix-2 Cooley–Tukey FFT on (re, im) of length OFFLINE_FFT_SIZE.
 */
function runFftInPlace(re: Float32Array, im: Float32Array): void {
  const n = OFFLINE_FFT_SIZE;
  const bitRev = fftBitRev!;
  const cos = fftCos!;
  const sin = fftSin!;

  for (let i = 0; i < n; i++) {
    const j = bitRev[i];
    if (j > i) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = n / size;
    for (let start = 0; start < n; start += size) {
      let twIdx = 0;
      for (let k = 0; k < half; k++) {
        const wr = cos[twIdx];
        const wi = sin[twIdx];
        const even = start + k;
        const odd = even + half;

        const or = re[odd];
        const oi = im[odd];
        const tr = wr * or - wi * oi;
        const ti = wr * oi + wi * or;

        re[odd] = re[even] - tr;
        im[odd] = im[even] - ti;
        re[even] += tr;
        im[even] += ti;

        twIdx += step;
      }
    }
  }
}

/**
 * Mixes arbitrary channel arrays down to a single mono Float32Array.
 */
export function mixdownToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0];
  const length = channels[0].length;
  const mono = new Float32Array(length);
  const inv = 1 / channels.length;
  for (let c = 0; c < channels.length; c++) {
    const ch = channels[c];
    const limit = Math.min(length, ch.length);
    for (let i = 0; i < limit; i++) {
      mono[i] += ch[i] * inv;
    }
  }
  return mono;
}

/**
 * Extracts zero-copy subarray slices for `[startSec, endSec]` from planar channel PCM.
 */
export function sliceAudioChannels(
  channels: Float32Array[],
  sampleRate: number,
  startSec: number,
  endSec: number,
): Float32Array[] {
  const safeRate = Math.max(1, sampleRate);
  return channels.map((ch) => {
    const s = Math.max(0, Math.min(ch.length, Math.round(startSec * safeRate)));
    const e = Math.max(s, Math.min(ch.length, Math.round(endSec * safeRate)));
    return ch.subarray(s, e);
  });
}

/**
 * Pre-computes a deterministic sequence of AudioReactor feature frames aligned
 * 1:1 with exported video frames `[0 .. totalFrames - 1]` at the exact target FPS.
 *
 * Uses a single flat backing buffer for all `freqData` slices to avoid GC churn on long tracks.
 */
export function precomputeAudioFrames(
  monoPcm: Float32Array,
  sampleRate: number,
  startSec: number,
  endSec: number,
  fps: number,
  seedBpm = 120,
): OfflineAudioAnalysis {
  ensureFftTables();

  const safeRate = Math.max(8000, sampleRate || 48000);
  const safeFps = Math.max(1, fps);
  const durationSec = Math.max(0.001, endSec - startSec);
  const totalFrames = Math.max(1, Math.round(durationSec * safeFps));
  const dtSec = 1 / safeFps;

  const hann = fftHann!;
  const re = new Float32Array(OFFLINE_FFT_SIZE);
  const im = new Float32Array(OFFLINE_FFT_SIZE);
  const invN = 1 / OFFLINE_FFT_SIZE;

  // Single flat backing store for all frames' FFT byte bins
  const binBacking = new Uint8Array(totalFrames * OFFLINE_BIN_COUNT);
  const reactor = new AudioReactor(OFFLINE_BIN_COUNT, seedBpm);
  const frames: OfflineAudioFrame[] = new Array(totalFrames);

  for (let i = 0; i < totalFrames; i++) {
    const localTimeSec = i / safeFps;
    const trackTimeSec = startSec + localTimeSec;
    // Center the analysis window on the current frame timestamp
    const centerSample = Math.round(trackTimeSec * safeRate);
    const winStart = centerSample - (OFFLINE_FFT_SIZE >> 1);

    for (let k = 0; k < OFFLINE_FFT_SIZE; k++) {
      const idx = winStart + k;
      const sample = idx >= 0 && idx < monoPcm.length ? monoPcm[idx] : 0;
      re[k] = sample * hann[k];
      im[k] = 0;
    }

    runFftInPlace(re, im);

    const freqSlice = binBacking.subarray(i * OFFLINE_BIN_COUNT, (i + 1) * OFFLINE_BIN_COUNT);
    for (let b = 0; b < OFFLINE_BIN_COUNT; b++) {
      const mag = Math.hypot(re[b], im[b]) * invN;
      const db = mag > 1e-10 ? 20 * Math.log10(mag) : MIN_DB;
      const norm = (db - MIN_DB) * INV_DB_RANGE;
      freqSlice[b] = norm <= 0 ? 0 : norm >= 1 ? 255 : Math.round(norm * 255);
    }

    const nowMs = localTimeSec * 1000;
    const snap = reactor.processFrame(freqSlice, safeRate, dtSec, nowMs, true);

    frames[i] = {
      frameIndex: i,
      localTimeSec,
      freqData: freqSlice,
      sub: snap.sub,
      lowMid: snap.lowMid,
      highMid: snap.highMid,
      air: snap.air,
      energy: snap.energy,
      energyDelta: snap.energyDelta,
      transient: snap.transient,
      beatPulse: snap.beatPulse,
      dropEnergy: snap.dropEnergy,
      isBeat: snap.isBeat,
      isDrop: snap.isDrop,
      bpm: snap.bpm,
      agcGain: snap.agcGain,
    };
  }

  return {
    totalFrames,
    fps: safeFps,
    startSec,
    endSec,
    durationSec,
    frames,
  };
}

export interface AsyncAudioAnalysisOptions {
  signal?: AbortSignal;
  /** Time budget in ms before yielding to keep the UI responsive (default 14ms). */
  chunkBudgetMs?: number;
  onProgress?: (progress01: number, frameIndex: number, totalFrames: number) => void;
}

function microYield(): Promise<void> {
  if (typeof MessageChannel !== 'undefined') {
    return new Promise((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => resolve();
      ch.port2.postMessage(null);
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Non-blocking chunked variant of `precomputeAudioFrames` that yields to the event loop
 * whenever a work slice exceeds `chunkBudgetMs` (default ~14ms), keeping the tab responsive
 * during long exports without adding nested setTimeout(0) timer clamps.
 */
export async function precomputeAudioFramesAsync(
  monoPcm: Float32Array,
  sampleRate: number,
  startSec: number,
  endSec: number,
  fps: number,
  seedBpm = 120,
  options: AsyncAudioAnalysisOptions = {},
): Promise<OfflineAudioAnalysis> {
  ensureFftTables();

  const { signal, chunkBudgetMs = 14, onProgress } = options;
  const safeRate = Math.max(8000, sampleRate || 48000);
  const safeFps = Math.max(1, fps);
  const durationSec = Math.max(0.001, endSec - startSec);
  const totalFrames = Math.max(1, Math.round(durationSec * safeFps));
  const dtSec = 1 / safeFps;

  const hann = fftHann!;
  const re = new Float32Array(OFFLINE_FFT_SIZE);
  const im = new Float32Array(OFFLINE_FFT_SIZE);
  const invN = 1 / OFFLINE_FFT_SIZE;

  const binBacking = new Uint8Array(totalFrames * OFFLINE_BIN_COUNT);
  const reactor = new AudioReactor(OFFLINE_BIN_COUNT, seedBpm);
  const frames: OfflineAudioFrame[] = new Array(totalFrames);

  let sliceStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

  for (let i = 0; i < totalFrames; i++) {
    if (signal?.aborted) {
      throw new DOMException('Export cancelled by user.', 'AbortError');
    }

    const localTimeSec = i / safeFps;
    const trackTimeSec = startSec + localTimeSec;
    const centerSample = Math.round(trackTimeSec * safeRate);
    const winStart = centerSample - (OFFLINE_FFT_SIZE >> 1);

    for (let k = 0; k < OFFLINE_FFT_SIZE; k++) {
      const idx = winStart + k;
      const sample = idx >= 0 && idx < monoPcm.length ? monoPcm[idx] : 0;
      re[k] = sample * hann[k];
      im[k] = 0;
    }

    runFftInPlace(re, im);

    const freqSlice = binBacking.subarray(i * OFFLINE_BIN_COUNT, (i + 1) * OFFLINE_BIN_COUNT);
    for (let b = 0; b < OFFLINE_BIN_COUNT; b++) {
      const mag = Math.hypot(re[b], im[b]) * invN;
      const db = mag > 1e-10 ? 20 * Math.log10(mag) : MIN_DB;
      const norm = (db - MIN_DB) * INV_DB_RANGE;
      freqSlice[b] = norm <= 0 ? 0 : norm >= 1 ? 255 : Math.round(norm * 255);
    }

    const nowMs = localTimeSec * 1000;
    const snap = reactor.processFrame(freqSlice, safeRate, dtSec, nowMs, true);

    frames[i] = {
      frameIndex: i,
      localTimeSec,
      freqData: freqSlice,
      sub: snap.sub,
      lowMid: snap.lowMid,
      highMid: snap.highMid,
      air: snap.air,
      energy: snap.energy,
      energyDelta: snap.energyDelta,
      transient: snap.transient,
      beatPulse: snap.beatPulse,
      dropEnergy: snap.dropEnergy,
      isBeat: snap.isBeat,
      isDrop: snap.isDrop,
      bpm: snap.bpm,
      agcGain: snap.agcGain,
    };

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (i === totalFrames - 1 || now - sliceStartMs >= chunkBudgetMs) {
      onProgress?.((i + 1) / totalFrames, i + 1, totalFrames);
      if (i < totalFrames - 1) {
        await microYield();
        sliceStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      }
    }
  }

  return {
    totalFrames,
    fps: safeFps,
    startSec,
    endSec,
    durationSec,
    frames,
  };
}

/**
 * Decodes an uploaded audio `File` into an `AudioBuffer` cleanly without leaving
 * lingering `AudioContext` instances behind.
 */
export async function decodeAudioFileToBuffer(file: File): Promise<AudioBuffer> {
  const arrayBuffer = await file.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    return await ctx.decodeAudioData(arrayBuffer);
  } finally {
    ctx.close().catch(() => {});
  }
}

/**
 * Extracts planar Float32Array channel data from an `AudioBuffer`.
 */
export function extractAudioBufferChannels(buffer: AudioBuffer): Float32Array[] {
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }
  return channels;
}

