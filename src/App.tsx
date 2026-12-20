import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, KeyRound, X } from 'lucide-react';
import { ApiKeyModal } from './components/ApiKeyModal';
import { DropStage, type AnalysisPhase } from './components/DropStage';
import { StudioBottomDock, StudioTopBar, type StudioTelemetryRefs } from './components/GenomeDock';
import { ExportDialog } from './components/ExportDialog';
import { PromptStudioDrawer } from './components/PromptStudioDrawer';
import { RegistrationMarks } from './components/RegistrationMarks';
import { TextOverlayPopover } from './components/TextOverlayPopover';
import {
  canExecuteAiCall,
  clearPersonalApiKey,
  consumeFreeAiCall,
  getPersonalApiKey,
  getQuotaSnapshot,
  isRateLimitOrQuotaError,
  setPersonalApiKey,
  type ApiQuotaSnapshot,
} from './engine/apiQuotaManager';
import {
  requestGenomeWithPersonalKey,
  requestPaletteRemixWithPersonalKey,
} from './engine/geminiDirectClient';
import {
  clampExportRange,
  createDefaultExportConfig,
  resolveExportWindow,
  type CompletedExportInfo,
  type ExportConfig,
  type ExportProgress,
} from './engine/exportConfig';
import {
  DEFAULT_TEXT_OVERLAY,
  getGenomeStageClass,
  pushSessionHistory,
  synthesizeChromaticPaletteSet,
  synthesizeFallbackGenome,
  synthesizeFallbackPresetManifest,
  validateColorRemixPayload,
  validatePresetManifest,
  validateVisualGenome,
  type PresetManifestItem,
  type SessionGenomeEntry,
  type TextOverlaySettings,
  type VisualGenome,
} from './engine/genome';
import {
  buildCompactFingerprint,
  computeTrackHash,
  GenomeStore,
  makeGenomeCacheKey,
} from './engine/genomeCache';
import { GenomeEngine, type GenomeTelemetry } from './engine/genomeEngine';
import type { QualityMode, ResolvedQualityTier } from './engine/performance';
import type { AspectRatio } from './engine/presets';
import { extractFingerprintFromFile, type SonicFingerprint } from './engine/sonicFingerprint';

type AppStage = 'drop' | 'analyzing' | 'playing';

const ACCEPTED_EXT = /\.(mp3|wav|m4a|ogg|aac|flac|webm)$/i;

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

function getGenomeSwatches(g: VisualGenome): [string, string, string] {
  return [
    g.sectionPalettes.intro.primary,
    g.palette.accent,
    g.sectionPalettes.breakdown.secondary,
  ];
}

export default function App() {
  const [stage, setStage] = useState<AppStage>('drop');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [uiHidden, setUiHidden] = useState(false);

  const [trackTitle, setTrackTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [lyrics, setLyrics] = useState('');

  const [analysisPhase, setAnalysisPhase] = useState<AnalysisPhase>('decoding');
  const [selectedFilename, setSelectedFilename] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastNotice, setToastNotice] = useState<{ message: string; showKeyAction?: boolean } | null>(null);

  // 2-call free quota + BYOK personal Gemini API key state
  const [quota, setQuota] = useState<ApiQuotaSnapshot>(() => getQuotaSnapshot());
  const [savedPersonalKey, setSavedPersonalKey] = useState<string>(() => getPersonalApiKey());
  const [apiKeyModalOpen, setApiKeyModalOpen] = useState(false);
  const [cleanHintKey, setCleanHintKey] = useState(0);
  const [showCleanHint, setShowCleanHint] = useState(false);

  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [fingerprint, setFingerprint] = useState<SonicFingerprint | null>(null);
  const [heroGenome, setHeroGenome] = useState<VisualGenome | null>(null);
  const [activeGenome, setActiveGenome] = useState<VisualGenome | null>(null);
  const [activeSlotKey, setActiveSlotKey] = useState<string>('hero');

  // Metadata-only manifest of 3 deferred presets (NO VisualGenome objects compiled during upload)
  const [presetManifest, setPresetManifest] = useState<PresetManifestItem[]>([]);
  const genomeCacheRef = useRef<Map<string, VisualGenome>>(new Map());
  const [cachedPresetIds, setCachedPresetIds] = useState<Set<string>>(new Set());
  const [loadingPresetId, setLoadingPresetId] = useState<string | null>(null);

  // Prompt & Remix Studio + last 4 session versions for A/B compare
  const [promptOpen, setPromptOpen] = useState(false);
  const [promptText, setPromptText] = useState('');
  const [promptBusy, setPromptBusy] = useState<'remix' | 'generate' | null>(null);
  const [sessionHistory, setSessionHistory] = useState<SessionGenomeEntry[]>([]);

  const [qualityMode, setQualityMode] = useState<QualityMode>('auto');
  const [resolvedPreviewTier, setResolvedPreviewTier] = useState<ResolvedQualityTier>('high');
  const resolvedTierRef = useRef<ResolvedQualityTier>('high');
  const [textOpen, setTextOpen] = useState(false);
  const [textOverlay, setTextOverlay] = useState<TextOverlaySettings>(DEFAULT_TEXT_OVERLAY);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportConfig, setExportConfig] = useState<ExportConfig>(() => createDefaultExportConfig(10));
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [completedExport, setCompletedExport] = useState<CompletedExportInfo | null>(null);
  const [isPreviewingRange, setIsPreviewingRange] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isRemixingPalette, setIsRemixingPalette] = useState(false);
  const [downloadItem, setDownloadItem] = useState<{ url: string; filename: string } | null>(null);
  const wasPlayingBeforeExportRef = useRef(false);
  const previewingRangeRef = useRef(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GenomeEngine | null>(null);
  const activeGenomeRef = useRef<VisualGenome | null>(null);
  const activeSectionRef = useRef<string>('intro');
  const storeRef = useRef<GenomeStore | null>(null);
  if (!storeRef.current) storeRef.current = new GenomeStore();
  const trackHashRef = useRef<string>('');
  const abortRef = useRef<AbortController | null>(null);

  // Ref-driven telemetry updated ~8Hz — zero React re-renders inside requestAnimationFrame
  const progressFillRef = useRef<HTMLDivElement | null>(null);
  const timeLabelRef = useRef<HTMLSpanElement | null>(null);
  const bpmLabelRef = useRef<HTMLSpanElement | null>(null);
  const fpsLabelRef = useRef<HTMLSpanElement | null>(null);
  const accentDotRef = useRef<HTMLSpanElement | null>(null);

  const telemetryRefs: StudioTelemetryRefs = {
    progressFill: progressFillRef,
    timeLabel: timeLabelRef,
    bpmLabel: bpmLabelRef,
    fpsLabel: fpsLabelRef,
    accentDot: accentDotRef,
  };

  activeGenomeRef.current = activeGenome;

  useEffect(() => {
    document.body.dataset.state = stage;
    document.body.dataset.aspect = aspectRatio;
    document.body.dataset.quality = qualityMode;
    document.body.dataset.resolvedTier = resolvedPreviewTier;
    document.body.dataset.textVisible = String(textOverlay.visible);
    document.body.dataset.source = activeGenome?.source || 'idle';
    document.body.dataset.section = activeSectionRef.current;
    document.body.dataset.presetCount = String(presetManifest.length);
    document.body.dataset.cacheSize = String(genomeCacheRef.current.size);

    if (stage === 'playing' && activeGenome) {
      const displayTrackName =
        trackTitle.trim() ||
        selectedFilename
          .replace(/\.[^.]+$/, '')
          .replace(/[_-]+/g, ' ')
          .trim() ||
        activeGenome.title;
      document.title = `${displayTrackName} — Visualist`;
    } else {
      document.title = 'Visualist — AI Music Visualizer Studio';
    }
  }, [
    stage,
    aspectRatio,
    qualityMode,
    resolvedPreviewTier,
    textOverlay.visible,
    activeGenome,
    presetManifest.length,
    cachedPresetIds.size,
    trackTitle,
    selectedFilename,
  ]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!toastNotice) return;
    const ms = toastNotice.showKeyAction ? 9000 : 5000;
    const t = window.setTimeout(() => setToastNotice(null), ms);
    return () => window.clearTimeout(t);
  }, [toastNotice]);

  useEffect(() => {
    if (!uiHidden) {
      setShowCleanHint(false);
      return;
    }
    setShowCleanHint(true);
    setCleanHintKey((k) => k + 1);
    const t = window.setTimeout(() => setShowCleanHint(false), 1550);
    return () => window.clearTimeout(t);
  }, [uiHidden]);

  const handleSavePersonalKey = useCallback((rawKey: string) => {
    const nextQuota = setPersonalApiKey(rawKey);
    setSavedPersonalKey(getPersonalApiKey());
    setQuota(nextQuota);
    setToastNotice({ message: 'Personal Gemini key saved locally. Unlimited directing enabled.' });
  }, []);

  const handleClearPersonalKey = useCallback(() => {
    const nextQuota = clearPersonalApiKey();
    setSavedPersonalKey('');
    setQuota(nextQuota);
    setToastNotice({ message: 'Personal key cleared from this browser.' });
  }, []);

  const handleTelemetry = useCallback((t: GenomeTelemetry) => {
    activeSectionRef.current = t.section;
    document.body.dataset.section = t.section;
    if (progressFillRef.current) {
      progressFillRef.current.style.width = `${(t.progress * 100).toFixed(2)}%`;
    }
    if (timeLabelRef.current) {
      timeLabelRef.current.textContent = `${formatClock(t.currentTime)} / ${formatClock(t.duration)}`;
    }
    if (bpmLabelRef.current && t.bpm > 0) {
      bpmLabelRef.current.textContent = `${Math.round(t.bpm)} BPM`;
    }
    if (fpsLabelRef.current) {
      fpsLabelRef.current.textContent = `${Math.max(1, Math.min(144, t.fps))} FPS`;
    }
    if (accentDotRef.current) {
      accentDotRef.current.style.backgroundColor = t.accentHex;
    }
    if (t.resolvedTier && t.resolvedTier !== resolvedTierRef.current && !t.recording) {
      resolvedTierRef.current = t.resolvedTier;
      setResolvedPreviewTier(t.resolvedTier);
    }
    if (previewingRangeRef.current && !t.isPlaying && !t.recording) {
      previewingRangeRef.current = false;
      setIsPreviewingRange(false);
    }
  }, []);

  // Mount & dispose GenomeEngine strictly per track/stage lifecycle
  useEffect(() => {
    if (stage !== 'playing' || !canvasRef.current || !activeGenomeRef.current || !audioFile || !fingerprint) {
      return;
    }

    const engine = new GenomeEngine(
      canvasRef.current,
      activeGenomeRef.current,
      aspectRatio,
      {
        onTelemetry: handleTelemetry,
        onExportProgress: (p) => {
          setExportProgress(p);
        },
        onRecordingComplete: (info) => {
          setIsRecording(false);
          setExportProgress(null);
          previewingRangeRef.current = false;
          setIsPreviewingRange(false);
          setIsPlaying(false);
          setCompletedExport(info);
          setDownloadItem({ url: info.url, filename: info.filename });
        },
        onRecordingError: (msg) => {
          setIsRecording(false);
          setExportProgress(null);
          setToastNotice({ message: msg });
        },
      },
      qualityMode,
    );
    engineRef.current = engine;
    const initTier = engine.getResolvedTier();
    resolvedTierRef.current = initTier;
    setResolvedPreviewTier(initTier);
    engine.setMuted(isMuted);
    engine.setTextOverlay(textOverlay);
    engine.start();
    engine.attachAudioFile(audioFile, fingerprint.duration, fingerprint.estimatedBpm).then(() => {
      setIsPlaying(true);
    });

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // Intentionally keyed to track/stage lifecycle; genome, aspect & quality updates flow imperatively
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, audioFile, fingerprint, handleTelemetry]);

  useEffect(() => {
    engineRef.current?.setAspectRatio(aspectRatio);
  }, [aspectRatio]);

  useEffect(() => {
    engineRef.current?.setQualityMode(qualityMode);
  }, [qualityMode]);

  useEffect(() => {
    engineRef.current?.setTextOverlay(textOverlay);
  }, [textOverlay]);

  const handleCloseExport = useCallback(() => {
    if (isRecording) return;
    engineRef.current?.stopPreviewRange();
    previewingRangeRef.current = false;
    setIsPreviewingRange(false);
    setExportOpen(false);
    const shouldResume = !completedExport && wasPlayingBeforeExportRef.current;
    wasPlayingBeforeExportRef.current = false;
    if (shouldResume) {
      engineRef.current?.resume().then((playing) => setIsPlaying(playing));
    }
  }, [isRecording, completedExport]);

  // Keyboard shortcuts: H / Escape for Clean Record Mode, T for text visibility, Space for play/pause
  // All studio shortcuts are locked while the focused Export dialog is open (except Escape when idle).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (exportOpen) {
        if (e.key === 'Escape' && !isRecording) {
          e.preventDefault();
          handleCloseExport();
        }
        return;
      }

      if (apiKeyModalOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setApiKeyModalOpen(false);
        }
        return;
      }

      if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        setUiHidden((prev) => {
          const next = !prev;
          if (next) {
            setPromptOpen(false);
            setTextOpen(false);
          }
          return next;
        });
      } else if ((e.key === 't' || e.key === 'T') && stage === 'playing') {
        e.preventDefault();
        setTextOverlay((prev) => ({ ...prev, visible: !prev.visible }));
      } else if (e.key === 'Escape') {
        if (textOpen) setTextOpen(false);
        else if (promptOpen) setPromptOpen(false);
        else if (uiHidden) setUiHidden(false);
      } else if (e.code === 'Space' && stage === 'playing') {
        e.preventDefault();
        engineRef.current?.togglePlay().then((playing) => setIsPlaying(playing));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stage, uiHidden, promptOpen, textOpen, exportOpen, apiKeyModalOpen, isRecording, handleCloseExport]);

  const recordSessionEntry = useCallback(
    (genome: VisualGenome, origin: SessionGenomeEntry['origin'], label?: string, prompt?: string) => {
      const entry: SessionGenomeEntry = {
        key: `${origin}-${genome.id}-${Date.now()}`,
        label: label || genome.title,
        origin,
        prompt,
        swatches: getGenomeSwatches(genome),
        genome,
        createdAt: Date.now(),
      };
      setSessionHistory((prev) => pushSessionHistory(prev, entry, 4));
    },
    [],
  );

  const applyGenome = useCallback((next: VisualGenome, slotKey: string, resetGpu = true) => {
    setActiveGenome(next);
    setActiveSlotKey(slotKey);
    engineRef.current?.setGenome(next, { crossfade: true, resetGpu });
  }, []);

  /**
   * Single-call upload contract: extracts audio fingerprint once, makes ONE Gemini call
   * returning { hero, presetManifest[3] }, and NEVER compiles VisualGenome objects for the 3 presets.
   */
  const handleFileSelected = useCallback(
    async (file: File) => {
      const isAudio = file.type.startsWith('audio/') || ACCEPTED_EXT.test(file.name);
      if (!isAudio) {
        setErrorMsg('Please select an audio file (.mp3, .wav, .m4a, or .ogg).');
        return;
      }

      setErrorMsg(null);
      setToastNotice(null);
      setDownloadItem(null);
      setSelectedFilename(file.name);
      setAnalysisPhase('decoding');
      setStage('analyzing');

      try {
        setAnalysisPhase('fingerprinting');
        const { fingerprint: fp } = await extractFingerprintFromFile(file);
        const trackHash = computeTrackHash(fp, file.name);
        trackHashRef.current = trackHash;
        const cfp = buildCompactFingerprint(fp, file.name);

        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        setAnalysisPhase('composing');
        const seed = Math.floor(Math.random() * 999999);
        const inferredTitle =
          trackTitle.trim() ||
          file.name
            .replace(/\.[^.]+$/, '')
            .replace(/[_-]+/g, ' ')
            .trim()
            .slice(0, 48);

        const bundleKey = makeGenomeCacheKey(trackHash, 'upload', `${inferredTitle}|${artist}|${lyrics}`);
        let hero: VisualGenome | null = null;
        let manifest: [PresetManifestItem, PresetManifestItem, PresetManifestItem] | null = null;

        // 0-token cache hit across repeated uploads in the same session (never decrements free quota)
        const cachedBundle = storeRef.current!.getBundle(bundleKey);
        if (cachedBundle) {
          hero = cachedBundle.hero;
          manifest = cachedBundle.presetManifest;
        } else {
          const gate = canExecuteAiCall();
          if (!gate.allowed) {
            setToastNotice({
              message:
                'You’ve used your 2 free AI-directed generations. Running a live local visualizer—add your own free Gemini API key for unlimited directing.',
              showKeyAction: true,
            });
          } else {
            let timedOut = false;
            try {
              const bundle = await storeRef.current!.dedupeInFlight(bundleKey, async () => {
                const reqController = new AbortController();
                const onOuterAbort = () => reqController.abort();
                controller.signal.addEventListener('abort', onOuterAbort, { once: true });
                const timer = window.setTimeout(() => {
                  timedOut = true;
                  reqController.abort();
                }, 15000);
                try {
                  if (gate.mode === 'byok') {
                    return await requestGenomeWithPersonalKey(
                      gate.personalKey,
                      {
                        mode: 'upload',
                        cfp,
                        trackTitle: inferredTitle,
                        artist,
                        lyrics,
                        filename: file.name,
                        seed,
                      },
                      reqController.signal,
                    );
                  }
                  // Actual built-in Gemini request — decrement free-tier quota
                  setQuota(consumeFreeAiCall());
                  const res = await fetch('/api/genome', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    signal: reqController.signal,
                    body: JSON.stringify({
                      mode: 'upload',
                      cfp,
                      trackTitle: inferredTitle,
                      artist,
                      lyrics,
                      filename: file.name,
                      seed,
                    }),
                  });
                  const data = await res.json().catch(() => ({}));
                  return { ok: res.ok, status: res.status, data };
                } finally {
                  window.clearTimeout(timer);
                  controller.signal.removeEventListener('abort', onOuterAbort);
                }
              });

              if (bundle.ok && bundle.data.hero) {
                hero = validateVisualGenome(bundle.data.hero, fp, {
                  trackTitle: inferredTitle,
                  artist,
                  seed,
                });
                if (hero) {
                  manifest = validatePresetManifest(bundle.data.presetManifest, fp, hero, seed);
                  storeRef.current!.setBundle(bundleKey, { hero, presetManifest: manifest });
                }
              }
              if (!hero) {
                const errStr = typeof bundle.data.error === 'string' ? bundle.data.error : '';
                const hitQuota = isRateLimitOrQuotaError(bundle.status ?? 0, errStr);
                setToastNotice({
                  message: hitQuota
                    ? 'The shared free Gemini quota is busy right now. Running a live local visualizer—or add your own free Gemini API key.'
                    : errStr || 'AI directing paused for now—running a live local visualizer.',
                  showKeyAction: gate.mode === 'free' || hitQuota,
                });
              }
            } catch (err) {
              if ((err as Error)?.name === 'AbortError' && !timedOut) return;
              setToastNotice({
                message: timedOut
                  ? 'AI directing timed out—running a live local visualizer so you can jump straight in.'
                  : 'Network paused—running a live local visualizer for your track.',
                showKeyAction: gate.mode === 'free',
              });
            }
          }
        }

        if (!hero) {
          hero = synthesizeFallbackGenome(fp, {
            trackTitle: inferredTitle,
            artist,
            lyrics,
            seed,
          });
        }
        if (!manifest) {
          manifest = synthesizeFallbackPresetManifest(fp, hero, seed);
        }

        // Strict single-call contract: cache ONLY hero; leave 3 deferred presets uncompiled
        const freshCache = new Map<string, VisualGenome>();
        freshCache.set('hero', hero);
        genomeCacheRef.current = freshCache;

        setCachedPresetIds(new Set());
        setPresetManifest(manifest);
        setHeroGenome(hero);
        setActiveGenome(hero);
        setActiveSlotKey('hero');
        setAudioFile(file);
        setFingerprint(fp);
        setExportConfig(createDefaultExportConfig(fp.duration));
        setExportOpen(false);
        setExportProgress(null);
        setSessionHistory([
          {
            key: `hero-${hero.id}`,
            label: hero.title,
            origin: 'hero',
            swatches: getGenomeSwatches(hero),
            genome: hero,
            createdAt: Date.now(),
          },
        ]);
        setPromptOpen(false);
        setUiHidden(false);
        setIsPlaying(true);
        setStage('playing');
      } catch {
        setStage('drop');
        setErrorMsg('Could not decode this audio file. Try a standard .mp3, .wav, .m4a, or .ogg.');
      }
    },
    [trackTitle, artist, lyrics],
  );

  const handleSelectHero = useCallback(() => {
    const hero = genomeCacheRef.current.get('hero') || heroGenome;
    if (!hero) return;
    applyGenome(hero, 'hero', true);
  }, [heroGenome, applyGenome]);

  /**
   * Lazy deferred preset loader: checks genomeCache.get(preset.id); if missing, calls Gemini once
   * with cached fingerprint + directionPrompt + seed, caches result, disposes old GPU shaders, cross-fades.
   */
  const handleSelectPreset = useCallback(
    async (preset: PresetManifestItem) => {
      if (!fingerprint || !audioFile) return;

      const cached = genomeCacheRef.current.get(preset.id);
      if (cached) {
        applyGenome(cached, preset.id, true);
        return;
      }

      const storeKey = makeGenomeCacheKey(trackHashRef.current, `preset:${preset.id}`, preset.directionPrompt);
      const persisted = storeRef.current!.getGenome(storeKey);
      if (persisted) {
        genomeCacheRef.current.set(preset.id, persisted);
        setCachedPresetIds((prev) => new Set(prev).add(preset.id));
        applyGenome(persisted, preset.id, true);
        recordSessionEntry(persisted, 'preset', preset.title, preset.directionPrompt);
        return;
      }

      const gate = canExecuteAiCall();
      if (!gate.allowed) {
        setToastNotice({
          message:
            'Your 2 free AI calls are used up. Add your own free Gemini API key to generate this direction.',
          showKeyAction: true,
        });
        return;
      }

      setLoadingPresetId(preset.id);
      try {
        const cfp = buildCompactFingerprint(fingerprint, audioFile.name);
        const result = await storeRef.current!.dedupeInFlight(storeKey, async () => {
          if (gate.mode === 'byok') {
            return await requestGenomeWithPersonalKey(
              gate.personalKey,
              {
                mode: 'single',
                cfp,
                trackTitle: trackTitle || heroGenome?.title || '',
                artist,
                lyrics,
                filename: audioFile.name,
                directionPrompt: preset.directionPrompt,
                seed: preset.seed,
                avoidArchetype: activeGenome?.title,
                avoidColorMood: activeGenome?.colorMoodLabel,
              },
              abortRef.current?.signal,
            );
          }
          setQuota(consumeFreeAiCall());
          const res = await fetch('/api/genome', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: abortRef.current?.signal,
            body: JSON.stringify({
              mode: 'single',
              cfp,
              trackTitle: trackTitle || heroGenome?.title || '',
              artist,
              lyrics,
              filename: audioFile.name,
              directionPrompt: preset.directionPrompt,
              seed: preset.seed,
              avoidArchetype: activeGenome?.title,
              avoidColorMood: activeGenome?.colorMoodLabel,
            }),
          });
          const data = await res.json().catch(() => ({}));
          return { ok: res.ok, status: res.status, data };
        });

        const compiled =
          result.ok && result.data.genome
            ? validateVisualGenome(result.data.genome, fingerprint, {
                trackTitle: trackTitle || preset.title,
                artist,
                seed: preset.seed,
              })
            : null;

        if (!compiled) {
          const errStr = typeof result.data.error === 'string' ? result.data.error : '';
          const hitQuota = isRateLimitOrQuotaError(result.status ?? 0, errStr);
          setToastNotice({
            message: hitQuota
              ? 'Free Gemini quota is currently busy—kept your live visualizer running.'
              : errStr || `Could not compile "${preset.title}"—kept the active visualizer.`,
            showKeyAction: gate.mode === 'free' || hitQuota,
          });
          return;
        }

        // Cache in memory + sessionStorage only after user clicks & Gemini succeeds
        genomeCacheRef.current.set(preset.id, compiled);
        storeRef.current!.setGenome(storeKey, compiled);
        setCachedPresetIds((prev) => {
          const next = new Set(prev);
          next.add(preset.id);
          return next;
        });
        applyGenome(compiled, preset.id, true);
        recordSessionEntry(compiled, 'preset', preset.title, preset.directionPrompt);
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setToastNotice({
            message: `Network issue loading "${preset.title}"—kept the active visualizer.`,
          });
        }
      } finally {
        setLoadingPresetId(null);
      }
    },
    [fingerprint, audioFile, trackTitle, heroGenome, artist, lyrics, activeGenome, applyGenome, recordSessionEntry],
  );

  const runPromptGeneration = useCallback(
    async (kind: 'remix' | 'generate') => {
      if (!fingerprint || !audioFile || !activeGenome) return;
      const trimmed = promptText.trim();
      if (kind === 'generate' && !trimmed) return;

      setPromptBusy(kind);
      const seed = Math.floor(Math.random() * 999999);
      const effectivePrompt =
        trimmed ||
        (kind === 'remix'
          ? 'Create a fresh, dramatic visual evolution while preserving musical momentum.'
          : '');
      const cacheKey = makeGenomeCacheKey(
        trackHashRef.current,
        kind === 'remix' ? `remix:${activeGenome.id}` : 'prompt',
        effectivePrompt,
      );

      // 0-token cache hit on repeated identical prompt
      const cached = storeRef.current!.getGenome(cacheKey);
      if (cached) {
        applyGenome(cached, `${kind}-${cached.id}`, true);
        recordSessionEntry(cached, kind === 'remix' ? 'remix' : 'prompt', cached.title, trimmed);
        setPromptBusy(null);
        return;
      }

      const gate = canExecuteAiCall();
      if (!gate.allowed) {
        setToastNotice({
          message:
            'Your 2 free AI calls are used up. Add your own free Gemini API key to keep remixing.',
          showKeyAction: true,
        });
        setPromptBusy(null);
        return;
      }

      try {
        const cfp = buildCompactFingerprint(fingerprint, audioFile.name);
        const result = await storeRef.current!.dedupeInFlight(cacheKey, async () => {
          if (gate.mode === 'byok') {
            return await requestGenomeWithPersonalKey(
              gate.personalKey,
              {
                mode: 'single',
                cfp,
                trackTitle: trackTitle || activeGenome.title,
                artist,
                lyrics,
                filename: audioFile.name,
                customPrompt: effectivePrompt,
                seed,
                avoidArchetype: kind === 'generate' ? activeGenome.title : undefined,
                avoidColorMood: kind === 'generate' ? activeGenome.colorMoodLabel : undefined,
                remixSource:
                  kind === 'remix'
                    ? {
                        title: activeGenome.title,
                        colorMoodLabel: activeGenome.colorMoodLabel,
                        symmetryMode: activeGenome.symmetry.mode,
                        layerTypes: activeGenome.layers.map((l) => l.type),
                      }
                    : undefined,
              },
              abortRef.current?.signal,
            );
          }
          setQuota(consumeFreeAiCall());
          const res = await fetch('/api/genome', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: abortRef.current?.signal,
            body: JSON.stringify({
              mode: 'single',
              cfp,
              trackTitle: trackTitle || activeGenome.title,
              artist,
              lyrics,
              filename: audioFile.name,
              customPrompt: effectivePrompt,
              seed,
              avoidArchetype: kind === 'generate' ? activeGenome.title : undefined,
              avoidColorMood: kind === 'generate' ? activeGenome.colorMoodLabel : undefined,
              remixSource:
                kind === 'remix'
                  ? {
                      title: activeGenome.title,
                      colorMoodLabel: activeGenome.colorMoodLabel,
                      symmetryMode: activeGenome.symmetry.mode,
                      layerTypes: activeGenome.layers.map((l) => l.type),
                    }
                  : undefined,
            }),
          });
          const data = await res.json().catch(() => ({}));
          return { ok: res.ok, status: res.status, data };
        });

        const next =
          result.ok && result.data.genome
            ? validateVisualGenome(result.data.genome, fingerprint, {
                trackTitle: trackTitle || activeGenome.title,
                artist,
                seed,
              })
            : null;

        if (!next) {
          const errStr = typeof result.data.error === 'string' ? result.data.error : '';
          const hitQuota = isRateLimitOrQuotaError(result.status ?? 0, errStr);
          setToastNotice({
            message: hitQuota
              ? 'Free Gemini quota is currently busy—kept your live visualizer running.'
              : errStr || 'AI directing paused right now—active visualizer preserved.',
            showKeyAction: gate.mode === 'free' || hitQuota,
          });
          return;
        }

        storeRef.current!.setGenome(cacheKey, next);
        const slotKey = `${kind}-${next.id}`;
        applyGenome(next, slotKey, true);
        recordSessionEntry(next, kind === 'remix' ? 'remix' : 'prompt', next.title, trimmed);
        if (kind === 'generate') setPromptText('');
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setToastNotice({ message: 'Network issue—active visualizer preserved.' });
        }
      } finally {
        setPromptBusy(null);
      }
    },
    [fingerprint, audioFile, activeGenome, promptText, trackTitle, artist, lyrics, applyGenome, recordSessionEntry],
  );

  const handleRemixPalette = useCallback(async () => {
    if (!fingerprint || !activeGenome) return;
    setIsRemixingPalette(true);
    const seed = Math.floor(Math.random() * 999999);

    const gate = canExecuteAiCall();
    if (!gate.allowed) {
      setToastNotice({
        message: 'Free AI quota reached—applied a fresh local color shift instead.',
        showKeyAction: true,
      });
      setIsRemixingPalette(false);
    } else {
      try {
        const result =
          gate.mode === 'byok'
            ? await requestPaletteRemixWithPersonalKey(gate.personalKey, {
                fingerprint,
                trackTitle: trackTitle || activeGenome.title,
                artist,
                currentColorMood: activeGenome.colorMoodLabel,
                seed,
              })
            : await (async () => {
                setQuota(consumeFreeAiCall());
                const res = await fetch('/api/remix-palette', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    fingerprint,
                    trackTitle: trackTitle || activeGenome.title,
                    artist,
                    currentColorMood: activeGenome.colorMoodLabel,
                    seed,
                  }),
                });
                const data = await res.json().catch(() => ({}));
                return { ok: res.ok, status: res.status, data };
              })();

        const validated =
          result.ok && result.data.paletteRemix
            ? validateColorRemixPayload(result.data.paletteRemix, activeGenome, seed)
            : null;

        if (validated) {
          const next: VisualGenome = {
            ...activeGenome,
            id: `${activeGenome.id.split('-c')[0]}-c${seed % 9999}`,
            ...validated,
            source: 'ai',
          };
          applyGenome(next, activeSlotKey, false);
          recordSessionEntry(next, 'color', next.title);
          return;
        }

        const errStr = typeof result.data.error === 'string' ? result.data.error : '';
        const hitQuota = isRateLimitOrQuotaError(result.status ?? 0, errStr);
        setToastNotice({
          message: hitQuota
            ? 'Free quota busy—applied a fresh local color arc.'
            : errStr || 'Colorist unavailable—applied a fresh local color arc.',
          showKeyAction: gate.mode === 'free' || hitQuota,
        });
      } catch {
        setToastNotice({ message: 'Network paused—applied a fresh local color arc.' });
      } finally {
        setIsRemixingPalette(false);
      }
    }

    const localArc = synthesizeChromaticPaletteSet(fingerprint, (activeGenome.seed + 1 + seed) >>> 0);
    const next: VisualGenome = {
      ...activeGenome,
      id: `${activeGenome.id.split('-c')[0]}-c${seed % 9999}`,
      seed: (activeGenome.seed + 1 + seed) >>> 0,
      ...localArc,
    };
    applyGenome(next, activeSlotKey, false);
    recordSessionEntry(next, 'color', next.title);
  }, [fingerprint, activeGenome, trackTitle, artist, activeSlotKey, applyGenome, recordSessionEntry]);

  const handleSelectSessionEntry = useCallback(
    (entry: SessionGenomeEntry) => {
      const slot =
        heroGenome && entry.genome.id === heroGenome.id
          ? 'hero'
          : presetManifest.find((p) => genomeCacheRef.current.get(p.id)?.id === entry.genome.id)?.id ||
            entry.key;
      applyGenome(entry.genome, slot, true);
    },
    [heroGenome, presetManifest, applyGenome],
  );

  const handleTogglePlay = useCallback(() => {
    engineRef.current?.togglePlay().then((playing) => setIsPlaying(playing));
  }, []);

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      engineRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const handleSeek = useCallback((progress01: number) => {
    engineRef.current?.seek(progress01);
  }, []);

  const handleQualityChange = useCallback((mode: QualityMode) => {
    setQualityMode(mode);
    engineRef.current?.setQualityMode(mode);
    const tier = engineRef.current?.getResolvedTier();
    if (tier) {
      resolvedTierRef.current = tier;
      setResolvedPreviewTier(tier);
    }
  }, []);

  const handleOpenExport = useCallback(() => {
    wasPlayingBeforeExportRef.current = engineRef.current?.isAudioPlaying() ?? isPlaying;
    engineRef.current?.pause();
    setIsPlaying(false);
    previewingRangeRef.current = false;
    setIsPreviewingRange(false);
    setCompletedExport(null);
    setPromptOpen(false);
    setTextOpen(false);
    setExportOpen(true);
  }, [isPlaying]);

  const handleTogglePreviewRange = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || !fingerprint) return;
    if (previewingRangeRef.current) {
      engine.stopPreviewRange();
      previewingRangeRef.current = false;
      setIsPreviewingRange(false);
      setIsPlaying(false);
      return;
    }
    const win = resolveExportWindow(exportConfig, fingerprint.duration);
    engine.previewRange(win.startSec, win.endSec);
    previewingRangeRef.current = true;
    setIsPreviewingRange(true);
    setIsPlaying(false);
  }, [exportConfig, fingerprint]);

  const handleResetCompleted = useCallback(() => {
    setCompletedExport(null);
  }, []);

  const handleStartExport = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.stopPreviewRange();
    previewingRangeRef.current = false;
    setIsPreviewingRange(false);
    setCompletedExport(null);
    if (downloadItem?.url) {
      URL.revokeObjectURL(downloadItem.url);
      setDownloadItem(null);
    }
    const estTotalSec =
      exportConfig.rangeMode === 'whole'
        ? Math.max(0.5, fingerprint?.duration || 1)
        : Math.max(0.5, exportConfig.endSec - exportConfig.startSec);
    setIsRecording(true);
    setExportProgress({
      progress: 0,
      elapsedSec: 0,
      totalSec: estTotalSec,
      mimeType: 'video/mp4',
      frameIndex: 0,
      totalFrames: Math.max(1, Math.round(estTotalSec * exportConfig.fps)),
      phase: 'analyzing',
      mode: 'webcodecs-mp4',
      etaSec: null,
    });
    const ok = await engine.startExport(exportConfig);
    if (!ok) {
      setIsRecording(false);
      setExportProgress(null);
    }
  }, [exportConfig, fingerprint, downloadItem]);

  const handleCancelExport = useCallback(() => {
    engineRef.current?.cancelExport();
    previewingRangeRef.current = false;
    setIsPreviewingRange(false);
    setIsPlaying(false);
    setIsRecording(false);
    setExportProgress(null);
  }, []);

  const handleUploadNew = useCallback(() => {
    abortRef.current?.abort();
    engineRef.current?.dispose();
    engineRef.current = null;
    genomeCacheRef.current.clear();
    setCachedPresetIds(new Set());
    setPresetManifest([]);
    setHeroGenome(null);
    setActiveGenome(null);
    setActiveSlotKey('hero');
    setSessionHistory([]);
    setPromptOpen(false);
    setPromptText('');
    setTextOpen(false);
    setTextOverlay(DEFAULT_TEXT_OVERLAY);
    setExportOpen(false);
    setExportProgress(null);
    setCompletedExport(null);
    previewingRangeRef.current = false;
    setIsPreviewingRange(false);
    wasPlayingBeforeExportRef.current = false;
    if (downloadItem?.url) URL.revokeObjectURL(downloadItem.url);
    setAudioFile(null);
    setFingerprint(null);
    setErrorMsg(null);
    setToastNotice(null);
    setDownloadItem(null);
    setIsRecording(false);
    setUiHidden(false);
    setStage('drop');
  }, [downloadItem]);

  if (stage !== 'playing' || !activeGenome || !heroGenome || !fingerprint) {
    return (
      <>
        <div aria-hidden="true" className="console-grain pointer-events-none fixed inset-0 z-[1]" />
        <DropStage
          aspectRatio={aspectRatio}
          onAspectChange={setAspectRatio}
          trackTitle={trackTitle}
          artist={artist}
          lyrics={lyrics}
          onTrackTitleChange={setTrackTitle}
          onArtistChange={setArtist}
          onLyricsChange={setLyrics}
          onFileSelected={handleFileSelected}
          analyzing={stage === 'analyzing'}
          analysisPhase={analysisPhase}
          selectedFilename={selectedFilename}
          errorMsg={errorMsg}
          uiHidden={uiHidden}
          onToggleHideUi={() => setUiHidden((prev) => !prev)}
          quota={quota}
          onOpenApiKeyModal={() => setApiKeyModalOpen(true)}
        />
        <ApiKeyModal
          open={apiKeyModalOpen}
          savedKey={savedPersonalKey}
          quota={quota}
          onSaveKey={handleSavePersonalKey}
          onClearKey={handleClearPersonalKey}
          onClose={() => setApiKeyModalOpen(false)}
        />
      </>
    );
  }

  return (
    <div
      className={`relative flex h-[100dvh] w-full items-center justify-center overflow-hidden bg-[#0B0A09] transition-[padding] duration-200 ${
        uiHidden ? 'p-0' : 'px-3 pt-[72px] pb-[112px] sm:px-6 sm:pt-[78px] sm:pb-[88px]'
      }`}
    >
      {/* Ultra-subtle fixed film-grain strictly over UI chrome (never over the exported canvas) */}
      <div aria-hidden="true" className="console-grain pointer-events-none fixed inset-0 z-[1]" />

      {/* Architectural monitor frame with outside aspect-ratio viewfinder label */}
      <div className={`relative z-10 flex items-center justify-center ${getGenomeStageClass(aspectRatio)}`}>
        {!uiHidden && (
          <>
            <RegistrationMarks size={10} inset={-5} colorClass="bg-[#F2EDE4]/35" />
            <div className="pointer-events-none absolute -top-5 left-0 flex w-full items-center justify-between telemetry-mono text-[8.5px] text-[#635E56]">
              <span>{aspectRatio} Monitor</span>
              <span className="hidden sm:inline">{activeGenome.moodLabel}</span>
            </div>
          </>
        )}
        <div
          className={`relative flex h-full w-full items-center justify-center overflow-hidden ${
            uiHidden ? '' : 'rounded-[4px] border border-[#F2EDE4]/14'
          }`}
        >
          <canvas ref={canvasRef} className="block h-full w-full touch-none" />
        </div>
      </div>

      {/* Calm, non-blocking studio notice with optional one-click BYOK action */}
      {toastNotice && !uiHidden && (
        <div
          role="status"
          className="console-panel-in fixed top-14 left-1/2 z-50 flex max-w-[92vw] -translate-x-1/2 flex-wrap items-center justify-center gap-2.5 rounded-[4px] border border-[#C9A96E]/35 bg-[#131210]/96 px-3.5 py-2 text-[11.5px] text-[#F2EDE4] sm:flex-nowrap"
        >
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#C9A96E]" />
          <span className="text-center sm:text-left">{toastNotice.message}</span>
          {toastNotice.showKeyAction && (
            <button
              type="button"
              onClick={() => {
                setToastNotice(null);
                setApiKeyModalOpen(true);
              }}
              className="tactile-btn inline-flex shrink-0 items-center gap-1 rounded-[3px] border border-[#C9A96E]/45 bg-[#C9A96E]/12 px-2 py-1 text-[10.5px] font-medium text-[#F2EDE4] hover:border-[#C9A96E]/75"
            >
              <KeyRound className="h-3 w-3 text-[#C9A96E]" strokeWidth={1.6} />
              Add your own Gemini API key
            </button>
          )}
          <button
            type="button"
            onClick={() => setToastNotice(null)}
            aria-label="Dismiss message"
            className="text-[#8E887E] transition-colors hover:text-[#F2EDE4]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Recorded video quick download strip */}
      {downloadItem && !uiHidden && !exportOpen && (
        <div className="console-panel-in fixed top-14 right-4 z-50 flex items-center gap-3 rounded-[4px] border border-[#C9A96E]/40 bg-[#131210]/96 px-3 py-1.5">
          <a
            href={downloadItem.url}
            download={downloadItem.filename}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#F2EDE4] hover:text-[#C9A96E]"
          >
            <Download className="h-3 w-3 text-[#C9A96E]" />
            Save clip
          </a>
          <button
            type="button"
            onClick={() => {
              URL.revokeObjectURL(downloadItem.url);
              setDownloadItem(null);
            }}
            aria-label="Close download banner"
            className="text-[#8E887E] hover:text-[#F2EDE4]"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Clean Record Mode (H) — hides 100% of chrome with a tiny 1.5s fading corner hint */}
      {uiHidden ? (
        showCleanHint && (
          <div
            key={cleanHintKey}
            aria-live="polite"
            className="clean-hint-fade pointer-events-none fixed top-4 right-4 z-40 rounded-[3px] border border-[#F2EDE4]/18 bg-[#0B0A09]/72 px-2.5 py-1 telemetry-mono text-[9.5px] text-[#F2EDE4]/90"
          >
            Press H to return
          </div>
        )
      ) : (
        <>
          <StudioTopBar
            genome={activeGenome}
            fingerprint={fingerprint}
            aspectRatio={aspectRatio}
            qualityMode={qualityMode}
            resolvedPreviewTier={resolvedPreviewTier}
            textVisible={textOverlay.visible}
            textOpen={textOpen}
            isRecording={isRecording}
            exportOpen={exportOpen}
            isRemixingPalette={isRemixingPalette}
            quota={quota}
            refs={telemetryRefs}
            onAspectChange={setAspectRatio}
            onQualityChange={handleQualityChange}
            onToggleTextPanel={() => {
              setPromptOpen(false);
              setExportOpen(false);
              setTextOpen((prev) => !prev);
            }}
            onRemixPalette={handleRemixPalette}
            onOpenExport={handleOpenExport}
            onOpenApiKeyModal={() => setApiKeyModalOpen(true)}
            onHideUi={() => {
              setPromptOpen(false);
              setTextOpen(false);
              if (!isRecording) setExportOpen(false);
              setUiHidden(true);
            }}
            onUploadNew={handleUploadNew}
          />

          <ExportDialog
            open={exportOpen}
            aspectRatio={aspectRatio}
            previewMode={qualityMode}
            resolvedPreviewTier={resolvedPreviewTier}
            fingerprint={fingerprint}
            accentHex={activeGenome.palette.accent}
            config={exportConfig}
            isExporting={isRecording}
            isPreviewingRange={isPreviewingRange}
            exportProgress={exportProgress}
            completedExport={completedExport}
            onChange={setExportConfig}
            onSetStartFromPlayhead={() => {
              const cur = engineRef.current?.getCurrentTime() ?? 0;
              const next = clampExportRange(cur, exportConfig.endSec, fingerprint.duration);
              setExportConfig((prev) => ({ ...prev, rangeMode: 'custom', ...next }));
            }}
            onSetEndFromPlayhead={() => {
              const cur = engineRef.current?.getCurrentTime() ?? fingerprint.duration;
              const next = clampExportRange(exportConfig.startSec, cur, fingerprint.duration);
              setExportConfig((prev) => ({ ...prev, rangeMode: 'custom', ...next }));
            }}
            onTogglePreviewRange={handleTogglePreviewRange}
            onStartExport={handleStartExport}
            onCancelExport={handleCancelExport}
            onResetCompleted={handleResetCompleted}
            onClose={handleCloseExport}
          />

          <TextOverlayPopover
            open={textOpen}
            settings={textOverlay}
            genomeTypography={activeGenome.typography}
            onChange={setTextOverlay}
            onReset={() => setTextOverlay(DEFAULT_TEXT_OVERLAY)}
            onClose={() => setTextOpen(false)}
          />

          <PromptStudioDrawer
            open={promptOpen}
            prompt={promptText}
            onPromptChange={setPromptText}
            isBusy={Boolean(promptBusy)}
            busyAction={promptBusy}
            sessionHistory={sessionHistory}
            activeGenomeId={activeGenome.id}
            quota={quota}
            onOpenApiKeyModal={() => setApiKeyModalOpen(true)}
            onClose={() => setPromptOpen(false)}
            onRemixCurrent={() => runPromptGeneration('remix')}
            onGenerateNew={() => runPromptGeneration('generate')}
            onSelectSessionEntry={handleSelectSessionEntry}
          />

          <StudioBottomDock
            heroGenome={heroGenome}
            activeSlotKey={activeSlotKey}
            presetManifest={presetManifest}
            cachedPresetIds={cachedPresetIds}
            loadingPresetId={loadingPresetId}
            activeGenome={activeGenome}
            fingerprint={fingerprint}
            isPlaying={isPlaying}
            isMuted={isMuted}
            promptOpen={promptOpen}
            refs={telemetryRefs}
            onTogglePlay={handleTogglePlay}
            onToggleMute={handleToggleMute}
            onSeek={handleSeek}
            onSelectHero={handleSelectHero}
            onSelectPreset={handleSelectPreset}
            onTogglePrompt={() => {
              setTextOpen(false);
              if (!isRecording) setExportOpen(false);
              setPromptOpen((prev) => !prev);
            }}
          />

          <ApiKeyModal
            open={apiKeyModalOpen}
            savedKey={savedPersonalKey}
            quota={quota}
            onSaveKey={handleSavePersonalKey}
            onClearKey={handleClearPersonalKey}
            onClose={() => setApiKeyModalOpen(false)}
          />
        </>
      )}
    </div>
  );
}
