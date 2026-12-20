/**
 * Zero-allocation, AGC-normalized real-time audio reactivity engine.
 * Extracts 4 perceptual bands (sub 20-120Hz, lowMid 120-500Hz, highMid 500-4kHz, air 4k-16kHz),
 * spectral-flux onset transients, beat impulses, and drop energy without per-frame heap churn.
 */

export interface ReactorSnapshot {
  sub: number;
  lowMid: number;
  highMid: number;
  air: number;
  energy: number;
  energyDelta: number;
  transient: number;
  beatPulse: number;
  dropEnergy: number;
  isBeat: boolean;
  isDrop: boolean;
  bpm: number;
  agcGain: number;
}

export class AudioReactor {
  private prevMags: Float32Array;
  private readonly out: ReactorSnapshot;

  // AGC rolling peak envelope so quiet acoustic tracks and hot masters react identically
  private agcPeak = 0.18;
  private fluxAvg = 0.04;
  private fluxVar = 0.01;
  private lastBeatMs = -1000;
  private lastDropMs = -5000;
  private lastEnergy = 0;

  // Lightweight fixed-size circular buffer for inter-onset BPM tracking
  private readonly beatIntervals = new Float32Array(8);
  private intervalIdx = 0;
  private intervalCount = 0;
  private bpm = 120;

  // Cached bin boundaries derived only when sampleRate/fftBins changes
  private cachedRate = 0;
  private cachedBins = 0;
  private bSubStart = 1;
  private bSubEnd = 6;
  private bLowMidEnd = 24;
  private bHighMidEnd = 186;
  private bAirEnd = 744;

  constructor(maxBins = 1024, initialBpm = 120) {
    this.prevMags = new Float32Array(maxBins);
    this.bpm = Math.max(68, Math.min(180, initialBpm || 120));
    this.out = {
      sub: 0,
      lowMid: 0,
      highMid: 0,
      air: 0,
      energy: 0,
      energyDelta: 0,
      transient: 0,
      beatPulse: 0,
      dropEnergy: 0,
      isBeat: false,
      isDrop: false,
      bpm: this.bpm,
      agcGain: 1,
    };
  }

  private updateBinBounds(sampleRate: number, binCount: number): void {
    if (sampleRate === this.cachedRate && binCount === this.cachedBins) return;
    this.cachedRate = sampleRate;
    this.cachedBins = binCount;
    const nyquist = Math.max(1000, sampleRate * 0.5);
    const hzToBin = (hz: number) =>
      Math.max(1, Math.min(binCount - 1, Math.round((hz / nyquist) * binCount)));

    this.bSubStart = hzToBin(20);
    this.bSubEnd = Math.max(this.bSubStart + 1, hzToBin(120));
    this.bLowMidEnd = Math.max(this.bSubEnd + 1, hzToBin(500));
    this.bHighMidEnd = Math.max(this.bLowMidEnd + 1, hzToBin(4000));
    this.bAirEnd = Math.max(this.bHighMidEnd + 1, hzToBin(16000));

    if (this.prevMags.length < binCount) {
      this.prevMags = new Float32Array(binCount);
    }
  }

  reset(seedBpm?: number): void {
    this.prevMags.fill(0);
    this.agcPeak = 0.18;
    this.fluxAvg = 0.04;
    this.fluxVar = 0.01;
    this.lastBeatMs = -1000;
    this.lastDropMs = -5000;
    this.lastEnergy = 0;
    this.intervalIdx = 0;
    this.intervalCount = 0;
    if (seedBpm && Number.isFinite(seedBpm)) {
      this.bpm = Math.max(68, Math.min(180, seedBpm));
    }
    this.out.sub = 0;
    this.out.lowMid = 0;
    this.out.highMid = 0;
    this.out.air = 0;
    this.out.energy = 0;
    this.out.energyDelta = 0;
    this.out.transient = 0;
    this.out.beatPulse = 0;
    this.out.dropEnergy = 0;
    this.out.isBeat = false;
    this.out.isDrop = false;
    this.out.bpm = this.bpm;
    this.out.agcGain = 1;
  }

  /**
   * Processes one raw FFT frame (0..255 byte magnitudes) with AGC, asymmetric attack/release,
   * and spectral flux onset detection. Returns a reused mutable snapshot (zero allocations).
   */
  processFrame(
    freqData: Uint8Array,
    sampleRate: number,
    dtSec: number,
    nowMs: number,
    isPlaying: boolean,
  ): ReactorSnapshot {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    const bins = freqData.length;
    const o = this.out;

    if (!isPlaying || bins === 0) {
      const decay = Math.pow(0.02, dt);
      o.sub *= decay;
      o.lowMid *= decay;
      o.highMid *= decay;
      o.air *= decay;
      o.energy *= decay;
      o.transient *= decay;
      o.beatPulse *= Math.pow(0.008, dt);
      o.dropEnergy *= Math.pow(0.04, dt);
      o.energyDelta = 0;
      o.isBeat = false;
      o.isDrop = false;
      return o;
    }

    this.updateBinBounds(sampleRate, bins);

    let subSum = 0;
    let subCnt = 0;
    let lmSum = 0;
    let lmCnt = 0;
    let hmSum = 0;
    let hmCnt = 0;
    let airSum = 0;
    let airCnt = 0;
    let posFlux = 0;
    let fluxCnt = 0;
    let subFlux = 0;

    const inv255 = 1 / 255;
    const limit = Math.min(bins, this.bAirEnd);

    for (let i = this.bSubStart; i < limit; i++) {
      const mag = freqData[i] * inv255;
      const diff = mag - this.prevMags[i];
      this.prevMags[i] = mag;

      if (i <= this.bSubEnd) {
        subSum += mag;
        subCnt++;
        if (diff > 0) subFlux += diff;
      } else if (i <= this.bLowMidEnd) {
        lmSum += mag;
        lmCnt++;
      } else if (i <= this.bHighMidEnd) {
        hmSum += mag;
        hmCnt++;
      } else {
        airSum += mag;
        airCnt++;
      }

      if (diff > 0) {
        // Weight low-to-mid transients slightly more for rhythmic kick/snare lock
        posFlux += i <= this.bLowMidEnd ? diff * 1.45 : diff * 0.85;
      }
      fluxCnt++;
    }

    const rawSub = subCnt > 0 ? subSum / subCnt : 0;
    const rawLm = lmCnt > 0 ? lmSum / lmCnt : 0;
    const rawHm = hmCnt > 0 ? hmSum / hmCnt : 0;
    const rawAir = airCnt > 0 ? airSum / airCnt : 0;
    const framePeak = Math.max(rawSub, rawLm, rawHm, rawAir * 1.15);

    // Automatic Gain Control (AGC): fast upward lift on peaks, gentle release for quiet sections
    // Skip releasing during near-silence so background noise floor is never amplified
    if (framePeak > this.agcPeak) {
      this.agcPeak = this.agcPeak + (framePeak - this.agcPeak) * Math.min(1, dt * 6.5);
    } else if (framePeak > 0.015) {
      this.agcPeak = Math.max(0.10, this.agcPeak * Math.pow(0.52, dt));
    }
    const agcGain = framePeak <= 0.015 ? 1 : Math.min(5.5, 0.9 / Math.max(0.10, this.agcPeak));
    o.agcGain = agcGain;

    const nSub = Math.min(1, rawSub * agcGain);
    const nLm = Math.min(1, rawLm * agcGain);
    const nHm = Math.min(1, rawHm * agcGain);
    const nAir = Math.min(1, rawAir * agcGain * 1.18);
    const energy = Math.min(1, nSub * 0.38 + nLm * 0.28 + nHm * 0.2 + nAir * 0.14);

    // Decoupled fast-attack / tuned-release smoothing (snappy kicks, lush tails)
    const stepEnv = (cur: number, target: number, atkRate: number, relRate: number): number => {
      const rate = target > cur ? atkRate : relRate;
      const k = 1 - Math.exp(-rate * dt);
      return cur + (target - cur) * k;
    };

    o.sub = stepEnv(o.sub, nSub, 34, 6.2);
    o.lowMid = stepEnv(o.lowMid, nLm, 22, 5.4);
    o.highMid = stepEnv(o.highMid, nHm, 24, 6.0);
    o.air = stepEnv(o.air, nAir, 28, 7.6);
    o.energyDelta = energy - this.lastEnergy;
    this.lastEnergy = energy;
    o.energy = stepEnv(o.energy, energy, 20, 4.8);

    // Normalized spectral flux onset & beat/drop detection
    const flux = (fluxCnt > 0 ? posFlux / fluxCnt : 0) * agcGain;
    const kickFlux = (subCnt > 0 ? subFlux / subCnt : 0) * agcGain;
    const fluxMetric = flux * 0.45 + kickFlux * 0.95;

    this.fluxAvg = this.fluxAvg * 0.92 + fluxMetric * 0.08;
    const deviation = Math.abs(fluxMetric - this.fluxAvg);
    this.fluxVar = this.fluxVar * 0.9 + deviation * 0.1;
    const adaptiveThresh = Math.max(0.055, this.fluxAvg + this.fluxVar * 1.55);

    const minBeatCooldownMs = 210;
    const sinceBeat = nowMs - this.lastBeatMs;
    const isBeat =
      sinceBeat >= minBeatCooldownMs &&
      nSub > 0.24 &&
      (fluxMetric > adaptiveThresh || (o.energyDelta > 0.16 && nSub > 0.45));

    const sinceDrop = nowMs - this.lastDropMs;
    const isDrop =
      sinceDrop >= 2600 &&
      o.energy > 0.56 &&
      (o.energyDelta > 0.2 || (isBeat && nSub > 0.8 && fluxMetric > adaptiveThresh * 1.38));

    if (isBeat) {
      if (this.lastBeatMs > 0 && sinceBeat >= 280 && sinceBeat <= 1250) {
        this.beatIntervals[this.intervalIdx] = sinceBeat;
        this.intervalIdx = (this.intervalIdx + 1) % this.beatIntervals.length;
        this.intervalCount = Math.min(this.beatIntervals.length, this.intervalCount + 1);

        let sum = 0;
        for (let i = 0; i < this.intervalCount; i++) sum += this.beatIntervals[i];
        const avgMs = sum / Math.max(1, this.intervalCount);
        const estBpm = 60000 / Math.max(250, avgMs);
        if (estBpm >= 72 && estBpm <= 178) {
          this.bpm = this.bpm * 0.72 + estBpm * 0.28;
        }
      }
      this.lastBeatMs = nowMs;
      o.beatPulse = 1;
    } else {
      o.beatPulse = Math.max(0, o.beatPulse * Math.pow(0.008, dt));
    }

    if (isDrop) {
      this.lastDropMs = nowMs;
      o.dropEnergy = 1;
    } else {
      o.dropEnergy = Math.max(0, o.dropEnergy * Math.pow(0.06, dt));
    }

    o.transient = stepEnv(o.transient, Math.min(1, fluxMetric * 4.5), 42, 8.5);
    o.isBeat = isBeat;
    o.isDrop = isDrop;
    o.bpm = this.bpm;
    return o;
  }
}

/**
 * Computes deterministic playback time factoring in AudioContext clock continuity
 * so mobile browsers never freeze or jump right after backgrounding.
 */
export function resolveSyncedAudioTime(
  audioEl: HTMLAudioElement | null,
  fallbackElapsed: number,
  duration: number,
): number {
  if (audioEl && Number.isFinite(audioEl.currentTime)) {
    return duration > 0 ? Math.min(duration, Math.max(0, audioEl.currentTime)) : Math.max(0, audioEl.currentTime);
  }
  return duration > 0 ? fallbackElapsed % duration : fallbackElapsed;
}
