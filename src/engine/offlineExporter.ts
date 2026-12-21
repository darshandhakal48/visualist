/**
 * Deterministic, frame-accurate offline video exporter powered by WebCodecs + mediabunny.
 *
 * - Negotiates H.264/AAC MP4 first (ideal for Instagram Reels/Stories, iOS, desktop),
 *   then VP9/Opus WebM if H.264/AAC isn't supported.
 * - Assigns exact monotonic timestamps (`Math.round(frameIndex * (1_000_000 / fps))`)
 *   so exported video is 100% locked to the target FPS with zero dropped frames.
 * - Immediately closes every `VideoFrame` after encoding to avoid GPU memory spikes.
 * - Handles backpressure, throttled progress + ETA updates, and AbortController cleanup.
 */

import {
  AudioBufferSource,
  BufferTarget,
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
  canEncodeAudio,
} from 'mediabunny';
import type { ExportMode, ExportProgress } from './exportConfig';
import type { ExportWorkerInMessage, ExportWorkerOutMessage } from './exportWorker';
import type { OfflineAudioFrame } from './offlineAudioAnalyzer';

export interface NegotiatedExportTarget {
  mode: Exclude<ExportMode, 'mediarecorder'>;
  container: 'mp4' | 'webm';
  mimeType: string;
  extension: 'mp4' | 'webm';
  muxerVideoCodec: 'avc' | 'vp9';
  webCodecsVideoCodec: string;
  muxerAudioCodec: 'aac' | 'opus';
}

export interface OfflineExportOptions {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  fps: number;
  videoBitrate: number;
  audioBuffer: AudioBuffer;
  startSec: number;
  endSec: number;
  audioFrames: OfflineAudioFrame[];
  target: NegotiatedExportTarget;
  signal: AbortSignal;
  renderFrame: (frameIndex: number, trackTimeSec: number, dtSec: number, audioFrame: OfflineAudioFrame) => void;
  onProgress: (p: ExportProgress) => void;
}

export interface OfflineExportResult {
  blob: Blob;
  mimeType: string;
  extension: 'mp4' | 'webm';
  mode: Exclude<ExportMode, 'mediarecorder'>;
  durationSec: number;
  totalFrames: number;
}

const H264_CANDIDATES = [
  'avc1.64002a', // High Profile Level 4.2 (1080p60)
  'avc1.640028', // High Profile Level 4.0 (1080p30)
  'avc1.4d002a', // Main Profile Level 4.2
  'avc1.4d0028', // Main Profile Level 4.0
  'avc1.420028', // Baseline Level 4.0
  'avc1.42001f', // Baseline Level 3.1 (720p30)
];

const VP9_CANDIDATES = [
  'vp09.00.41.08', // Level 4.1 (1080p60)
  'vp09.00.40.08', // Level 4.0 (1080p30)
  'vp09.00.31.08', // Level 3.1 (720p30)
];

async function findSupportedVideoCodec(
  candidates: string[],
  width: number,
  height: number,
  fps: number,
  bitrate: number,
): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoEncoder.isConfigSupported !== 'function') {
    return null;
  }
  for (const codec of candidates) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        latencyMode: 'quality',
      });
      if (support.supported) {
        return support.config?.codec || codec;
      }
    } catch {
      // Continue trying next candidate profile
    }
  }
  return null;
}

/**
 * Probes WebCodecs + mediabunny support for MP4 (H.264/AAC) first, then WebM (VP9/Opus).
 * Returns `null` when the browser should fall back to MediaRecorder.
 */
export async function probeWebCodecsExportTarget(
  width: number,
  height: number,
  fps: number,
  videoBitrate: number,
  sampleRate = 48000,
  numberOfChannels = 2,
): Promise<NegotiatedExportTarget | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }

  // H.264 requires even dimensions
  const evenDims = width % 2 === 0 && height % 2 === 0;
  if (evenDims) {
    const h264 = await findSupportedVideoCodec(H264_CANDIDATES, width, height, fps, videoBitrate);
    if (h264) {
      let aacOk = false;
      try {
        aacOk = await canEncodeAudio('aac', {
          numberOfChannels: Math.max(1, Math.min(2, numberOfChannels)),
          sampleRate,
          bitrate: 192_000,
        });
      } catch {
        aacOk = false;
      }
      if (aacOk) {
        return {
          mode: 'webcodecs-mp4',
          container: 'mp4',
          mimeType: 'video/mp4',
          extension: 'mp4',
          muxerVideoCodec: 'avc',
          webCodecsVideoCodec: h264,
          muxerAudioCodec: 'aac',
        };
      }
    }
  }

  const vp9 = await findSupportedVideoCodec(VP9_CANDIDATES, width, height, fps, videoBitrate);
  if (vp9) {
    let opusOk = false;
    try {
      opusOk = await canEncodeAudio('opus', {
        numberOfChannels: Math.max(1, Math.min(2, numberOfChannels)),
        sampleRate,
        bitrate: 160_000,
      });
    } catch {
      opusOk = false;
    }
    if (opusOk) {
      return {
        mode: 'webcodecs-webm',
        container: 'webm',
        mimeType: 'video/webm',
        extension: 'webm',
        muxerVideoCodec: 'vp9',
        webCodecsVideoCodec: vp9,
        muxerAudioCodec: 'opus',
      };
    }
  }

  return null;
}

/**
 * Slices an AudioBuffer cleanly to `[startSec, endSec]` with exact sample boundaries.
 */
export function sliceAudioBuffer(
  source: AudioBuffer,
  startSec: number,
  endSec: number,
): AudioBuffer {
  const sampleRate = source.sampleRate;
  const startSample = Math.max(0, Math.min(source.length, Math.round(startSec * sampleRate)));
  const endSample = Math.max(startSample + 1, Math.min(source.length, Math.round(endSec * sampleRate)));
  const frameLength = Math.max(1, endSample - startSample);
  const channelCount = Math.max(1, source.numberOfChannels);

  const sliced = new AudioBuffer({
    length: frameLength,
    numberOfChannels: channelCount,
    sampleRate,
  });

  for (let ch = 0; ch < channelCount; ch++) {
    const src = source.getChannelData(ch);
    sliced.copyToChannel(src.subarray(startSample, startSample + frameLength), ch);
  }
  return sliced;
}

function createAbortError(): DOMException {
  return new DOMException('Export cancelled by user.', 'AbortError');
}

function waitForEncoderBackpressure(encoder: VideoEncoder, maxQueue = 8): Promise<void> {
  if (encoder.encodeQueueSize <= maxQueue || encoder.state !== 'configured') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const onDequeue = () => {
      if (encoder.encodeQueueSize <= maxQueue || encoder.state !== 'configured') {
        encoder.removeEventListener('dequeue', onDequeue);
        resolve();
      }
    };
    encoder.addEventListener('dequeue', onDequeue);
    setTimeout(() => {
      encoder.removeEventListener('dequeue', onDequeue);
      resolve();
    }, 50);
  });
}

function microYield(): Promise<void> {
  if (typeof MessageChannel !== 'undefined') {
    return new Promise((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => resolve();
      ch.port2.postMessage(null);
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Packs sliced planar PCM for `[startSec, endSec]` into a single transferable ArrayBuffer
 * laid out as channel 0 samples followed by channel 1 samples, etc.
 */
function packSlicedPlanarPcm(
  source: AudioBuffer,
  startSec: number,
  endSec: number,
): { buffer: ArrayBuffer; frameCount: number; channels: number; sampleRate: number } {
  const sampleRate = source.sampleRate;
  const startSample = Math.max(0, Math.min(source.length, Math.round(startSec * sampleRate)));
  const endSample = Math.max(startSample + 1, Math.min(source.length, Math.round(endSec * sampleRate)));
  const frameCount = Math.max(1, endSample - startSample);
  const channels = Math.max(1, Math.min(2, source.numberOfChannels));
  const packed = new Float32Array(frameCount * channels);

  for (let ch = 0; ch < channels; ch++) {
    const src = source.getChannelData(ch);
    packed.set(src.subarray(startSample, startSample + frameCount), ch * frameCount);
  }
  return { buffer: packed.buffer, frameCount, channels, sampleRate };
}

function getWorkerMode(target: NegotiatedExportTarget): Exclude<ExportMode, 'mediarecorder'> {
  return target.container === 'mp4' ? 'webcodecs-worker-mp4' : 'webcodecs-worker-webm';
}

function canUseExportWorker(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined'
  );
}

/**
 * Attempts off-main-thread WebCodecs encoding + mediabunny muxing inside `exportWorker.ts`.
 * Returns `null` if worker creation fails so callers can fall back to main-thread WebCodecs.
 */
async function runWorkerWebCodecsExport(
  options: OfflineExportOptions,
): Promise<OfflineExportResult> {
  const {
    canvas,
    width,
    height,
    fps,
    videoBitrate,
    audioBuffer,
    startSec,
    endSec,
    audioFrames,
    target,
    signal,
    renderFrame,
    onProgress,
  } = options;

  const totalFrames = audioFrames.length;
  const durationSec = Math.max(0.001, endSec - startSec);
  const dtSec = 1 / fps;
  const frameDurationUs = 1_000_000 / fps;
  const keyFrameInterval = Math.max(1, fps * 2);
  const mode = getWorkerMode(target);
  const audioChannels = Math.max(1, Math.min(2, audioBuffer.numberOfChannels));

  const worker = new Worker(new URL('./exportWorker.ts', import.meta.url), { type: 'module' });
  let workerError: Error | null = null;
  let inFlightFrames = 0;
  let readyResolve: (() => void) | null = null;
  let readyReject: ((err: Error) => void) | null = null;
  let doneResolve: ((res: { buffer: ArrayBuffer; mimeType: string }) => void) | null = null;
  let doneReject: ((err: Error) => void) | null = null;
  const inflightWaiters: Array<() => void> = [];

  const flushInflightWaiters = () => {
    while (inflightWaiters.length > 0) {
      inflightWaiters.shift()!();
    }
  };

  worker.onmessage = (event: MessageEvent<ExportWorkerOutMessage>) => {
    const msg = event.data;
    if (msg.type === 'ready') {
      readyResolve?.();
      readyResolve = null;
      readyReject = null;
    } else if (msg.type === 'ack') {
      inFlightFrames = Math.max(0, inFlightFrames - 1);
      flushInflightWaiters();
    } else if (msg.type === 'done') {
      doneResolve?.({ buffer: msg.buffer, mimeType: msg.mimeType });
      doneResolve = null;
      doneReject = null;
    } else if (msg.type === 'error') {
      const err = new Error(msg.message);
      workerError = err;
      flushInflightWaiters();
      readyReject?.(err);
      doneReject?.(err);
      readyResolve = null;
      readyReject = null;
      doneResolve = null;
      doneReject = null;
    }
  };

  worker.onerror = (event) => {
    const err = new Error(event.message || 'Export worker encountered an error.');
    workerError = err;
    flushInflightWaiters();
    readyReject?.(err);
    doneReject?.(err);
    readyResolve = null;
    readyReject = null;
    doneResolve = null;
    doneReject = null;
  };

  const onAbort = () => {
    const msg: ExportWorkerInMessage = { type: 'cancel' };
    worker.postMessage(msg);
    flushInflightWaiters();
    const err = createAbortError();
    readyReject?.(err);
    doneReject?.(err);
    readyResolve = null;
    readyReject = null;
    doneResolve = null;
    doneReject = null;
  };
  signal.addEventListener('abort', onAbort, { once: true });

  const MAX_INFLIGHT = 6;
  const waitForInflightSlot = () => {
    if (inFlightFrames < MAX_INFLIGHT || workerError || signal.aborted) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      inflightWaiters.push(resolve);
    });
  };

  try {
    if (signal.aborted) throw createAbortError();

    const readyPromise = new Promise<void>((resolve, reject) => {
      readyResolve = resolve;
      readyReject = reject;
    });
    const initMsg: ExportWorkerInMessage = {
      type: 'init',
      width,
      height,
      fps,
      videoBitrate,
      container: target.container,
      mimeType: target.mimeType,
      muxerVideoCodec: target.muxerVideoCodec,
      webCodecsVideoCodec: target.webCodecsVideoCodec,
      muxerAudioCodec: target.muxerAudioCodec,
      audioSampleRate: audioBuffer.sampleRate,
      audioChannels,
    };
    worker.postMessage(initMsg);
    await readyPromise;

    const renderStartMs = performance.now();
    let sliceStartMs = renderStartMs;
    let lastProgressEmitMs = 0;

    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) throw createAbortError();
      if (workerError) throw workerError;

      await waitForInflightSlot();
      if (signal.aborted) throw createAbortError();
      if (workerError) throw workerError;

      const audioFrame = audioFrames[i];
      const trackTimeSec = startSec + i * dtSec;
      renderFrame(i, trackTimeSec, dtSec, audioFrame);

      const frame = new VideoFrame(canvas, {
        timestamp: Math.round(i * frameDurationUs),
        duration: Math.round(frameDurationUs),
      });

      inFlightFrames++;
      const frameMsg: ExportWorkerInMessage = {
        type: 'frame',
        frame,
        keyFrame: i % keyFrameInterval === 0,
      };
      // Zero-copy VideoFrame ownership transfer to the worker
      worker.postMessage(frameMsg, [frame]);

      const nowMs = performance.now();
      const isLast = i === totalFrames - 1;
      if (i === 0 || isLast || nowMs - lastProgressEmitMs >= 60) {
        lastProgressEmitMs = nowMs;
        const doneCount = i + 1;
        const wallElapsedSec = Math.max(0.001, (nowMs - renderStartMs) / 1000);
        const etaSec = doneCount >= 3 ? (wallElapsedSec / doneCount) * (totalFrames - doneCount) : null;
        onProgress({
          progress: doneCount / totalFrames,
          elapsedSec: Math.min(durationSec, doneCount * dtSec),
          totalSec: durationSec,
          mimeType: target.mimeType,
          frameIndex: doneCount,
          totalFrames,
          phase: 'rendering',
          mode,
          etaSec,
        });
      }

      // Only yield when our work slice exceeds ~14ms (avoids 4ms nested setTimeout clamps!)
      if (!isLast && nowMs - sliceStartMs >= 14) {
        await microYield();
        sliceStartMs = performance.now();
      }
    }

    if (signal.aborted) throw createAbortError();
    if (workerError) throw workerError;

    onProgress({
      progress: 1,
      elapsedSec: durationSec,
      totalSec: durationSec,
      mimeType: target.mimeType,
      frameIndex: totalFrames,
      totalFrames,
      phase: 'finalizing',
      mode,
      etaSec: 0,
    });

    const packedAudio = packSlicedPlanarPcm(audioBuffer, startSec, endSec);
    const donePromise = new Promise<{ buffer: ArrayBuffer; mimeType: string }>((resolve, reject) => {
      doneResolve = resolve;
      doneReject = reject;
    });
    const finalizeMsg: ExportWorkerInMessage = {
      type: 'finalize',
      audioPlanarPcm: packedAudio.buffer,
      audioFrameCount: packedAudio.frameCount,
      audioChannels: packedAudio.channels,
      audioSampleRate: packedAudio.sampleRate,
    };
    worker.postMessage(finalizeMsg, [packedAudio.buffer]);

    const finalResult = await donePromise;
    return {
      blob: new Blob([finalResult.buffer], { type: finalResult.mimeType }),
      mimeType: finalResult.mimeType,
      extension: target.extension,
      mode,
      durationSec,
      totalFrames,
    };
  } finally {
    signal.removeEventListener('abort', onAbort);
    worker.terminate();
  }
}

/**
 * Executes a deterministic, frame-by-frame WebCodecs export.
 * Prefers the off-main-thread Web Worker (`exportWorker.ts`) when available,
 * and falls back cleanly to main-thread WebCodecs if Worker init isn't supported.
 */
export async function runOfflineWebCodecsExport(
  options: OfflineExportOptions,
): Promise<OfflineExportResult> {
  if (canUseExportWorker()) {
    try {
      return await runWorkerWebCodecsExport(options);
    } catch (err) {
      if (
        options.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError')
      ) {
        throw err;
      }
      // Clean fallback to main-thread WebCodecs when worker isn't viable
    }
  }
  return runMainThreadWebCodecsExport(options);
}

async function runMainThreadWebCodecsExport(
  options: OfflineExportOptions,
): Promise<OfflineExportResult> {
  const {
    canvas,
    width,
    height,
    fps,
    videoBitrate,
    audioBuffer,
    startSec,
    endSec,
    audioFrames,
    target,
    signal,
    renderFrame,
    onProgress,
  } = options;

  const totalFrames = audioFrames.length;
  const durationSec = Math.max(0.001, endSec - startSec);
  const dtSec = 1 / fps;
  const frameDurationUs = 1_000_000 / fps;
  const keyFrameInterval = Math.max(1, fps * 2);

  if (signal.aborted) throw createAbortError();

  const bufferTarget = new BufferTarget();
  const outputFormat =
    target.container === 'mp4'
      ? new Mp4OutputFormat({ fastStart: 'in-memory' })
      : new WebMOutputFormat();

  const output = new Output({
    format: outputFormat,
    target: bufferTarget,
  });

  const videoSource = new EncodedVideoPacketSource(target.muxerVideoCodec);
  const audioChannels = Math.max(1, Math.min(2, audioBuffer.numberOfChannels));
  const audioSource = new AudioBufferSource({
    codec: target.muxerAudioCodec,
    bitrate: target.muxerAudioCodec === 'aac' ? 192_000 : 160_000,
  });

  output.addVideoTrack(videoSource, { frameRate: fps });
  output.addAudioTrack(audioSource);

  let encoderError: Error | null = null;
  let pendingAdd: Promise<void> = Promise.resolve();

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (encoderError || signal.aborted) return;
      const packet = EncodedPacket.fromEncodedChunk(chunk);
      pendingAdd = pendingAdd
        .then(() => videoSource.add(packet, meta))
        .catch((err) => {
          encoderError = err instanceof Error ? err : new Error(String(err));
        });
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  let outputStarted = false;
  let completed = false;

  try {
    videoEncoder.configure({
      codec: target.webCodecsVideoCodec,
      width,
      height,
      bitrate: videoBitrate,
      framerate: fps,
      latencyMode: 'quality',
    });

    await output.start();
    outputStarted = true;

    const renderStartMs = performance.now();
    let sliceStartMs = renderStartMs;
    let lastProgressEmitMs = 0;

    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) throw createAbortError();
      if (encoderError) throw encoderError;

      const audioFrame = audioFrames[i];
      const trackTimeSec = startSec + i * dtSec;

      renderFrame(i, trackTimeSec, dtSec, audioFrame);

      const timestampUs = Math.round(i * frameDurationUs);
      const durationUs = Math.round(frameDurationUs);
      const frame = new VideoFrame(canvas, {
        timestamp: timestampUs,
        duration: durationUs,
      });

      try {
        await waitForEncoderBackpressure(videoEncoder, 8);
        if (signal.aborted) throw createAbortError();
        if (encoderError) throw encoderError;
        videoEncoder.encode(frame, { keyFrame: i % keyFrameInterval === 0 });
      } finally {
        frame.close();
      }

      const nowMs = performance.now();
      const isLast = i === totalFrames - 1;
      if (i === 0 || isLast || nowMs - lastProgressEmitMs >= 60) {
        lastProgressEmitMs = nowMs;
        const doneCount = i + 1;
        const progress = doneCount / totalFrames;
        const wallElapsedSec = Math.max(0.001, (nowMs - renderStartMs) / 1000);
        const etaSec = doneCount >= 3 ? (wallElapsedSec / doneCount) * (totalFrames - doneCount) : null;

        onProgress({
          progress,
          elapsedSec: Math.min(durationSec, doneCount * dtSec),
          totalSec: durationSec,
          mimeType: target.mimeType,
          frameIndex: doneCount,
          totalFrames,
          phase: 'rendering',
          mode: target.mode,
          etaSec,
        });
      }

      if (!isLast && nowMs - sliceStartMs >= 14) {
        await microYield();
        sliceStartMs = performance.now();
      }
    }

    if (signal.aborted) throw createAbortError();

    onProgress({
      progress: 1,
      elapsedSec: durationSec,
      totalSec: durationSec,
      mimeType: target.mimeType,
      frameIndex: totalFrames,
      totalFrames,
      phase: 'finalizing',
      mode: target.mode,
      etaSec: 0,
    });

    await videoEncoder.flush();
    await pendingAdd;
    if (encoderError) throw encoderError;
    videoSource.close();

    if (signal.aborted) throw createAbortError();

    // Mux the exact sliced AudioBuffer matching [startSec, endSec]
    const slicedAudio = sliceAudioBuffer(audioBuffer, startSec, endSec);
    // Avoid unused warning if mono/stereo check changes later
    void audioChannels;
    await audioSource.add(slicedAudio);
    audioSource.close();

    if (signal.aborted) throw createAbortError();

    await output.finalize();
    completed = true;

    const finalBuffer = bufferTarget.buffer;
    if (!finalBuffer) {
      throw new Error('Muxer finished without producing output bytes.');
    }

    return {
      blob: new Blob([finalBuffer], { type: target.mimeType }),
      mimeType: target.mimeType,
      extension: target.extension,
      mode: target.mode,
      durationSec,
      totalFrames,
    };
  } finally {
    if (videoEncoder.state !== 'closed') {
      try {
        videoEncoder.close();
      } catch {
        // Ignore close errors during teardown
      }
    }
    if (outputStarted && !completed) {
      await output.cancel().catch(() => {});
    }
  }
}

