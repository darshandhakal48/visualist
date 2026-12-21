/// <reference lib="webworker" />
/**
 * Dedicated Web Worker for off-main-thread WebCodecs video encoding and mediabunny muxing.
 *
 * Receives zero-copy transferred `VideoFrame` instances from the main thread renderer,
 * enforces explicit `encodeQueueSize` backpressure, closes every `VideoFrame` immediately
 * after encoding, and muxes sliced planar PCM audio via `AudioSampleSource`.
 */

import {
  AudioSample,
  AudioSampleSource,
  BufferTarget,
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
} from 'mediabunny';

export interface ExportWorkerInitMessage {
  type: 'init';
  width: number;
  height: number;
  fps: number;
  videoBitrate: number;
  container: 'mp4' | 'webm';
  mimeType: string;
  muxerVideoCodec: 'avc' | 'vp9';
  webCodecsVideoCodec: string;
  muxerAudioCodec: 'aac' | 'opus';
  audioSampleRate: number;
  audioChannels: number;
}

export interface ExportWorkerFrameMessage {
  type: 'frame';
  frame: VideoFrame;
  keyFrame: boolean;
}

export interface ExportWorkerFinalizeMessage {
  type: 'finalize';
  /** Concatenated f32-planar PCM buffer (channel 0 followed by channel 1, etc.). */
  audioPlanarPcm: ArrayBuffer;
  audioFrameCount: number;
  audioChannels: number;
  audioSampleRate: number;
}

export interface ExportWorkerCancelMessage {
  type: 'cancel';
}

export type ExportWorkerInMessage =
  | ExportWorkerInitMessage
  | ExportWorkerFrameMessage
  | ExportWorkerFinalizeMessage
  | ExportWorkerCancelMessage;

export type ExportWorkerOutMessage =
  | { type: 'ready' }
  | { type: 'ack'; encodeQueueSize: number; pendingMuxWrites: number }
  | { type: 'done'; buffer: ArrayBuffer; mimeType: string }
  | { type: 'error'; message: string };

interface WorkerState {
  output: Output;
  bufferTarget: BufferTarget;
  videoSource: EncodedVideoPacketSource;
  audioSource: AudioSampleSource;
  videoEncoder: VideoEncoder;
  mimeType: string;
  pendingAdd: Promise<void>;
  pendingMuxWrites: number;
  encoderError: Error | null;
  cancelled: boolean;
  finalized: boolean;
}

let state: WorkerState | null = null;
const MAX_ENCODE_QUEUE = 8;
const MAX_PENDING_MUX_WRITES = 16;
const AUDIO_CHUNK_FRAMES = 4096;

function post(msg: ExportWorkerOutMessage, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    self.postMessage(msg, transfer);
  } else {
    self.postMessage(msg);
  }
}

function fail(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  if (state && !state.encoderError) {
    state.encoderError = err instanceof Error ? err : new Error(message);
  }
  post({ type: 'error', message });
}

async function teardown(cancelOutput: boolean): Promise<void> {
  const s = state;
  state = null;
  if (!s) return;
  s.cancelled = true;
  if (s.videoEncoder.state !== 'closed') {
    try {
      s.videoEncoder.close();
    } catch {
      // Ignore close errors during worker teardown
    }
  }
  if (cancelOutput && !s.finalized) {
    await s.output.cancel().catch(() => {});
  }
}

function waitForBackpressure(s: WorkerState): Promise<void> {
  if (
    s.cancelled ||
    s.encoderError ||
    (s.videoEncoder.encodeQueueSize <= MAX_ENCODE_QUEUE &&
      s.pendingMuxWrites <= MAX_PENDING_MUX_WRITES)
  ) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const check = () => {
      if (
        s.cancelled ||
        s.encoderError ||
        s.videoEncoder.state !== 'configured' ||
        (s.videoEncoder.encodeQueueSize <= MAX_ENCODE_QUEUE &&
          s.pendingMuxWrites <= MAX_PENDING_MUX_WRITES)
      ) {
        s.videoEncoder.removeEventListener('dequeue', check);
        resolve();
        return;
      }
      setTimeout(check, 8);
    };
    s.videoEncoder.addEventListener('dequeue', check);
    setTimeout(check, 8);
  });
}

async function handleInit(msg: ExportWorkerInitMessage): Promise<void> {
  await teardown(true);

  const bufferTarget = new BufferTarget();
  const format =
    msg.container === 'mp4'
      ? new Mp4OutputFormat({ fastStart: 'in-memory' })
      : new WebMOutputFormat();

  const output = new Output({ format, target: bufferTarget });
  const videoSource = new EncodedVideoPacketSource(msg.muxerVideoCodec);
  const audioSource = new AudioSampleSource({
    codec: msg.muxerAudioCodec,
    bitrate: msg.muxerAudioCodec === 'aac' ? 192_000 : 160_000,
  });

  output.addVideoTrack(videoSource, { frameRate: msg.fps });
  output.addAudioTrack(audioSource);

  const s: WorkerState = {
    output,
    bufferTarget,
    videoSource,
    audioSource,
    videoEncoder: null as unknown as VideoEncoder,
    mimeType: msg.mimeType,
    pendingAdd: Promise.resolve(),
    pendingMuxWrites: 0,
    encoderError: null,
    cancelled: false,
    finalized: false,
  };

  s.videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (s.cancelled || s.encoderError) return;
      const packet = EncodedPacket.fromEncodedChunk(chunk);
      s.pendingMuxWrites++;
      s.pendingAdd = s.pendingAdd
        .then(() => s.videoSource.add(packet, meta))
        .catch((err) => {
          s.encoderError = err instanceof Error ? err : new Error(String(err));
        })
        .finally(() => {
          s.pendingMuxWrites = Math.max(0, s.pendingMuxWrites - 1);
        });
    },
    error: (err) => {
      s.encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  s.videoEncoder.configure({
    codec: msg.webCodecsVideoCodec,
    width: msg.width,
    height: msg.height,
    bitrate: msg.videoBitrate,
    framerate: msg.fps,
    latencyMode: 'quality',
  });

  await output.start();
  state = s;
  post({ type: 'ready' });
}

async function handleFrame(msg: ExportWorkerFrameMessage): Promise<void> {
  const s = state;
  if (!s || s.cancelled) {
    msg.frame.close();
    return;
  }

  try {
    if (s.encoderError) throw s.encoderError;
    await waitForBackpressure(s);
    if (s.cancelled) return;
    if (s.encoderError) throw s.encoderError;
    s.videoEncoder.encode(msg.frame, { keyFrame: msg.keyFrame });
  } finally {
    // Always release GPU/CPU VideoFrame memory immediately after encode
    msg.frame.close();
  }

  if (!s.cancelled) {
    post({
      type: 'ack',
      encodeQueueSize: s.videoEncoder.encodeQueueSize,
      pendingMuxWrites: s.pendingMuxWrites,
    });
  }
}

async function handleFinalize(msg: ExportWorkerFinalizeMessage): Promise<void> {
  const s = state;
  if (!s || s.cancelled) return;

  try {
    await s.videoEncoder.flush();
    await s.pendingAdd;
    if (s.encoderError) throw s.encoderError;
    s.videoSource.close();

    // Feed sliced f32-planar PCM audio in fixed-size chunks for bounded memory
    const fullPcm = new Float32Array(msg.audioPlanarPcm);
    const totalFrames = msg.audioFrameCount;
    const channels = msg.audioChannels;
    const sampleRate = msg.audioSampleRate;

    for (let offset = 0; offset < totalFrames; offset += AUDIO_CHUNK_FRAMES) {
      if (s.cancelled) return;
      const chunkFrames = Math.min(AUDIO_CHUNK_FRAMES, totalFrames - offset);
      const chunkData = new Float32Array(chunkFrames * channels);
      for (let ch = 0; ch < channels; ch++) {
        const srcStart = ch * totalFrames + offset;
        chunkData.set(fullPcm.subarray(srcStart, srcStart + chunkFrames), ch * chunkFrames);
      }

      const sample = new AudioSample({
        data: chunkData,
        format: 'f32-planar',
        numberOfChannels: channels,
        sampleRate,
        timestamp: offset / sampleRate,
      });

      try {
        await s.audioSource.add(sample);
      } finally {
        sample.close();
      }
    }

    s.audioSource.close();

    if (s.cancelled) return;
    await s.output.finalize();
    s.finalized = true;

    const finalBuffer = s.bufferTarget.buffer;
    if (!finalBuffer) {
      throw new Error('Muxer finished without producing output bytes.');
    }

    const mimeType = s.mimeType;
    await teardown(false);
    post({ type: 'done', buffer: finalBuffer, mimeType }, [finalBuffer]);
  } catch (err) {
    await teardown(true);
    fail(err);
  }
}

self.onmessage = (event: MessageEvent<ExportWorkerInMessage>) => {
  const msg = event.data;
  if (msg.type === 'init') {
    handleInit(msg).catch(async (err) => {
      await teardown(true);
      fail(err);
    });
  } else if (msg.type === 'frame') {
    handleFrame(msg).catch(async (err) => {
      await teardown(true);
      fail(err);
    });
  } else if (msg.type === 'finalize') {
    handleFinalize(msg).catch(async (err) => {
      await teardown(true);
      fail(err);
    });
  } else if (msg.type === 'cancel') {
    teardown(true).catch(() => {});
  }
};

