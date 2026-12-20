import React from 'react';
import {
  Download,
  EyeOff,
  KeyRound,
  Loader2,
  Palette,
  Pause,
  Play,
  SlidersHorizontal,
  Type,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ApiQuotaSnapshot } from '../engine/apiQuotaManager';
import type { PresetManifestItem, VisualGenome } from '../engine/genome';
import type { QualityMode, ResolvedQualityTier } from '../engine/performance';
import type { AspectRatio } from '../engine/presets';
import type { SonicFingerprint } from '../engine/sonicFingerprint';
import { VisualistMark } from './VisualistMark';

export interface StudioTelemetryRefs {
  progressFill: React.RefObject<HTMLDivElement | null>;
  timeLabel: React.RefObject<HTMLSpanElement | null>;
  bpmLabel: React.RefObject<HTMLSpanElement | null>;
  fpsLabel: React.RefObject<HTMLSpanElement | null>;
  accentDot: React.RefObject<HTMLSpanElement | null>;
}

const ASPECT_OPTIONS: AspectRatio[] = ['9:16', '1:1', '16:9'];

interface StudioTopBarProps {
  genome: VisualGenome;
  fingerprint: SonicFingerprint;
  aspectRatio: AspectRatio;
  qualityMode: QualityMode;
  resolvedPreviewTier: ResolvedQualityTier;
  textVisible: boolean;
  textOpen: boolean;
  isRecording: boolean;
  exportOpen: boolean;
  isRemixingPalette: boolean;
  quota: ApiQuotaSnapshot;
  refs: StudioTelemetryRefs;
  onAspectChange: (ratio: AspectRatio) => void;
  onQualityChange: (mode: QualityMode) => void;
  onToggleTextPanel: () => void;
  onRemixPalette: () => void;
  onOpenExport: () => void;
  onOpenApiKeyModal: () => void;
  onHideUi: () => void;
  onUploadNew: () => void;
}

const TIER_SHORT: Record<ResolvedQualityTier, string> = {
  low: 'LOW',
  medium: 'MED',
  high: 'HIGH',
};

export const StudioTopBar: React.FC<StudioTopBarProps> = ({
  genome,
  fingerprint,
  aspectRatio,
  qualityMode,
  resolvedPreviewTier,
  textVisible,
  textOpen,
  isRecording,
  exportOpen,
  isRemixingPalette,
  quota,
  refs,
  onAspectChange,
  onQualityChange,
  onToggleTextPanel,
  onRemixPalette,
  onOpenExport,
  onOpenApiKeyModal,
  onHideUi,
  onUploadNew,
}) => {
  return (
    <header className="fixed top-0 right-0 left-0 z-30 flex h-12 items-center justify-between gap-2 border-b border-[#F2EDE4]/[0.09] bg-[#0B0A09]/92 px-3 sm:px-5">
      {/* Left: bespoke Visualist mark + active genome + chromatic swatch */}
      <div className="flex min-w-0 items-center gap-2.5">
        <VisualistMark
          size={20}
          label="Visualist"
          className={`shrink-0 transition-colors ${
            isRecording
              ? 'text-[#E04F2E]'
              : quota.hasPersonalKey
                ? 'text-[#C9A96E]'
                : 'text-[#F2EDE4]'
          }`}
        />
        <span className="hidden telemetry-mono text-[10px] font-semibold tracking-[0.16em] text-[#8E887E] sm:inline">
          VT
        </span>
        <span
          ref={refs.accentDot}
          aria-hidden="true"
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: genome.palette.accent }}
        />
        <span className="truncate font-[var(--font-editorial)] text-[17px] leading-none tracking-[-0.01em] text-[#F2EDE4]">
          {genome.title}
        </span>
        <span
          className="hidden items-center gap-1.5 rounded-[3px] border border-[#F2EDE4]/[0.08] bg-[#131210] px-2 py-0.5 telemetry-mono text-[9px] text-[#8E887E] xl:inline-flex"
          title={genome.rationale}
        >
          <span
            aria-hidden="true"
            className="flex items-center gap-0.5"
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: genome.sectionPalettes.intro.primary }} />
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: genome.palette.accent }} />
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: genome.sectionPalettes.breakdown.secondary }} />
          </span>
          <span className="whitespace-nowrap">{genome.colorMoodLabel}</span>
        </span>
      </div>

      {/* Right: telemetry + quota/key + quality + ratio + studio controls */}
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <div className="hidden items-center gap-1.5 pr-0.5 telemetry-mono text-[9.5px] text-[#8E887E] lg:flex">
          <span ref={refs.bpmLabel}>{Math.round(fingerprint.estimatedBpm)} BPM</span>
          <span className="text-[#F2EDE4]/20">·</span>
          <span ref={refs.fpsLabel}>60 FPS</span>
        </div>

        {/* Subtle API Key / Quota Pill */}
        <button
          type="button"
          onClick={onOpenApiKeyModal}
          aria-label="Open Gemini API key settings"
          title={quota.detailedLabel}
          className={`tactile-btn hidden h-6 shrink-0 items-center gap-1.5 rounded-[4px] border px-2 telemetry-mono text-[9px] md:inline-flex ${
            quota.hasPersonalKey
              ? 'border-[#C9A96E]/45 bg-[#C9A96E]/10 text-[#F2EDE4] hover:border-[#C9A96E]/70'
              : quota.isExhausted
                ? 'border-[#E04F2E]/45 bg-[#E04F2E]/10 text-[#F2EDE4] hover:border-[#E04F2E]/70'
                : 'border-[#F2EDE4]/[0.09] bg-[#131210] text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]'
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 rounded-full ${
              quota.hasPersonalKey
                ? 'bg-[#C9A96E]'
                : quota.isExhausted
                  ? 'bg-[#E04F2E]'
                  : 'bg-[#F2EDE4]/45'
            }`}
          />
          <KeyRound className="h-2.5 w-2.5" strokeWidth={1.6} />
          <span>{quota.hasPersonalKey ? 'Key Active' : `${quota.freeCallsRemaining}/${quota.freeCallLimit}`}</span>
        </button>

        {/* Preview Quality Selector */}
        <label className="relative inline-flex h-6 shrink-0 items-center">
          <span className="sr-only">Preview quality tier</span>
          <select
            value={qualityMode}
            onChange={(e) => onQualityChange(e.target.value as QualityMode)}
            aria-label="Preview quality"
            title={`Preview quality (${qualityMode === 'auto' ? `Auto resolved to ${TIER_SHORT[resolvedPreviewTier]}` : qualityMode.toUpperCase()}). Export quality is configured separately.`}
            className={`h-6 cursor-pointer appearance-none rounded-[4px] border bg-[#131210] px-2 telemetry-mono text-[9px] font-medium outline-none transition-colors ${
              qualityMode === 'low'
                ? 'border-[#C9A96E]/45 text-[#C9A96E]'
                : qualityMode === 'high'
                  ? 'border-[#F2EDE4]/30 text-[#F2EDE4]'
                  : qualityMode === 'medium'
                    ? 'border-[#F2EDE4]/18 text-[#F2EDE4]/85'
                    : 'border-[#F2EDE4]/[0.1] text-[#F2EDE4] hover:border-[#F2EDE4]/25'
            }`}
          >
            <option value="auto">AUTO ({TIER_SHORT[resolvedPreviewTier]})</option>
            <option value="high">HIGH</option>
            <option value="medium">MED</option>
            <option value="low">LOW</option>
          </select>
        </label>

        {/* Aspect Ratio */}
        <div
          role="group"
          aria-label="Output aspect ratio"
          className="hidden items-center rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#131210] p-0.5 sm:flex"
        >
          {ASPECT_OPTIONS.map((ratio) => {
            const active = ratio === aspectRatio;
            return (
              <button
                key={ratio}
                type="button"
                aria-pressed={active}
                onClick={() => onAspectChange(ratio)}
                className={`tactile-btn rounded-[3px] px-1.5 py-0.5 telemetry-mono text-[9.5px] ${
                  active ? 'bg-[#F2EDE4] font-medium text-[#0B0A09]' : 'text-[#8E887E] hover:text-[#F2EDE4]'
                }`}
              >
                {ratio}
              </button>
            );
          })}
        </div>

        {/* Text Edit / Hide */}
        <button
          type="button"
          onClick={onToggleTextPanel}
          aria-expanded={textOpen}
          aria-label={textVisible ? 'Edit or hide visualizer text' : 'Visualizer text hidden — click to edit or show'}
          title={textVisible ? 'Edit or hide text (T to toggle)' : 'Text hidden (T to show)'}
          className={`tactile-btn relative inline-flex h-7 items-center gap-1.5 rounded-[4px] border px-2 text-[11px] font-medium ${
            textOpen
              ? 'border-[#F2EDE4] bg-[#F2EDE4] text-[#0B0A09]'
              : !textVisible
                ? 'border-[#C9A96E]/45 bg-[#C9A96E]/12 text-[#C9A96E] hover:bg-[#C9A96E]/20'
                : 'border-[#F2EDE4]/[0.09] bg-[#131210] text-[#F2EDE4]/90 hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]'
          }`}
        >
          <Type className="h-3.5 w-3.5" strokeWidth={1.6} />
          <span className="hidden xl:inline">{textVisible ? 'Text' : 'Text off'}</span>
        </button>

        {/* Color Shift */}
        <button
          type="button"
          disabled={isRemixingPalette}
          onClick={onRemixPalette}
          aria-label="Color shift palette"
          className="tactile-btn inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#131210] px-2 text-[11px] font-medium text-[#F2EDE4]/90 hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4] disabled:opacity-45"
        >
          {isRemixingPalette ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Palette className="h-3.5 w-3.5" strokeWidth={1.6} />
          )}
          <span className="hidden xl:inline">Color</span>
        </button>

        {/* Export */}
        <button
          type="button"
          onClick={onOpenExport}
          aria-expanded={exportOpen}
          aria-label="Open export dialog"
          className={`tactile-btn inline-flex h-7 items-center gap-1.5 rounded-[4px] border px-2.5 text-[11px] font-medium ${
            isRecording
              ? 'border-[#E04F2E] bg-[#E04F2E] text-[#F2EDE4]'
              : exportOpen
                ? 'border-[#F2EDE4] bg-[#F2EDE4] text-[#0B0A09]'
                : 'border-[#F2EDE4]/22 bg-[#131210] text-[#F2EDE4] hover:border-[#F2EDE4]/45'
          }`}
        >
          {isRecording ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" strokeWidth={1.6} />
          )}
          <span className="hidden sm:inline">{isRecording ? 'Rec' : 'Export'}</span>
        </button>

        {/* Clean Record Mode (H) */}
        <button
          type="button"
          onClick={onHideUi}
          aria-label="Clean record mode (hide controls)"
          title="Clean Record Mode (H)"
          className="tactile-btn inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#131210] px-1.5 text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]"
        >
          <EyeOff className="h-3.5 w-3.5" strokeWidth={1.6} />
          <span className="hidden telemetry-mono text-[9px] lg:inline">H</span>
        </button>

        {/* New Track */}
        <button
          type="button"
          onClick={onUploadNew}
          aria-label="Upload new audio track"
          title="Load new track"
          className="tactile-btn inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#131210] text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]"
        >
          <Upload className="h-3.5 w-3.5" strokeWidth={1.6} />
        </button>
      </div>
    </header>
  );
};

interface StudioBottomDockProps {
  heroGenome: VisualGenome;
  activeSlotKey: string;
  presetManifest: PresetManifestItem[];
  cachedPresetIds: Set<string>;
  loadingPresetId: string | null;
  activeGenome: VisualGenome;
  fingerprint: SonicFingerprint;
  isPlaying: boolean;
  isMuted: boolean;
  promptOpen: boolean;
  refs: StudioTelemetryRefs;
  onTogglePlay: () => void;
  onToggleMute: () => void;
  onSeek: (progress01: number) => void;
  onSelectHero: () => void;
  onSelectPreset: (preset: PresetManifestItem) => void;
  onTogglePrompt: () => void;
}

export const StudioBottomDock: React.FC<StudioBottomDockProps> = ({
  heroGenome,
  activeSlotKey,
  presetManifest,
  cachedPresetIds,
  loadingPresetId,
  activeGenome,
  fingerprint,
  isPlaying,
  isMuted,
  promptOpen,
  refs,
  onTogglePlay,
  onToggleMute,
  onSeek,
  onSelectHero,
  onSelectPreset,
  onTogglePrompt,
}) => {
  const duration = Math.max(0.1, fingerprint.duration || 1);
  const peaks = fingerprint.waveformPeaks;

  const handleScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    onSeek(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)));
  };

  const heroSwatches: [string, string, string] = [
    heroGenome.sectionPalettes.intro.primary,
    heroGenome.palette.accent,
    heroGenome.sectionPalettes.breakdown.secondary,
  ];

  // Suppress unused warning cleanly while keeping activeGenome prop intact for strict API freeze
  void activeGenome;

  return (
    <nav
      aria-label="Studio transport and presets"
      className="pointer-events-auto fixed bottom-0 left-0 right-0 z-30 border-t border-[#F2EDE4]/[0.09] bg-[#131210]/96 px-3 py-2 sm:bottom-3 sm:left-1/2 sm:right-auto sm:w-[min(96vw,1120px)] sm:-translate-x-1/2 sm:rounded-[6px] sm:border sm:px-3.5 sm:py-2"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        {/* Row 1 (mobile) / Left (desktop): Transport + precision scrub bar + timecode */}
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause playback' : 'Resume playback'}
            className={`tactile-btn relative flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] border ${
              isPlaying
                ? 'border-[#E04F2E] bg-[#E04F2E] text-[#F2EDE4]'
                : 'border-[#F2EDE4]/25 bg-[#F2EDE4] text-[#0B0A09] hover:bg-white'
            }`}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 translate-x-[0.5px]" />}
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
            className="tactile-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#0B0A09] text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]"
          >
            {isMuted ? <VolumeX className="h-3.5 w-3.5 text-[#E04F2E]" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>

          {/* Precision Waveform Timeline Scrub Bar */}
          <div className="flex min-w-[100px] flex-1 items-center gap-2.5">
            <div
              role="slider"
              tabIndex={0}
              aria-label="Track playback position"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={0}
              onClick={handleScrub}
              className="relative flex h-7 flex-1 cursor-pointer items-center gap-[1.5px] overflow-hidden rounded-[3px] border border-[#F2EDE4]/[0.07] bg-[#0B0A09] px-1"
            >
              {peaks.slice(0, 56).map((peak, i) => (
                <span
                  key={i}
                  className="flex-1 bg-[#F2EDE4]/24"
                  style={{ height: `${Math.max(16, Math.round(peak * 86))}%` }}
                />
              ))}
              {/* Vermilion playhead & played wash */}
              <div
                ref={refs.progressFill}
                className="pointer-events-none absolute inset-y-0 left-0 border-r-[2px] border-[#E04F2E] bg-[#E04F2E]/16"
                style={{ width: '0%' }}
              />
            </div>

            <span
              ref={refs.timeLabel}
              className="shrink-0 whitespace-nowrap text-right telemetry-mono text-[10px] text-[#8E887E]"
              data-duration={duration}
            >
              0:00 / 0:00
            </span>
          </div>
        </div>

        {/* Hairline vertical divider */}
        <span className="hidden h-7 w-px shrink-0 bg-[#F2EDE4]/[0.09] sm:inline" />

        {/* Row 2 (mobile scrollable rail) / Right (desktop): 1 Hero + 3 Preset cards + Remix trigger */}
        <div className="no-scrollbar flex w-full items-center gap-1.5 overflow-x-auto sm:w-auto sm:overflow-visible">
          {/* Hero Card */}
          <button
            type="button"
            onClick={onSelectHero}
            aria-pressed={activeSlotKey === 'hero'}
            className={`tactile-btn flex h-[42px] shrink-0 flex-col justify-center gap-0.5 rounded-[4px] border px-2.5 text-left ${
              activeSlotKey === 'hero'
                ? 'border-[#F2EDE4]/40 bg-[#F2EDE4]/[0.09] text-[#F2EDE4]'
                : 'border-[#F2EDE4]/[0.08] bg-[#0B0A09] text-[#8E887E] hover:border-[#F2EDE4]/22 hover:text-[#F2EDE4]'
            }`}
          >
            <div className="flex items-center gap-1.5">
              <span className="flex items-center gap-[3px]">
                {heroSwatches.map((hex, i) => (
                  <span key={i} className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: hex }} />
                ))}
              </span>
              <span className="text-[11px] font-medium leading-[1.2] text-[#F2EDE4]">Hero</span>
            </div>
            <span className="telemetry-mono text-[8px] leading-[1.1] text-[#C9A96E]">Live</span>
          </button>

          {/* 3 Deferred Preset Cards */}
          {presetManifest.map((preset) => {
            const active = activeSlotKey === preset.id;
            const isLoading = loadingPresetId === preset.id;
            const isCached = cachedPresetIds.has(preset.id);
            return (
              <button
                key={preset.id}
                type="button"
                disabled={Boolean(loadingPresetId) && !isLoading}
                onClick={() => onSelectPreset(preset)}
                aria-pressed={active}
                title={`${preset.title} — ${preset.vibeLabel}${isCached ? ' (ready)' : ' (generates on click)'}`}
                className={`tactile-btn flex h-[42px] shrink-0 flex-col justify-center gap-0.5 rounded-[4px] border px-2.5 text-left ${
                  active
                    ? 'border-[#F2EDE4]/40 bg-[#F2EDE4]/[0.09] text-[#F2EDE4]'
                    : 'border-[#F2EDE4]/[0.08] bg-[#0B0A09] text-[#8E887E] hover:border-[#F2EDE4]/22 hover:text-[#F2EDE4]'
                } disabled:opacity-45`}
              >
                <div className="flex items-center gap-1.5">
                  {isLoading ? (
                    <Loader2 className="h-2.5 w-2.5 animate-spin text-[#E04F2E]" />
                  ) : (
                    <span className="flex items-center gap-[3px]">
                      {preset.paletteSwatches.map((hex, i) => (
                        <span key={i} className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: hex }} />
                      ))}
                    </span>
                  )}
                  <span className="max-w-[104px] truncate text-[11px] font-medium leading-[1.25] text-[#F2EDE4]">
                    {preset.title}
                  </span>
                </div>
                <span className="telemetry-mono text-[7.5px] leading-[1.1] text-[#635E56]">
                  {isCached ? 'Cached' : 'Generate on click'}
                </span>
              </button>
            );
          })}

          {/* Remix / Prompt Drawer Trigger */}
          <button
            type="button"
            onClick={onTogglePrompt}
            aria-expanded={promptOpen}
            aria-label="Open Prompt and Remix Studio"
            className={`tactile-btn inline-flex h-[42px] shrink-0 items-center gap-1.5 rounded-[4px] border px-3 text-[11px] font-medium ${
              promptOpen
                ? 'border-[#F2EDE4] bg-[#F2EDE4] text-[#0B0A09]'
                : 'border-[#F2EDE4]/[0.14] bg-[#0B0A09] text-[#F2EDE4] hover:border-[#F2EDE4]/35'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.6} />
            <span>Remix</span>
          </button>
        </div>
      </div>
    </nav>
  );
};
