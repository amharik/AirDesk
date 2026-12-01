import type { PairingSignalTransport } from '../identity/pairing-signaling';

export interface PairingRelaySocket {
  binaryType?: string;
  readyState: number;
  send(data: string | ArrayBuffer | ArrayBufferView): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: string, listener: (event: { data: unknown }) => void): void;
  removeEventListener(type: string, listener: (event: { data: unknown }) => void): void;
}

export type PairingRelayState = 'idle' | 'connecting' | 'open' | 'closed';

export interface PairingRelayDependencies {
  socketFactory?: (url: string) => PairingRelaySocket;
}

export interface PairingRelayStatus {
  readonly state: PairingRelayState;
  readonly signalsSent: number;
  readonly signalsReceived: number;
  readonly lastError: string | null;
}

export const CONNECTING = 0;
export const OPEN = 1;

function bytesFrom(data: unknown): Uint8Array | null {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return null;
}

export class PairingRelayChannel {
  private readonly socket: PairingRelaySocket;
  private currentState: PairingRelayState = 'connecting';
  private signalsSent = 0;
  private signalsReceived = 0;
  private relayError: string | null = null;
  private readonly signalHandlers = new Set<(signal: string) => void>();
  private readonly binaryHandlers = new Set<(data: Uint8Array) => void>();
  private readonly stateHandlers = new Set<(state: PairingRelayState) => void>();
  private readonly teardown: Array<() => void> = [];

  constructor(url: string, dependencies: PairingRelayDependencies = {}) {
    const factory =
      dependencies.socketFactory ??
      ((socketUrl: string) => new WebSocket(socketUrl) as unknown as PairingRelaySocket);
    this.socket = factory(url);
    this.socket.binaryType = 'arraybuffer';

    const messageListener = (event: { data: unknown }): void => {
      if (typeof event.data === 'string') {
        this.signalsReceived += 1;
        for (const handler of [...this.signalHandlers]) handler(event.data);
        return;
      }
      const bytes = bytesFrom(event.data);
      if (!bytes) return;
      for (const handler of [...this.binaryHandlers]) handler(bytes);
    };
    const closeListener = (): void => {
      this.currentState = 'closed';
      for (const handler of [...this.stateHandlers]) handler(this.currentState);
    };
    const openListener = (): void => {
      this.currentState = 'open';
      for (const handler of [...this.stateHandlers]) handler(this.currentState);
    };
    const errorListener = (): void => {
      this.relayError = 'relay-error';
    };

    this.socket.addEventListener('message', messageListener);
    this.socket.addEventListener('close', closeListener);
    this.socket.addEventListener('open', openListener);
    this.socket.addEventListener('error', errorListener);
    this.teardown.push(() => {
      this.socket.removeEventListener('message', messageListener);
      this.socket.removeEventListener('close', closeListener);
      this.socket.removeEventListener('open', openListener);
      this.socket.removeEventListener('error', errorListener);
    });

    if (this.socket.readyState === OPEN) openListener();
  }

  get state(): PairingRelayState {
    return this.currentState;
  }

  get lastError(): string | null {
    return this.relayError;
  }

  status(): PairingRelayStatus {
    return {
      state: this.currentState,
      signalsSent: this.signalsSent,
      signalsReceived: this.signalsReceived,
      lastError: this.relayError
    };
  }

  onSignal(handler: (signal: string) => void): () => void {
    this.signalHandlers.add(handler);
    return () => {
      this.signalHandlers.delete(handler);
    };
  }

  onBinary(handler: (data: Uint8Array) => void): () => void {
    this.binaryHandlers.add(handler);
    return () => {
      this.binaryHandlers.delete(handler);
    };
  }

  onStateChange(handler: (state: PairingRelayState) => void): () => void {
    this.stateHandlers.add(handler);
    return () => {
      this.stateHandlers.delete(handler);
    };
  }

  sendSignal(signal: string): void {
    this.assertOpen();
    this.socket.send(signal);
    this.signalsSent += 1;
  }

  sendBinary(data: Uint8Array): void {
    this.assertOpen();
    this.socket.send(data);
  }

  close(): void {
    for (const dispose of this.teardown) dispose();
    this.teardown.length = 0;
    this.signalHandlers.clear();
    this.binaryHandlers.clear();
    this.stateHandlers.clear();
    if (this.currentState !== 'closed') {
      this.currentState = 'closed';
      this.socket.close(1000, 'pairing-relay-close');
    }
  }

  private assertOpen(): void {
    if (this.currentState !== 'open' || this.socket.readyState !== OPEN) {
      throw new Error('pairing relay is not open');
    }
  }
}

export function pairingRelaySignalTransport(
  channel: PairingRelayChannel
): PairingSignalTransport {
  return {
    send(signal: string): void {
      channel.sendSignal(signal);
    },
    onSignal(handler: (signal: string) => void): () => void {
      return channel.onSignal(handler);
    }
  };
}

export function derivePairingURL(endpointURL: string, token?: string): string {
  const url = new URL(endpointURL);
  url.pathname = '/pairing';
  if (token !== undefined) {
    url.searchParams.set('token', token);
  }
  return url.toString();
}
