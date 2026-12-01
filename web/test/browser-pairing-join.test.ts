import { describe, expect, it, vi } from 'vitest';
import {
  AdPairLiveSession,
  createBrowserIdentity,
  DeviceRegistry,
  exporterChannelBinding,
  MemoryKeyStore
} from '../src/identity';
import type { PairingSignalTransport } from '../src/identity/pairing-signaling';
import { PairingJoinFlow } from '../src/endpoint/pairing-join';

interface FakeSignalSocket {
  readyState: number;
  sent: string[];
  deliver(signal: string): void;
}

function fakeTransportPair(): {
  left: PairingSignalTransport;
  right: PairingSignalTransport;
  socket: FakeSignalSocket;
} {
  const socket: FakeSignalSocket = {
    readyState: 1,
    sent: [],
    deliver: () => {}
  };
  let rightHandler: ((signal: string) => void) | null = null;
  const left: PairingSignalTransport = {
    send(signal: string): void {
      if (socket.readyState !== 1) throw new Error('not-open');
      socket.sent.push(signal);
    },
    onSignal(handler: (signal: string) => void): () => void {
      rightHandler = handler;
      return () => {
        if (rightHandler === handler) rightHandler = null;
      };
    }
  };
  const right: PairingSignalTransport = {
    send(signal: string): void {
      socket.deliver(signal);
    },
    onSignal(handler: (signal: string) => void): () => void {
      socket.deliver = handler;
      return () => {};
    }
  };
  void rightHandler;
  return { left, right, socket };
}

describe('pairing join flow', () => {
  it(
    'completes a full responder pairing over a signal transport with a matching SAS',
    async () => {
    const hostIdentity = await createBrowserIdentity({ store: new MemoryKeyStore() });
    const controllerIdentity = await createBrowserIdentity({ store: new MemoryKeyStore() });
    const hostRegistry = new DeviceRegistry();
    const controllerRegistry = new DeviceRegistry();
    const host = new AdPairLiveSession('initiator', hostIdentity, { registry: hostRegistry });
    const start = host.startInitiator('pin', exporterChannelBinding(new Uint8Array(32).fill(9)));

    const controller = new AdPairLiveSession('responder', controllerIdentity, {
      registry: controllerRegistry
    });
    const phases: Array<{ phase: string; sas?: string }> = [];
    const decode = new TextDecoder();
    const encode = new TextEncoder();
    let toFlow: ((signal: string) => void) | null = null;
    const flowTransport: PairingSignalTransport = {
      send(signal: string): void {
        void (async () => {
          const outputs = await host.receive(encode.encode(signal));
          for (const output of outputs) {
            toFlow?.(decode.decode(output));
          }
        })();
      },
      onSignal(handler: (signal: string) => void): () => void {
        toFlow = handler;
        return () => {
          if (toFlow === handler) toFlow = null;
        };
      }
    };
    const flow = new PairingJoinFlow({
      session: controller,
      transport: flowTransport,
      onPhase: (phase, detail) => phases.push({ phase, sas: detail?.sas })
    });

    await flow.join(start.code, start.pin);
    await vi.waitFor(
      () => {
        expect(flow.phase).toBe('awaiting-sas');
      },
      { timeout: 10_000, interval: 50 }
    );

    expect(flow.phase).toBe('awaiting-sas');
    expect(controller.shortAuthenticationString).toBe(host.shortAuthenticationString);

    flow.confirm(controller.shortAuthenticationString!);
    expect(flow.phase).toBe('completed');
    expect(controllerRegistry.isTrusted(hostIdentity.deviceId)).toBe(true);
    expect(hostRegistry.isTrusted(controllerIdentity.deviceId)).toBe(false);
    flow.dispose();
    },
    20_000
  );

  it('reports failed when the join code is rejected', async () => {
    const controllerIdentity = await createBrowserIdentity({ store: new MemoryKeyStore() });
    const controller = new AdPairLiveSession('responder', controllerIdentity);
    const { right } = fakeTransportPair();
    const phases: Array<{ phase: string; error?: string }> = [];
    const flow = new PairingJoinFlow({
      session: controller,
      transport: right,
      onPhase: (phase, detail) => phases.push({ phase, error: detail?.error })
    });

    await flow.join('not-a-real-code');
    expect(flow.phase).toBe('failed');
    expect(phases[phases.length - 1]?.error).toBeTruthy();
  });

  it('rejects confirm while not awaiting verification', async () => {
    const controllerIdentity = await createBrowserIdentity({ store: new MemoryKeyStore() });
    const controller = new AdPairLiveSession('responder', controllerIdentity);
    const { right } = fakeTransportPair();
    const flow = new PairingJoinFlow({
      session: controller,
      transport: right,
      onPhase: () => {}
    });
    expect(() => flow.confirm('123456')).toThrow('not awaiting verification');
  });
});
