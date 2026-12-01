import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it } from 'vitest';
import { derivePairingURL, pairingRelaySignalTransport, PairingRelayChannel } from '../src/endpoint/pairing';
import { readPresentationConfig, startEndpointPage } from '../src/endpoint/page';
import type { PairingRelaySocket } from '../src/endpoint/pairing';
import type {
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

class FakeRelaySocket implements PairingRelaySocket {
  binaryType?: string;
  readyState = 0;
  readonly sent: Array<string | ArrayBuffer | ArrayBufferView> = [];
  readonly closeCodes: Array<number | undefined> = [];
  private readonly listeners = new Map<string, Set<(event: { data: unknown }) => void>>();

  addEventListener(type: string, listener: (event: { data: unknown }) => void): void {
    let group = this.listeners.get(type);
    if (!group) {
      group = new Set();
      this.listeners.set(type, group);
    }
    group.add(listener);
  }

  removeEventListener(type: string, listener: (event: { data: unknown }) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  send(data: string | ArrayBuffer | ArrayBufferView): void {
    if (this.readyState !== 1) throw new Error('socket is not open');
    this.sent.push(data);
  }

  close(code?: number): void {
    this.closeCodes.push(code);
    this.readyState = 3;
    for (const listener of [...(this.listeners.get('close') ?? [])]) listener({ data: undefined });
  }


  emit(type: string, data: unknown): void {
    if (type === 'open') this.readyState = 1;
    if (type === 'close') this.readyState = 3;
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener({ data });
  }
}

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

describe('pairing relay URL', () => {
  it('swaps the endpoint path for /pairing and keeps the token out unless given', () => {
    expect(derivePairingURL('ws://127.0.0.1:51999/endpoint')).toBe('ws://127.0.0.1:51999/pairing');
    expect(derivePairingURL('ws://127.0.0.1:51999/endpoint', TOKEN)).toBe(
      `ws://127.0.0.1:51999/pairing?token=${encodeURIComponent(TOKEN)}`
    );
  });
});

describe('PairingRelayChannel', () => {
  it('tracks state, relays text signals and binary frames, and closes cleanly', () => {
    const socket = new FakeRelaySocket();
    const channel = new PairingRelayChannel('ws://127.0.0.1:51999/pairing?token=t', {
      socketFactory: () => socket
    });
    expect(channel.status()).toMatchObject({
      state: 'connecting',
      signalsSent: 0,
      signalsReceived: 0
    });

    socket.emit('open', undefined);
    expect(channel.state).toBe('open');

    const signals: string[] = [];
    const detach = channel.onSignal((signal) => signals.push(signal));
    const binary: Uint8Array[] = [];
    channel.onBinary((data) => binary.push(data));

    channel.sendSignal('signal-offer');
    expect(socket.sent).toEqual(['signal-offer']);

    socket.emit('message', 'signal-answer');
    socket.emit('message', new Uint8Array([1, 2, 3]).buffer);
    socket.emit('message', 42);

    expect(signals).toEqual(['signal-answer']);
    expect(Array.from(binary[0] ?? [])).toEqual([1, 2, 3]);
    expect(channel.status()).toMatchObject({ signalsSent: 1, signalsReceived: 1 });

    detach();
    socket.emit('message', 'signal-late');
    expect(signals).toEqual(['signal-answer']);

    channel.close();
    expect(channel.state).toBe('closed');
    expect(socket.closeCodes).toEqual([1000]);
  });

  it('rejects sends before the relay is open and records relay errors', () => {
    const socket = new FakeRelaySocket();
    const channel = new PairingRelayChannel('ws://127.0.0.1:51999/pairing', {
      socketFactory: () => socket
    });

    expect(() => channel.sendSignal('early')).toThrow('pairing relay is not open');
    socket.emit('error', undefined);
    expect(channel.lastError).toBe('relay-error');

    socket.emit('open', undefined);
    channel.sendSignal('after-open');
    expect(socket.sent).toEqual(['after-open']);
  });
});

describe('endpoint page pairing lane', () => {
  it('opens the relay only through ?pairing=1 and closes it on dispose', async () => {
    const sockets: FakeRelaySocket[] = [];
    const dom = new JSDOM(PAGE_HTML, {
      url: `${PAGE_URL}&pairing=1`,
      pretendToBeVisual: true
    });
    const transport = new FakeTransport();
    const controller = startEndpointPage(dom.window as unknown as Window, transport, {
      pairingRelaySocketFactory: (url) => {
        const socket = new FakeRelaySocket();
        sockets.push(socket);
        expect(url).toBe(`ws://127.0.0.1:51999/pairing?token=${encodeURIComponent(TOKEN)}`);
        return socket;
      }
    });
    openPages.push(controller);
    await settle();

    const relay = controller.pairingRelay();
    expect(relay).not.toBeNull();
    expect(sockets).toHaveLength(1);
    expect(relay?.state).toBe('connecting');

    sockets[0]?.emit('open', undefined);
    expect(relay?.state).toBe('open');

    controller.dispose();
    expect(relay?.state).toBe('closed');
  });

  it('opens no relay without the pairing flag', async () => {
    const dom = new JSDOM(PAGE_HTML, { url: PAGE_URL, pretendToBeVisual: true });
    const transport = new FakeTransport();
    const controller = startEndpointPage(dom.window as unknown as Window, transport);
    openPages.push(controller);
    await settle();

    expect(controller.pairingRelay()).toBeNull();
    expect(readPresentationConfig(new URL(`${PAGE_URL}&pairing=1`)).pairing).toBe(true);
    expect(() => readPresentationConfig(new URL(`${PAGE_URL}&pairing=0`))).toThrow(
      'invalid pairing flag'
    );
  });
});

describe('pairing relay signal transport', () => {
  it('carries adpair-wire text signals both ways over the relay channel', () => {
    const sockets: FakeRelaySocket[] = [];
    const channel = new PairingRelayChannel('ws://127.0.0.1:51999/pairing', {
      socketFactory: () => {
        const socket = new FakeRelaySocket();
        sockets.push(socket);
        return socket;
      }
    });
    const transport = pairingRelaySignalTransport(channel);
    const received: string[] = [];
    const stop = transport.onSignal((signal) => received.push(signal));

    sockets[0]?.emit('open', undefined);
    transport.send('signal-offer');
    expect(sockets[0]?.sent).toEqual(['signal-offer']);

    sockets[0]?.emit('message', 'signal-share');
    expect(received).toEqual(['signal-share']);

    stop();
    sockets[0]?.emit('message', 'signal-late');
    expect(received).toEqual(['signal-share']);
    channel.close();
  });

  it('rejects sends while the relay is not open', () => {
    const channel = new PairingRelayChannel('ws://127.0.0.1:51999/pairing', {
      socketFactory: () => new FakeRelaySocket()
    });
    const transport = pairingRelaySignalTransport(channel);
    expect(() => transport.send('signal-early')).toThrow('pairing relay is not open');
  });

  it('exposes the transport from the controller only when the relay is enabled', async () => {
    const sockets: FakeRelaySocket[] = [];
    const dom = new JSDOM(PAGE_HTML, {
      url: `${PAGE_URL}&pairing=1`,
      pretendToBeVisual: true
    });
    const transport = new FakeTransport();
    const controller = startEndpointPage(dom.window as unknown as Window, transport, {
      pairingRelaySocketFactory: (url) => {
        const socket = new FakeRelaySocket();
        sockets.push(socket);
        expect(url).toBe(`ws://127.0.0.1:51999/pairing?token=${encodeURIComponent(TOKEN)}`);
        return socket;
      }
    });
    openPages.push(controller);
    await settle();

    const signalTransport = controller.pairingSignalTransport();
    expect(signalTransport).not.toBeNull();
    sockets[0]?.emit('open', undefined);
    expect(() => signalTransport?.send('signal-offer')).not.toThrow();

    controller.dispose();
  });

  it('returns no transport without the pairing flag', async () => {
    const dom = new JSDOM(PAGE_HTML, { url: PAGE_URL, pretendToBeVisual: true });
    const transport = new FakeTransport();
    const controller = startEndpointPage(dom.window as unknown as Window, transport);
    openPages.push(controller);
    await settle();

    expect(controller.pairingSignalTransport()).toBeNull();
  });
});
