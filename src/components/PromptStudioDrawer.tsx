import React from 'react';
import { ArrowUpRight, Loader2, Shuffle, X } from 'lucide-react';
import type { ApiQuotaSnapshot } from '../engine/apiQuotaManager';
import type { SessionGenomeEntry } from '../engine/genome';
import { RegistrationMarks } from './RegistrationMarks';

interface PromptStudioDrawerProps {
  open: boolean;
  prompt: string;
  onPromptChange: (val: string) => void;
  isBusy: boolean;
  busyAction: 'remix' | 'generate' | null;
  sessionHistory: SessionGenomeEntry[];
  activeGenomeId: string;
  quota: ApiQuotaSnapshot;
  onOpenApiKeyModal: () => void;
  onClose: () => void;
  onRemixCurrent: () => void;
  onGenerateNew: () => void;
  onSelectSessionEntry: (entry: SessionGenomeEntry) => void;
}

const ORIGIN_LABEL: Record<SessionGenomeEntry['origin'], string> = {
  hero: 'Hero',
  preset: 'Preset',
  prompt: 'Prompt',
  remix: 'Remix',
  morph: 'Morph',
  color: 'Color',
};

const MOOD_STARTERS = [
  '16mm crimson print, sharp snare cuts',
  'Warm brass contours, slow nocturnal drift',
  'Swiss brutalist grid, vermilion flashes',
];

export const PromptStudioDrawer: React.FC<PromptStudioDrawerProps> = ({
  open,
  prompt,
  onPromptChange,
  isBusy,
  busyAction,
  sessionHistory,
  activeGenomeId,
  quota,
  onOpenApiKeyModal,
  onClose,
  onRemixCurrent,
  onGenerateNew,
  onSelectSessionEntry,
}) => {
  if (!open) return null;

  const canSubmit = prompt.trim().length > 0 && !isBusy;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && canSubmit) {
      e.preventDefault();
      if (e.metaKey || e.ctrlKey) {
        onGenerateNew();
      } else {
        onRemixCurrent();
      }
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  return (
    <section
      aria-label="Prompt and Remix Studio"
      className="console-panel-in pointer-events-auto fixed bottom-[106px] left-1/2 z-40 w-[min(95vw,700px)] -translate-x-1/2 rounded-[6px] border border-[#F2EDE4]/14 bg-[#131210]/98 p-4 sm:bottom-[82px]"
    >
      <RegistrationMarks size={8} inset={-4} colorClass="bg-[#F2EDE4]/35" />

      {/* Header + live quota badge */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#F2EDE4]/[0.09] pb-2.5">
        <div className="flex items-center gap-2.5">
          <h2 className="font-[var(--font-editorial)] text-[20px] leading-none tracking-[-0.015em] text-[#F2EDE4]">
            Direct &amp; Remix
          </h2>
          <button
            type="button"
            onClick={onOpenApiKeyModal}
            className={`tactile-btn inline-flex items-center gap-1.5 rounded-[3px] border px-2 py-0.5 telemetry-mono text-[9px] ${
              quota.hasPersonalKey
                ? 'border-[#C9A96E]/45 bg-[#C9A96E]/10 text-[#F2EDE4]'
                : quota.isExhausted
                  ? 'border-[#E04F2E]/45 bg-[#E04F2E]/10 text-[#F2EDE4]'
                  : 'border-[#F2EDE4]/[0.1] bg-[#0B0A09] text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                quota.hasPersonalKey
                  ? 'bg-[#C9A96E]'
                  : quota.isExhausted
                    ? 'bg-[#E04F2E]'
                    : 'bg-[#F2EDE4]/45'
              }`}
            />
            {quota.detailedLabel}
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close prompt studio"
          className="tactile-btn inline-flex h-6 w-6 items-center justify-center rounded-[4px] border border-[#F2EDE4]/[0.08] bg-[#0B0A09] text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Director note input + Remix / Generate */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="block flex-1">
          <span className="sr-only">Creative direction prompt</span>
          <input
            type="text"
            value={prompt}
            onChange={(e) => onPromptChange(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isBusy}
            placeholder="e.g. grainy 16mm crimson typography that fractures on the snare..."
            maxLength={320}
            className="h-9 w-full rounded-[4px] border border-[#F2EDE4]/[0.12] bg-[#0B0A09] px-3 text-xs text-[#F2EDE4] placeholder-[#635E56] outline-none transition-colors focus:border-[#C9A96E]/65"
          />
        </label>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={onRemixCurrent}
            aria-label="Remix current visualizer"
            className="tactile-btn inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[4px] border border-[#F2EDE4]/[0.14] bg-[#0B0A09] px-3 text-xs font-medium text-[#F2EDE4] hover:border-[#F2EDE4]/35 disabled:opacity-45 sm:flex-initial"
          >
            {busyAction === 'remix' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E04F2E]" />
            ) : (
              <Shuffle className="h-3 w-3" strokeWidth={1.6} />
            )}
            <span>Remix Current</span>
          </button>

          <button
            type="button"
            disabled={!canSubmit}
            onClick={onGenerateNew}
            aria-label="Generate new visualizer from prompt"
            className="tactile-btn inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[4px] bg-[#F2EDE4] px-3.5 text-xs font-semibold text-[#0B0A09] hover:bg-white disabled:opacity-40 sm:flex-initial"
          >
            {busyAction === 'generate' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.8} />
            )}
            <span>Generate New</span>
          </button>
        </div>
      </div>

      {/* 3 subtle mood-starter chips */}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {MOOD_STARTERS.map((starter) => (
          <button
            key={starter}
            type="button"
            onClick={() => onPromptChange(starter)}
            className="tactile-btn rounded-[3px] border border-[#F2EDE4]/[0.08] bg-[#0B0A09] px-2 py-1 text-[10.5px] text-[#8E887E] hover:border-[#F2EDE4]/22 hover:text-[#F2EDE4]"
          >
            {starter}
          </button>
        ))}
      </div>

      {/* Last 4 generated genomes session comparison strip */}
      {sessionHistory.length > 0 && (
        <div className="mt-3 border-t border-[#F2EDE4]/[0.09] pt-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="telemetry-mono text-[9.5px] text-[#8E887E]">Session Versions (A/B)</span>
            <span className="telemetry-mono text-[9.5px] text-[#635E56]">
              {sessionHistory.length}/4
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {sessionHistory.map((entry) => {
              const active = entry.genome.id === activeGenomeId;
              return (
                <button
                  key={entry.key}
                  type="button"
                  onClick={() => onSelectSessionEntry(entry)}
                  aria-pressed={active}
                  className={`tactile-btn flex flex-col gap-1 rounded-[4px] border px-2.5 py-2 text-left ${
                    active
                      ? 'border-[#F2EDE4]/38 bg-[#F2EDE4]/[0.08] text-[#F2EDE4]'
                      : 'border-[#F2EDE4]/[0.07] bg-[#0B0A09] text-[#8E887E] hover:border-[#F2EDE4]/22 hover:text-[#F2EDE4]'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1.5">
                    <span className="flex items-center gap-[3px]">
                      {entry.swatches.map((hex, i) => (
                        <span
                          key={i}
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </span>
                    <span className="telemetry-mono text-[8.5px] text-[#635E56]">
                      {ORIGIN_LABEL[entry.origin]}
                    </span>
                  </div>
                  <span className="truncate text-[11px] font-medium text-[#F2EDE4]">{entry.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
