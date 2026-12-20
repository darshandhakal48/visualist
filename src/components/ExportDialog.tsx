import React, { useRef } from 'react';
import { CheckCircle2, Download, Film, Pause, Play, RotateCcw, Square, X } from 'lucide-react';
import {
  clampExportRange,
  estimateExportSizeBytes,
  formatExportModeLabel,
  formatExportSummaryLine,
  formatFileSize,
  formatTimeMMSS,
  getExportDimensions,
  resolveExportWindow,
  type CompletedExportInfo,
  type ExportConfig,
  type ExportFps,
  type ExportProgress,
  type ExportQuality,
  type ExportResolution,
} from '../engine/exportConfig';
import type { QualityMode, ResolvedQualityTier } from '../engine/performance';
import type { AspectRatio } from '../engine/presets';
import type { SonicFingerprint } from '../engine/sonicFingerprint';
import { RegistrationMarks } from './RegistrationMarks';

interface ExportDialogProps {
  open: boolean;
  aspectRatio: AspectRatio;
  previewMode: QualityMode;
  resolvedPreviewTier: ResolvedQualityTier;
  fingerprint: SonicFingerprint;
  accentHex: string;
  config: ExportConfig;
  isExporting: boolean;
  isPreviewingRange: boolean;
  exportProgress: ExportProgress | null;
  completedExport: CompletedExportInfo | null;
  onChange: (next: ExportConfig) => void;
  onSetStartFromPlayhead: () => void;
  onSetEndFromPlayhead: () => void;
  onTogglePreviewRange: () => void;
  onStartExport: () => void;
  onCancelExport: () => void;
  onResetCompleted: () => void;
  onClose: () => void;
}

const QUALITY_OPTIONS: Array<{ id: ExportQuality; label: string; tag: string; desc: string }> = [
  { id: 'high', label: 'High', tag: 'Recommended', desc: 'Full shaders, crisp bloom & detail' },
  { id: 'medium', label: 'Medium', tag: 'Balanced', desc: 'Great sharpness, faster render' },
  { id: 'low', label: 'Low', tag: 'Compact', desc: 'Smallest file for quick shares' },
];

const RES_OPTIONS: Array<{ id: ExportResolution; label: string }> = [
  { id: '1080p', label: '1080p HD' },
  { id: '720p', label: '720p' },
];
const FPS_OPTIONS: ExportFps[] = [60, 30];

export const ExportDialog: React.FC<ExportDialogProps> = ({
  open,
  aspectRatio,
  previewMode,
  resolvedPreviewTier,
  fingerprint,
  accentHex,
  config,
  isExporting,
  isPreviewingRange,
  exportProgress,
  completedExport,
  onChange,
  onSetStartFromPlayhead,
  onSetEndFromPlayhead,
  onTogglePreviewRange,
  onStartExport,
  onCancelExport,
  onResetCompleted,
  onClose,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragModeRef = useRef<'start' | 'end' | null>(null);

  if (!open) return null;

  const duration = Math.max(0.5, fingerprint.duration || 1);
  const win = resolveExportWindow(config, duration);
  const dims = getExportDimensions(aspectRatio, config.resolution);
  const estSize = formatFileSize(
    estimateExportSizeBytes(config.quality, config.resolution, config.fps, win.lengthSec),
  );
  const summaryLine = formatExportSummaryLine(previewMode, resolvedPreviewTier, config, duration);
  const startPct = (win.startSec / duration) * 100;
  const endPct = (win.endSec / duration) * 100;
  const peaks = fingerprint.waveformPeaks.slice(0, 72);

  const updateHandleFromClientX = (clientX: number, which: 'start' | 'end') => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const t = ratio * duration;
    const nextRange =
      which === 'start'
        ? clampExportRange(t, config.endSec, duration)
        : clampExportRange(config.startSec, t, duration);
    onChange({ ...config, rangeMode: 'custom', ...nextRange });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragModeRef.current || isExporting) return;
    updateHandleFromClientX(e.clientX, dragModeRef.current);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragModeRef.current) {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
      dragModeRef.current = null;
    }
  };

  const startHandleDrag = (which: 'start' | 'end') => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (isExporting) return;
    e.preventDefault();
    e.stopPropagation();
    dragModeRef.current = which;
    trackRef.current?.setPointerCapture?.(e.pointerId);
  };

  const pctDone = Math.round(Math.max(0, Math.min(1, exportProgress?.progress ?? 0)) * 100);
  const elapsedSec = exportProgress?.elapsedSec ?? 0;
  const totalSec = exportProgress?.totalSec ?? win.lengthSec;
  const frameIndex = exportProgress?.frameIndex ?? 0;
  const totalFrames = exportProgress?.totalFrames ?? Math.max(1, Math.round(win.lengthSec * config.fps));
  const phase = exportProgress?.phase ?? 'rendering';
  const mode = exportProgress?.mode ?? 'webcodecs-mp4';
  const modeLabel = formatExportModeLabel(mode);
  const etaSec =
    exportProgress?.etaSec !== undefined && exportProgress?.etaSec !== null
      ? Math.max(0, Math.ceil(exportProgress.etaSec))
      : phase === 'rendering'
        ? null
        : Math.max(0, Math.ceil(totalSec - elapsedSec));
  const statusHeadline =
    phase === 'analyzing'
      ? 'Analyzing audio spectrum…'
      : phase === 'finalizing'
        ? 'Finalizing & muxing video…'
        : `Rendering frame ${frameIndex} / ${totalFrames}`;
  void accentHex;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0A09]/88 p-3 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Export video studio"
    >
      <div className="console-panel-in relative max-h-[92dvh] w-[min(96vw,568px)] overflow-y-auto rounded-[6px] border border-[#F2EDE4]/14 bg-[#131210] p-5 studio-scroll sm:p-6">
        <RegistrationMarks size={9} inset={-4.5} colorClass="bg-[#F2EDE4]/38" />

        {/* Header */}
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-[#F2EDE4]/[0.09] pb-4">
          <div>
            <div className="flex items-center gap-2">
              <Film className="h-3.5 w-3.5 text-[#C9A96E]" strokeWidth={1.6} />
              <span className="telemetry-mono text-[9.5px] text-[#8E887E]">
                {completedExport ? 'Master Complete' : isExporting ? 'Recording Pass' : 'Export Sheet'}
              </span>
            </div>
            <h2 className="mt-1 font-[var(--font-editorial)] text-[28px] leading-none tracking-[-0.02em] text-[#F2EDE4]">
              {completedExport
                ? 'Export Ready'
                : isExporting
                  ? 'Rendering Export'
                  : 'Export Video'}
            </h2>
            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#8E887E]">
              {completedExport ? (
                <span>Your video is encoded and ready to save.</span>
              ) : isExporting ? (
                <span>Keep this window open until rendering finishes.</span>
              ) : (
                <>
                  <Pause className="h-3 w-3 text-[#C9A96E]" strokeWidth={2} />
                  <span>Main playback paused while configuring export</span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={isExporting ? onCancelExport : onClose}
            aria-label={isExporting ? 'Cancel export' : 'Close export dialog'}
            className="tactile-btn inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#0B0A09] text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* STATE 1: COMPLETED (Ready to preview & download) */}
        {completedExport ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-[4px] border border-[#C9A96E]/35 bg-[#C9A96E]/10 px-3 py-2 text-xs text-[#F2EDE4]">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#C9A96E]" />
              <span className="truncate font-[var(--font-mono)] text-[11px]">{completedExport.filename}</span>
            </div>

            <div className="overflow-hidden rounded-[4px] border border-[#F2EDE4]/[0.12] bg-[#0B0A09]">
              <video
                src={completedExport.url}
                controls
                playsInline
                className="mx-auto max-h-[320px] w-full bg-[#0B0A09] object-contain"
              />
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#0B0A09] p-3 text-center">
              <div>
                <div className="telemetry-mono text-[9px] text-[#635E56]">Resolution</div>
                <div className="mt-1 font-[var(--font-mono)] text-xs font-medium text-[#F2EDE4] tabular-nums">
                  {completedExport.width}×{completedExport.height}
                </div>
              </div>
              <div>
                <div className="telemetry-mono text-[9px] text-[#635E56]">Length</div>
                <div className="mt-1 font-[var(--font-mono)] text-xs font-medium text-[#F2EDE4] tabular-nums">
                  {completedExport.durationSec.toFixed(1)}s · {completedExport.fps} FPS
                </div>
              </div>
              <div>
                <div className="telemetry-mono text-[9px] text-[#635E56]">File Size</div>
                <div className="mt-1 font-[var(--font-mono)] text-xs font-medium text-[#F2EDE4] tabular-nums">
                  {formatFileSize(completedExport.sizeBytes)}
                </div>
              </div>
            </div>

            {completedExport.mode && (
              <div className="text-center telemetry-mono text-[9.5px] text-[#8E887E]">
                Encoded via {formatExportModeLabel(completedExport.mode)}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F2EDE4]/[0.09] pt-4">
              <button
                type="button"
                onClick={onResetCompleted}
                className="tactile-btn inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#F2EDE4]/[0.1] bg-[#0B0A09] px-3 text-xs font-medium text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Export Another
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="tactile-btn inline-flex h-9 items-center rounded-[4px] border border-[#F2EDE4]/[0.1] bg-[#0B0A09] px-3.5 text-xs font-medium text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]"
                >
                  Done
                </button>
                <a
                  href={completedExport.url}
                  download={completedExport.filename}
                  className="tactile-btn inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[#F2EDE4] px-4 text-xs font-semibold text-[#0B0A09] hover:bg-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Video
                </a>
              </div>
            </div>
          </div>
        ) : isExporting ? (
          /* STATE 2: RENDERING PROGRESS */
          <div className="space-y-4 py-1">
            <div className="flex items-center justify-between rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#0B0A09] px-3.5 py-2.5 text-[11px] text-[#F2EDE4]/90">
              <span className="font-[var(--font-mono)] text-[10.5px] tabular-nums">{summaryLine}</span>
              <span className="font-[var(--font-mono)] text-[10.5px] text-[#8E887E] tabular-nums">
                {dims.width}×{dims.height}
              </span>
            </div>

            <div className="space-y-2.5 rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#0B0A09] p-4">
              <div className="flex items-center justify-between gap-2 pb-1">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-[3px] border px-2 py-0.5 telemetry-mono text-[9px] ${
                    mode === 'mediarecorder'
                      ? 'border-[#C9A96E]/45 bg-[#C9A96E]/10 text-[#C9A96E]'
                      : 'border-[#F2EDE4]/[0.12] bg-[#131210] text-[#F2EDE4]/80'
                  }`}
                >
                  {modeLabel}
                </span>
                <span className="telemetry-mono text-[9px] text-[#635E56]">
                  {phase === 'analyzing' ? 'STEP 1/3' : phase === 'rendering' ? 'STEP 2/3' : 'STEP 3/3'}
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-2">
                <span className="flex items-center gap-2 text-xs font-medium text-[#F2EDE4]">
                  <span className="h-2 w-2 rounded-full bg-[#E04F2E]" />
                  {statusHeadline}
                </span>
                <span className="font-[var(--font-mono)] text-xl font-medium text-[#F2EDE4] tabular-nums">
                  {pctDone}%
                </span>
              </div>

              <div className="h-1.5 w-full overflow-hidden bg-[#F2EDE4]/10">
                <div
                  className="h-full bg-[#E04F2E] transition-[width] duration-150"
                  style={{ width: `${pctDone}%` }}
                />
              </div>

              <div className="flex items-center justify-between pt-0.5 telemetry-mono text-[9.5px] text-[#8E887E]">
                <span>
                  {formatTimeMMSS(elapsedSec)} / {formatTimeMMSS(totalSec)}
                  {phase === 'rendering' ? ` · ${pctDone}%` : ''}
                </span>
                <span>{etaSec !== null ? `~${etaSec}s remaining` : 'Estimating…'}</span>
              </div>
            </div>

            {mode === 'mediarecorder' && (
              <p className="rounded-[4px] border border-[#C9A96E]/30 bg-[#C9A96E]/8 px-3 py-2 text-[10.5px] leading-relaxed text-[#C9A96E]">
                WebCodecs hardware encoding is unavailable in this browser, so Visualist is using the real-time
                MediaRecorder fallback. Keep this tab focused for best smoothness.
              </p>
            )}

            <p className="text-[11px] leading-relaxed text-[#8E887E]">
              Export renders at your chosen quality independently of preview settings. Your previous preview tier and
              track position are preserved automatically.
            </p>

            <div className="flex justify-end border-t border-[#F2EDE4]/[0.09] pt-4">
              <button
                type="button"
                onClick={onCancelExport}
                className="tactile-btn inline-flex h-9 items-center rounded-[4px] border border-[#E04F2E]/50 bg-[#E04F2E]/15 px-4 text-xs font-medium text-[#F2EDE4] hover:bg-[#E04F2E]/25"
              >
                Cancel Export
              </button>
            </div>
          </div>
        ) : (
          /* STATE 3: CONFIGURE */
          <div className="space-y-4">
            {/* Compact Output Spec Strip */}
            <div className="grid grid-cols-4 gap-2 rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#0B0A09] px-3 py-2.5 text-center">
              <div>
                <div className="telemetry-mono text-[8.5px] text-[#635E56]">Output</div>
                <div className="mt-1 font-[var(--font-mono)] text-[11px] font-medium text-[#F2EDE4] tabular-nums">
                  {dims.width}×{dims.height}
                </div>
              </div>
              <div>
                <div className="telemetry-mono text-[8.5px] text-[#635E56]">Rate</div>
                <div className="mt-1 font-[var(--font-mono)] text-[11px] font-medium text-[#F2EDE4] tabular-nums">
                  {config.fps} FPS
                </div>
              </div>
              <div>
                <div className="telemetry-mono text-[8.5px] text-[#635E56]">Duration</div>
                <div className="mt-1 font-[var(--font-mono)] text-[11px] font-medium text-[#F2EDE4] tabular-nums">
                  {win.lengthSec.toFixed(1)}s
                </div>
              </div>
              <div>
                <div className="telemetry-mono text-[8.5px] text-[#635E56]">Est. Size</div>
                <div className="mt-1 font-[var(--font-mono)] text-[11px] font-medium text-[#F2EDE4] tabular-nums">
                  ~{estSize}
                </div>
              </div>
            </div>

            {/* Preview vs Export reassurance note */}
            <div
              data-testid="export-summary-banner"
              className="rounded-[4px] border border-[#F2EDE4]/[0.08] bg-[#0B0A09]/70 px-3 py-2 font-[var(--font-mono)] text-[10.5px] text-[#8E887E] tabular-nums"
            >
              {summaryLine}
            </div>

            {/* Export Quality Tier */}
            <div>
              <span className="mb-1.5 block telemetry-mono text-[9.5px] text-[#8E887E]">Export Quality</span>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                {QUALITY_OPTIONS.map((opt) => {
                  const active = config.quality === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChange({ ...config, quality: opt.id })}
                      className={`tactile-btn flex flex-col items-start rounded-[4px] border px-3 py-2.5 text-left ${
                        active
                          ? 'border-[#F2EDE4]/45 bg-[#F2EDE4]/[0.08] text-[#F2EDE4]'
                          : 'border-[#F2EDE4]/[0.08] bg-[#0B0A09] text-[#8E887E] hover:border-[#F2EDE4]/22 hover:text-[#F2EDE4]'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-[#F2EDE4]">{opt.label}</span>
                        <span
                          className={`telemetry-mono text-[8px] ${
                            active ? 'text-[#C9A96E]' : 'text-[#635E56]'
                          }`}
                        >
                          {opt.tag}
                        </span>
                      </div>
                      <span
                        className={`mt-1 text-[10px] leading-snug ${
                          active ? 'text-[#F2EDE4]/80' : 'text-[#635E56]'
                        }`}
                      >
                        {opt.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Resolution + Frame rate */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="mb-1.5 block telemetry-mono text-[9.5px] text-[#8E887E]">Resolution</span>
                <div className="grid grid-cols-2 gap-0.5 rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#0B0A09] p-0.5">
                  {RES_OPTIONS.map((res) => {
                    const active = config.resolution === res.id;
                    return (
                      <button
                        key={res.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onChange({ ...config, resolution: res.id })}
                        className={`tactile-btn rounded-[3px] py-1.5 font-[var(--font-mono)] text-[10.5px] tabular-nums ${
                          active ? 'bg-[#F2EDE4] font-medium text-[#0B0A09]' : 'text-[#8E887E] hover:text-[#F2EDE4]'
                        }`}
                      >
                        {res.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="mb-1.5 block telemetry-mono text-[9.5px] text-[#8E887E]">Frame Rate</span>
                <div className="grid grid-cols-2 gap-0.5 rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#0B0A09] p-0.5">
                  {FPS_OPTIONS.map((fps) => {
                    const active = config.fps === fps;
                    return (
                      <button
                        key={fps}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onChange({ ...config, fps })}
                        className={`tactile-btn rounded-[3px] py-1.5 font-[var(--font-mono)] text-[10.5px] tabular-nums ${
                          active ? 'bg-[#F2EDE4] font-medium text-[#0B0A09]' : 'text-[#8E887E] hover:text-[#F2EDE4]'
                        }`}
                      >
                        {fps} FPS
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Range / Section Selector */}
            <div className="rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#0B0A09] p-3">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="telemetry-mono text-[9.5px] text-[#8E887E]">Section</span>
                <div className="flex items-center rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#131210] p-0.5">
                  <button
                    type="button"
                    aria-pressed={config.rangeMode === 'whole'}
                    onClick={() => onChange({ ...config, rangeMode: 'whole' })}
                    className={`tactile-btn rounded-[3px] px-2.5 py-1 text-[10.5px] font-medium ${
                      config.rangeMode === 'whole'
                        ? 'bg-[#F2EDE4] text-[#0B0A09]'
                        : 'text-[#8E887E] hover:text-[#F2EDE4]'
                    }`}
                  >
                    Whole Track
                  </button>
                  <button
                    type="button"
                    aria-pressed={config.rangeMode === 'custom'}
                    onClick={() => onChange({ ...config, rangeMode: 'custom' })}
                    className={`tactile-btn rounded-[3px] px-2.5 py-1 text-[10.5px] font-medium ${
                      config.rangeMode === 'custom'
                        ? 'bg-[#F2EDE4] text-[#0B0A09]'
                        : 'text-[#8E887E] hover:text-[#F2EDE4]'
                    }`}
                  >
                    Custom Section
                  </button>
                </div>
              </div>

              {config.rangeMode === 'custom' ? (
                <div className="space-y-2.5">
                  <div
                    ref={trackRef}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    className="relative flex h-12 touch-none items-center gap-[1.5px] overflow-hidden rounded-[3px] border border-[#F2EDE4]/[0.1] bg-[#131210] px-1 select-none"
                  >
                    {peaks.map((peak, i) => (
                      <span
                        key={i}
                        className="flex-1 bg-[#F2EDE4]/28"
                        style={{ height: `${Math.max(16, Math.round(peak * 90))}%` }}
                      />
                    ))}

                    <div
                      className="pointer-events-none absolute inset-y-0 left-0 bg-[#0B0A09]/76"
                      style={{ width: `${startPct}%` }}
                    />
                    <div
                      className="pointer-events-none absolute inset-y-0 right-0 bg-[#0B0A09]/76"
                      style={{ width: `${Math.max(0, 100 - endPct)}%` }}
                    />
                    <div
                      className="pointer-events-none absolute inset-y-0 border-y border-[#E04F2E]/75 bg-[#E04F2E]/12"
                      style={{
                        left: `${startPct}%`,
                        width: `${Math.max(1, endPct - startPct)}%`,
                      }}
                    />

                    <button
                      type="button"
                      aria-label="Drag export start time"
                      onPointerDown={startHandleDrag('start')}
                      className="absolute inset-y-0 z-10 w-2.5 -translate-x-1/2 cursor-ew-resize rounded-[1px] border-x border-[#0B0A09] bg-[#F2EDE4]"
                      style={{ left: `${startPct}%` }}
                    />
                    <button
                      type="button"
                      aria-label="Drag export end time"
                      onPointerDown={startHandleDrag('end')}
                      className="absolute inset-y-0 z-10 w-2.5 -translate-x-1/2 cursor-ew-resize rounded-[1px] border-x border-[#0B0A09] bg-[#F2EDE4]"
                      style={{ left: `${endPct}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1.5 text-[11px] text-[#8E887E]">
                        <span>Start</span>
                        <input
                          type="number"
                          min={0}
                          max={Math.max(0, duration - 0.5)}
                          step={0.5}
                          value={Number(win.startSec.toFixed(1))}
                          onChange={(e) => {
                            const next = clampExportRange(Number(e.target.value), config.endSec, duration);
                            onChange({ ...config, ...next });
                          }}
                          className="h-7 w-16 rounded-[4px] border border-[#F2EDE4]/[0.12] bg-[#131210] px-2 font-[var(--font-mono)] text-[11px] text-[#F2EDE4] tabular-nums outline-none focus:border-[#C9A96E]/65"
                        />
                        <span>s</span>
                      </label>

                      <label className="flex items-center gap-1.5 text-[11px] text-[#8E887E]">
                        <span>End</span>
                        <input
                          type="number"
                          min={0.5}
                          max={duration}
                          step={0.5}
                          value={Number(win.endSec.toFixed(1))}
                          onChange={(e) => {
                            const next = clampExportRange(config.startSec, Number(e.target.value), duration);
                            onChange({ ...config, ...next });
                          }}
                          className="h-7 w-16 rounded-[4px] border border-[#F2EDE4]/[0.12] bg-[#131210] px-2 font-[var(--font-mono)] text-[11px] text-[#F2EDE4] tabular-nums outline-none focus:border-[#C9A96E]/65"
                        />
                        <span>s</span>
                      </label>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={onSetStartFromPlayhead}
                        className="tactile-btn rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#131210] px-2 py-1 text-[10px] text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]"
                      >
                        Set start
                      </button>
                      <button
                        type="button"
                        onClick={onSetEndFromPlayhead}
                        className="tactile-btn rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#131210] px-2 py-1 text-[10px] text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]"
                      >
                        Set end
                      </button>
                      <button
                        type="button"
                        onClick={onTogglePreviewRange}
                        className={`tactile-btn inline-flex items-center gap-1 rounded-[4px] border px-2 py-1 text-[10px] font-medium ${
                          isPreviewingRange
                            ? 'border-[#E04F2E]/55 bg-[#E04F2E]/18 text-[#F2EDE4]'
                            : 'border-[#F2EDE4]/[0.14] bg-[#131210] text-[#F2EDE4] hover:border-[#F2EDE4]/35'
                        }`}
                      >
                        {isPreviewingRange ? (
                          <>
                            <Square className="h-2.5 w-2.5 fill-current" />
                            Stop
                          </>
                        ) : (
                          <>
                            <Play className="h-2.5 w-2.5" />
                            Preview
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between font-[var(--font-mono)] text-[11px] text-[#8E887E] tabular-nums">
                  <span>
                    {formatTimeMMSS(0)} – {formatTimeMMSS(duration)} ({win.lengthSec.toFixed(1)}s)
                  </span>
                  <button
                    type="button"
                    onClick={onTogglePreviewRange}
                    className={`tactile-btn inline-flex items-center gap-1 rounded-[4px] border px-2.5 py-1 font-sans text-[10px] font-medium ${
                      isPreviewingRange
                        ? 'border-[#E04F2E]/55 bg-[#E04F2E]/18 text-[#F2EDE4]'
                        : 'border-[#F2EDE4]/[0.12] bg-[#131210] text-[#F2EDE4] hover:border-[#F2EDE4]/30'
                    }`}
                  >
                    {isPreviewingRange ? (
                      <>
                        <Square className="h-2.5 w-2.5 fill-current" />
                        Stop
                      </>
                    ) : (
                      <>
                        <Play className="h-2.5 w-2.5" />
                        Preview
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            {/* Footer actions */}
            <div className="flex items-center justify-end gap-2 border-t border-[#F2EDE4]/[0.09] pt-4">
              <button
                type="button"
                onClick={onClose}
                className="tactile-btn inline-flex h-9 items-center rounded-[4px] border border-[#F2EDE4]/[0.1] bg-[#0B0A09] px-3.5 text-xs font-medium text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onStartExport}
                className="tactile-btn inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[#F2EDE4] px-4 text-xs font-semibold text-[#0B0A09] hover:bg-white"
              >
                <Download className="h-3.5 w-3.5" />
                Start Export
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
