import type { PairingSignalTransport } from '../identity/pairing-signaling';

export type PairingJoinPhase = 'idle' | 'joining' | 'awaiting-sas' | 'completed' | 'failed';

export interface PairingJoinSession {
  joinResponder(code: string, pin?: string): Promise<Uint8Array>;
  receive(data: Uint8Array): Promise<Uint8Array[]>;
  confirmShortAuthenticationString(entered: string): unknown;
  readonly state: string;
  readonly shortAuthenticationString?: string;
  readonly lastError?: string;
}

export interface PairingJoinDetail {
  readonly sas?: string;
  readonly error?: string;
}

export interface PairingJoinDependencies {
  session: PairingJoinSession;
  transport: PairingSignalTransport;
  onPhase(phase: PairingJoinPhase, detail?: PairingJoinDetail): void;
}

const utf8 = new TextEncoder();
const utf16 = new TextDecoder();

export class PairingJoinFlow {
  private readonly session: PairingJoinSession;
  private readonly transport: PairingSignalTransport;
  private readonly onPhase: PairingJoinDependencies['onPhase'];
  private detachSignal: (() => void) | null = null;
  private currentPhase: PairingJoinPhase = 'idle';
  private delivering = false;
  private disposed = false;

  constructor(dependencies: PairingJoinDependencies) {
    this.session = dependencies.session;
    this.transport = dependencies.transport;
    this.onPhase = dependencies.onPhase;
  }

  get phase(): PairingJoinPhase {
    return this.currentPhase;
  }

  async join(code: string, pin?: string): Promise<void> {
    if (this.currentPhase !== 'idle' && this.currentPhase !== 'failed') {
      throw new Error('pairing join is already running');
    }
    try {
      this.listen();
      const response = await this.session.joinResponder(code, pin);
      this.transport.send(utf16.decode(response));
      this.setPhase('joining');
      await this.deliverIncomingUntilSettled();
    } catch (error) {
      this.fail(error instanceof Error ? error : new Error(String(error)));
    }
  }

  confirm(entered: string): void {
    if (this.currentPhase !== 'awaiting-sas') {
      throw new Error('pairing join is not awaiting verification');
    }
    try {
      this.session.confirmShortAuthenticationString(entered);
      this.setPhase('completed');
    } catch (error) {
      this.fail(error instanceof Error ? error : new Error(String(error)));
    }
  }

  dispose(): void {
    this.disposed = true;
    this.detachSignal?.();
    this.detachSignal = null;
  }

  private listen(): void {
    if (this.detachSignal) return;
    this.detachSignal = this.transport.onSignal((signal) => {
      void this.ingest(signal);
    });
  }

  private async ingest(signal: string): Promise<void> {
    if (this.disposed) return;
    this.queue.push(signal);
    if (this.delivering) return;
    await this.deliverIncomingUntilSettled();
  }

  private queue: string[] = [];

  private async deliverIncomingUntilSettled(): Promise<void> {
    this.delivering = true;
    try {
      while (this.queue.length > 0) {
        if (this.disposed) return;
        const signal = this.queue.shift()!;
        const outputs = await this.session.receive(utf8.encode(signal));
        for (const output of outputs) {
          this.transport.send(utf16.decode(output));
        }
        if (this.session.state === 'awaiting-sas') {
          this.setPhase('awaiting-sas', { sas: this.session.shortAuthenticationString });
          return;
        }
        if (this.session.state === 'completed') {
          this.setPhase('completed');
          return;
        }
      }
    } catch (error) {
      this.fail(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.delivering = false;
    }
  }

  private setPhase(phase: PairingJoinPhase, detail?: PairingJoinDetail): void {
    this.currentPhase = phase;
    this.onPhase(phase, detail);
  }

  private fail(error: Error): void {
    this.setPhase('failed', { error: error.message });
  }
}
