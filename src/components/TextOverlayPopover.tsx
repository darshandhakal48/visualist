import React, { useState } from 'react';
import { Eye, EyeOff, RotateCcw, Type, X } from 'lucide-react';
import {
  splitHeadlineLines,
  type GenomeTypography,
  type TextBlendChoice,
  type TextOverlaySettings,
} from '../engine/genome';
import type { FontStyle } from '../engine/presets';
import {
  defaultOutlineForBlendMode,
  matchActiveTextPreset,
  TEXT_BLEND_OPTIONS,
  TEXT_BLEND_PRESETS,
} from '../engine/textLegibility';
import { RegistrationMarks } from './RegistrationMarks';

interface TextOverlayPopoverProps {
  open: boolean;
  settings: TextOverlaySettings;
  genomeTypography: GenomeTypography;
  onChange: (next: TextOverlaySettings) => void;
  onReset: () => void;
  onClose: () => void;
}

const LAYOUT_OPTIONS: Array<{ id: GenomeTypography['layout']; label: string }> = [
  { id: 'stack', label: 'Stack' },
  { id: 'ribbon', label: 'Ribbon' },
  { id: 'shear', label: 'Shear' },
  { id: 'orbital', label: 'Orbital' },
];

const FONT_OPTIONS: Array<{ id: FontStyle; label: string }> = [
  { id: 'brutalist', label: 'Brutalist' },
  { id: 'condensed', label: 'Condensed' },
  { id: 'serif', label: 'Serif' },
  { id: 'mono', label: 'Mono' },
];

export const TextOverlayPopover: React.FC<TextOverlayPopoverProps> = ({
  open,
  settings,
  genomeTypography,
  onChange,
  onReset,
  onClose,
}) => {
  const [activeLineTab, setActiveLineTab] = useState<1 | 2>(1);
  if (!open) return null;

  const [baseL1, baseL2] = splitHeadlineLines(genomeTypography.headline);
  const displayLine1 = settings.line1 !== null ? settings.line1 : (genomeTypography.line1 ?? baseL1);
  const displayLine2 = settings.line2 !== null ? settings.line2 : (genomeTypography.line2 ?? baseL2);
  const activeLineText = activeLineTab === 1 ? displayLine1 : displayLine2;
  const activeLineSize =
    activeLineTab === 1
      ? (settings.line1Size ?? genomeTypography.line1Size ?? 1)
      : (settings.line2Size ?? genomeTypography.line2Size ?? 1);
  const activeLineFont =
    activeLineTab === 1
      ? (settings.line1Font ?? settings.fontStyle ?? genomeTypography.line1Font ?? genomeTypography.fontStyle)
      : (settings.line2Font ?? settings.fontStyle ?? genomeTypography.line2Font ?? genomeTypography.fontStyle);
  const displaySubtext = settings.subtext !== null ? settings.subtext : genomeTypography.subtext;
  const activeLayout = settings.layout ?? genomeTypography.layout;

  const activeBlendChoice: TextBlendChoice =
    settings.textBlendMode ?? genomeTypography.blendMode ?? 'auto';
  const concreteBlend = activeBlendChoice === 'auto' ? 'screen' : activeBlendChoice;
  const activeOpacity = settings.textOpacity ?? genomeTypography.opacity ?? 0.78;
  const activeDepth = settings.textDepth ?? genomeTypography.depth ?? 0.56;
  const activeOutline =
    settings.textOutline ?? genomeTypography.outline ?? defaultOutlineForBlendMode(concreteBlend);
  const activeBeatDucking = settings.textBeatDucking ?? genomeTypography.beatDucking ?? true;
  const activePresetId = matchActiveTextPreset(settings, genomeTypography);

  const hasEdits =
    settings.headline !== null ||
    settings.line1 !== null ||
    settings.line2 !== null ||
    settings.line1Size !== null ||
    settings.line2Size !== null ||
    settings.line1Font !== null ||
    settings.line2Font !== null ||
    settings.subtext !== null ||
    settings.fontStyle !== null ||
    settings.layout !== null ||
    settings.textBlendMode !== null ||
    settings.textOpacity !== null ||
    settings.textDepth !== null ||
    settings.textOutline !== null ||
    settings.textBeatDucking !== null ||
    !settings.showCornerMeta;

  return (
    <section
      aria-label="Visualizer text controls"
      className="console-panel-in pointer-events-auto fixed top-14 right-3 z-40 max-h-[calc(100dvh-76px)] w-[min(92vw,342px)] overflow-y-auto rounded-[6px] border border-[#F2EDE4]/14 bg-[#131210]/98 p-4 sm:right-5"
    >
      <RegistrationMarks size={7} inset={-3.5} colorClass="bg-[#F2EDE4]/35" />

      {/* Header + Show/Hide master toggle */}
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#F2EDE4]/[0.09] pb-2.5">
        <div className="flex items-center gap-2">
          <Type className="h-3.5 w-3.5 text-[#C9A96E]" strokeWidth={1.6} />
          <h2 className="font-[var(--font-editorial)] text-[19px] leading-none text-[#F2EDE4]">
            Overlay Typography
          </h2>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-pressed={!settings.visible}
            onClick={() => onChange({ ...settings, visible: !settings.visible })}
            className={`tactile-btn inline-flex h-6 items-center gap-1 rounded-[4px] border px-2 telemetry-mono text-[9px] ${settings.visible
                ? 'border-[#F2EDE4]/[0.12] bg-[#0B0A09] text-[#F2EDE4] hover:border-[#F2EDE4]/30'
                : 'border-[#C9A96E]/45 bg-[#C9A96E]/12 text-[#C9A96E]'
              }`}
          >
            {settings.visible ? (
              <>
                <Eye className="h-2.5 w-2.5" strokeWidth={1.6} />
                <span>On</span>
              </>
            ) : (
              <>
                <EyeOff className="h-2.5 w-2.5" strokeWidth={1.6} />
                <span>Off</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close text controls"
            className="tactile-btn inline-flex h-6 w-6 items-center justify-center rounded-[4px] border border-[#F2EDE4]/[0.08] bg-[#0B0A09] text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Editor fields */}
      <div className={`space-y-3 transition-opacity ${settings.visible ? 'opacity-100' : 'opacity-45'}`}>
        {/* Compact L1 / L2 segmented tabs with independent text, size, and typeface */}
        <div className="rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#0B0A09]/80 p-2.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="telemetry-mono text-[9.5px] text-[#8E887E]">Headline Lines</span>
            <div className="grid grid-cols-2 gap-0.5 rounded-[4px] border border-[#F2EDE4]/[0.1] bg-[#131210] p-0.5">
              {([1, 2] as const).map((n) => {
                const active = activeLineTab === n;
                return (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActiveLineTab(n)}
                    className={`tactile-btn rounded-[3px] px-3 py-0.5 font-[var(--font-mono)] text-[10px] font-medium ${active ? 'bg-[#F2EDE4] text-[#0B0A09]' : 'text-[#8E887E] hover:text-[#F2EDE4]'
                      }`}
                  >
                    L{n}
                  </button>
                );
              })}
            </div>
          </div>

          <input
            type="text"
            aria-label={`Headline line ${activeLineTab}`}
            value={activeLineText}
            onChange={(e) => {
              const val = e.target.value;
              if (activeLineTab === 1) {
                onChange({ ...settings, visible: true, line1: val, line2: settings.line2 ?? displayLine2 });
              } else {
                onChange({ ...settings, visible: true, line1: settings.line1 ?? displayLine1, line2: val });
              }
            }}
            placeholder={`Line ${activeLineTab} text (empty to hide)`}
            maxLength={32}
            className="h-8 w-full rounded-[4px] border border-[#F2EDE4]/[0.1] bg-[#131210] px-2.5 text-xs text-[#F2EDE4] uppercase placeholder-[#635E56] outline-none transition-colors focus:border-[#C9A96E]/65"
          />

          <label className="block">
            <span className="mb-0.5 flex items-center justify-between telemetry-mono text-[9px] text-[#8E887E]">
              <span>L{activeLineTab} Size</span>
              <span className="tabular-nums text-[#F2EDE4]">{Math.round(activeLineSize * 100)}%</span>
            </span>
            <input
              type="range"
              aria-label={`Line ${activeLineTab} font size`}
              min={50}
              max={160}
              step={5}
              value={Math.round(activeLineSize * 100)}
              onChange={(e) => {
                const nextScale = Number(e.target.value) / 100;
                onChange(
                  activeLineTab === 1
                    ? { ...settings, visible: true, line1Size: nextScale }
                    : { ...settings, visible: true, line2Size: nextScale },
                );
              }}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[#F2EDE4]/12 accent-[#C9A96E]"
            />
          </label>

          <div>
            <span className="mb-1 block telemetry-mono text-[9px] text-[#8E887E]">L{activeLineTab} Typeface</span>
            <div className="grid grid-cols-4 gap-0.5 rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#131210] p-0.5">
              {FONT_OPTIONS.map((opt) => {
                const active = activeLineFont === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onChange(
                        activeLineTab === 1
                          ? { ...settings, visible: true, line1Font: opt.id }
                          : { ...settings, visible: true, line2Font: opt.id },
                      )
                    }
                    className={`tactile-btn rounded-[3px] py-1 text-[10px] font-medium ${active ? 'bg-[#F2EDE4] text-[#0B0A09]' : 'text-[#8E887E] hover:text-[#F2EDE4]'
                      }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <label className="block">
          <span className="mb-1 block telemetry-mono text-[9.5px] text-[#8E887E]">Corner Caption</span>
          <input
            type="text"
            value={displaySubtext}
            onChange={(e) => onChange({ ...settings, visible: true, subtext: e.target.value })}
            placeholder="Artist, album, or leave empty"
            maxLength={48}
            className="h-8 w-full rounded-[4px] border border-[#F2EDE4]/[0.1] bg-[#0B0A09] px-2.5 text-xs text-[#F2EDE4] uppercase placeholder-[#635E56] outline-none transition-colors focus:border-[#C9A96E]/65"
          />
        </label>

        {/* Layout selector */}
        <div>
          <span className="mb-1 block telemetry-mono text-[9.5px] text-[#8E887E]">Layout</span>
          <div className="grid grid-cols-4 gap-0.5 rounded-[4px] border border-[#F2EDE4]/[0.09] bg-[#0B0A09] p-0.5">
            {LAYOUT_OPTIONS.map((opt) => {
              const active = activeLayout === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ ...settings, visible: true, layout: opt.id })}
                  className={`tactile-btn rounded-[3px] py-1 text-[10px] font-medium ${active ? 'bg-[#F2EDE4] text-[#0B0A09]' : 'text-[#8E887E] hover:text-[#F2EDE4]'
                    }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Integration & Blend controls */}
        <div className="space-y-2.5 border-t border-[#F2EDE4]/[0.09] pt-2.5">
          <div className="flex items-center justify-between">
            <span className="telemetry-mono text-[9.5px] text-[#C9A96E]">Integration &amp; Blend</span>
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...settings,
                  visible: true,
                  textBlendMode: 'auto',
                  textOpacity: null,
                  textDepth: null,
                  textOutline: null,
                  textBeatDucking: null,
                })
              }
              className={`telemetry-mono text-[9px] transition-colors ${activeBlendChoice === 'auto' ? 'text-[#F2EDE4]' : 'text-[#8E887E] hover:text-[#F2EDE4]'
                }`}
            >
              Auto
            </button>
          </div>

          {/* 4 Quick preset chips */}
          <div className="grid grid-cols-4 gap-1">
            {TEXT_BLEND_PRESETS.map((preset) => {
              const active = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    onChange({
                      ...settings,
                      visible: true,
                      textBlendMode: preset.blendMode,
                      textOpacity: preset.opacity,
                      textDepth: preset.depth,
                      textOutline: preset.outline,
                      textBeatDucking: preset.beatDucking,
                    })
                  }
                  className={`tactile-btn rounded-[4px] border py-1 text-[10px] font-medium ${active
                      ? 'border-[#C9A96E]/65 bg-[#C9A96E]/16 text-[#F2EDE4]'
                      : 'border-[#F2EDE4]/[0.09] bg-[#0B0A09] text-[#8E887E] hover:border-[#F2EDE4]/25 hover:text-[#F2EDE4]'
                    }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {/* Blend mode select */}
          <label className="flex items-center justify-between gap-2">
            <span className="telemetry-mono text-[9.5px] text-[#8E887E]">Blend Mode</span>
            <select
              aria-label="Text blend mode"
              value={activeBlendChoice}
              onChange={(e) => {
                const mode = e.target.value as TextBlendChoice;
                const nextOutline =
                  mode === 'auto'
                    ? null
                    : settings.textOutline === null
                      ? defaultOutlineForBlendMode(mode)
                      : settings.textOutline;
                onChange({
                  ...settings,
                  visible: true,
                  textBlendMode: mode,
                  textOutline: nextOutline,
                });
              }}
              className="h-7 rounded-[4px] border border-[#F2EDE4]/[0.12] bg-[#0B0A09] px-2 font-[var(--font-mono)] text-[10px] text-[#F2EDE4] outline-none focus:border-[#C9A96E]/65"
            >
              {TEXT_BLEND_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {/* Opacity slider */}
          <label className="block">
            <span className="mb-0.5 flex items-center justify-between telemetry-mono text-[9.5px] text-[#8E887E]">
              <span>Opacity</span>
              <span className="tabular-nums text-[#F2EDE4]">{Math.round(activeOpacity * 100)}%</span>
            </span>
            <input
              type="range"
              aria-label="Text opacity"
              min={0}
              max={100}
              step={1}
              value={Math.round(activeOpacity * 100)}
              onChange={(e) =>
                onChange({
                  ...settings,
                  visible: true,
                  textOpacity: Number(e.target.value) / 100,
                })
              }
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[#F2EDE4]/12 accent-[#C9A96E]"
            />
          </label>

          {/* Integration / Depth slider */}
          <label className="block">
            <span className="mb-0.5 flex items-center justify-between telemetry-mono text-[9.5px] text-[#8E887E]">
              <span>Integration / Depth</span>
              <span className="tabular-nums text-[#F2EDE4]">{Math.round(activeDepth * 100)}%</span>
            </span>
            <input
              type="range"
              aria-label="Text integration depth"
              min={0}
              max={100}
              step={1}
              value={Math.round(activeDepth * 100)}
              onChange={(e) =>
                onChange({
                  ...settings,
                  visible: true,
                  textDepth: Number(e.target.value) / 100,
                })
              }
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[#F2EDE4]/12 accent-[#C9A96E]"
            />
          </label>

          {/* Stroke / Halo Weight slider */}
          <label className="block">
            <span className="mb-0.5 flex items-center justify-between telemetry-mono text-[9.5px] text-[#8E887E]">
              <span>Outline / Halo</span>
              <span className="tabular-nums text-[#F2EDE4]">{activeOutline.toFixed(1)}px</span>
            </span>
            <input
              type="range"
              aria-label="Text outline weight"
              min={0}
              max={3}
              step={0.1}
              value={activeOutline}
              onChange={(e) =>
                onChange({
                  ...settings,
                  visible: true,
                  textOutline: Number(e.target.value),
                })
              }
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[#F2EDE4]/12 accent-[#C9A96E]"
            />
          </label>

          {/* Audio-reactive opacity pulse toggle */}
          <label className="flex cursor-pointer items-center justify-between rounded-[4px] border border-[#F2EDE4]/[0.08] bg-[#0B0A09] px-2.5 py-1.5 text-[11px] text-[#F2EDE4]/90">
            <span>Beat opacity pulse</span>
            <input
              type="checkbox"
              checked={activeBeatDucking}
              onChange={(e) =>
                onChange({ ...settings, textBeatDucking: e.target.checked })
              }
              className="h-3.5 w-3.5 accent-[#E04F2E]"
            />
          </label>
        </div>

        {/* Corner metadata toggle */}
        <label className="flex cursor-pointer items-center justify-between rounded-[4px] border border-[#F2EDE4]/[0.08] bg-[#0B0A09] px-2.5 py-1.5 text-[11px] text-[#F2EDE4]/90">
          <span>Show corner caption &amp; BPM</span>
          <input
            type="checkbox"
            checked={settings.showCornerMeta}
            onChange={(e) => onChange({ ...settings, showCornerMeta: e.target.checked })}
            className="h-3.5 w-3.5 accent-[#E04F2E]"
          />
        </label>
      </div>

      {/* Footer actions */}
      <div className="mt-3 flex items-center justify-between border-t border-[#F2EDE4]/[0.09] pt-2.5">
        <button
          type="button"
          disabled={!hasEdits && settings.visible}
          onClick={onReset}
          className="tactile-btn inline-flex items-center gap-1 text-[11px] font-medium text-[#8E887E] hover:text-[#F2EDE4] disabled:opacity-35"
        >
          <RotateCcw className="h-3 w-3" />
          Reset to track
        </button>

        <span className="telemetry-mono text-[9px] text-[#635E56]">T hides text</span>
      </div>
    </section>
  );
};
