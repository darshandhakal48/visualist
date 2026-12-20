# ADR 0001: Deterministic Offline Video Export Pipeline

## Context

Visualist previously exported video using `canvas.captureStream(fps)` piped into `MediaRecorder` while playing `<audio>` in real time on the main thread. At `1080×1920` with full shader and post-processing quality (`shaderScale: 1.0`, `detailScale: 1.0`, `postScale: 0.85`), any frame exceeding the 16.6ms (60fps) budget was dropped or given uneven wall-clock timestamps, causing choppy visuals over smooth audio on mid-range laptops and integrated GPUs.

## Decision

Replace real-time stream recording with a **deterministic, offline frame-by-frame rendering pipeline**:

1. **Offline Audio Pre-Analysis (`src/engine/offlineAudioAnalyzer.ts`)**: Slice the decoded `AudioBuffer` to `[startSec, endSec]`, run a pure-TS 2048-point Hann-windowed radix-2 FFT scaled to `AnalyserNode`'s byte dB range (`-100 dB .. -30 dB`), and step the existing `AudioReactor` at exact `dt = 1 / fps`.
2. **Deterministic Render Entry Point (`GenomeEngine.renderDeterministicFrame`)**: Advance `flowTime`, `rawTime`, palette lerps, post-processing trails, and typography strictly from explicit `(timeSec, dtSec, reactorFrame)` values with live `requestAnimationFrame` and `AudioContext` paused.
3. **WebCodecs + `mediabunny` Muxing (`src/engine/offlineExporter.ts`)**: Encode each frame with `VideoEncoder` using exact monotonic timestamps (`Math.round(frameIndex * (1_000_000 / fps))`), close every `VideoFrame` immediately after encoding, and mux synchronized PCM audio into **MP4 (H.264/AAC)** first, falling back to **WebM (VP9/Opus)**, using `mediabunny` (the maintained successor to deprecated `mp4-muxer` and `webm-muxer`).
4. **Labeled Fallback**: Retain `MediaRecorder` strictly as a fallback when WebCodecs encoding is unavailable in the user's browser, clearly indicating the active mode in the Export Modal UI.

## Consequences

- **Pros**: Zero dropped frames, zero audio-visual drift, crisp 60fps/30fps MP4 output compatible with Instagram Reels/Stories and iOS/desktop players, even on slow hardware where each frame takes >50ms to render.
- **Cons**: Adds `mediabunny` as a dependency (pure TypeScript, no native runtime deps); export time scales linearly with render complexity rather than strictly 1× wall-clock time.

