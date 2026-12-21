import type { AspectRatio } from './presets';
import {
  resolveQualityLabel,
  type DeviceTier,
  type QualityMode,
  type RenderProfile,
  type ResolvedQualityTier,
} from './performance';

export type ExportQuality = 'high' | 'medium' | 'low';
export type ExportResolution = '1080p' | '720p';
export type ExportFps = 60 | 30;
export type ExportRangeMode = 'whole' | 'custom';

export interface ExportConfig {
  quality: ExportQuality;
  resolution: ExportResolution;
  fps: ExportFps;
  rangeMode: ExportRangeMode;
  startSec: number;
  endSec: number;
}

export type ExportPhase = 'analyzing' | 'rendering' | 'finalizing';
export type ExportMode =
  | 'webcodecs-worker-mp4'
  | 'webcodecs-worker-webm'
  | 'webcodecs-mp4'
  | 'webcodecs-webm'
  | 'mediarecorder';

export interface ExportProgress {
  progress: number; // 0..1
  elapsedSec: number;
  totalSec: number;
  mimeType: string;
  frameIndex: number;
  totalFrames: number;
  phase: ExportPhase;
  mode: ExportMode;
  etaSec: number | null;
}

export interface CompletedExportInfo {
  url: string;
  filename: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  fps: ExportFps;
  quality: ExportQuality;
  mimeType: string;
  mode?: ExportMode;
}

export function formatExportModeLabel(mode: ExportMode): string {
  switch (mode) {
    case 'webcodecs-worker-mp4':
      return 'WebCodecs Worker · MP4 (H.264/AAC)';
    case 'webcodecs-worker-webm':
      return 'WebCodecs Worker · WebM (VP9/Opus)';
    case 'webcodecs-mp4':
      return 'WebCodecs · MP4 (H.264/AAC)';
    case 'webcodecs-webm':
      return 'WebCodecs · WebM (VP9/Opus)';
    case 'mediarecorder':
    default:
      return 'Fallback · MediaRecorder';
  }
}

export function createDefaultExportConfig(duration: number): ExportConfig {
  const safeDur = Math.max(0.5, Number.isFinite(duration) ? duration : 0.5);
  return {
    quality: 'high',
    resolution: '1080p',
    fps: 60,
    rangeMode: 'whole',
    startSec: 0,
    endSec: safeDur,
  };
}

export function getExportDimensions(
  ratio: AspectRatio,
  resolution: ExportResolution,
): { width: number; height: number } {
  const shortSide = resolution === '1080p' ? 1080 : 720;
  if (ratio === '1:1') return { width: shortSide, height: shortSide };
  if (ratio === '16:9') {
    const width = resolution === '1080p' ? 1920 : 1280;
    return { width, height: shortSide };
  }
  const height = resolution === '1080p' ? 1920 : 1280;
  return { width: shortSide, height };
}

export function clampExportRange(
  startSec: number,
  endSec: number,
  duration: number,
  minSpanSec = 0.5,
): { startSec: number; endSec: number } {
  const dur = Math.max(minSpanSec, Number.isFinite(duration) ? duration : minSpanSec);
  const clampedStart = Math.max(0, Math.min(dur - minSpanSec, Number.isFinite(startSec) ? startSec : 0));
  const clampedEnd = Math.max(clampedStart + minSpanSec, Math.min(dur, Number.isFinite(endSec) ? endSec : dur));
  return {
    startSec: Number(clampedStart.toFixed(2)),
    endSec: Number(clampedEnd.toFixed(2)),
  };
}

export function resolveExportWindow(
  config: ExportConfig,
  duration: number,
): { startSec: number; endSec: number; lengthSec: number } {
  const safeDur = Math.max(0.5, Number.isFinite(duration) ? duration : 0.5);
  if (config.rangeMode === 'whole') {
    return { startSec: 0, endSec: safeDur, lengthSec: safeDur };
  }
  const clamped = clampExportRange(config.startSec, config.endSec, safeDur);
  return { ...clamped, lengthSec: Math.max(0.5, clamped.endSec - clamped.startSec) };
}

export function getExportBitrate(
  quality: ExportQuality,
  resolution: ExportResolution,
  fps: ExportFps,
): number {
  const resMult = resolution === '1080p' ? 1.0 : 0.62;
  const fpsMult = fps === 60 ? 1.0 : 0.72;
  const base = quality === 'high' ? 14_000_000 : quality === 'medium' ? 8_000_000 : 4_000_000;
  return Math.round(base * resMult * fpsMult);
}

/**
 * Independent export render profile so even users previewing on LOW or AUTO
 * export crisp, full-resolution shaders, rich glow, and unthrottled detail.
 */
export function getExportRenderProfile(tier: DeviceTier, quality: ExportQuality): RenderProfile {
  if (quality === 'high') {
    return {
      tier,
      mode: 'high',
      resolvedTier: 'high',
      dprCap: 2.0,
      resolutionScale: 1.0,
      shaderScale: 1.0,
      postScale: 0.85,
      detailScale: 1.0,
      bloomEnabled: true,
      grainScale: 1.0,
      stepLevel: 0,
    };
  }
  if (quality === 'medium') {
    return {
      tier,
      mode: 'medium',
      resolvedTier: 'medium',
      dprCap: 1.5,
      resolutionScale: 1.0,
      shaderScale: 0.8,
      postScale: 0.64,
      detailScale: 0.88,
      bloomEnabled: true,
      grainScale: 0.9,
      stepLevel: 1,
    };
  }
  return {
    tier,
    mode: 'low',
    resolvedTier: 'low',
    dprCap: 1.0,
    resolutionScale: 1.0,
    shaderScale: 0.56,
    postScale: 0.48,
    detailScale: 0.7,
    bloomEnabled: true,
    grainScale: 0.75,
    stepLevel: 2,
  };
}

export function pickSupportedVideoMime(): { mimeType: string; extension: string } {
  const candidates: Array<{ mimeType: string; extension: string }> = [
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
    { mimeType: 'video/mp4', extension: 'mp4' },
  ];
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { mimeType: '', extension: 'webm' };
  }
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    } catch {
      // Skip unsupported probes safely
    }
  }
  return { mimeType: '', extension: 'webm' };
}

export function formatTimeMMSS(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export function estimateExportSizeBytes(
  quality: ExportQuality,
  resolution: ExportResolution,
  fps: ExportFps,
  durationSec: number,
): number {
  const videoBps = getExportBitrate(quality, resolution, fps);
  const audioBps = 192_000;
  const totalSec = Math.max(0.5, Number.isFinite(durationSec) ? durationSec : 0.5);
  return Math.round(((videoBps + audioBps) / 8) * totalSec);
}

export function formatFileSize(bytes: number): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  if (safe < 1024 * 1024) {
    return `${Math.max(1, Math.round(safe / 1024))} KB`;
  }
  const mb = safe / (1024 * 1024);
  return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
}

export function formatExportSummaryLine(
  previewMode: QualityMode,
  resolvedPreviewTier: ResolvedQualityTier,
  config: ExportConfig,
  duration: number,
): string {
  const previewLabel = resolveQualityLabel(previewMode, resolvedPreviewTier);
  const exportLabel = config.quality.charAt(0).toUpperCase() + config.quality.slice(1);
  const win = resolveExportWindow(config, duration);
  return `Preview: ${previewLabel} · Exporting: ${exportLabel} (${formatTimeMMSS(win.startSec)}–${formatTimeMMSS(win.endSec)})`;
}
