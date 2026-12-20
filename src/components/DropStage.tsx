import React, { useRef, useState } from 'react';
import { ArrowUpFromLine, Eye, EyeOff, KeyRound, Music2 } from 'lucide-react';
import type { ApiQuotaSnapshot } from '../engine/apiQuotaManager';
import type { AspectRatio } from '../engine/presets';
import { RegistrationMarks } from './RegistrationMarks';
import { VisualistMark } from './VisualistMark';

export type AnalysisPhase = 'decoding' | 'fingerprinting' | 'composing';

interface DropStageProps {
  aspectRatio: AspectRatio;
  onAspectChange: (ratio: AspectRatio) => void;
  trackTitle: string;
  artist: string;
  lyrics: string;
  onTrackTitleChange: (val: string) => void;
  onArtistChange: (val: string) => void;
  onLyricsChange: (val: string) => void;
  onFileSelected: (file: File) => void;
  analyzing: boolean;
  analysisPhase: AnalysisPhase;
  selectedFilename: string;
  errorMsg: string | null;
  uiHidden: boolean;
  onToggleHideUi: () => void;
  quota: ApiQuotaSnapshot;
  onOpenApiKeyModal: () => void;
}

const ASPECT_OPTIONS: AspectRatio[] = ['9:16', '1:1', '16:9'];

const PHASE_STEPS: Array<{ id: AnalysisPhase; num: string; label: string; pct: number }> = [
  { id: 'decoding', num: '01', label: 'Decoding Audio', pct: 32 },
  { id: 'fingerprinting', num: '02', label: 'Reading Transients & BPM', pct: 66 },
  { id: 'composing', num: '03', label: 'Directing Visual Genome', pct: 94 },
];

export const DropStage: React.FC<DropStageProps> = ({
  aspectRatio,
  onAspectChange,
  trackTitle,
  artist,
  lyrics,
  onTrackTitleChange,
  onArtistChange,
  onLyricsChange,
  onFileSelected,
  analyzing,
  analysisPhase,
  selectedFilename,
  errorMsg,
  uiHidden,
  onToggleHideUi,
  quota,
  onOpenApiKeyModal,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (analyzing) return;
    const file = e.dataTransfer.files?.[0];
    if (file) onFileSelected(file);
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onFileSelected(file);
    e.target.value = '';
  };

  const activeIdx = Math.max(0, PHASE_STEPS.findIndex((s) => s.id === analysisPhase));
  const currentStep = PHASE_STEPS[activeIdx];

  return (
    <div
      className="relative flex h-[100dvh] w-full flex-col overflow-y-auto overflow-x-hidden bg-[#0B0A09] text-[#F2EDE4] studio-scroll"
      onDragOver={(e) => {
        e.preventDefault();
        if (!analyzing) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={handleDrop}
    >
      {/* Quiet Top Editorial Header */}
      {!uiHidden && (
        <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#F2EDE4]/[0.09] bg-[#0B0A09]/92 px-4 sm:px-8">
          <div className="flex items-center gap-2.5">
            <VisualistMark
              size={22}
              label="Visualist mark"
              className={
                quota.hasPersonalKey
                  ? 'text-[#C9A96E] transition-colors'
                  : analyzing
                    ? 'text-[#E04F2E] transition-colors'
                    : 'text-[#F2EDE4] transition-colors'
              }
            />
            <span className="telemetry-mono text-[11px] font-semibold tracking-[0.18em] text-[#F2EDE4]">
              Visualist
            </span>
            <span className="hidden rounded-[3px] border border-[#F2EDE4]/12 bg-[#131210] px-1.5 py-0.5 telemetry-mono text-[9px] text-[#8E887E] sm:inline">
              VT
            </span>
            <span className="hidden h-3 w-px bg-[#F2EDE4]/12 md:inline" />
            <span className="hidden font-[var(--font-editorial)] text-[14px] italic text-[#8E887E] md:inline">
              a personal audio-visual studio
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Subtle API Key status pill */}
            <button
              type="button"
              onClick={onOpenApiKeyModal}
              aria-label="Open Gemini API key settings"
              className={`tactile-btn inline-flex h-7 items-center gap-1.5 rounded-[4px] border px-2.5 telemetry-mono text-[10px] ${
                quota.hasPersonalKey
                  ? 'border-[#C9A96E]/45 bg-[#C9A96E]/10 text-[#F2EDE4] hover:border-[#C9A96E]/70'
                  : quota.isExhausted
                    ? 'border-[#E04F2E]/45 bg-[#E04F2E]/10 text-[#F2EDE4] hover:border-[#E04F2E]/70'
                    : 'border-[#F2EDE4]/[0.1] bg-[#131210] text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]'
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
              <KeyRound className="hidden h-3 w-3 sm:inline" strokeWidth={1.5} />
              <span className="hidden sm:inline">
                {quota.hasPersonalKey ? 'Personal Key' : 'API Key'}
              </span>
              <span className="text-[#8E887E] sm:border-l sm:border-[#F2EDE4]/12 sm:pl-1.5">
                {quota.hasPersonalKey ? 'Active' : `${quota.freeCallsRemaining}/${quota.freeCallLimit}`}
              </span>
            </button>

            {/* Aspect Ratio Selector */}
            <div
              role="group"
              aria-label="Frame aspect ratio"
              className="flex items-center rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#131210] p-0.5"
            >
              {ASPECT_OPTIONS.map((ratio) => {
                const active = ratio === aspectRatio;
                return (
                  <button
                    key={ratio}
                    type="button"
                    disabled={analyzing}
                    onClick={() => onAspectChange(ratio)}
                    aria-pressed={active}
                    className={`tactile-btn rounded-[3px] px-2 py-1 telemetry-mono text-[10px] ${
                      active
                        ? 'bg-[#F2EDE4] font-medium text-[#0B0A09]'
                        : 'text-[#8E887E] hover:text-[#F2EDE4]'
                    }`}
                  >
                    {ratio}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onToggleHideUi}
              aria-label="Hide interface"
              className="tactile-btn inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#131210] text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]"
            >
              <EyeOff className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>
          </div>
        </header>
      )}

      {uiHidden && (
        <button
          type="button"
          onClick={onToggleHideUi}
          aria-label="Show interface"
          className="tactile-btn fixed top-4 right-4 z-30 inline-flex items-center gap-1.5 rounded-[4px] border border-[#F2EDE4]/18 bg-[#131210]/92 px-3 py-1.5 telemetry-mono text-[10px] text-[#F2EDE4] hover:border-[#F2EDE4]/35"
        >
          <Eye className="h-3 w-3" />
          Show UI
        </button>
      )}

      {/* Main Asymmetric Editorial Layout */}
      <main className="relative z-10 mx-auto flex w-full max-w-[1040px] flex-1 flex-col justify-center px-5 py-8 sm:px-8 sm:py-10">
        <input
          ref={inputRef}
          type="file"
          accept=".mp3,.wav,.m4a,.ogg,audio/*"
          className="hidden"
          onChange={handleFileInput}
          aria-label="Upload audio file"
        />

        {analyzing ? (
          /* Minimalist Studio Analyzing Readout (zero generic spinners) */
          <div className="console-panel-in relative mx-auto w-full max-w-[600px] rounded-[6px] border border-[#F2EDE4]/12 bg-[#131210] p-7 sm:p-10">
            <RegistrationMarks size={10} inset={-5} colorClass="bg-[#F2EDE4]/35" />

            <div className="flex items-center justify-between gap-4 border-b border-[#F2EDE4]/[0.09] pb-4">
              <div className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-[#E04F2E]" />
                <span className="telemetry-mono text-[10px] text-[#F2EDE4]">Signal Readout</span>
              </div>
              <span className="max-w-[260px] truncate font-[var(--font-mono)] text-[11px] text-[#8E887E]">
                {selectedFilename || 'AUDIO_TRACK'}
              </span>
            </div>

            <div className="mt-7">
              <p className="telemetry-mono text-[10px] text-[#C9A96E]">
                Step {currentStep.num} / 03
              </p>
              <h1 className="mt-2 font-[var(--font-editorial)] text-3xl leading-[1.08] font-normal tracking-[-0.02em] text-[#F2EDE4] sm:text-4xl">
                {currentStep.label}
              </h1>
            </div>

            {/* Horizontal hairline progress sweep */}
            <div className="relative mt-7 h-[2px] w-full overflow-hidden bg-[#F2EDE4]/10">
              <div
                className="h-full bg-[#E04F2E] transition-[width] duration-500 ease-out"
                style={{ width: `${currentStep.pct}%` }}
              />
              <div className="hairline-sweep absolute inset-y-0 left-0 w-1/3 bg-[#F2EDE4]/45" />
            </div>

            {/* Monospace step ticks */}
            <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {PHASE_STEPS.map((step, i) => {
                const isDone = i < activeIdx;
                const isCurrent = i === activeIdx;
                return (
                  <div
                    key={step.id}
                    className={`flex items-center gap-2 border-t pt-2.5 ${
                      isCurrent
                        ? 'border-[#E04F2E]'
                        : isDone
                          ? 'border-[#F2EDE4]/35'
                          : 'border-[#F2EDE4]/[0.08]'
                    }`}
                  >
                    <span
                      className={`telemetry-mono text-[10px] ${
                        isCurrent
                          ? 'text-[#E04F2E]'
                          : isDone
                            ? 'text-[#F2EDE4]'
                            : 'text-[#635E56]'
                      }`}
                    >
                      {step.num}
                    </span>
                    <span
                      className={`telemetry-mono text-[9.5px] leading-tight ${
                        isCurrent
                          ? 'text-[#F2EDE4]'
                          : isDone
                            ? 'text-[#8E887E]'
                            : 'text-[#635E56]'
                      }`}
                    >
                      {step.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="grid w-full grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-12">
            {/* Left Editorial Column */}
            <div className="flex flex-col justify-between lg:col-span-5 lg:pt-3">
              <div>
                <p className="telemetry-mono text-[10px] text-[#C9A96E]">
                  Frame {aspectRatio} · Browser Audio Analysis
                </p>
                <h1 className="mt-3 font-[var(--font-editorial)] text-[44px] leading-[1.02] font-normal tracking-[-0.025em] text-[#F2EDE4] sm:text-[56px]">
                  Drop a track.
                  <br />
                  <span className="italic text-[#F2EDE4]/92">Direct the visual.</span>
                </h1>
                <p className="mt-5 max-w-[360px] text-[13.5px] leading-[1.6] text-[#8E887E]">
                  An audio-reactive visualizer and kinetic typography console. Decodes BPM, drops, and
                  harmonic density locally, then composes a bespoke live shader rig with three alternate directions.
                </p>
              </div>

              {/* Quiet spec ledger */}
              <div className="mt-8 hidden grid-cols-3 gap-4 border-t border-[#F2EDE4]/[0.09] pt-4 lg:grid">
                <div>
                  <div className="telemetry-mono text-[9px] text-[#635E56]">Input</div>
                  <div className="mt-1 font-[var(--font-mono)] text-[11px] text-[#F2EDE4]">
                    MP3 / WAV / M4A
                  </div>
                </div>
                <div>
                  <div className="telemetry-mono text-[9px] text-[#635E56]">Quota</div>
                  <div className="mt-1 font-[var(--font-mono)] text-[11px] text-[#F2EDE4] tabular-nums">
                    {quota.hasPersonalKey ? 'Unlimited' : `${quota.freeCallsRemaining}/${quota.freeCallLimit} Free`}
                  </div>
                </div>
                <div>
                  <div className="telemetry-mono text-[9px] text-[#635E56]">Export</div>
                  <div className="mt-1 font-[var(--font-mono)] text-[11px] text-[#F2EDE4]">
                    1080p · 60 FPS
                  </div>
                </div>
              </div>
            </div>

            {/* Right Framed Audio Drop Bay + Human Maker's Note */}
            <div className="flex flex-col gap-4 lg:col-span-7">
              <div className="relative mx-1 sm:mx-0">
                <RegistrationMarks size={10} inset={-5} colorClass="bg-[#F2EDE4]/40" />

                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className={`tactile-btn group relative flex w-full flex-col items-center justify-center rounded-[6px] border p-3 text-center ${
                    dragging
                      ? 'border-[#E04F2E] bg-[#E04F2E]/[0.06]'
                      : 'border-[#F2EDE4]/[0.14] bg-[#131210] hover:border-[#F2EDE4]/30'
                  }`}
                >
                  {/* Subtle dashed inner track */}
                  <div
                    className={`flex w-full flex-col items-center justify-center gap-4 rounded-[4px] border border-dashed px-6 py-12 transition-colors sm:py-14 ${
                      dragging
                        ? 'border-[#E04F2E]/70 bg-[#0B0A09]/40'
                        : 'border-[#F2EDE4]/[0.14] bg-[#0B0A09]/55 group-hover:border-[#F2EDE4]/25'
                    }`}
                  >
                    <div
                      className={`flex h-11 w-11 items-center justify-center rounded-[4px] border transition-colors ${
                        dragging
                          ? 'border-[#E04F2E]/60 bg-[#E04F2E]/15 text-[#E04F2E]'
                          : 'border-[#F2EDE4]/[0.12] bg-[#131210] text-[#F2EDE4] group-hover:border-[#F2EDE4]/30'
                      }`}
                    >
                      {dragging ? (
                        <Music2 className="h-5 w-5" strokeWidth={1.5} />
                      ) : (
                        <ArrowUpFromLine className="h-5 w-5" strokeWidth={1.5} />
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-[14px] font-medium tracking-normal text-[#F2EDE4]">
                        {dragging ? 'Release to load onto console' : 'Drop audio file or click to load'}
                      </p>
                      <p className="telemetry-mono text-[10px] text-[#8E887E]">
                        MP3, WAV, M4A, or OGG · Output {aspectRatio}
                      </p>
                    </div>

                    <span className="mt-1 inline-flex h-9 items-center rounded-[4px] bg-[#F2EDE4] px-5 text-xs font-semibold tracking-[-0.01em] text-[#0B0A09] transition-colors group-hover:bg-white">
                      Select Audio File
                    </span>
                  </div>
                </button>
              </div>

              {/* Optional minimal cue inputs */}
              {!uiHidden && (
                <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-3">
                  <label className="block">
                    <span className="sr-only">Track title</span>
                    <input
                      type="text"
                      value={trackTitle}
                      onChange={(e) => onTrackTitleChange(e.target.value)}
                      placeholder="Title (optional)"
                      maxLength={80}
                      className="h-9 w-full rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#131210] px-3 text-xs text-[#F2EDE4] placeholder-[#635E56] outline-none transition-colors focus:border-[#F2EDE4]/30"
                    />
                  </label>
                  <label className="block">
                    <span className="sr-only">Artist name</span>
                    <input
                      type="text"
                      value={artist}
                      onChange={(e) => onArtistChange(e.target.value)}
                      placeholder="Artist (optional)"
                      maxLength={80}
                      className="h-9 w-full rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#131210] px-3 text-xs text-[#F2EDE4] placeholder-[#635E56] outline-none transition-colors focus:border-[#F2EDE4]/30"
                    />
                  </label>
                  <label className="block">
                    <span className="sr-only">Mood or lyric hint</span>
                    <input
                      type="text"
                      value={lyrics}
                      onChange={(e) => onLyricsChange(e.target.value)}
                      placeholder="Mood or lyric (optional)"
                      maxLength={240}
                      className="h-9 w-full rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#131210] px-3 text-xs text-[#F2EDE4] placeholder-[#635E56] outline-none transition-colors focus:border-[#F2EDE4]/30"
                    />
                  </label>
                </div>
              )}

              {/* Human Maker's Note (transparent & grounded) */}
              <div className="border-t border-[#F2EDE4]/[0.09] pt-3.5">
                <p className="text-[11.5px] leading-[1.6] text-[#8E887E]">
                  Built as an independent creative experiment. Because this runs on a shared free Gemini API key, each
                  visitor gets up to 2 AI-directed generations—and if the free quota is busy, even that might pause.
                  You&apos;ll still get a live visualizer, or you can{' '}
                  <button
                    type="button"
                    onClick={onOpenApiKeyModal}
                    className="text-[#C9A96E] underline decoration-[#C9A96E]/40 underline-offset-2 transition-colors hover:text-[#F2EDE4]"
                  >
                    drop your own free Gemini API key
                  </button>{' '}
                  for unlimited directing.
                </p>
              </div>

              {errorMsg && (
                <p
                  role="alert"
                  className="rounded-[4px] border border-[#E04F2E]/35 bg-[#E04F2E]/10 px-3 py-2 text-xs text-[#F2EDE4]"
                >
                  {errorMsg}
                </p>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Subtle Colophon Footer with viewfinder mark, local audio privacy & creator credit */}
      {!uiHidden && (
        <footer className="relative z-20 flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[#F2EDE4]/[0.07] px-4 py-3 sm:px-8">
          <div className="flex items-center gap-3">
            <VisualistMark size={28} className="shrink-0 text-[#F2EDE4]/80" />
            <div className="leading-tight">
              <div className="text-[11px] font-medium text-[#F2EDE4]/90">
                Visualist ·{' '}
                <span className="font-[var(--font-editorial)] italic font-normal text-[#8E887E]">
                  a personal audio-visual studio
                </span>
              </div>
              <div className="text-[10.5px] text-[#635E56]">
                Uploaded audio files are decoded and processed locally in your browser.
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-[#8E887E]">
            <span>
              Created by{' '}
              <span className="font-medium text-[#F2EDE4]/92">Darshan Dhakal</span>
            </span>
            <span aria-hidden="true" className="text-[#F2EDE4]/20">
              ·
            </span>
            <a
              href="https://www.instagram.com/muktinath_darsan"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Darshan Dhakal on Instagram (@muktinath_darsan)"
              className="inline-flex items-center gap-1 telemetry-mono text-[9.5px] text-[#C9A96E] transition-colors hover:text-[#F2EDE4]"
            >
              <svg
                aria-hidden="true"
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="shrink-0"
              >
                <rect x="2" y="2" width="20" height="20" rx="5" />
                <circle cx="12" cy="12" r="4" />
                <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
              </svg>
              <span>@muktinath_darsan</span>
            </a>
            <span aria-hidden="true" className="hidden text-[#F2EDE4]/16 md:inline">
              |
            </span>
            <span className="hidden telemetry-mono text-[9.5px] text-[#635E56] md:inline">
              VT · Web Audio · GLSL
            </span>
          </div>
        </footer>
      )}
    </div>
  );
};
