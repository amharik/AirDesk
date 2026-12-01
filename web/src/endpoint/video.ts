export const H264_MIME_TYPE = 'video/h264';

export interface EncodedVideoFrameMessage {
  type: 'display.video';
  workspaceId: string;
  displaySessionId: string;
  revision: number;
  mimeType: typeof H264_MIME_TYPE;
  codec: string;
  data: string;
  keyFrame: boolean;
  timestampMicros: number;
  description?: string;
  codedWidth?: number;
  codedHeight?: number;
}

export function isEncodedVideoFrameMessage(message: unknown): message is EncodedVideoFrameMessage {
  if (typeof message !== 'object' || message === null) return false;
  const candidate = message as Record<string, unknown>;
  return (
    candidate.type === 'display.video' &&
    candidate.mimeType === H264_MIME_TYPE &&
    typeof candidate.workspaceId === 'string' &&
    typeof candidate.displaySessionId === 'string' &&
    typeof candidate.revision === 'number' &&
    Number.isSafeInteger(candidate.revision) &&
    candidate.revision >= 0 &&
    typeof candidate.codec === 'string' &&
    candidate.codec.length > 0 &&
    candidate.codec.length <= 64 &&
    typeof candidate.data === 'string' &&
    candidate.data.length > 0 &&
    candidate.data.length <= 11_000_000 &&
    typeof candidate.keyFrame === 'boolean' &&
    typeof candidate.timestampMicros === 'number' &&
    Number.isSafeInteger(candidate.timestampMicros)
  );
}

export interface VideoDecoderFactoryDependencies {
  VideoDecoder?: unknown;
  EncodedVideoChunk?: unknown;
}

export interface SurfaceVideoDecoderOptions {
  onFrame: (frame: unknown) => void;
  onFallback: (reason: string) => void;
  dependencies?: VideoDecoderFactoryDependencies;
}

const CODEC_PATTERN = /^[a-zA-Z0-9.-]{1,64}$/;

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export class SurfaceVideoDecoder {
  private readonly onFrame: (frame: unknown) => void;
  private readonly onFallback: (reason: string) => void;
  private readonly dependencies: VideoDecoderFactoryDependencies;
  private decoder: unknown = null;
  private configured = false;
  private lastRevision = -1;
  private closed = false;

  constructor(options: SurfaceVideoDecoderOptions) {
    this.onFrame = options.onFrame;
    this.onFallback = options.onFallback;
    this.dependencies = options.dependencies ?? (globalThis as VideoDecoderFactoryDependencies);
  }

  get webCodecsAvailable(): boolean {
    return (
      typeof this.dependencies.VideoDecoder === 'function' &&
      typeof this.dependencies.EncodedVideoChunk === 'function'
    );
  }

  private fail(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.closeDecoder();
    this.onFallback(reason);
  }

  private closeDecoder(): void {
    const decoder = this.decoder as { close?: () => void } | null;
    this.decoder = null;
    this.configured = false;
    if (decoder && typeof decoder.close === 'function') {
      try {
        decoder.close();
      } catch {
        return;
      }
    }
  }

  handle(message: EncodedVideoFrameMessage): void {
    if (this.closed) return;
    if (!this.webCodecsAvailable) {
      this.fail('webcodecs-unavailable');
      return;
    }
    if (message.revision <= this.lastRevision) return;
    this.lastRevision = message.revision;
    if (message.description !== undefined && !this.configured) {
      this.configure(message);
    }
    if (!this.configured) {
      this.fail('missing-description');
      return;
    }
    this.decodeChunk(message);
  }

  private configure(message: EncodedVideoFrameMessage): void {
    if (!CODEC_PATTERN.test(message.codec)) {
      this.fail('invalid-codec');
      return;
    }
    try {
      const VideoDecoderConstructor = this.dependencies.VideoDecoder as new (callbacks: {
        output: (frame: unknown) => void;
        error: (error: unknown) => void;
      }) => unknown;
      const decoder = new VideoDecoderConstructor({
        output: (frame) => this.onFrame(frame),
        error: () => this.fail('decoder-error')
      });
      const configureTarget = decoder as {
        configure: (config: {
          codec: string;
          description?: Uint8Array;
          codedWidth?: number;
          codedHeight?: number;
          optimizeForLatency?: boolean;
        }) => void;
      };
      configureTarget.configure({
        codec: message.codec,
        description: message.description !== undefined ? decodeBase64(message.description) : undefined,
        codedWidth: message.codedWidth,
        codedHeight: message.codedHeight,
        optimizeForLatency: true
      });
      this.decoder = decoder;
      this.configured = true;
    } catch {
      this.fail('configure-failed');
    }
  }

  private decodeChunk(message: EncodedVideoFrameMessage): void {
    try {
      const ChunkConstructor = this.dependencies.EncodedVideoChunk as new (init: {
        type: 'key' | 'delta';
        timestamp: number;
        data: Uint8Array;
      }) => unknown;
      const chunk = new ChunkConstructor({
        type: message.keyFrame ? 'key' : 'delta',
        timestamp: message.timestampMicros,
        data: decodeBase64(message.data)
      });
      const target = this.decoder as { decode: (chunk: unknown) => void } | null;
      if (!target) {
        this.fail('missing-description');
        return;
      }
      target.decode(chunk);
    } catch {
      this.fail('decode-failed');
    }
  }

  dispose(): void {
    this.closed = true;
    this.closeDecoder();
  }
}
