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

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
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
    // Safety fallback in case browser doesn't emit dequeue promptly
    setTimeout(() => {
      encoder.removeEventListener('dequeue', onDequeue);
      resolve();
    }, 50);
  });
}

function createAbortError(): DOMException {
  return new DOMException('Export cancelled by user.', 'AbortError');
}

/**
 * Executes a deterministic, frame-by-frame WebCodecs export and muxes audio + video
 * into a single Blob via mediabunny.
 */
export async function runOfflineWebCodecsExport(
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

      await yieldToEventLoop();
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

