import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it } from 'vitest';
import { readPresentationConfig, startEndpointPage } from '../src/endpoint/page';
import {
  H264_MIME_TYPE,
  SurfaceVideoDecoder,
  isEncodedVideoFrameMessage
} from '../src/endpoint/video';
import type { ControlConnection, ControlTransport, Unsubscribe } from '../src/endpoint';

const TOKEN = `token_${'a'.repeat(32)}`;
const PAGE_HTML = readFileSync(resolve(process.cwd(), 'src/endpoint/page.html'), 'utf8');
const PAGE_URL =
  `http://127.0.0.1:51234/endpoint.html?endpoint=${encodeURIComponent('ws://127.0.0.1:51999/endpoint')}` +
  `&token=${encodeURIComponent(TOKEN)}&workspace=workspace-alpha&display=display-1`;

const openPages: Array<{ dispose(): void }> = [];

function stubCanvasContext(dom: JSDOM): void {
  const prototype = (
    dom.window as unknown as {
      HTMLCanvasElement?: { prototype: Record<string, unknown> };
    }
  ).HTMLCanvasElement;
  if (!prototype) return;
  prototype.prototype.getContext = () =>
    ({
      clearRect() {},
      drawImage() {}
    }) as unknown as CanvasRenderingContext2D;
}

afterEach(() => {
  for (const page of openPages.splice(0)) page.dispose();
  const globalScope = globalThis as Record<string, unknown>;
  delete globalScope.VideoDecoder;
  delete globalScope.EncodedVideoChunk;
});

class FakeConnection implements ControlConnection {
  readonly sent: unknown[] = [];

  private messageHandlers: Array<(message: unknown) => void> = [];

  send(message: unknown): void {
    this.sent.push(message);
  }

  close(): void {}

  onMessage(handler: (message: unknown) => void): Unsubscribe {
    this.messageHandlers.push(handler);
    return () => {
      this.messageHandlers = this.messageHandlers.filter((item) => item !== handler);
    };
  }

  onClose(): Unsubscribe {
    return () => {};
  }

  onError(): Unsubscribe {
    return () => {};
  }

  emitMessage(message: unknown): void {
    for (const handler of [...this.messageHandlers]) handler(message);
  }
}

class FakeTransport implements ControlTransport {
  readonly connections: FakeConnection[] = [];

  async connect(): Promise<ControlConnection> {
    const connection = new FakeConnection();
    this.connections.push(connection);
    return connection;
  }

  latest(): FakeConnection {
    const connection = this.connections[this.connections.length - 1];
    if (!connection) throw new Error('no connection');
    return connection;
  }
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function videoMessage(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    type: 'display.video',
    workspaceId: 'workspace-alpha',
    displaySessionId: 'display-1',
    revision: 1,
    mimeType: H264_MIME_TYPE,
    codec: 'avc1.640028',
    data: 'AAAA',
    keyFrame: true,
    timestampMicros: 0,
    ...overrides
  };
}

class FakeVideoDecoder {
  static instances: FakeVideoDecoder[] = [];
  readonly configured: Array<Record<string, unknown>> = [];
  readonly decoded: Array<Record<string, unknown>> = [];
  private output: ((frame: unknown) => void) | null = null;
  private error: ((error: unknown) => void) | null = null;

  constructor(callbacks: { output: (frame: unknown) => void; error: (error: unknown) => void }) {
    this.output = callbacks.output;
    this.error = callbacks.error;
    FakeVideoDecoder.instances.push(this);
  }

  configure(config: Record<string, unknown>): void {
    this.configured.push(config);
  }

  decode(chunk: Record<string, unknown>): void {
    this.decoded.push(chunk);
  }

  close(): void {}

  emitFrame(width = 640, height = 480): void {
    this.output?.({ displayWidth: width, displayHeight: height, close() {} });
  }

  emitError(): void {
    this.error?.(new Error('bitstream corrupt'));
  }
}

class FakeEncodedVideoChunk {
  readonly type: 'key' | 'delta';
  readonly timestamp: number;
  readonly data: Uint8Array;

  constructor(init: { type: 'key' | 'delta'; timestamp: number; data: Uint8Array }) {
    this.type = init.type;
    this.timestamp = init.timestamp;
    this.data = init.data;
  }
}

describe('encoded video frame guard', () => {
  it('accepts a well-formed display.video frame', () => {
    expect(isEncodedVideoFrameMessage(videoMessage())).toBe(true);
  });

  it('rejects malformed frames', () => {
    expect(isEncodedVideoFrameMessage(null)).toBe(false);
    expect(isEncodedVideoFrameMessage(videoMessage({ type: 'display.surface' }))).toBe(false);
    expect(isEncodedVideoFrameMessage(videoMessage({ mimeType: 'image/jpeg' }))).toBe(false);
    expect(isEncodedVideoFrameMessage(videoMessage({ revision: -1 }))).toBe(false);
    expect(isEncodedVideoFrameMessage(videoMessage({ revision: 1.5 }))).toBe(false);
    expect(isEncodedVideoFrameMessage(videoMessage({ codec: '' }))).toBe(false);
    expect(isEncodedVideoFrameMessage(videoMessage({ data: '' }))).toBe(false);
    expect(isEncodedVideoFrameMessage(videoMessage({ keyFrame: 'yes' }))).toBe(false);
    expect(isEncodedVideoFrameMessage(videoMessage({ timestampMicros: '0' }))).toBe(false);
  });
});

describe('SurfaceVideoDecoder', () => {
  it('falls back immediately when WebCodecs is unavailable', () => {
    const reasons: string[] = [];
    const decoder = new SurfaceVideoDecoder({
      onFrame: () => {},
      onFallback: (reason) => reasons.push(reason),
      dependencies: {}
    });
    decoder.handle(videoMessage() as never);
    expect(reasons).toEqual(['webcodecs-unavailable']);
  });

  it('requires a description before configuring', () => {
    const reasons: string[] = [];
    const decoder = new SurfaceVideoDecoder({
      onFrame: () => {},
      onFallback: (reason) => reasons.push(reason),
      dependencies: {
        VideoDecoder: FakeVideoDecoder,
        EncodedVideoChunk: FakeEncodedVideoChunk
      }
    });
    const message = videoMessage({ description: undefined }) as never;
    decoder.handle(message);
    expect(reasons).toEqual(['missing-description']);
  });

  it('configures once and routes key and delta chunks', () => {
    FakeVideoDecoder.instances = [];
    const frames: unknown[] = [];
    const decoder = new SurfaceVideoDecoder({
      onFrame: (frame) => frames.push(frame),
      onFallback: () => {},
      dependencies: {
        VideoDecoder: FakeVideoDecoder,
        EncodedVideoChunk: FakeEncodedVideoChunk
      }
    });

    const keyFrame = videoMessage({ description: 'AAAA', keyFrame: true, revision: 1 });
    decoder.handle(keyFrame as never);
    const deltaFrame = videoMessage({ keyFrame: false, revision: 2, timestampMicros: 33 });
    decoder.handle(deltaFrame as never);

    expect(FakeVideoDecoder.instances).toHaveLength(1);
    const instance = FakeVideoDecoder.instances[0];
    expect(instance?.configured).toHaveLength(1);
    expect(instance?.configured[0]).toMatchObject({ codec: 'avc1.640028', optimizeForLatency: true });
    expect(instance?.decoded).toHaveLength(2);
    expect(instance?.decoded[0]).toMatchObject({ type: 'key', timestamp: 0 });
    expect(instance?.decoded[1]).toMatchObject({ type: 'delta', timestamp: 33 });

    instance?.emitFrame(320, 240);
    expect(frames).toHaveLength(1);
  });

  it('falls back on a decoder error and ignores later frames', () => {
    FakeVideoDecoder.instances = [];
    const reasons: string[] = [];
    const decoder = new SurfaceVideoDecoder({
      onFrame: () => {},
      onFallback: (reason) => reasons.push(reason),
      dependencies: {
        VideoDecoder: FakeVideoDecoder,
        EncodedVideoChunk: FakeEncodedVideoChunk
      }
    });

    decoder.handle(videoMessage({ description: 'AAAA' }) as never);
    const instance = FakeVideoDecoder.instances[0];
    instance?.emitError();
    instance?.emitError();
    decoder.handle(videoMessage({ description: 'AAAA', revision: 2 }) as never);

    expect(reasons).toEqual(['decoder-error']);
    expect(instance?.decoded).toHaveLength(1);
  });
});

describe('endpoint page video flag', () => {
  it('enables the video lane only through ?video=1', () => {
    const base =
      `http://127.0.0.1:51234/endpoint.html?endpoint=${encodeURIComponent('ws://127.0.0.1:51999/endpoint')}` +
      `&token=${encodeURIComponent(TOKEN)}&workspace=workspace-alpha&display=display-1`;
    expect(readPresentationConfig(new URL(base)).video).toBe(false);
    expect(readPresentationConfig(new URL(`${base}&video=1`)).video).toBe(true);
    expect(() => readPresentationConfig(new URL(`${base}&video=0`))).toThrow('invalid video flag');
  });

  it('lets the options flag override the URL flag', async () => {
    FakeVideoDecoder.instances = [];
    const base =
      `http://127.0.0.1:51234/endpoint.html?endpoint=${encodeURIComponent('ws://127.0.0.1:51999/endpoint')}` +
      `&token=${encodeURIComponent(TOKEN)}&workspace=workspace-alpha&display=display-1&video=1`;
    const dom = new JSDOM(PAGE_HTML, {
      url: `${base}&video=1`,
      pretendToBeVisual: true
    });
    stubCanvasContext(dom);
    const transport = new FakeTransport();
    const controller = startEndpointPage(dom.window as unknown as Window, transport, {
      video: false
    });
    openPages.push(controller);
    await settle();

    transport.latest().emitMessage({
      type: 'display.registered',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });
    await settle();
    transport.latest().emitMessage(videoMessage({ description: 'AAAA', revision: 1 }));
    await settle();

    expect(FakeVideoDecoder.instances).toHaveLength(0);
    expect(controller.videoFallback()).toBeNull();
  });

  it('renders video frames on the canvas and falls back to the image on decoder error', async () => {
    FakeVideoDecoder.instances = [];
    const globalScope = globalThis as Record<string, unknown>;
    globalScope.VideoDecoder = FakeVideoDecoder;
    globalScope.EncodedVideoChunk = FakeEncodedVideoChunk;
    const clockMs = 1_000;
    const dom = new JSDOM(PAGE_HTML, { url: PAGE_URL, pretendToBeVisual: true });
    stubCanvasContext(dom);
    const transport = new FakeTransport();
    const controller = startEndpointPage(dom.window as unknown as Window, transport, {
      now: () => clockMs,
      video: true
    });
    openPages.push(controller);
    await settle();

    transport.latest().emitMessage({
      type: 'display.registered',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });
    await settle();

    transport.latest().emitMessage(videoMessage({ description: 'AAAA', revision: 1 }));
    await settle();

    const instance = FakeVideoDecoder.instances[0];
    expect(instance?.configured).toHaveLength(1);
    instance?.emitFrame(320, 240);
    await settle();

    const surface = dom.window.document.getElementById('endpoint-surface') as HTMLImageElement;
    const canvas = dom.window.document.getElementById('endpoint-video') as HTMLCanvasElement;
    expect(surface.hidden).toBe(true);
    expect(canvas.hidden).toBe(false);

    transport.latest().emitMessage(videoMessage({ revision: 1, timestampMicros: 5 }));
    await settle();
    expect(controller.surfaceLiveness()).toMatchObject({ framesReceived: 1 });

    transport.latest().emitMessage(videoMessage({ revision: 2 }));
    await settle();

    instance?.emitError();
    await settle();
    expect(controller.videoFallback()).toBe('decoder-error');
    expect(surface.hidden).toBe(false);
    expect(canvas.hidden).toBe(true);

    const badge = dom.window.document.getElementById('endpoint-surface-state') as HTMLElement;
    expect(badge.textContent).toContain('Video fallback: decoder-error.');

    transport.latest().emitMessage({
      type: 'display.surface',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1',
      generation: 0,
      revision: 3,
      width: 2,
      height: 1,
      mimeType: 'image/jpeg',
      data: 'AQID'
    });
    await settle();
    expect(surface.hidden).toBe(false);
    expect(surface.getAttribute('src')).toBe('data:image/jpeg;base64,AQID');
    expect(badge.textContent).toContain('Live');
    expect(badge.textContent).toContain('Video fallback: decoder-error.');
  });

  it('keeps the image path when video is not enabled', async () => {
    FakeVideoDecoder.instances = [];
    const dom = new JSDOM(PAGE_HTML, { url: PAGE_URL, pretendToBeVisual: true });
    const transport = new FakeTransport();
    const controller = startEndpointPage(dom.window as unknown as Window, transport);
    openPages.push(controller);
    await settle();

    transport.latest().emitMessage({
      type: 'display.registered',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });
    await settle();

    transport.latest().emitMessage(videoMessage({ description: 'AAAA', revision: 1 }));
    await settle();

    expect(FakeVideoDecoder.instances).toHaveLength(0);
    expect(controller.surfaceLiveness()).toMatchObject({ framesReceived: 0 });
    const surface = dom.window.document.getElementById('endpoint-surface') as HTMLImageElement;
    const canvas = dom.window.document.getElementById('endpoint-video') as HTMLCanvasElement;
    expect(surface.hidden).toBe(true);
    expect(canvas.hidden).toBe(true);
    expect(controller.videoFallback()).toBeNull();
  });

  it('emits a JPEG surface fallback when WebCodecs is unavailable', async () => {
    const dom = new JSDOM(PAGE_HTML, { url: PAGE_URL, pretendToBeVisual: true });
    const transport = new FakeTransport();
    const controller = startEndpointPage(dom.window as unknown as Window, transport, {
      video: true
    });
    openPages.push(controller);
    await settle();

    transport.latest().emitMessage({
      type: 'display.registered',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });
    await settle();

    transport.latest().emitMessage(videoMessage({ description: 'AAAA', revision: 1 }));
    await settle();

    expect(controller.videoFallback()).toBe('webcodecs-unavailable');
    const surface = dom.window.document.getElementById('endpoint-surface') as HTMLImageElement;
    const badge = dom.window.document.getElementById('endpoint-surface-state') as HTMLElement;
    expect(surface.hidden).toBe(false);
    expect(badge.textContent).toContain('Video fallback: webcodecs-unavailable.');
  });
});
