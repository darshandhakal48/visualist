import type { AudioBands } from './audioMath';
import { AudioReactor, resolveSyncedAudioTime, type ReactorSnapshot } from './audioReactor';
import {
  DEFAULT_TEXT_OVERLAY,
  evaluateChoreography,
  lerpChromaticPalette,
  paletteToRgb,
  resolveTypography,
  shiftRgbHue,
  type ChromaticPaletteRgb,
  type GenomeLayer,
  type GenomeTypography,
  type TextOverlaySettings,
  type VisualGenome,
} from './genome';
import {
  getExportBitrate,
  getExportDimensions,
  getExportRenderProfile,
  pickSupportedVideoMime,
  resolveExportWindow,
  type CompletedExportInfo,
  type ExportConfig,
  type ExportProgress,
} from './exportConfig';
import {
  decodeAudioFileToBuffer,
  extractAudioBufferChannels,
  mixdownToMono,
  precomputeAudioFramesAsync,
} from './offlineAudioAnalyzer';
import {
  probeWebCodecsExportTarget,
  runOfflineWebCodecsExport,
} from './offlineExporter';
import { ComposableLayerRenderer, type LayerRenderEnv } from './genomeLayers';
import {
  AdaptivePerfMonitor,
  computeRenderProfile,
  detectDeviceTier,
  type DeviceTier,
  type QualityMode,
  type RenderProfile,
  type ResolvedQualityTier,
} from './performance';
import { ChromaticPostProcessor, type ChromaticPostContext } from './postProcess';
import { getAspectDimensions, type AspectRatio } from './presets';
import type { SongSectionKind } from './sonicFingerprint';
import { computeEffectiveBgLuminanceFromRgba, resolveTextSafeZone } from './textLegibility';

export interface GenomeTelemetry {
  fps: number;
  bpm: number;
  section: SongSectionKind;
  progress: number;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  recording: boolean;
  sub: number;
  mid: number;
  air: number;
  accentHex: string;
  deviceTier: DeviceTier;
  qualityMode: QualityMode;
  resolvedTier: ResolvedQualityTier;
  stepLevel: number;
}

export interface GenomeEngineCallbacks {
  onTelemetry?: (t: GenomeTelemetry) => void;
  onExportProgress?: (p: ExportProgress) => void;
  onRecordingComplete?: (info: CompletedExportInfo) => void;
  onRecordingError?: (msg: string) => void;
}

function rgbToHexStr(c: { r: number; g: number; b: number }): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`.toUpperCase();
}

/**
 * Zero-jank, ref-driven 60fps Visual Genome rendering engine.
 * - Pre-allocates typed arrays, scratch color/palette/band/telemetry objects outside rAF.
 * - Uses AudioReactor (AGC + spectral flux + decoupled fast-attack/release envelopes).
 * - Adapts DPR, half-res post-processing, and geometry subdivision via deviceTier + AdaptivePerfMonitor.
 * - Auto-pauses rendering and suspends AudioContext when document.hidden.
 */
export class GenomeEngine {
  private outCanvas: HTMLCanvasElement;
  private outCtx: CanvasRenderingContext2D;
  private compCanvas: HTMLCanvasElement;
  private compCtx: CanvasRenderingContext2D;
  private crossfadeCanvas: HTMLCanvasElement;
  private crossfadeCtx: CanvasRenderingContext2D;
  private sampleCanvas: HTMLCanvasElement;
  private sampleCtx: CanvasRenderingContext2D | null;
  private readonly lumScratch = new Float32Array(128);
  private smoothedBgLum = 0.16;
  private lumSampleFrame = 0;
  private crossfadeAlpha = 0;
  private renderer: ComposableLayerRenderer;
  private post: ChromaticPostProcessor;
  private callbacks: GenomeEngineCallbacks;

  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private mediaDest: MediaStreamAudioDestinationNode | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private audioSrcNode: MediaElementAudioSourceNode | null = null;
  private objectUrl: string | null = null;
  private sourceFile: File | null = null;
  private decodedAudioBuffer: AudioBuffer | null = null;

  private readonly freqData = new Uint8Array(1024);
  private readonly reactor: AudioReactor;
  private readonly deviceTier: DeviceTier;
  private readonly perfMonitor = new AdaptivePerfMonitor();
  private qualityMode: QualityMode = 'auto';
  private profile: RenderProfile;

  private genome: VisualGenome;
  private textOverlay: TextOverlaySettings = DEFAULT_TEXT_OVERLAY;
  private resolvedTypography: GenomeTypography;
  private currentPalette: ChromaticPaletteRgb;
  private aspectRatio: AspectRatio;
  private width = 720;
  private height = 1280;
  private duration = 0;

  private rafId: number | null = null;
  private pausedByVisibility = false;
  private disposed = false;
  private lastFrameMs = 0;
  private flowTime = 0;
  private rawTime = 0;
  private playbackClock = 0;

  private fpsFrames = 0;
  private fpsStartMs = 0;
  private fps = 60;
  private lastTelemetryMs = 0;

  private recorder: MediaRecorder | null = null;
  private recChunks: Blob[] = [];
  private isRecording = false;
  private isOfflineExporting = false;
  private exportAbortController: AbortController | null = null;
  private isExportCancelled = false;
  private exportStartSec = 0;
  private exportEndSec = 0;
  private exportMime = '';
  private exportExt = 'webm';
  private exportQualityLabel: ExportConfig['quality'] = 'high';
  private exportResolutionLabel: ExportConfig['resolution'] = '1080p';
  private exportFpsLabel: ExportConfig['fps'] = 60;
  private exportWidthLabel = 1080;
  private exportHeightLabel = 1920;
  private lastFallbackProgressMs = 0;
  private exportSnapshot: {
    profile: RenderProfile;
    width: number;
    height: number;
    time: number;
    rawTime: number;
    flowTime: number;
    palette: ChromaticPaletteRgb;
    smoothedBgLum: number;
    lumSampleFrame: number;
    wasPlaying: boolean;
    wasMuted: boolean;
    wasLoop: boolean;
  } | null = null;
  private previewRangeEndSec: number | null = null;
  private isMuted = false;

  // Pre-allocated mutable scratch objects (zero per-frame allocations)
  private readonly scratchBands: AudioBands = {
    subBass: 0,
    mid: 0,
    high: 0,
    energy: 0,
    energyDelta: 0,
    isBeat: false,
    isDrop: false,
    bpm: 120,
    sub: 0,
    lowMid: 0,
    highMid: 0,
    air: 0,
    transient: 0,
  };
  private readonly scratchPalette: ChromaticPaletteRgb;
  private readonly scratchEnv: LayerRenderEnv;
  private readonly scratchPost: ChromaticPostContext;
  private readonly scratchTelemetry: GenomeTelemetry;
  private readonly fallbackTextLayer: GenomeLayer = {
    id: 'user-text-overlay',
    type: 'kineticTypo',
    enabled: true,
    opacity: 0.96,
    blendMode: 'source-over',
    scale: 1,
    speed: 0.65,
    density: 0.6,
    audioBand: 'highMid',
    colorRole: 'accent',
    seedOffset: 42,
    variant: 0,
  };

  private readonly onVisibilityChange = () => {
    if (this.disposed) return;
    if (document.hidden) {
      this.pausedByVisibility = true;
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      if (this.audioCtx && this.audioCtx.state === 'running') {
        this.audioCtx.suspend().catch(() => {});
      }
    } else if (this.pausedByVisibility) {
      this.pausedByVisibility = false;
      if (this.audioEl && !this.audioEl.paused) {
        this.audioCtx?.resume().catch(() => {});
      }
      this.lastFrameMs = performance.now();
      this.fpsStartMs = this.lastFrameMs;
      this.fpsFrames = 0;
      this.start();
    }
  };

  constructor(
    canvas: HTMLCanvasElement,
    initialGenome: VisualGenome,
    aspectRatio: AspectRatio,
    callbacks: GenomeEngineCallbacks = {},
    initialQuality: QualityMode = 'auto',
  ) {
    this.outCanvas = canvas;
    this.outCtx = canvas.getContext('2d', { alpha: false })!;
    this.compCanvas = document.createElement('canvas');
    this.compCtx = this.compCanvas.getContext('2d', { alpha: false })!;
    this.crossfadeCanvas = document.createElement('canvas');
    this.crossfadeCtx = this.crossfadeCanvas.getContext('2d', { alpha: false })!;
    this.sampleCanvas = document.createElement('canvas');
    this.sampleCanvas.width = 16;
    this.sampleCanvas.height = 8;
    this.sampleCtx = this.sampleCanvas.getContext('2d', { willReadFrequently: true });
    this.renderer = new ComposableLayerRenderer();
    this.post = new ChromaticPostProcessor();
    this.callbacks = callbacks;

    this.deviceTier = detectDeviceTier();
    this.qualityMode = initialQuality;
    this.profile = computeRenderProfile(this.deviceTier, this.qualityMode, 0);
    this.reactor = new AudioReactor(1024, 120);

    this.genome = initialGenome;
    this.resolvedTypography = resolveTypography(initialGenome.typography, this.textOverlay);
    this.currentPalette = paletteToRgb(initialGenome.sectionPalettes.intro || initialGenome.palette);
    this.scratchPalette = paletteToRgb(initialGenome.sectionPalettes.intro || initialGenome.palette);
    this.aspectRatio = aspectRatio;

    const initialChoreo = evaluateChoreography(initialGenome, 0, 180);
    this.scratchEnv = {
      ctx: this.compCtx,
      width: this.width,
      height: this.height,
      time: 0,
      rawTime: 0,
      dt: 0.016,
      bands: this.scratchBands,
      beatPulse: 0,
      dropPulse: 0,
      freqData: this.freqData,
      palette: this.scratchPalette,
      colorDynamics: initialGenome.colorDynamics,
      typography: this.resolvedTypography,
      showText: this.textOverlay.visible,
      showCornerMeta: this.textOverlay.showCornerMeta,
      symmetry: initialGenome.symmetry,
      choreography: initialChoreo,
      bpm: 120,
      detailScale: this.profile.detailScale,
      shaderScale: this.profile.shaderScale,
    };

    this.scratchPost = {
      outCtx: this.outCtx,
      sourceCanvas: this.compCanvas,
      width: this.width,
      height: this.height,
      postFx: initialGenome.postFx,
      palette: this.scratchPalette,
      beatPulse: 0,
      dropPulse: 0,
      sub: 0,
      air: 0,
      beatFlashHueDelta: initialGenome.colorDynamics.beatFlashHueDelta,
      postScale: this.profile.postScale,
      grainScale: this.profile.grainScale,
      bloomEnabled: this.profile.bloomEnabled,
    };

    this.scratchTelemetry = {
      fps: 60,
      bpm: 120,
      section: 'intro',
      progress: 0,
      currentTime: 0,
      duration: 0,
      isPlaying: false,
      recording: false,
      sub: 0,
      mid: 0,
      air: 0,
      accentHex: initialGenome.palette.accent,
      deviceTier: this.deviceTier,
      qualityMode: this.qualityMode,
      resolvedTier: this.profile.resolvedTier,
      stepLevel: this.profile.stepLevel,
    };

    this.setAspectRatio(aspectRatio);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  getResolvedTier(): ResolvedQualityTier {
    return this.profile.resolvedTier;
  }

  getCurrentTime(): number {
    return resolveSyncedAudioTime(this.audioEl, this.playbackClock, this.duration);
  }

  getDeviceTier(): DeviceTier {
    return this.deviceTier;
  }

  setQualityMode(mode: QualityMode): void {
    if (this.qualityMode === mode) return;
    this.qualityMode = mode;
    this.perfMonitor.reset(0);
    const nextProfile = computeRenderProfile(this.deviceTier, this.qualityMode, 0);
    if (this.isRecording && this.exportSnapshot) {
      // Defer canvas resize until export completes so final video stays deterministic
      this.exportSnapshot.profile = nextProfile;
      return;
    }
    this.profile = nextProfile;
    this.setAspectRatio(this.aspectRatio);
  }

  async attachAudioFile(file: File, knownDuration = 0, seedBpm = 120): Promise<void> {
    this.duration = knownDuration;
    this.playbackClock = 0;
    this.sourceFile = file;
    this.decodedAudioBuffer = null;
    this.reactor.reset(seedBpm);

    if (!this.audioCtx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtx();
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 2048;
      // Low hardware smoothing so AudioReactor's fast-attack/tuned-release drives snappy kicks
      this.analyser.smoothingTimeConstant = 0.08;
      this.mediaDest = this.audioCtx.createMediaStreamDestination();
      this.analyser.connect(this.audioCtx.destination);
      this.analyser.connect(this.mediaDest);
    }

    await this.unlockAudioContext();

    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
    }
    this.objectUrl = URL.createObjectURL(file);

    if (!this.audioEl) {
      this.audioEl = new Audio();
      this.audioEl.crossOrigin = 'anonymous';
      this.audioEl.loop = true;
      this.audioEl.setAttribute('playsinline', 'true');
      this.audioSrcNode = this.audioCtx.createMediaElementSource(this.audioEl);
      this.audioSrcNode.connect(this.analyser!);
    }

    this.audioEl.src = this.objectUrl;
    this.audioEl.muted = this.isMuted;
    this.audioEl.onloadedmetadata = () => {
      if (this.audioEl && Number.isFinite(this.audioEl.duration)) {
        this.duration = this.audioEl.duration;
      }
    };

    await this.audioEl.play().catch(() => {});
  }

  /**
   * Safe iOS Safari / Android Chrome AudioContext unlock helper.
   */
  async unlockAudioContext(): Promise<void> {
    if (!this.audioCtx) return;
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume().catch(() => {});
    }
  }

  disposeGenomeResources(): void {
    this.renderer.disposeGenomeResources();
    this.post.clearTrails();
  }

  setGenome(next: VisualGenome, options: { crossfade?: boolean; resetGpu?: boolean } = {}): void {
    const { crossfade = true, resetGpu = false } = options;
    if (crossfade && this.width > 0 && this.height > 0) {
      this.crossfadeCanvas.width = this.width;
      this.crossfadeCanvas.height = this.height;
      this.crossfadeCtx.drawImage(this.outCanvas, 0, 0, this.width, this.height);
      this.crossfadeAlpha = 1;
    }
    if (resetGpu) {
      this.disposeGenomeResources();
    } else {
      this.post.clearTrails();
    }
    this.genome = next;
    this.resolvedTypography = resolveTypography(next.typography, this.textOverlay);
  }

  setTextOverlay(next: TextOverlaySettings): void {
    this.textOverlay = next;
    this.resolvedTypography = resolveTypography(this.genome.typography, next);
  }

  setAspectRatio(ratio: AspectRatio): void {
    this.aspectRatio = ratio;
    const base = getAspectDimensions(ratio);
    const nativeDpr = Math.min(window.devicePixelRatio || 1, this.profile.dprCap);
    const dprFactor = Math.max(0.75, Math.min(1.25, nativeDpr * 0.65 + 0.35));
    const scale = this.profile.resolutionScale * dprFactor;
    this.width = Math.max(240, Math.round(base.width * scale));
    this.height = Math.max(240, Math.round(base.height * scale));
    this.outCanvas.width = this.width;
    this.outCanvas.height = this.height;
    this.compCanvas.width = this.width;
    this.compCanvas.height = this.height;
    this.post.clearTrails();
  }

  isAudioPlaying(): boolean {
    return Boolean(this.audioEl && !this.audioEl.paused);
  }

  pause(): void {
    this.previewRangeEndSec = null;
    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
  }

  async resume(): Promise<boolean> {
    if (!this.audioEl) return false;
    await this.unlockAudioContext();
    await this.audioEl.play().catch(() => {});
    return !this.audioEl.paused;
  }

  stopPreviewRange(): void {
    this.previewRangeEndSec = null;
    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
  }

  async togglePlay(): Promise<boolean> {
    if (!this.audioEl) return false;
    await this.unlockAudioContext();
    if (this.audioEl.paused) {
      await this.audioEl.play().catch(() => {});
      return true;
    }
    this.audioEl.pause();
    return false;
  }

  seek(progress01: number): void {
    if (this.audioEl && this.duration > 0) {
      const target = Math.max(0, Math.min(this.duration, progress01 * this.duration));
      this.audioEl.currentTime = target;
      this.playbackClock = target;
      this.reactor.reset();
    }
  }

  setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (this.audioEl) this.audioEl.muted = muted;
  }

  async previewRange(startSec: number, endSec: number): Promise<void> {
    if (!this.audioEl) return;
    await this.unlockAudioContext();
    const safeStart = Math.max(0, Math.min(this.duration || startSec, startSec));
    const safeEnd = Math.max(safeStart + 0.5, Math.min(this.duration || endSec, endSec));
    this.audioEl.currentTime = safeStart;
    this.playbackClock = safeStart;
    this.previewRangeEndSec = safeEnd;
    this.reactor.reset();
    await this.audioEl.play().catch(() => {});
  }

  private restoreAfterExport(): void {
    const snap = this.exportSnapshot;
    this.exportSnapshot = null;
    this.isRecording = false;
    this.isOfflineExporting = false;
    this.exportAbortController = null;
    this.recorder = null;
    this.previewRangeEndSec = null;

    if (snap) {
      this.profile = snap.profile;
      this.width = snap.width;
      this.height = snap.height;
      this.outCanvas.width = snap.width;
      this.outCanvas.height = snap.height;
      this.compCanvas.width = snap.width;
      this.compCanvas.height = snap.height;
      this.rawTime = snap.rawTime;
      this.flowTime = snap.flowTime;
      this.currentPalette = snap.palette;
      this.smoothedBgLum = snap.smoothedBgLum;
      this.lumSampleFrame = snap.lumSampleFrame;
      this.crossfadeAlpha = 0;
      this.post.clearTrails();

      if (this.audioEl) {
        this.audioEl.loop = snap.wasLoop;
        this.audioEl.muted = snap.wasMuted;
        if (Number.isFinite(snap.time)) {
          this.audioEl.currentTime = snap.time;
          this.playbackClock = snap.time;
        }
        // Always stay paused while user reviews/downloads inside the Export dialog
        this.audioEl.pause();
      }
    }

    if (!this.disposed && !document.hidden && this.rafId === null) {
      this.start();
    }
  }

  private captureExportSnapshot(): void {
    this.exportSnapshot = {
      profile: this.profile,
      width: this.width,
      height: this.height,
      time: this.getCurrentTime(),
      rawTime: this.rawTime,
      flowTime: this.flowTime,
      palette: {
        baseBg: { ...this.currentPalette.baseBg },
        shadowTint: { ...this.currentPalette.shadowTint },
        primary: { ...this.currentPalette.primary },
        secondary: { ...this.currentPalette.secondary },
        accent: { ...this.currentPalette.accent },
        highlight: { ...this.currentPalette.highlight },
        ink: { ...this.currentPalette.ink },
      },
      smoothedBgLum: this.smoothedBgLum,
      lumSampleFrame: this.lumSampleFrame,
      wasPlaying: Boolean(this.audioEl && !this.audioEl.paused),
      wasMuted: this.audioEl ? this.audioEl.muted : this.isMuted,
      wasLoop: this.audioEl ? this.audioEl.loop : true,
    };
  }

  private pauseLiveLoopForExport(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
    if (this.audioCtx && this.audioCtx.state === 'running') {
      this.audioCtx.suspend().catch(() => {});
    }
  }

  private applyExportCanvasDims(config: ExportConfig): { width: number; height: number } {
    const dims = getExportDimensions(this.aspectRatio, config.resolution);
    this.exportWidthLabel = dims.width;
    this.exportHeightLabel = dims.height;
    this.profile = getExportRenderProfile(this.deviceTier, config.quality);
    this.width = dims.width;
    this.height = dims.height;
    this.outCanvas.width = dims.width;
    this.outCanvas.height = dims.height;
    this.compCanvas.width = dims.width;
    this.compCanvas.height = dims.height;
    this.crossfadeAlpha = 0;
    this.post.clearTrails();
    return dims;
  }

  async startExport(config: ExportConfig): Promise<boolean> {
    if (this.isRecording || this.isOfflineExporting) return false;
    const win = resolveExportWindow(config, this.duration || 10);
    const dims = getExportDimensions(this.aspectRatio, config.resolution);
    const bitrate = getExportBitrate(config.quality, config.resolution, config.fps);
    const totalFrames = Math.max(1, Math.round(win.lengthSec * config.fps));

    this.captureExportSnapshot();
    this.isExportCancelled = false;
    this.previewRangeEndSec = null;
    this.exportStartSec = win.startSec;
    this.exportEndSec = win.endSec;
    this.exportQualityLabel = config.quality;
    this.exportResolutionLabel = config.resolution;
    this.exportFpsLabel = config.fps;

    // 1. Primary path: deterministic offline WebCodecs + mediabunny muxing
    if (this.sourceFile || this.decodedAudioBuffer) {
      const sampleRate = this.decodedAudioBuffer?.sampleRate ?? this.audioCtx?.sampleRate ?? 48000;
      const channelCount = this.decodedAudioBuffer?.numberOfChannels ?? 2;
      const target = await probeWebCodecsExportTarget(
        dims.width,
        dims.height,
        config.fps,
        bitrate,
        sampleRate,
        channelCount,
      );

      if (target) {
        this.isOfflineExporting = true;
        this.isRecording = true;
        this.exportMime = target.mimeType;
        this.exportExt = target.extension;
        const abortController = new AbortController();
        this.exportAbortController = abortController;

        try {
          this.pauseLiveLoopForExport();
          this.applyExportCanvasDims(config);

          this.callbacks.onExportProgress?.({
            progress: 0,
            elapsedSec: 0,
            totalSec: win.lengthSec,
            mimeType: target.mimeType,
            frameIndex: 0,
            totalFrames,
            phase: 'analyzing',
            mode: target.mode,
            etaSec: null,
          });

          if (!this.decodedAudioBuffer && this.sourceFile) {
            this.decodedAudioBuffer = await decodeAudioFileToBuffer(this.sourceFile);
          }
          if (!this.decodedAudioBuffer) {
            throw new Error('Could not decode audio buffer for offline export.');
          }
          if (abortController.signal.aborted) {
            return false;
          }

          const channels = extractAudioBufferChannels(this.decodedAudioBuffer);
          const mono = mixdownToMono(channels);
          const analysis = await precomputeAudioFramesAsync(
            mono,
            this.decodedAudioBuffer.sampleRate,
            win.startSec,
            win.endSec,
            config.fps,
            this.scratchBands.bpm || 120,
            {
              signal: abortController.signal,
              chunkBudgetMs: 14,
              onProgress: (p01, frameIdx, framesTotal) => {
                if (!this.isExportCancelled) {
                  this.callbacks.onExportProgress?.({
                    progress: p01 * 0.08, // Reserve first 8% for audio analysis phase
                    elapsedSec: 0,
                    totalSec: win.lengthSec,
                    mimeType: target.mimeType,
                    frameIndex: frameIdx,
                    totalFrames: framesTotal,
                    phase: 'analyzing',
                    mode: target.mode,
                    etaSec: null,
                  });
                }
              },
            },
          );

          // Reset deterministic animation state to the exact start of the exported range
          const initialChoreo = evaluateChoreography(this.genome, win.startSec, this.duration || 180);
          this.currentPalette = {
            baseBg: { ...initialChoreo.targetPalette.baseBg },
            shadowTint: { ...initialChoreo.targetPalette.shadowTint },
            primary: { ...initialChoreo.targetPalette.primary },
            secondary: { ...initialChoreo.targetPalette.secondary },
            accent: { ...initialChoreo.targetPalette.accent },
            highlight: { ...initialChoreo.targetPalette.highlight },
            ink: { ...initialChoreo.targetPalette.ink },
          };
          this.rawTime = win.startSec;
          this.flowTime = 0;
          this.lumSampleFrame = 0;
          this.crossfadeAlpha = 0;
          this.post.clearTrails();

          const result = await runOfflineWebCodecsExport({
            canvas: this.outCanvas,
            width: dims.width,
            height: dims.height,
            fps: config.fps,
            videoBitrate: bitrate,
            audioBuffer: this.decodedAudioBuffer,
            startSec: win.startSec,
            endSec: win.endSec,
            audioFrames: analysis.frames,
            target,
            signal: abortController.signal,
            renderFrame: (_frameIndex, trackTimeSec, dtSec, audioFrame) => {
              this.renderDeterministicFrame(trackTimeSec, dtSec, audioFrame, audioFrame.freqData);
            },
            onProgress: (p) => {
              if (!this.isExportCancelled) {
                this.callbacks.onExportProgress?.(p);
              }
            },
          });

          if (!this.isExportCancelled && !abortController.signal.aborted) {
            const url = URL.createObjectURL(result.blob);
            const aspectTag = this.aspectRatio.replace(':', 'x');
            this.callbacks.onRecordingComplete?.({
              url,
              filename: `visualist-${aspectTag}-${config.resolution}-${config.quality}-${Date.now()}.${result.extension}`,
              sizeBytes: result.blob.size,
              durationSec: result.durationSec,
              width: dims.width,
              height: dims.height,
              fps: config.fps,
              quality: config.quality,
              mimeType: result.mimeType,
              mode: result.mode,
            });
          }
          return true;
        } catch (err) {
          const isAbort =
            this.isExportCancelled ||
            abortController.signal.aborted ||
            (err instanceof DOMException && err.name === 'AbortError');
          if (!isAbort) {
            this.callbacks.onRecordingError?.(
              err instanceof Error ? err.message : 'Offline WebCodecs export failed.',
            );
          }
          return false;
        } finally {
          this.restoreAfterExport();
        }
      }
    }

    // 2. Fallback path: MediaRecorder (used only when WebCodecs isn't supported in this browser)
    const { mimeType, extension } = pickSupportedVideoMime();
    this.exportMime = mimeType;
    this.exportExt = extension;
    this.lastFallbackProgressMs = 0;

    try {
      await this.unlockAudioContext();
      this.applyExportCanvasDims(config);

      if (this.audioEl) {
        this.audioEl.loop = false;
        this.audioEl.currentTime = win.startSec;
        this.playbackClock = win.startSec;
        this.reactor.reset();
        await this.audioEl.play().catch(() => {});
      }

      const videoStream = this.outCanvas.captureStream(config.fps);
      const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
      const audioStream = this.mediaDest?.stream;
      if (audioStream && audioStream.getAudioTracks().length > 0) {
        tracks.push(...audioStream.getAudioTracks());
      }
      const combined = new MediaStream(tracks);
      const rec = new MediaRecorder(
        combined,
        mimeType ? { mimeType, videoBitsPerSecond: bitrate } : { videoBitsPerSecond: bitrate },
      );

      this.recChunks = [];
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) this.recChunks.push(e.data);
      };
      rec.onerror = () => {
        const msg = 'Video encoder encountered an error during export.';
        this.restoreAfterExport();
        this.callbacks.onRecordingError?.(msg);
      };
      rec.onstop = () => {
        const wasCancelled = this.isExportCancelled;
        const chunks = this.recChunks;
        const mime = this.exportMime || 'video/webm';
        const ext = this.exportExt;
        const qTag = this.exportQualityLabel;
        const rTag = this.exportResolutionLabel;
        const fTag = this.exportFpsLabel;
        const wTag = this.exportWidthLabel;
        const hTag = this.exportHeightLabel;
        const durTag = Math.max(0.5, this.exportEndSec - this.exportStartSec);
        const aspectTag = this.aspectRatio.replace(':', 'x');
        this.recChunks = [];
        this.restoreAfterExport();

        if (!wasCancelled && chunks.length > 0) {
          const blob = new Blob(chunks, { type: mime });
          const url = URL.createObjectURL(blob);
          this.callbacks.onRecordingComplete?.({
            url,
            filename: `visualist-${aspectTag}-${rTag}-${qTag}-${Date.now()}.${ext}`,
            sizeBytes: blob.size,
            durationSec: durTag,
            width: wTag,
            height: hTag,
            fps: fTag,
            quality: qTag,
            mimeType: mime,
            mode: 'mediarecorder',
          });
        }
      };

      rec.start(150);
      this.recorder = rec;
      this.isRecording = true;
      this.callbacks.onExportProgress?.({
        progress: 0,
        elapsedSec: 0,
        totalSec: win.lengthSec,
        mimeType: mimeType || 'video/webm',
        frameIndex: 0,
        totalFrames,
        phase: 'rendering',
        mode: 'mediarecorder',
        etaSec: win.lengthSec,
      });
      return true;
    } catch (err) {
      this.restoreAfterExport();
      this.callbacks.onRecordingError?.(
        err instanceof Error ? err.message : 'Export is not supported in this browser.',
      );
      return false;
    }
  }

  cancelExport(): void {
    this.isExportCancelled = true;
    if (this.exportAbortController) {
      this.exportAbortController.abort();
      this.exportAbortController = null;
    }
    if (this.recorder && this.isRecording) {
      try {
        this.recorder.stop();
      } catch {
        this.restoreAfterExport();
      }
    } else if (!this.isOfflineExporting && this.exportSnapshot) {
      this.restoreAfterExport();
    }
  }

  stopRecording(): void {
    if (this.recorder && this.isRecording) {
      try {
        this.recorder.stop();
      } catch {
        this.restoreAfterExport();
      }
    }
  }

  start(): void {
    if (this.disposed || this.rafId !== null || document.hidden) return;
    this.lastFrameMs = performance.now();
    this.fpsStartMs = this.lastFrameMs;
    const tick = (now: number) => {
      if (this.disposed || this.pausedByVisibility) {
        this.rafId = null;
        return;
      }
      this.renderFrame(now);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private renderFrame(nowMs: number): void {
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.rawTime += dt;

    // Adaptive FPS step-down check (AUTO preview mode only; never interferes with export!)
    if (!this.isRecording && this.perfMonitor.recordFrame(dt, this.qualityMode)) {
      this.profile = computeRenderProfile(this.deviceTier, this.qualityMode, this.perfMonitor.currentStep);
      this.setAspectRatio(this.aspectRatio);
    }

    // 1. Sample live FFT through AudioReactor (AGC + spectral flux + fast attack/release)
    const isPlaying = Boolean(this.audioEl && !this.audioEl.paused);
    if (isPlaying) {
      this.playbackClock += dt;
    }
    const curTime = resolveSyncedAudioTime(this.audioEl, this.playbackClock, this.duration);

    // Stop preview-range playback cleanly at end of trimmed section
    if (!this.isRecording && this.previewRangeEndSec !== null && curTime >= this.previewRangeEndSec) {
      this.previewRangeEndSec = null;
      this.audioEl?.pause();
    }

    // Deterministic fallback progress report (throttled ~15 Hz)
    if (this.isRecording && !this.isOfflineExporting) {
      const total = Math.max(0.5, this.exportEndSec - this.exportStartSec);
      const elapsed = Math.max(0, Math.min(total, curTime - this.exportStartSec));
      const totalFrames = Math.max(1, Math.round(total * this.exportFpsLabel));
      const frameIndex = Math.min(totalFrames, Math.round(elapsed * this.exportFpsLabel));
      if (nowMs - this.lastFallbackProgressMs >= 65 || curTime >= this.exportEndSec - 0.03) {
        this.lastFallbackProgressMs = nowMs;
        this.callbacks.onExportProgress?.({
          progress: elapsed / total,
          elapsedSec: elapsed,
          totalSec: total,
          mimeType: this.exportMime || 'video/webm',
          frameIndex,
          totalFrames,
          phase: 'rendering',
          mode: 'mediarecorder',
          etaSec: Math.max(0, total - elapsed),
        });
      }
      if (curTime >= this.exportEndSec - 0.03 || this.audioEl?.ended) {
        this.stopRecording();
      }
    }

    if (this.analyser && isPlaying) {
      this.analyser.getByteFrequencyData(this.freqData);
    }
    const rx = this.reactor.processFrame(
      this.freqData,
      this.audioCtx?.sampleRate || 44100,
      dt,
      nowMs,
      isPlaying,
    );

    const { choreo, accentHex, mid } = this.drawCompositeFrame(curTime, dt, rx, this.freqData, false);

    // 6. FPS & throttled HUD telemetry (~8 Hz via reused scratch object)
    this.fpsFrames++;
    if (nowMs - this.fpsStartMs >= 500) {
      this.fps = Math.round((this.fpsFrames * 1000) / (nowMs - this.fpsStartMs));
      this.fpsFrames = 0;
      this.fpsStartMs = nowMs;
    }

    if (nowMs - this.lastTelemetryMs >= 120 && this.callbacks.onTelemetry) {
      this.lastTelemetryMs = nowMs;
      const tel = this.scratchTelemetry;
      tel.fps = this.fps;
      tel.bpm = rx.bpm;
      tel.section = choreo.section;
      tel.progress = this.duration > 0 ? Math.min(1, curTime / this.duration) : 0;
      tel.currentTime = curTime;
      tel.duration = this.duration;
      tel.isPlaying = isPlaying;
      tel.recording = this.isRecording;
      tel.sub = rx.sub;
      tel.mid = mid;
      tel.air = rx.air;
      tel.accentHex = accentHex;
      tel.deviceTier = this.deviceTier;
      tel.qualityMode = this.qualityMode;
      tel.resolvedTier = this.profile.resolvedTier;
      tel.stepLevel = this.profile.stepLevel;
      this.callbacks.onTelemetry(tel);
    }
  }

  /**
   * Renders a single frame strictly from explicit time, delta, and pre-computed audio data.
   * Never reads wall-clock time or mutates React state.
   */
  renderDeterministicFrame(
    timeSec: number,
    dtSec: number,
    rx: ReactorSnapshot,
    freqData: Uint8Array,
  ): void {
    this.rawTime += dtSec;
    this.drawCompositeFrame(timeSec, dtSec, rx, freqData, true);
  }

  private drawCompositeFrame(
    curTime: number,
    dt: number,
    rx: ReactorSnapshot,
    freqData: Uint8Array,
    isExportFrame: boolean,
  ): { choreo: ReturnType<typeof evaluateChoreography>; accentHex: string; mid: number } {
    // 2. Section-aware timeline choreography & smooth palette lerp
    const choreo = evaluateChoreography(this.genome, curTime, this.duration || 180);
    const lerpSpeed = Math.min(1, dt * (2.1 + rx.dropEnergy * 3.5));
    this.currentPalette = lerpChromaticPalette(this.currentPalette, choreo.targetPalette, lerpSpeed);

    // 3. Real-time Audio-to-Color routing into pre-allocated scratchPalette
    const cd = this.genome.colorDynamics;
    const harmonicDriftDeg = Math.sin(this.rawTime * cd.harmonicDriftSpeed * 0.9) * 14 + cd.temperatureShift * 8;
    const dropHuePulse = (rx.beatPulse * 0.35 + rx.dropEnergy * 0.95) * cd.beatFlashHueDelta;
    const satBoost = 1 + rx.sub * 0.24 + rx.dropEnergy * 0.18;

    const sp = this.scratchPalette;
    sp.baseBg = this.currentPalette.baseBg;
    sp.shadowTint = shiftRgbHue(this.currentPalette.shadowTint, harmonicDriftDeg * 0.35, 1.0 + rx.sub * 0.15, 1 + rx.dropEnergy * 0.18);
    sp.primary = shiftRgbHue(this.currentPalette.primary, harmonicDriftDeg * 0.5 + rx.lowMid * 10, satBoost, 1 + rx.lowMid * 0.12);
    sp.secondary = shiftRgbHue(this.currentPalette.secondary, -harmonicDriftDeg * 0.4 + rx.highMid * 14, satBoost, 1 + rx.highMid * 0.12);
    sp.accent = shiftRgbHue(this.currentPalette.accent, dropHuePulse, Math.min(1.3, satBoost * 1.12), 1 + rx.beatPulse * 0.18);
    sp.highlight = shiftRgbHue(this.currentPalette.highlight, harmonicDriftDeg * 0.8 + rx.air * 22, 1.08, 1 + rx.air * 0.16);
    sp.ink = this.currentPalette.ink;

    const sb = this.scratchBands;
    sb.subBass = rx.sub;
    sb.mid = (rx.lowMid + rx.highMid) * 0.5;
    sb.high = rx.air;
    sb.energy = rx.energy;
    sb.energyDelta = rx.energyDelta;
    sb.isBeat = rx.isBeat;
    sb.isDrop = rx.isDrop;
    sb.bpm = rx.bpm;
    sb.sub = rx.sub;
    sb.lowMid = rx.lowMid;
    sb.highMid = rx.highMid;
    sb.air = rx.air;
    sb.transient = rx.transient;

    this.flowTime += dt * (0.42 + sb.mid * 0.95 + choreo.intensity * 0.55);

    // 4. Composite all Visual Genome layers (zero allocations)
    this.compCtx.globalCompositeOperation = 'source-over';
    this.compCtx.globalAlpha = 1;
    this.compCtx.fillStyle = `rgb(${Math.round(sp.baseBg.r)},${Math.round(sp.baseBg.g)},${Math.round(sp.baseBg.b)})`;
    this.compCtx.fillRect(0, 0, this.width, this.height);

    const env = this.scratchEnv;
    env.width = this.width;
    env.height = this.height;
    env.time = this.flowTime;
    env.rawTime = this.rawTime;
    env.dt = dt;
    env.beatPulse = rx.beatPulse;
    env.dropPulse = rx.dropEnergy;
    env.freqData = freqData;
    env.colorDynamics = cd;
    env.typography = this.resolvedTypography;
    env.showText = this.textOverlay.visible;
    env.showCornerMeta = this.textOverlay.showCornerMeta;
    env.symmetry = this.genome.symmetry;
    env.choreography = choreo;
    env.bpm = rx.bpm;
    env.detailScale = this.profile.detailScale;
    env.shaderScale = this.profile.shaderScale;

    const layers = this.genome.layers;
    let activeTypoLayer: GenomeLayer | null = null;
    for (let i = 0; i < layers.length; i++) {
      if (layers[i].type === 'kineticTypo' && layers[i].enabled && !activeTypoLayer) {
        activeTypoLayer = layers[i];
      }
    }
    const ov = this.textOverlay;
    if (
      !activeTypoLayer &&
      ov.visible &&
      (ov.headline !== null ||
        ov.line1 !== null ||
        ov.line2 !== null ||
        ov.subtext !== null ||
        ov.layout !== null ||
        ov.fontStyle !== null ||
        ov.line1Font !== null ||
        ov.line2Font !== null)
    ) {
      activeTypoLayer = this.fallbackTextLayer;
    }

    const hasHeadlineText =
      this.textOverlay.visible && this.resolvedTypography.headline.replace(/\\n/gi, '').trim().length > 0;
    const renderTypoOnTop = Boolean(activeTypoLayer && this.textOverlay.visible);

    env.ctx = this.compCtx;
    env.deferTypography = true;
    env.hasActiveHeadline = Boolean(renderTypoOnTop && hasHeadlineText);

    // 4a. Background, fluid shaders & geometric/wireframe layers ONLY (never drawn over text)
    for (let i = 0; i < layers.length; i++) {
      if (layers[i].type === 'kineticTypo') continue;
      this.renderer.renderLayer(layers[i], env);
    }

    // 5. Half-res ping-pong chromatic post-processing (trails, bloom, aberration, vignette)
    //    Runs strictly on the visual world so glyphs never smear or double-ghost.
    const pc = this.scratchPost;
    pc.width = this.width;
    pc.height = this.height;
    pc.postFx = this.genome.postFx;
    pc.beatPulse = rx.beatPulse;
    pc.dropPulse = rx.dropEnergy;
    pc.sub = rx.sub;
    pc.air = rx.air;
    pc.beatFlashHueDelta = cd.beatFlashHueDelta;
    pc.postScale = this.profile.postScale;
    pc.grainScale = this.profile.grainScale;
    pc.bloomEnabled = this.profile.bloomEnabled;
    pc.deferTopFinish = renderTypoOnTop;
    this.post.apply(pc);

    // 5a. Dedicated foreground typography composite pass ABOVE all background noise & wireframes
    if (renderTypoOnTop && activeTypoLayer) {
      const lumStride = isExportFrame ? 6 : 3;
      if (hasHeadlineText && this.sampleCtx && this.lumSampleFrame++ % lumStride === 0) {
        const lineCount = this.resolvedTypography.headline
          .replace(/\\n/gi, '\n')
          .split(/\r?\n/)
          .filter((s) => s.trim().length > 0).length;
        const zone = resolveTextSafeZone(this.width, this.height, this.resolvedTypography.layout, lineCount);
        const sx = Math.max(0, Math.floor(zone.cx - zone.rx * 0.85));
        const sy = Math.max(0, Math.floor(zone.cy - zone.ry * 0.72));
        const sw = Math.max(8, Math.min(this.width - sx, Math.ceil(zone.rx * 1.7)));
        const sh = Math.max(8, Math.min(this.height - sy, Math.ceil(zone.ry * 1.44)));
        try {
          this.sampleCtx.drawImage(this.outCanvas, sx, sy, sw, sh, 0, 0, 16, 8);
          const img = this.sampleCtx.getImageData(0, 0, 16, 8);
          const measured = computeEffectiveBgLuminanceFromRgba(img.data, this.lumScratch);
          this.smoothedBgLum += (measured - this.smoothedBgLum) * 0.28;
        } catch {
          // Safe fallback if canvas readback is unavailable
        }
      }

      env.ctx = this.outCtx;
      env.sampledBgLum = this.smoothedBgLum;
      this.renderer.renderForegroundTypography(activeTypoLayer, env);
      env.ctx = this.compCtx;

      // Restrained top grain only so letter edges stay crisp on 9:16 mobile screens
      this.post.applyForegroundFinish(pc);
    }

    // 5b. Smooth eased cross-fade during live preset/genome swaps (never during export)
    if (!isExportFrame && this.crossfadeAlpha > 0.01) {
      this.outCtx.save();
      this.outCtx.globalCompositeOperation = 'source-over';
      this.outCtx.globalAlpha = this.crossfadeAlpha * this.crossfadeAlpha;
      this.outCtx.drawImage(this.crossfadeCanvas, 0, 0, this.width, this.height);
      this.outCtx.restore();
      this.crossfadeAlpha = Math.max(0, this.crossfadeAlpha - dt * 2.4);
    }

    return { choreo, accentHex: rgbToHexStr(sp.accent), mid: sb.mid };
  }

  dispose(): void {
    this.disposed = true;
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.isRecording || this.exportSnapshot) {
      this.cancelExport();
    }
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.src = '';
      this.audioEl.onloadedmetadata = null;
    }
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    this.sourceFile = null;
    this.decodedAudioBuffer = null;
    this.renderer.dispose();
    this.post.dispose();
    this.compCanvas.width = 0;
    this.compCanvas.height = 0;
    this.crossfadeCanvas.width = 0;
    this.crossfadeCanvas.height = 0;
    this.sampleCanvas.width = 0;
    this.sampleCanvas.height = 0;
    this.sampleCtx = null;
    if (this.audioCtx) {
      this.audioCtx.suspend().catch(() => {});
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
