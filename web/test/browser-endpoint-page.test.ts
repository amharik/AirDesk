import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it } from 'vitest';
import { readPresentationConfig, startEndpointPage } from '../src/endpoint/page';
import type {
  BrowserEndpointError,
  ControlConnectRequest,
  ControlConnection,
  ControlTransport,
  Unsubscribe
} from '../src/endpoint';

const TOKEN = `token_${'a'.repeat(32)}`;
const PAGE_HTML = readFileSync(resolve(process.cwd(), 'src/endpoint/page.html'), 'utf8');
const PAGE_URL =
  `http://127.0.0.1:51234/endpoint.html?endpoint=${encodeURIComponent('ws://127.0.0.1:51999/endpoint')}` +
  `&token=${encodeURIComponent(TOKEN)}&workspace=workspace-alpha&display=display-1`;

const openPages: Array<{ dispose(): void }> = [];

afterEach(() => {
  for (const page of openPages.splice(0)) page.dispose();
});

class FakeConnection implements ControlConnection {
  readonly sent: unknown[] = [];
  private messageHandlers: Array<(message: unknown) => void> = [];
  private closeHandlers: Array<(error?: BrowserEndpointError) => void> = [];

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

  onClose(handler: (error?: BrowserEndpointError) => void): Unsubscribe {
    this.closeHandlers.push(handler);
    return () => {
      this.closeHandlers = this.closeHandlers.filter((item) => item !== handler);
    };
  }

  onError(): Unsubscribe {
    return () => {};
  }

  emitMessage(message: unknown): void {
    for (const handler of [...this.messageHandlers]) handler(message);
  }

  emitClose(): void {
    for (const handler of [...this.closeHandlers]) handler();
  }
}

class FakeTransport implements ControlTransport {
  readonly requests: ControlConnectRequest[] = [];
  readonly connections: FakeConnection[] = [];

  async connect(request: ControlConnectRequest): Promise<ControlConnection> {
    this.requests.push(request);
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

function makePage(): { dom: JSDOM; transport: FakeTransport } {
  const dom = new JSDOM(PAGE_HTML, { url: PAGE_URL, pretendToBeVisual: true });
  const transport = new FakeTransport();
  const controller = startEndpointPage(dom.window as unknown as Window, transport);
  openPages.push(controller);
  return { dom, transport };
}

describe('browser endpoint presentation page', () => {
  it('reads a scoped loopback presentation link', () => {
    expect(readPresentationConfig(new URL(PAGE_URL))).toMatchObject({
      endpoint: 'ws://127.0.0.1:51999/endpoint',
      endpointPath: '/endpoint',
      port: 51999,
      token: TOKEN,
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1',
      pageOrigin: 'http://127.0.0.1:51234'
    });
  });

  it('rejects incomplete or non-loopback presentation links', () => {
    expect(() =>
      readPresentationConfig(
        new URL('http://127.0.0.1:51234/endpoint.html?endpoint=ws%3A%2F%2F127.0.0.1%3A51999')
      )
    ).toThrow('invalid session token');
    expect(() =>
      readPresentationConfig(
        new URL(
          `https://example.com/endpoint.html?endpoint=${encodeURIComponent('ws://example.com:51999')}` +
            `&token=${TOKEN}&workspace=workspace-alpha&display=display-1`
        )
      )
    ).toThrow('browser endpoint must use ws://127.0.0.1:<port>');
  });

  it('connects with a single-threaded page profile', async () => {
    const dom = new JSDOM(PAGE_HTML, { url: PAGE_URL, pretendToBeVisual: true });
    const scope = dom.window as unknown as Record<string, unknown>;
    delete scope.SharedArrayBuffer;
    delete scope.Atomics;
    scope.crossOriginIsolated = false;
    const transport = new FakeTransport();
    const controller = startEndpointPage(dom.window as unknown as Window, transport);
    openPages.push(controller);
    await settle();

    expect(scope.SharedArrayBuffer).toBeUndefined();
    expect(transport.latest().sent[0]).toMatchObject({
      type: 'display.register',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });

    transport.latest().emitMessage({
      type: 'display.registered',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });
    await settle();
    expect(dom.window.document.getElementById('endpoint-status')?.textContent).toBe('Connected');
  });

  it('counts surface frames and reports staleness truthfully', async () => {
    let clockMs = 1_000;
    const dom = new JSDOM(PAGE_HTML, { url: PAGE_URL, pretendToBeVisual: true });
    const transport = new FakeTransport();
    const controller = startEndpointPage(dom.window as unknown as Window, transport, {
      now: () => clockMs,
      stallAfterMs: 5_000,
      surfacePollMs: 10
    });
    openPages.push(controller);
    await settle();

    const document = dom.window.document;
    const badge = document.getElementById('endpoint-surface-state') as HTMLElement;
    expect(badge.hidden).toBe(true);

    transport.latest().emitMessage({
      type: 'display.registered',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });
    await settle();

    transport.latest().emitMessage({
      type: 'display.surface',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1',
      generation: 0,
      revision: 1,
      width: 2,
      height: 1,
      mimeType: 'image/jpeg',
      data: 'AQID'
    });
    await settle();

    expect(controller.surfaceLiveness()).toMatchObject({ framesReceived: 1, stalled: false });
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toContain('Live — 1 frame');
    expect(badge.getAttribute('data-stale')).toBeNull();

    clockMs += 2_000;
    transport.latest().emitMessage({
      type: 'display.surface',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1',
      generation: 0,
      revision: 2,
      width: 2,
      height: 1,
      mimeType: 'image/jpeg',
      data: 'AQID'
    });
    await settle();
    expect(controller.surfaceLiveness()).toMatchObject({ framesReceived: 2, lastFrameAgeMs: 0 });
    expect(badge.textContent).toContain('Live — 2 frames');

    clockMs += 12_000;
    await new Promise((resolveTimer) => setTimeout(resolveTimer, 40));
    expect(controller.surfaceLiveness()).toMatchObject({ framesReceived: 2, stalled: true });
    expect(badge.textContent).toContain('Stalled — last surface frame 12s ago.');
    expect(badge.getAttribute('data-stale')).toBe('true');

    transport.latest().emitClose();
    await settle();
    expect(badge.hidden).toBe(true);
  });

  it('hides the surface badge until a frame arrives after registration', async () => {
    let clockMs = 2_000;
    const dom = new JSDOM(PAGE_HTML, { url: PAGE_URL, pretendToBeVisual: true });
    const transport = new FakeTransport();
    const controller = startEndpointPage(dom.window as unknown as Window, transport, {
      now: () => clockMs,
      surfacePollMs: 10
    });
    openPages.push(controller);
    await settle();

    transport.latest().emitMessage({
      type: 'display.registered',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });
    await settle();

    const badge = dom.window.document.getElementById('endpoint-surface-state') as HTMLElement;
    await new Promise((resolveTimer) => setTimeout(resolveTimer, 40));
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toBe('Waiting for the first surface frame.');
    expect(controller.surfaceLiveness()).toMatchObject({ framesReceived: 0, lastFrameAgeMs: null });

    clockMs += 30_000;
    await new Promise((resolveTimer) => setTimeout(resolveTimer, 40));
    expect(badge.textContent).toBe('Waiting for the first surface frame.');
    expect(badge.getAttribute('data-stale')).toBeNull();

    transport.latest().emitMessage({
      type: 'display.surface',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1',
      generation: 0,
      revision: 1,
      width: 2,
      height: 1,
      mimeType: 'image/jpeg',
      data: 'AQID'
    });
    await settle();
    expect(badge.textContent).toContain('Live — 1 frame');
  });

  it('reports auto-reconnect attempts while reconnecting', async () => {
    const dom = new JSDOM(PAGE_HTML, { url: PAGE_URL, pretendToBeVisual: true });
    const transport = new FakeTransport();
    const controller = startEndpointPage(dom.window as unknown as Window, transport, {
      reconnectBaseDelayMs: 20,
      reconnectMaxDelayMs: 20
    });
    openPages.push(controller);
    await settle();

    transport.latest().emitMessage({
      type: 'display.registered',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });
    await settle();

    const document = dom.window.document;
    transport.latest().emitClose();
    await settle();

    expect(document.getElementById('endpoint-detail')?.textContent).toContain(
      'Reconnecting (attempt 1 of 8)'
    );

    await new Promise((resolveTimer) => setTimeout(resolveTimer, 80));
    expect(transport.requests).toHaveLength(2);
    transport.latest().emitMessage({
      type: 'display.registered',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });
    await settle();
    expect(document.getElementById('endpoint-status')?.textContent).toBe('Connected');
    expect(document.getElementById('endpoint-detail')?.textContent).toContain(
      'Display registered. Waiting for workspace surface frames.'
    );
  });

  it('reports when auto-reconnect gives up and manual retry restarts it', async () => {
    const dom = new JSDOM(PAGE_HTML, { url: PAGE_URL, pretendToBeVisual: true });
    let calls = 0;
    const state: { connection: FakeConnection | null } = { connection: null };
    const transport: ControlTransport = {
      async connect() {
        calls += 1;
        if (calls === 1) {
          state.connection = new FakeConnection();
          return state.connection;
        }
        throw new Error('host is down');
      }
    };
    const controller = startEndpointPage(dom.window as unknown as Window, transport, {
      reconnectBaseDelayMs: 20,
      reconnectMaxDelayMs: 20
    });
    openPages.push(controller);
    await settle();

    const document = dom.window.document;
    state.connection?.emitClose();

    await new Promise((resolveTimer) => setTimeout(resolveTimer, 600));
    expect(document.getElementById('endpoint-detail')?.textContent).toContain(
      'Auto-reconnect stopped after 8 attempts'
    );

    document.getElementById('endpoint-reconnect')?.click();
    await new Promise((resolveTimer) => setTimeout(resolveTimer, 60));
    expect(calls).toBeGreaterThanOrEqual(10);
    expect(document.getElementById('endpoint-detail')?.textContent).toContain('Reconnecting');
  });

  it('registers, reports status and reconnects the same display session', async () => {
    const { dom, transport } = makePage();
    await settle();

    expect(transport.requests[0]?.url).toBe('ws://127.0.0.1:51999/');
    expect(transport.requests[0]?.token).toBe(TOKEN);
    expect(transport.latest().sent[0]).toMatchObject({
      type: 'display.register',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });

    transport.latest().emitMessage({
      type: 'display.registered',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });
    await settle();

    const document = dom.window.document;
    expect(document.getElementById('endpoint-status')?.textContent).toBe('Connected');
    expect(document.getElementById('endpoint-workspace')?.textContent).toBe('workspace-alpha');
    expect(document.getElementById('endpoint-display')?.textContent).toBe('display-1');
    expect(document.getElementById('endpoint-url')?.textContent).toBe(
      'ws://127.0.0.1:51999/endpoint'
    );

    transport.latest().emitMessage({
      type: 'display.surface',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1',
      generation: 0,
      revision: 1,
      width: 2,
      height: 1,
      mimeType: 'image/jpeg',
      data: 'AQID'
    });
    await settle();
    const surface = document.getElementById('endpoint-surface') as HTMLImageElement;
    expect(surface.hidden).toBe(false);
    expect(surface.getAttribute('src')).toBe('data:image/jpeg;base64,AQID');
    expect(document.getElementById('endpoint-detail')?.textContent).toContain(
      'Workspace surface live'
    );

    transport.latest().emitClose();
    await settle();
    expect(document.getElementById('endpoint-status')?.textContent).toBe('Disconnected');
    expect(surface.hidden).toBe(true);
    expect(surface.hasAttribute('src')).toBe(false);

    document.getElementById('endpoint-reconnect')?.click();
    await settle();

    expect(transport.requests).toHaveLength(2);
    expect(transport.latest().sent[0]).toMatchObject({
      type: 'display.register',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1',
      generation: 1
    });
  });

  it('reports skipped surface frames and pacing intervals truthfully', async () => {
    let clockMs = 1_000;
    const dom = new JSDOM(PAGE_HTML, { url: PAGE_URL, pretendToBeVisual: true });
    const transport = new FakeTransport();
    const controller = startEndpointPage(dom.window as unknown as Window, transport, {
      now: () => clockMs,
      stallAfterMs: 5_000,
      surfacePollMs: 10
    });
    openPages.push(controller);
    await settle();

    transport.latest().emitMessage({
      type: 'display.registered',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });
    await settle();

    const emitFrame = (revision: number): void => {
      transport.latest().emitMessage({
        type: 'display.surface',
        workspaceId: 'workspace-alpha',
        displaySessionId: 'display-1',
        generation: 0,
        revision,
        width: 2,
        height: 1,
        mimeType: 'image/jpeg',
        data: 'AQID'
      });
    };

    emitFrame(1);
    await settle();
    clockMs += 1_000;
    emitFrame(2);
    await settle();
    clockMs += 1_500;
    emitFrame(5);
    await settle();

    expect(controller.surfaceLiveness()).toMatchObject({ framesReceived: 3, stalled: false });
    expect(controller.surfacePacing()).toEqual({
      skippedFrames: 2,
      medianIntervalMs: 1_250,
      lastIntervalMs: 1_500
    });
    const badge = dom.window.document.getElementById('endpoint-surface-state') as HTMLElement;
    expect(badge.textContent).toContain('Live — 3 frames');
    expect(badge.textContent).toContain('2 skipped.');
  });

  it('resets pacing diagnostics when the display session reconnects', async () => {
    let clockMs = 1_000;
    const dom = new JSDOM(PAGE_HTML, { url: PAGE_URL, pretendToBeVisual: true });
    const transport = new FakeTransport();
    const controller = startEndpointPage(dom.window as unknown as Window, transport, {
      now: () => clockMs,
      surfacePollMs: 10
    });
    openPages.push(controller);
    await settle();

    transport.latest().emitMessage({
      type: 'display.registered',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });
    await settle();

    transport.latest().emitMessage({
      type: 'display.surface',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1',
      generation: 0,
      revision: 1,
      width: 2,
      height: 1,
      mimeType: 'image/jpeg',
      data: 'AQID'
    });
    await settle();
    clockMs += 900;
    transport.latest().emitMessage({
      type: 'display.surface',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1',
      generation: 0,
      revision: 4,
      width: 2,
      height: 1,
      mimeType: 'image/jpeg',
      data: 'AQID'
    });
    await settle();
    expect(controller.surfacePacing()).toMatchObject({ skippedFrames: 2 });

    transport.latest().emitClose();
    await settle();
    dom.window.document.getElementById('endpoint-reconnect')?.click();
    await settle();

    transport.latest().emitMessage({
      type: 'display.registered',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });
    await settle();
    transport.latest().emitMessage({
      type: 'display.surface',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1',
      generation: 1,
      revision: 1,
      width: 2,
      height: 1,
      mimeType: 'image/jpeg',
      data: 'AQID'
    });
    await settle();

    expect(controller.surfaceLiveness()).toMatchObject({ framesReceived: 1, stalled: false });
    expect(controller.surfacePacing()).toEqual({
      skippedFrames: 0,
      medianIntervalMs: null,
      lastIntervalMs: null
    });
    const badge = dom.window.document.getElementById('endpoint-surface-state') as HTMLElement;
    expect(badge.textContent).not.toContain('skipped');
  });

  it('reports the actual most recent frame interval rather than the maximum', async () => {
    let clockMs = 1_000;
    const dom = new JSDOM(PAGE_HTML, { url: PAGE_URL, pretendToBeVisual: true });
    const transport = new FakeTransport();
    const controller = startEndpointPage(dom.window as unknown as Window, transport, {
      now: () => clockMs,
      surfacePollMs: 10
    });
    openPages.push(controller);
    await settle();

    transport.latest().emitMessage({
      type: 'display.registered',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });
    await settle();

    const emitFrame = (revision: number): void => {
      transport.latest().emitMessage({
        type: 'display.surface',
        workspaceId: 'workspace-alpha',
        displaySessionId: 'display-1',
        generation: 0,
        revision,
        width: 2,
        height: 1,
        mimeType: 'image/jpeg',
        data: 'AQID'
      });
    };

    emitFrame(1);
    clockMs += 2_400;
    emitFrame(2);
    clockMs += 200;
    emitFrame(3);
    await settle();

    expect(controller.surfacePacing()).toEqual({
      skippedFrames: 0,
      medianIntervalMs: 1_300,
      lastIntervalMs: 200
    });
  });

  it('shows fullscreen toggle once a live surface is rendered and calls requestFullscreen', async () => {
    const dom = new JSDOM(PAGE_HTML, { url: PAGE_URL, pretendToBeVisual: true });
    const transport = new FakeTransport();
    const surface = dom.window.document.getElementById('endpoint-surface') as HTMLImageElement;
    let requested = 0;
    Object.defineProperty(surface, 'requestFullscreen', {
      configurable: true,
      value: () => {
        requested += 1;
        return Promise.resolve();
      }
    });
    const controller = startEndpointPage(dom.window as unknown as Window, transport);
    openPages.push(controller);
    await settle();

    const fullscreenButton = dom.window.document.getElementById(
      'endpoint-fullscreen'
    ) as HTMLButtonElement;
    expect(fullscreenButton.hidden).toBe(true);

    transport.latest().emitMessage({
      type: 'display.registered',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1'
    });
    transport.latest().emitMessage({
      type: 'display.surface',
      workspaceId: 'workspace-alpha',
      displaySessionId: 'display-1',
      generation: 0,
      revision: 1,
      width: 2,
      height: 1,
      mimeType: 'image/jpeg',
      data: 'AQID'
    });
    await settle();

    expect(fullscreenButton.hidden).toBe(false);
    fullscreenButton.click();
    expect(requested).toBe(1);
  });

  it('recreates the pairing session after a failed attempt so users can retry without reloading', async () => {
    const pairingUrl = `${PAGE_URL}&pairing=1`;
    const dom = new JSDOM(PAGE_HTML, { url: pairingUrl, pretendToBeVisual: true });
    const transport = new FakeTransport();
    let createdSessions = 0;
    const controller = startEndpointPage(dom.window as unknown as Window, transport, {
      pairingRelaySocketFactory: () => ({
        readyState: 1,
        send() {},
        close() {},
        addEventListener() {},
        removeEventListener() {}
      }),
      pairingJoinSessionFactory: () => {
        createdSessions += 1;
        const attempt = createdSessions;
        return {
          state: 'idle',
          async joinResponder() {
            if (attempt === 1) throw new Error('expired pairing code');
            return new TextEncoder().encode('ok');
          },
          async receive() {
            return [];
          },
          confirmShortAuthenticationString() {}
        };
      }
    });
    openPages.push(controller);
    await settle();

    const document = dom.window.document;
    const codeInput = document.getElementById('pairing-code') as HTMLTextAreaElement;
    const joinButton = document.getElementById('pairing-join') as HTMLButtonElement;
    const resetButton = document.getElementById('pairing-reset') as HTMLButtonElement;
    const errorEl = document.getElementById('pairing-error') as HTMLElement;

    codeInput.value = 'BAD-CODE';
    joinButton.click();
    await settle();

    expect(createdSessions).toBe(1);
    expect(errorEl.textContent).toContain('expired pairing code');
    expect(resetButton.hidden).toBe(false);
    expect(joinButton.disabled).toBe(false);

    codeInput.value = 'GOOD-CODE';
    joinButton.click();
    await settle();

    expect(createdSessions).toBe(2);
    expect(errorEl.textContent).toBe('');
  });
});
