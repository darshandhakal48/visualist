import type { CutSensitivity } from './presets';

export interface AudioBands {
  subBass: number; // 20-120 Hz, normalized 0..1
  mid: number; // 250-2000 Hz, normalized 0..1
  high: number; // 4000-16000 Hz, normalized 0..1
  energy: number; // weighted overall energy 0..1
  energyDelta: number; // positive transient spike above rolling average 0..1
  isBeat: boolean;
  isDrop: boolean;
  bpm: number;
  // Extended 5-band routing for composable Visual Genome layers
  sub: number; // 20-90 Hz
  lowMid: number; // 90-420 Hz
  highMid: number; // 420-3200 Hz
  air: number; // 3200-16000 Hz
  transient: number; // sharp positive onset pulse
}

export interface BeatDetectorState {
  rollingBass: number;
  rollingEnergy: number;
  lastBeatMs: number;
  lastDropMs: number;
  beatIntervalsMs: number[];
  bpm: number;
}

export function createBeatDetectorState(initialBpm = 122): BeatDetectorState {
  return {
    rollingBass: 0.15,
    rollingEnergy: 0.15,
    lastBeatMs: -1000,
    lastDropMs: -5000,
    beatIntervalsMs: [],
    bpm: initialBpm,
  };
}

export function smoothValue(current: number, target: number, attack: number, release: number): number {
  const factor = target > current ? attack : release;
  return current + (target - current) * Math.max(0, Math.min(1, factor));
}

function bandAverage(bins: Uint8Array, startHz: number, endHz: number, sampleRate: number): number {
  const binCount = bins.length;
  if (binCount === 0 || sampleRate <= 0) return 0;
  const nyquist = sampleRate / 2;
  const startIdx = Math.max(0, Math.floor((startHz / nyquist) * binCount));
  const endIdx = Math.min(binCount - 1, Math.ceil((endHz / nyquist) * binCount));
  if (endIdx < startIdx) return 0;

  let sum = 0;
  let count = 0;
  for (let i = startIdx; i <= endIdx; i++) {
    sum += bins[i];
    count++;
  }
  return count > 0 ? sum / (count * 255) : 0;
}

/**
 * Extracts perceptual subBass (20-120 Hz), mid (250-2000 Hz), and high (4000-16000 Hz)
 * energy values from an AnalyserNode frequency bin buffer (fftSize 2048 -> 1024 bins).
 */
export function extractAudioBands(
  frequencyData: Uint8Array,
  sampleRate = 48000,
): { subBass: number; mid: number; high: number; energy: number } {
  const rawSub = bandAverage(frequencyData, 20, 120, sampleRate);
  const rawMid = bandAverage(frequencyData, 250, 2000, sampleRate);
  const rawHigh = bandAverage(frequencyData, 4000, 16000, sampleRate);

  // Subtle perceptual curve so quiet studio tracks still look responsive without clipping
  const subBass = Math.min(1, Math.pow(rawSub * 1.18, 1.12));
  const mid = Math.min(1, Math.pow(rawMid * 1.38, 1.05));
  const high = Math.min(1, Math.pow(rawHigh * 1.75, 1.02));
  const energy = Math.min(1, subBass * 0.52 + mid * 0.31 + high * 0.17);

  return { subBass, mid, high, energy };
}

/**
 * Splits FFT bins into five musical routing bands used by composable Visual Genome layers
 * and real-time audio-to-color choreography.
 */
export function extractFiveBands(
  frequencyData: Uint8Array,
  sampleRate = 48000,
): { sub: number; lowMid: number; highMid: number; air: number } {
  const sub = Math.min(1, Math.pow(bandAverage(frequencyData, 20, 95, sampleRate) * 1.18, 1.12));
  const lowMid = Math.min(1, Math.pow(bandAverage(frequencyData, 95, 420, sampleRate) * 1.28, 1.08));
  const highMid = Math.min(1, Math.pow(bandAverage(frequencyData, 420, 3200, sampleRate) * 1.48, 1.04));
  const air = Math.min(1, Math.pow(bandAverage(frequencyData, 3200, 16000, sampleRate) * 1.85, 1.02));
  return { sub, lowMid, highMid, air };
}

function getThresholds(sensitivity: CutSensitivity): {
  beatMultiplier: number;
  beatDeltaMin: number;
  beatCooldownMs: number;
  dropMultiplier: number;
  dropDeltaMin: number;
  dropCooldownMs: number;
} {
  switch (sensitivity) {
    case 'high':
      return {
        beatMultiplier: 1.16,
        beatDeltaMin: 0.08,
        beatCooldownMs: 240,
        dropMultiplier: 1.38,
        dropDeltaMin: 0.18,
        dropCooldownMs: 2800,
      };
    case 'low':
      return {
        beatMultiplier: 1.34,
        beatDeltaMin: 0.16,
        beatCooldownMs: 360,
        dropMultiplier: 1.62,
        dropDeltaMin: 0.28,
        dropCooldownMs: 6500,
      };
    case 'medium':
    default:
      return {
        beatMultiplier: 1.24,
        beatDeltaMin: 0.12,
        beatCooldownMs: 280,
        dropMultiplier: 1.48,
        dropDeltaMin: 0.22,
        dropCooldownMs: 4200,
      };
  }
}

/**
 * Pure adaptive beat and drop detector. Updates state in place and returns
 * transient metrics including energyDelta, isBeat, isDrop, and estimated BPM.
 */
export function updateBeatDetector(
  state: BeatDetectorState,
  subBass: number,
  energy: number,
  nowMs: number,
  sensitivity: CutSensitivity = 'medium',
): { energyDelta: number; isBeat: boolean; isDrop: boolean; bpm: number } {
  const th = getThresholds(sensitivity);

  const bassDelta = Math.max(0, subBass - state.rollingBass);
  const energyDelta = Math.min(1, Math.max(0, (energy - state.rollingEnergy) * 2.2));

  const sinceBeat = nowMs - state.lastBeatMs;
  const isBeat =
    sinceBeat >= th.beatCooldownMs &&
    subBass > 0.28 &&
    subBass > state.rollingBass * th.beatMultiplier &&
    bassDelta >= th.beatDeltaMin;

  if (isBeat) {
    if (state.lastBeatMs > 0 && sinceBeat >= 270 && sinceBeat <= 1200) {
      state.beatIntervalsMs.push(sinceBeat);
      if (state.beatIntervalsMs.length > 10) {
        state.beatIntervalsMs.shift();
      }
      const sorted = [...state.beatIntervalsMs].sort((a, b) => a - b);
      const medianMs = sorted[Math.floor(sorted.length / 2)];
      let estBpm = 60000 / medianMs;
      while (estBpm < 75) estBpm *= 2;
      while (estBpm > 175) estBpm /= 2;
      state.bpm = Math.round(estBpm);
    }
    state.lastBeatMs = nowMs;
  }

  const sinceDrop = nowMs - state.lastDropMs;
  const isDrop =
    sinceDrop >= th.dropCooldownMs &&
    energy > 0.5 &&
    energy > state.rollingEnergy * th.dropMultiplier &&
    energyDelta >= th.dropDeltaMin;

  if (isDrop) {
    state.lastDropMs = nowMs;
  }

  // Slowly track rolling baseline so drops stay punchy
  state.rollingBass = state.rollingBass * 0.94 + subBass * 0.06;
  state.rollingEnergy = state.rollingEnergy * 0.955 + energy * 0.045;

  return { energyDelta, isBeat, isDrop, bpm: state.bpm };
}

/**
 * Generates normalized waveform peak bars (0.08..1.0) from raw audio channel PCM data.
 */
export function computeWaveformPeaks(channelData: Float32Array, barCount = 96): number[] {
  if (barCount <= 0) return [];
  if (channelData.length === 0) return new Array(barCount).fill(0.12);

  const blockSize = Math.max(1, Math.floor(channelData.length / barCount));
  const rawPeaks: number[] = [];
  let maxPeak = 0.001;

  for (let i = 0; i < barCount; i++) {
    const start = i * blockSize;
    const end = Math.min(channelData.length, start + blockSize);
    let peak = 0;
    const step = Math.max(1, Math.floor((end - start) / 128));
    for (let j = start; j < end; j += step) {
      const abs = Math.abs(channelData[j]);
      if (abs > peak) peak = abs;
    }
    rawPeaks.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  return rawPeaks.map((p) => Math.max(0.08, Math.min(1, p / maxPeak)));
}

/**
 * Deterministic synthetic audio frame at 122 BPM so the visualizer looks vibrant
 * immediately on first paint before the user unlocks Web Audio or uploads a track.
 */
export function synthesizeDemoTelemetry(
  elapsedSec: number,
  outFreq: Uint8Array,
  outTime: Uint8Array,
): { subBass: number; mid: number; high: number; energy: number } {
  const bpm = 122;
  const beatDur = 60 / bpm;
  const beatPhase = (elapsedSec % beatDur) / beatDur;
  const barIndex = Math.floor(elapsedSec / (beatDur * 4));
  const sectionPhase = barIndex % 16; // 16-bar musical arc

  const isBuild = sectionPhase >= 6 && sectionPhase < 8;
  const isDrop = sectionPhase >= 8 && sectionPhase < 14;
  const intensity = isDrop ? 1.0 : isBuild ? 0.65 + (sectionPhase - 6) * 0.16 : 0.72;

  // Kick envelope on quarter notes
  const kickEnv = Math.exp(-beatPhase * 6.8) * intensity;
  const subBass = Math.min(1, kickEnv * 0.88 + 0.08 * (0.5 + 0.5 * Math.sin(elapsedSec * 1.9)));

  // Offbeat synth chord swell & snare on beats 2 & 4
  const beatInBar = Math.floor((elapsedSec / beatDur) % 4);
  const snareEnv = (beatInBar === 1 || beatInBar === 3) ? Math.exp(-beatPhase * 9.5) * 0.55 : 0;
  const offbeatPhase = ((elapsedSec + beatDur * 0.5) % beatDur) / beatDur;
  const sidechainPad = Math.min(1, Math.pow(offbeatPhase, 0.55)) * (isDrop ? 0.62 : 0.44);
  const mid = Math.min(1, sidechainPad + snareEnv * 0.48 + 0.12 * Math.sin(elapsedSec * 3.1));

  // Crisp 16th-note hi-hat groove
  const sixteenthPhase = (elapsedSec % (beatDur * 0.25)) / (beatDur * 0.25);
  const hatAccent = Math.floor(elapsedSec / (beatDur * 0.25)) % 2 === 1 ? 1.0 : 0.52;
  const high = Math.min(1, Math.exp(-sixteenthPhase * 11) * hatAccent * (isDrop ? 0.82 : 0.52) + (isBuild ? 0.24 : 0));

  // Populate FFT frequency bins organically
  const n = outFreq.length;
  for (let i = 0; i < n; i++) {
    const f = i / n;
    let val = 0;
    if (f < 0.04) {
      val = subBass * (1 - f * 12) * 255;
    } else if (f < 0.22) {
      const wave = 0.5 + 0.5 * Math.sin(i * 0.42 + elapsedSec * 5.2);
      val = (mid * 0.72 + subBass * 0.22) * (0.62 + 0.38 * wave) * 235;
    } else {
      const shimmer = 0.5 + 0.5 * Math.cos(i * 0.9 - elapsedSec * 14.0);
      val = high * (1 - f * 0.58) * (0.45 + 0.55 * shimmer) * 215;
    }
    outFreq[i] = Math.max(0, Math.min(255, Math.round(val)));
  }

  // Populate time-domain waveform
  const m = outTime.length;
  for (let i = 0; i < m; i++) {
    const x = i / m;
    const carrier =
      Math.sin(x * Math.PI * 6 + elapsedSec * 11.5) * subBass * 0.52 +
      Math.sin(x * Math.PI * 18 - elapsedSec * 19.0) * mid * 0.28 +
      Math.sin(x * Math.PI * 42 + elapsedSec * 29.0) * high * 0.14;
    outTime[i] = Math.max(0, Math.min(255, Math.round(128 + carrier * 112)));
  }

  const energy = Math.min(1, subBass * 0.52 + mid * 0.31 + high * 0.17);
  return { subBass, mid, high, energy };
}
