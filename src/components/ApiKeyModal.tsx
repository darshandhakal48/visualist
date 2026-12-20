import React, { useEffect, useState } from 'react';
import { ExternalLink, Eye, EyeOff, KeyRound, Trash2, X } from 'lucide-react';
import type { ApiQuotaSnapshot } from '../engine/apiQuotaManager';
import { RegistrationMarks } from './RegistrationMarks';

interface ApiKeyModalProps {
  open: boolean;
  savedKey: string;
  quota: ApiQuotaSnapshot;
  onSaveKey: (rawKey: string) => void;
  onClearKey: () => void;
  onClose: () => void;
}

export const ApiKeyModal: React.FC<ApiKeyModalProps> = ({
  open,
  savedKey,
  quota,
  onSaveKey,
  onClearKey,
  onClose,
}) => {
  const [draft, setDraft] = useState(savedKey);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(savedKey);
      setRevealed(false);
    }
  }, [open, savedKey]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) {
      onClearKey();
    } else {
      onSaveKey(cleaned);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0B0A09]/85 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Personal Gemini API key settings"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="console-panel-in relative w-[min(94vw,460px)] rounded-[6px] border border-[#F2EDE4]/14 bg-[#131210] p-6">
        <RegistrationMarks size={8} inset={-4} colorClass="bg-[#F2EDE4]/40" />

        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#F2EDE4]/[0.09] pb-4">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="h-3.5 w-3.5 text-[#C9A96E]" strokeWidth={1.6} />
              <span className="telemetry-mono text-[10px] text-[#8E887E]">API Configuration</span>
            </div>
            <h2 className="mt-1.5 font-[var(--font-editorial)] text-[28px] leading-none font-normal tracking-[-0.02em] text-[#F2EDE4]">
              Personal Gemini Key
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close API key modal"
            className="tactile-btn inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#0B0A09] text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Status Strip */}
        <div className="mt-4 flex items-center justify-between gap-3 rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#0B0A09] px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                quota.hasPersonalKey
                  ? 'bg-[#C9A96E]'
                  : quota.isExhausted
                    ? 'bg-[#E04F2E]'
                    : 'bg-[#F2EDE4]/60'
              }`}
            />
            <span className="telemetry-mono text-[10px] text-[#F2EDE4]">
              {quota.hasPersonalKey ? 'Personal Key · Active' : 'Shared Free Tier'}
            </span>
          </div>
          <span className="telemetry-mono text-[10px] text-[#8E887E]">
            {quota.hasPersonalKey ? 'Unlimited' : `${quota.freeCallsRemaining}/${quota.freeCallLimit} Left`}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <label className="block">
            <span className="mb-1.5 flex items-center justify-between">
              <span className="telemetry-mono text-[10px] text-[#8E887E]">Gemini API Key</span>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-[#C9A96E] underline decoration-[#C9A96E]/35 underline-offset-2 transition-colors hover:text-[#F2EDE4]"
              >
                Get a free key
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            </span>

            <div className="relative flex items-center">
              <input
                type={revealed ? 'text' : 'password'}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="AIza..."
                autoComplete="off"
                spellCheck={false}
                className="h-10 w-full rounded-[4px] border border-[#F2EDE4]/[0.12] bg-[#0B0A09] pr-10 pl-3 font-[var(--font-mono)] text-xs text-[#F2EDE4] placeholder-[#635E56] outline-none transition-colors focus:border-[#C9A96E]/70"
              />
              <button
                type="button"
                onClick={() => setRevealed((prev) => !prev)}
                aria-label={revealed ? 'Hide API key' : 'Show API key'}
                className="absolute right-2 inline-flex h-6 w-6 items-center justify-center rounded-[4px] text-[#8E887E] transition-colors hover:text-[#F2EDE4]"
              >
                {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </label>

          <p className="text-[11px] leading-relaxed text-[#8E887E]">
            Stored only in your browser. Sent directly to Google&apos;s Gemini API—never to our servers.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F2EDE4]/[0.09] pt-4">
            <button
              type="button"
              onClick={() => {
                setDraft('');
                onClearKey();
              }}
              disabled={!savedKey && !draft}
              className="tactile-btn inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#F2EDE4]/[0.09] bg-transparent px-3 text-xs font-medium text-[#8E887E] hover:border-[#E04F2E]/45 hover:text-[#E04F2E] disabled:opacity-35"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
              Clear Key
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="tactile-btn inline-flex h-9 items-center rounded-[4px] border border-[#F2EDE4]/[0.09] bg-transparent px-3.5 text-xs font-medium text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="tactile-btn inline-flex h-9 items-center rounded-[4px] bg-[#F2EDE4] px-4 text-xs font-semibold text-[#0B0A09] hover:bg-white"
              >
                Save Key
              </button>
            </div>
          </div>
        </form>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#F2EDE4]/[0.07] pt-3 text-[10.5px] text-[#635E56]">
          <span>
            Created by <span className="text-[#8E887E]">Darshan Dhakal</span>
          </span>
          <a
            href="https://www.instagram.com/muktinath_darsan"
            target="_blank"
            rel="noopener noreferrer"
            className="telemetry-mono text-[9.5px] text-[#C9A96E]/90 transition-colors hover:text-[#F2EDE4]"
          >
            Instagram · @muktinath_darsan
          </a>
        </div>
      </div>
    </div>
  );
};
