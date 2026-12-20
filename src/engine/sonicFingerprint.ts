import { computeWaveformPeaks } from './audioMath';

export type SongSectionKind = 'intro' | 'build' | 'drop' | 'breakdown' | 'outro';

export interface SongSection {
  kind: SongSectionKind;
  startSec: number;
  endSec: number;
  energy: number; // 0..1 average normalized energy
}

export interface SonicFingerprint {
  duration: number;
  sampleRate: number;
  estimatedBpm: number;
  spectralCentroid: number; // 0 (dark/subby) .. 1 (bright/airy)
  bassToTrebleRatio: number; // >1 bass-heavy, <1 treble-heavy
  dynamicRangeDb: number; // crest factor proxy in dB
  transientDensity: number; // detected onsets per second
  dropTimestamps: number[]; // key peak/drop moments in seconds
  sections: SongSection[];
  energyCurve: number[]; // 24 normalized points (0..1)
  waveformPeaks: number[]; // 96 normalized peaks for scrub UI
}

/**
 * Pure PCM analyzer that extracts a compact sonic fingerprint from mono Float32Array samples.
 * Safe to run in both browser (after AudioContext.decodeAudioData) and Node unit tests.
 */
export function analyzePcmFingerprint(
  channelData: Float32Array,
  sampleRate: number,
): SonicFingerprint {
  const safeRate = Math.max(8000, sampleRate || 44100);
  const len = channelData.length;
  const duration = len / safeRate;

  if (len === 0 || duration < 0.05) {
    return {
      duration: 0,
      sampleRate: safeRate,
      estimatedBpm: 120,
      spectralCentroid: 0.45,
      bassToTrebleRatio: 1.2,
      dynamicRangeDb: 8,
      transientDensity: 1.5,
      dropTimestamps: [],
      sections: [{ kind: 'intro', startSec: 0, endSec: 0, energy: 0.5 }],
      energyCurve: new Array(24).fill(0.5),
      waveformPeaks: new Array(96).fill(0.2),
    };
  }

  // Analyze in ~50ms hops for energy envelope, low-pass (bass) vs high-diff (treble), and ZCR
  const hopSize = Math.max(128, Math.floor(safeRate * 0.05));
  const frameCount = Math.max(1, Math.floor(len / hopSize));
  const rmsEnv = new Float32Array(frameCount);
  const bassEnv = new Float32Array(frameCount);
  const trebleEnv = new Float32Array(frameCount);

  // One-pole lowpass coefficient around ~180 Hz
  const lpAlpha = 1 - Math.exp((-2 * Math.PI * 180) / safeRate);
  let lpState = 0;

  let peakAbs = 0;
  let sumSq = 0;
  let zeroCrossings = 0;
  let totalBass = 0;
  let totalTreble = 0;

  // Subsample stride inside very long files to stay instant (<50ms)
  const sampleStride = duration > 240 ? 4 : duration > 90 ? 2 : 1;

  for (let f = 0; f < frameCount; f++) {
    const start = f * hopSize;
    const end = Math.min(len, start + hopSize);
    let fSq = 0;
    let fBassSq = 0;
    let fTrebSq = 0;
    let prev = channelData[start] || 0;
    let count = 0;

    for (let i = start; i < end; i += sampleStride) {
      const s = channelData[i];
      const abs = Math.abs(s);
      if (abs > peakAbs) peakAbs = abs;
      fSq += s * s;

      // Simple one-pole split for bass vs high-frequency residual energy
      lpState += lpAlpha * (s - lpState);
      const hi = s - lpState;
      fBassSq += lpState * lpState;
      fTrebSq += hi * hi;

      if ((s >= 0 && prev < 0) || (s < 0 && prev >= 0)) {
        zeroCrossings++;
      }
      prev = s;
      count++;
    }

    const inv = count > 0 ? 1 / count : 1;
    rmsEnv[f] = Math.sqrt(fSq * inv);
    bassEnv[f] = Math.sqrt(fBassSq * inv);
    trebleEnv[f] = Math.sqrt(fTrebSq * inv);
    sumSq += fSq;
    totalBass += bassEnv[f];
    totalTreble += trebleEnv[f];
  }

  const totalSamplesProcessed = Math.max(1, Math.floor(len / sampleStride));
  const overallRms = Math.sqrt(sumSq / totalSamplesProcessed);
  const dynamicRangeDb = Number(
    Math.max(1, Math.min(36, 20 * Math.log10(Math.max(0.001, peakAbs) / Math.max(0.0005, overallRms)))).toFixed(1),
  );

  // Normalize RMS envelope
  let maxRms = 0.0001;
  for (let i = 0; i < frameCount; i++) {
    if (rmsEnv[i] > maxRms) maxRms = rmsEnv[i];
  }
  const normEnv = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    normEnv[i] = rmsEnv[i] / maxRms;
  }

  // Zero-crossing rate normalized against ~4.5 kHz effective brightness ceiling
  const effectiveDuration = Math.max(0.05, duration);
  const zcrPerSec = zeroCrossings / effectiveDuration;
  const spectralCentroid = Number(
    Math.max(0.05, Math.min(0.98, zcrPerSec / 3800)).toFixed(2),
  );

  const bassToTrebleRatio = Number(
    Math.max(0.15, Math.min(6.0, totalBass / Math.max(0.0001, totalTreble))).toFixed(2),
  );

  // Onset / transient detection from positive energy flux
  const onsetsSec: number[] = [];
  let rolling = normEnv[0] || 0;
  let lastOnsetFrame = -6;
  const minOnsetGapFrames = Math.max(3, Math.floor(0.22 / (hopSize / safeRate)));

  for (let i = 1; i < frameCount; i++) {
    const flux = normEnv[i] - normEnv[i - 1];
    const bassFlux = (bassEnv[i] - bassEnv[i - 1]) / maxRms;
    if (
      i - lastOnsetFrame >= minOnsetGapFrames &&
      normEnv[i] > 0.28 &&
      (flux > 0.14 || bassFlux > 0.11) &&
      normEnv[i] > rolling * 1.12
    ) {
      onsetsSec.push((i * hopSize) / safeRate);
      lastOnsetFrame = i;
    }
    rolling = rolling * 0.9 + normEnv[i] * 0.1;
  }

  const transientDensity = Number(Math.max(0.1, Math.min(12, onsetsSec.length / effectiveDuration)).toFixed(2));

  // Estimate BPM from inter-onset interval histogram folded into 75..165 BPM
  const bpmBins = new Float32Array(180);
  for (let i = 0; i < onsetsSec.length; i++) {
    for (let j = i + 1; j < Math.min(onsetsSec.length, i + 6); j++) {
      const dt = onsetsSec[j] - onsetsSec[i];
      if (dt < 0.25 || dt > 1.8) continue;
      let bpm = 60 / dt;
      while (bpm < 78) bpm *= 2;
      while (bpm > 165) bpm /= 2;
      const idx = Math.round(bpm);
      if (idx >= 70 && idx < 175) {
        bpmBins[idx] += 1;
        bpmBins[idx - 1] += 0.4;
        bpmBins[idx + 1] += 0.4;
      }
    }
  }
  let bestBpm = 120;
  let bestScore = 0;
  for (let b = 78; b <= 165; b++) {
    if (bpmBins[b] > bestScore) {
      bestScore = bpmBins[b];
      bestBpm = b;
    }
  }

  // Compact 24-bucket energy curve
  const energyCurve: number[] = [];
  const bucketFrames = Math.max(1, Math.floor(frameCount / 24));
  for (let b = 0; b < 24; b++) {
    const start = b * bucketFrames;
    const end = b === 23 ? frameCount : Math.min(frameCount, start + bucketFrames);
    let sum = 0;
    let cnt = 0;
    for (let i = start; i < end; i++) {
      sum += normEnv[i];
      cnt++;
    }
    energyCurve.push(Number((cnt > 0 ? sum / cnt : 0.4).toFixed(2)));
  }

  // Detect major peak/drop timestamps using upward step between 2-second windows
  const dropTimestamps: number[] = [];
  const winFrames = Math.max(4, Math.floor(2.0 / (hopSize / safeRate)));
  let lastDropSec = -10;
  for (let i = winFrames; i < frameCount - winFrames; i += Math.max(2, Math.floor(winFrames * 0.25))) {
    let prevAvg = 0;
    let nextAvg = 0;
    for (let k = 0; k < winFrames; k++) {
      prevAvg += normEnv[i - winFrames + k];
      nextAvg += normEnv[i + k];
    }
    prevAvg /= winFrames;
    nextAvg /= winFrames;
    const sec = (i * hopSize) / safeRate;
    if (nextAvg > 0.52 && nextAvg - prevAvg > 0.14 && sec - lastDropSec >= 6.0) {
      dropTimestamps.push(Number(sec.toFixed(1)));
      lastDropSec = sec;
      if (dropTimestamps.length >= 6) break;
    }
  }

  // Fallback peak pick for short tracks with flat energy
  if (dropTimestamps.length === 0 && duration > 4) {
    let peakIdx = 0;
    for (let i = 1; i < energyCurve.length - 1; i++) {
      if (energyCurve[i] > energyCurve[peakIdx]) peakIdx = i;
    }
    dropTimestamps.push(Number((((peakIdx + 0.5) / 24) * duration).toFixed(1)));
  }

  // Segment song into coherent choreography sections (intro, build, drop, breakdown, outro)
  const sections = buildSectionsFromCurve(energyCurve, duration);
  const waveformPeaks = computeWaveformPeaks(channelData, 96);

  return {
    duration: Number(duration.toFixed(2)),
    sampleRate: safeRate,
    estimatedBpm: bestBpm,
    spectralCentroid,
    bassToTrebleRatio,
    dynamicRangeDb,
    transientDensity,
    dropTimestamps,
    sections,
    energyCurve,
    waveformPeaks,
  };
}

function buildSectionsFromCurve(energyCurve: number[], duration: number): SongSection[] {
  const count = energyCurve.length;
  const avg = energyCurve.reduce((a, b) => a + b, 0) / Math.max(1, count);
  const peak = Math.max(0.01, ...energyCurve);
  const segDur = duration / count;

  const classify = (e: number, prevE: number, idx: number): SongSectionKind => {
    if (idx <= 1 && e < avg * 1.08) return 'intro';
    if (idx >= count - 2 && e < avg * 1.08) return 'outro';
    if (e >= Math.max(peak * 0.72, avg * 1.12)) return 'drop';
    if (e - prevE > Math.max(0.04, peak * 0.14) && e >= avg * 0.72) return 'build';
    return 'breakdown';
  };

  const raw: SongSection[] = [];
  for (let i = 0; i < count; i++) {
    const prevE = i > 0 ? energyCurve[i - 1] : energyCurve[0];
    const kind = classify(energyCurve[i], prevE, i);
    const startSec = Number((i * segDur).toFixed(2));
    const endSec = Number(((i + 1) * segDur).toFixed(2));

    const prev = raw[raw.length - 1];
    if (prev && prev.kind === kind) {
      prev.endSec = endSec;
      prev.energy = Number(((prev.energy + energyCurve[i]) * 0.5).toFixed(2));
    } else {
      raw.push({ kind, startSec, endSec, energy: energyCurve[i] });
    }
  }

  return raw.slice(0, 12);
}

/**
 * Decodes an uploaded browser File via Web Audio API and extracts its sonic fingerprint.
 */
export async function extractFingerprintFromFile(
  file: File,
  audioCtx?: AudioContext,
): Promise<{ fingerprint: SonicFingerprint; audioBuffer: AudioBuffer }> {
  const arrayBuffer = await file.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = audioCtx ?? new AudioCtx();
  const ownsCtx = !audioCtx;
  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const mono = mixToMono(audioBuffer);
    const fingerprint = analyzePcmFingerprint(mono, audioBuffer.sampleRate);
    return { fingerprint, audioBuffer };
  } finally {
    if (ownsCtx) {
      await ctx.close().catch(() => {});
    }
  }
}

function mixToMono(buffer: AudioBuffer): Float32Array {
  const channels = buffer.numberOfChannels;
  const len = buffer.length;
  if (channels === 1) return buffer.getChannelData(0);
  const out = new Float32Array(len);
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.getChannelData(1);
  for (let i = 0; i < len; i++) {
    out[i] = (ch0[i] + ch1[i]) * 0.5;
  }
  return out;
}
