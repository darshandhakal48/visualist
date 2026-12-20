/**
 * Runtime deviceTier detection, 4-tier Preview Quality profiles (AUTO | LOW | MEDIUM | HIGH),
 * independent Export Quality profiles, and hysteresis-protected 60fps auto-scaling controller.
 */

export type DeviceTier = 'high' | 'mid' | 'low';
export type QualityMode = 'auto' | 'low' | 'medium' | 'high';
export type ResolvedQualityTier = 'low' | 'medium' | 'high';

export interface RenderProfile {
  tier: DeviceTier;
  mode: QualityMode;
  resolvedTier: ResolvedQualityTier;
  dprCap: number;
  resolutionScale: number; // Canvas pixel multiplier (relative to base aspect dims)
  shaderScale: number; // WebGL fluidField resolution multiplier (0.48..1.0)
  postScale: number; // Post-process ping-pong buffer scale (0.42..0.85)
  detailScale: number; // Particle/ridge/subdivision density multiplier (0.62..1.0)
  bloomEnabled: boolean;
  grainScale: number; // 0.65..1.0
  stepLevel: number; // 0 (high) | 1 (medium) | 2 (low)
}

export interface HardwareHints {
  cores?: number;
  memoryGb?: number;
  dpr?: number;
  isMobile?: boolean;
}

export function detectDeviceTier(hints?: HardwareHints): DeviceTier {
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
  const cores = hints?.cores ?? nav?.hardwareConcurrency ?? 4;
  const mem = hints?.memoryGb ?? nav?.deviceMemory;
  const dpr = hints?.dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  const isMobile =
    hints?.isMobile ??
    (typeof window !== 'undefined'
      ? Boolean(window.matchMedia?.('(pointer: coarse)').matches || /Mobi|Android|iPhone|iPad/i.test(nav?.userAgent || ''))
      : false);

  if (mem !== undefined && mem <= 3) return 'low';
  if (cores <= 2) return 'low';
  if (isMobile && (cores <= 4 || (mem !== undefined && mem <= 4))) return 'low';
  if (isMobile || cores <= 4 || (mem !== undefined && mem <= 6)) return 'mid';
  if (cores >= 8 && dpr >= 1) return 'high';
  return 'high';
}

export function resolveQualityLabel(mode: QualityMode, resolvedTier: ResolvedQualityTier): string {
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  if (mode === 'auto') return `Auto (${cap(resolvedTier)})`;
  return cap(mode);
}

export function computeRenderProfile(
  tier: DeviceTier,
  mode: QualityMode,
  autoStep = 0,
): RenderProfile {
  if (mode === 'high') {
    return {
      tier,
      mode,
      resolvedTier: 'high',
      dprCap: 2.0,
      resolutionScale: 1.0,
      shaderScale: 1.0, // Full-resolution GLSL shaders
      postScale: 0.78, // Crisp rich bloom & chromatic split
      detailScale: 1.0,
      bloomEnabled: true,
      grainScale: 1.0,
      stepLevel: 0,
    };
  }

  if (mode === 'medium') {
    return {
      tier,
      mode,
      resolvedTier: 'medium',
      dprCap: 1.5,
      resolutionScale: 0.94,
      shaderScale: 0.72,
      postScale: 0.56,
      detailScale: 0.84,
      bloomEnabled: true,
      grainScale: 0.88,
      stepLevel: 1,
    };
  }

  if (mode === 'low') {
    return {
      tier,
      mode,
      resolvedTier: 'low',
      dprCap: 1.0,
      resolutionScale: 0.78,
      shaderScale: 0.48,
      postScale: 0.45,
      detailScale: 0.62,
      bloomEnabled: true,
      grainScale: 0.7,
      stepLevel: 2,
    };
  }

  // AUTO mode: start at device's highest safe tier, step down smoothly if sustained <45 FPS
  const baseStep = tier === 'high' ? 0 : tier === 'mid' ? 1 : 2;
  const effectiveStep = Math.max(0, Math.min(2, Math.max(baseStep, autoStep)));

  if (effectiveStep === 0) {
    return {
      tier,
      mode,
      resolvedTier: 'high',
      dprCap: 2.0,
      resolutionScale: 1.0,
      shaderScale: 0.92,
      postScale: 0.7,
      detailScale: 1.0,
      bloomEnabled: true,
      grainScale: 1.0,
      stepLevel: 0,
    };
  }

  if (effectiveStep === 1) {
    return {
      tier,
      mode,
      resolvedTier: 'medium',
      dprCap: 1.5,
      resolutionScale: 0.92,
      shaderScale: 0.68,
      postScale: 0.52,
      detailScale: 0.82,
      bloomEnabled: true,
      grainScale: 0.85,
      stepLevel: 1,
    };
  }

  return {
    tier,
    mode,
    resolvedTier: 'low',
    dprCap: 1.0,
    resolutionScale: 0.78,
    shaderScale: 0.48,
    postScale: 0.42,
    detailScale: 0.64,
    bloomEnabled: true,
    grainScale: 0.7,
    stepLevel: 2,
  };
}

/**
 * Rolling FPS monitor with 30-frame startup benchmark fallback and 2-second hysteresis
 * so AUTO steps down smoothly under sustained <45 FPS load without oscillating.
 * Explicit LOW / MEDIUM / HIGH choices are never downgraded automatically.
 */
export class AdaptivePerfMonitor {
  private readonly samples = new Float32Array(30);
  private sampleIdx = 0;
  private sampleCount = 0;
  private lowFpsDurationSec = 0;
  private benchmarked = false;
  private autoStep = 0;
  private avgFps = 60;

  get currentStep(): number {
    return this.autoStep;
  }

  get currentAvgFps(): number {
    return Math.round(this.avgFps);
  }

  reset(initialStep = 0): void {
    this.sampleIdx = 0;
    this.sampleCount = 0;
    this.lowFpsDurationSec = 0;
    this.benchmarked = false;
    this.autoStep = Math.max(0, Math.min(2, initialStep));
    this.avgFps = 60;
  }

  /**
   * Records one frame delta (in seconds). Returns `true` if autoStep changed.
   */
  recordFrame(dtSec: number, mode: QualityMode): boolean {
    if (dtSec <= 0.0005 || dtSec > 0.25) return false;
    const instFps = 1 / dtSec;
    this.samples[this.sampleIdx] = instFps;
    this.sampleIdx = (this.sampleIdx + 1) % this.samples.length;
    this.sampleCount = Math.min(this.samples.length, this.sampleCount + 1);

    let sum = 0;
    for (let i = 0; i < this.sampleCount; i++) sum += this.samples[i];
    this.avgFps = sum / Math.max(1, this.sampleCount);

    if (mode !== 'auto') return false;

    // 30-frame startup benchmark fallback
    if (!this.benchmarked && this.sampleCount >= 30) {
      this.benchmarked = true;
      if (this.avgFps < 34 && this.autoStep < 2) {
        this.autoStep = 2;
        this.lowFpsDurationSec = 0;
        return true;
      }
      if (this.avgFps < 48 && this.autoStep < 1) {
        this.autoStep = 1;
        this.lowFpsDurationSec = 0;
        return true;
      }
    }

    // Sustained <45 FPS for 2+ seconds -> smooth step-down
    if (this.avgFps < 45) {
      this.lowFpsDurationSec += dtSec;
      if (this.lowFpsDurationSec >= 2.0 && this.autoStep < 2) {
        this.autoStep += 1;
        this.lowFpsDurationSec = 0;
        return true;
      }
    } else {
      this.lowFpsDurationSec = Math.max(0, this.lowFpsDurationSec - dtSec * 0.5);
    }

    return false;
  }
}
