import { BrowserEndpointClient } from './client';
import type { BrowserEndpointStatus, ControlTransport } from './client';
import {
  BrowserEndpointError,
  parseLoopbackEndpoint,
  parseLoopbackOrigin,
  validateSessionToken
} from './loopback';
import { WebSocketControlTransport } from './websocket';
import type { PairingSignalTransport } from '../identity/pairing-signaling';
import {
  AdPairLiveSession,
  createBrowserIdentity,
  createIndexedDbIdentityStorage,
  DeviceRegistry,
  loadOrCreateBrowserIdentity,
  MemoryKeyStore,
  PersistentKeyStore
} from '../identity';
import {
  PairingJoinFlow,
  type PairingJoinPhase,
  type PairingJoinSession
} from './pairing-join';
import {
  SurfaceVideoDecoder,
  isEncodedVideoFrameMessage
} from './video';
import {
  PairingRelayChannel,
  derivePairingURL,
  pairingRelaySignalTransport,
  type PairingRelaySocket
} from './pairing';

const ID_PATTERN = /^[A-Za-z0-9._:-]{1,256}$/;

const createDefaultPairingJoinSession = async (): Promise<PairingJoinSession> => {
  let identity;
  try {
    identity = await loadOrCreateBrowserIdentity({
      store: new PersistentKeyStore(createIndexedDbIdentityStorage()),
      allowCreate: true
    });
  } catch {
    identity = await createBrowserIdentity({ store: new MemoryKeyStore() });
  }
  return new AdPairLiveSession('responder', identity, { registry: new DeviceRegistry() });
};
const MAX_AUTO_RECONNECTS = 8;
const MAX_PACING_SAMPLES = 16;
const DEFAULT_SURFACE_STALL_MS = 5_000;
const DEFAULT_SURFACE_POLL_MS = 1_000;
const DEFAULT_RECONNECT_BASE_MS = 500;
const DEFAULT_RECONNECT_MAX_MS = 5_000;

export interface PresentationConfig {
  endpoint: string;
  endpointPath: string;
  port: number;
  token: string;
  workspaceId: string;
  displaySessionId: string;
  pageOrigin: string;
  video: boolean;
  pairing: boolean;
}

function identifier(value: string | null, name: string): string {
  if (!value || !ID_PATTERN.test(value)) {
    throw new BrowserEndpointError('invalid-state', `invalid ${name}`);
  }
  return value;
}

export function readPresentationConfig(
  location: Pick<Location, 'origin' | 'search'>
): PresentationConfig {
  const params = new URLSearchParams(location.search);
  const endpoint = parseLoopbackEndpoint(params.get('endpoint') ?? '');
  const endpointURL = new URL(endpoint.url);
  const token = params.get('token') ?? '';
  validateSessionToken(token);
  const page = parseLoopbackOrigin(location.origin);
  const videoParam = params.get('video');
  if (videoParam !== null && videoParam !== '' && videoParam !== '1') {
    throw new BrowserEndpointError('invalid-state', 'invalid video flag');
  }
  const pairingParam = params.get('pairing');
  if (pairingParam !== null && pairingParam !== '' && pairingParam !== '1') {
    throw new BrowserEndpointError('invalid-state', 'invalid pairing flag');
  }
  return {
    endpoint: endpoint.url,
    endpointPath: endpointURL.pathname || '/endpoint',
    port: endpoint.port,
    token,
    workspaceId: identifier(params.get('workspace'), 'workspace id'),
    displaySessionId: identifier(params.get('display'), 'display session id'),
    pageOrigin: page.origin,
    video: videoParam === '1',
    pairing: pairingParam === '1'
  };
}

function statusLabel(status: BrowserEndpointStatus): string {
  switch (status) {
    case 'idle':
      return 'Idle';
    case 'connecting':
      return 'Connecting';
    case 'registering':
      return 'Registering';
    case 'connected':
      return 'Connected';
    case 'disconnected':
      return 'Disconnected';
    case 'failed':
      return 'Failed';
  }
}

function requireElement<T extends HTMLElement>(document: Document, id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`missing endpoint page element: ${id}`);
  }
  return element as T;
}

export interface EndpointPageOptions {
  now?: () => number;
  stallAfterMs?: number;
  surfacePollMs?: number;
  reconnectBaseDelayMs?: number;
  reconnectMaxDelayMs?: number;
  video?: boolean;
  pairingRelay?: boolean;
  pairingRelaySocketFactory?: (url: string) => PairingRelaySocket;
  pairingJoinSessionFactory?: (
    transport: PairingSignalTransport
  ) => Promise<PairingJoinSession> | PairingJoinSession;
}

export interface SurfaceLiveness {
  readonly framesReceived: number;
  readonly lastFrameAgeMs: number | null;
  readonly stalled: boolean;
}

export interface SurfacePacing {
  readonly skippedFrames: number;
  readonly medianIntervalMs: number | null;
  readonly lastIntervalMs: number | null;
}

export interface EndpointPageController {
  readonly client: BrowserEndpointClient;
  readonly config: PresentationConfig;
  surfaceLiveness(): SurfaceLiveness;
  surfacePacing(): SurfacePacing;
  videoFallback(): string | null;
  pairingRelay(): PairingRelayChannel | null;
  pairingSignalTransport(): PairingSignalTransport | null;
  pairingJoin(): PairingJoinFlow | null;
  dispose(): void;
}

export function startEndpointPage(
  window: Window,
  transport?: ControlTransport,
  options: EndpointPageOptions = {}
): EndpointPageController {
  const config = readPresentationConfig(window.location);
  const document = window.document;
  const client = new BrowserEndpointClient({
    port: config.port,
    pageOrigin: config.pageOrigin,
    token: config.token,
    workspaceId: config.workspaceId,
    displaySessionId: config.displaySessionId,
    transport: transport ?? new WebSocketControlTransport({ path: config.endpointPath }),
    viewport: {
      width: Math.max(1, Math.round(window.innerWidth)),
      height: Math.max(1, Math.round(window.innerHeight))
    }
  });

  const status = requireElement<HTMLElement>(document, 'endpoint-status');
  const detail = requireElement<HTMLElement>(document, 'endpoint-detail');
  const error = requireElement<HTMLElement>(document, 'endpoint-error');
  const reconnect = requireElement<HTMLButtonElement>(document, 'endpoint-reconnect');
  const fullscreenButton = document.getElementById('endpoint-fullscreen') as HTMLButtonElement | null;
  const workspace = requireElement<HTMLElement>(document, 'endpoint-workspace');
  const display = requireElement<HTMLElement>(document, 'endpoint-display');
  const endpoint = requireElement<HTMLElement>(document, 'endpoint-url');
  const indicator = requireElement<HTMLElement>(document, 'endpoint-indicator');
  const surface = requireElement<HTMLImageElement>(document, 'endpoint-surface');
  const videoCanvas = requireElement<HTMLCanvasElement>(document, 'endpoint-video');
  const surfaceState = requireElement<HTMLElement>(document, 'endpoint-surface-state');

  const now = options.now ?? (() => performance.now());
  const stallAfterMs = Math.max(1, options.stallAfterMs ?? DEFAULT_SURFACE_STALL_MS);
  const surfacePollMs = Math.max(1, options.surfacePollMs ?? DEFAULT_SURFACE_POLL_MS);
  const reconnectBaseDelayMs = Math.max(1, options.reconnectBaseDelayMs ?? DEFAULT_RECONNECT_BASE_MS);
  const reconnectMaxDelayMs = Math.max(
    reconnectBaseDelayMs,
    options.reconnectMaxDelayMs ?? DEFAULT_RECONNECT_MAX_MS
  );

  let disposed = false;
  let reconnectTimer: number | null = null;
  let reconnectAttempts = 0;
  let surfaceRevision = -1;
  let surfaceFrames = 0;
  let lastFrameAtMs: number | null = null;
  let surfaceSkipped = 0;
  let frameIntervalsMs: number[] = [];
  let surfacePollTimer: number | null = null;
  let videoActive = false;
  let videoFallbackReason: string | null = null;
  let videoDecoder: SurfaceVideoDecoder | null = null;
  let pairingRelayChannel: PairingRelayChannel | null = null;
  let pairingJoinFlow: PairingJoinFlow | null = null;

  interface VideoFrameLike {
    displayWidth: number;
    displayHeight: number;
    close(): void;
  }

  const drawVideoFrame = (raw: unknown): void => {
    const frame = raw as VideoFrameLike | null;
    if (
      !frame ||
      typeof frame.displayWidth !== 'number' ||
      typeof frame.displayHeight !== 'number' ||
      typeof frame.close !== 'function'
    ) {
      return;
    }
    const context = videoCanvas.getContext('2d');
    if (context) {
      videoCanvas.width = frame.displayWidth;
      videoCanvas.height = frame.displayHeight;
      context.drawImage(frame as unknown as CanvasImageSource, 0, 0);
    }
    frame.close();
    if (!videoActive) {
      videoActive = true;
      surface.hidden = true;
      videoCanvas.hidden = false;
      update();
    }
  };

  if (options.video ?? config.video) {
    videoDecoder = new SurfaceVideoDecoder({
      onFrame: drawVideoFrame,
      onFallback: (reason) => {
        videoFallbackReason = reason;
        videoActive = false;
        videoCanvas.hidden = true;
        surface.hidden = false;
        update();
        updateSurfaceState();
      }
    });
  }

  if (options.pairingRelay ?? config.pairing) {
    pairingRelayChannel = new PairingRelayChannel(derivePairingURL(config.endpoint, config.token), {
      socketFactory: options.pairingRelaySocketFactory
    });
    setupPairingPanel();
  }

  function setupPairingPanel(): void {
    const panel = requireElement<HTMLElement>(document, 'endpoint-pairing');
    const codeInput = requireElement<HTMLTextAreaElement>(document, 'pairing-code');
    const pinInput = requireElement<HTMLInputElement>(document, 'pairing-pin');
    const joinButton = requireElement<HTMLButtonElement>(document, 'pairing-join');
    const resetButton = document.getElementById('pairing-reset') as HTMLButtonElement | null;
    const joinError = requireElement<HTMLElement>(document, 'pairing-error');
    const sasBox = requireElement<HTMLElement>(document, 'pairing-sas');
    const sasValue = requireElement<HTMLElement>(document, 'pairing-sas-value');
    const sasInput = requireElement<HTMLInputElement>(document, 'pairing-sas-input');
    const confirmButton = requireElement<HTMLButtonElement>(document, 'pairing-confirm');
    const note = requireElement<HTMLElement>(document, 'pairing-note');
    panel.hidden = false;

    const updatePhase = (phase: PairingJoinPhase, detail?: { sas?: string; error?: string }): void => {
      joinError.textContent = phase === 'failed' ? (detail?.error ?? 'Pairing failed.') : '';
      sasBox.hidden = phase !== 'awaiting-sas' && phase !== 'completed';
      if (phase === 'awaiting-sas' && detail?.sas) {
        sasValue.textContent = detail.sas;
        sasInput.focus();
      }
      if (phase === 'completed') {
        note.hidden = false;
        note.textContent = 'The host registered this tab as a trusted peer for this session.';
      } else if (phase === 'idle' || phase === 'joining') {
        note.hidden = true;
        note.textContent = '';
      }
      joinButton.disabled = phase === 'joining' || phase === 'awaiting-sas' || phase === 'completed';
      confirmButton.disabled = phase !== 'awaiting-sas';
      if (resetButton) {
        resetButton.hidden = phase !== 'failed' && phase !== 'awaiting-sas';
      }
    };

    const resetFlow = (): void => {
      pairingJoinFlow?.dispose();
      pairingJoinFlow = null;
      sasInput.value = '';
      sasValue.textContent = '';
      updatePhase('idle');
      codeInput.focus();
    };

    const ensureFlow = async (): Promise<PairingJoinFlow> => {
      if (pairingJoinFlow && pairingJoinFlow.phase !== 'failed') return pairingJoinFlow;
      if (pairingJoinFlow) {
        pairingJoinFlow.dispose();
        pairingJoinFlow = null;
      }
      const relay = pairingRelayChannel;
      if (!relay) throw new Error('pairing relay is not enabled');
      const factory = options.pairingJoinSessionFactory ?? createDefaultPairingJoinSession;
      const session = await factory(pairingRelaySignalTransport(relay));
      pairingJoinFlow = new PairingJoinFlow({
        session,
        transport: pairingRelaySignalTransport(relay),
        onPhase: updatePhase
      });
      return pairingJoinFlow;
    };

    const submitJoin = (): void => {
      void (async () => {
        const code = codeInput.value.trim();
        if (!code) {
          updatePhase('failed', { error: 'Enter the host pairing code first.' });
          return;
        }
        const pin = pinInput.value.trim();
        sasInput.value = '';
        try {
          const flow = await ensureFlow();
          updatePhase('joining');
          await flow.join(code, pin === '' ? undefined : pin);
        } catch (joinError2) {
          updatePhase('failed', {
            error: joinError2 instanceof Error ? joinError2.message : String(joinError2)
          });
        }
      })();
    };

    const submitConfirm = (): void => {
      if (!pairingJoinFlow) return;
      try {
        pairingJoinFlow.confirm(sasInput.value);
      } catch {
        updatePhase('failed', { error: 'The verification code does not match.' });
      }
    };

    joinButton.addEventListener('click', submitJoin);
    confirmButton.addEventListener('click', submitConfirm);
    resetButton?.addEventListener('click', resetFlow);
    pinInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !joinButton.disabled) {
        event.preventDefault();
        submitJoin();
      }
    });
    sasInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !confirmButton.disabled) {
        event.preventDefault();
        submitConfirm();
      }
    });
  }

  const formatAge = (ageMs: number): string =>
    `${(ageMs / 1_000).toFixed(ageMs < 10_000 ? 1 : 0)}s`;

  const updateSurfaceState = (): void => {
    const snapshot = client.snapshot();
    if (snapshot.status !== 'connected') {
      surfaceState.hidden = true;
      surfaceState.removeAttribute('data-stale');
      surfaceState.textContent = '';
      return;
    }
    const fallbackNote =
      videoFallbackReason !== null ? ` Video fallback: ${videoFallbackReason}.` : '';
    if (surfaceFrames === 0 || lastFrameAtMs === null) {
      surfaceState.hidden = false;
      surfaceState.removeAttribute('data-stale');
      surfaceState.textContent = `Waiting for the first surface frame.${fallbackNote}`;
      return;
    }
    const ageMs = Math.max(0, now() - lastFrameAtMs);
    const stalled = ageMs >= stallAfterMs;
    surfaceState.hidden = false;
    if (stalled) {
      surfaceState.setAttribute('data-stale', 'true');
      surfaceState.textContent = `Stalled — last surface frame ${formatAge(ageMs)} ago.${fallbackNote}`;
    } else {
      surfaceState.removeAttribute('data-stale');
      const skippedNote = surfaceSkipped > 0 ? ` ${surfaceSkipped} skipped.` : '';
      surfaceState.textContent = `Live — ${surfaceFrames} ${
        surfaceFrames === 1 ? 'frame' : 'frames'
      }, last ${formatAge(ageMs)} ago.${skippedNote}${fallbackNote}`;
    }
  };

  const clearSurface = (): void => {
    surfaceRevision = -1;
    surfaceFrames = 0;
    lastFrameAtMs = null;
    surfaceSkipped = 0;
    frameIntervalsMs = [];
    videoActive = false;
    videoCanvas.hidden = true;
    const context = videoCanvas.getContext('2d');
    if (context) context.clearRect(0, 0, videoCanvas.width, videoCanvas.height);
    surface.hidden = true;
    surface.removeAttribute('src');
    updateSurfaceState();
  };

  const updateFullscreenButton = (): void => {
    if (!fullscreenButton) return;
    const hasSurface = !surface.hidden || !videoCanvas.hidden;
    const activeTarget = videoActive ? videoCanvas : surface;
    const canFullscreen =
      document.fullscreenEnabled !== false &&
      typeof activeTarget.requestFullscreen === 'function';
    fullscreenButton.hidden = !(client.snapshot().status === 'connected' && hasSurface && canFullscreen);
    fullscreenButton.textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen';
  };

  const update = (): void => {
    const snapshot = client.snapshot();
    if (snapshot.status !== 'connected' && surfaceRevision >= 0) clearSurface();
    status.textContent = statusLabel(snapshot.status);
    detail.textContent = detailText(snapshot.status);
    error.textContent = snapshot.lastError
      ? `${snapshot.lastError.code}: ${snapshot.lastError.message}`
      : '';
    reconnect.disabled =
      snapshot.status === 'connecting' ||
      snapshot.status === 'registering' ||
      snapshot.status === 'connected';
    workspace.textContent = snapshot.workspaceId;
    display.textContent = snapshot.displaySessionId;
    endpoint.textContent = config.endpoint;
    indicator.dataset.status = snapshot.status;
    updateFullscreenButton();
  };

  const detailText = (statusValue: BrowserEndpointStatus): string => {
    if (statusValue === 'connected') {
      return surfaceRevision >= 0
        ? 'Workspace surface live. This display is view-only.'
        : 'Display registered. Waiting for workspace surface frames.';
    }
    if (statusValue === 'registering') {
      return 'Waiting for the loopback host to confirm this display session.';
    }
    if (statusValue === 'connecting') {
      return reconnectAttempts > 0
        ? `Reconnecting (attempt ${reconnectAttempts} of ${MAX_AUTO_RECONNECTS})…`
        : 'Dialing the loopback host.';
    }
    if (reconnectAttempts >= MAX_AUTO_RECONNECTS) {
      return `Auto-reconnect stopped after ${MAX_AUTO_RECONNECTS} attempts. Check that the AirDesk host is running, then use Reconnect.`;
    }
    if (reconnectAttempts > 0) {
      return `The display session is not connected. Reconnecting (attempt ${reconnectAttempts} of ${MAX_AUTO_RECONNECTS})…`;
    }
    return 'The display session is not connected.';
  };

  const scheduleReconnect = (): void => {
    if (disposed || reconnectTimer !== null || reconnectAttempts >= MAX_AUTO_RECONNECTS) return;
    const delay = Math.min(reconnectMaxDelayMs, reconnectBaseDelayMs * 2 ** reconnectAttempts);
    reconnectAttempts += 1;
    update();
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      if (disposed) return;
      void client.reconnect().catch(() => {
        update();
        scheduleReconnect();
      });
    }, delay);
  };

  const reconnectNow = async (): Promise<void> => {
    if (disposed) return;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    reconnectAttempts = 0;
    try {
      await client.reconnect();
    } catch {
      update();
      scheduleReconnect();
    }
  };

  const updateViewport = (): void => {
    try {
      client.setViewport(
        Math.max(1, Math.round(window.innerWidth)),
        Math.max(1, Math.round(window.innerHeight))
      );
    } catch {
      // Ignore transient layout races while the endpoint is transitioning.
    }
  };

  const onFocusIn = (event: FocusEvent): void => {
    const target = event.target as HTMLElement | null;
    const name =
      target?.getAttribute('data-focus-target') ??
      target?.id ??
      target?.tagName.toLowerCase() ??
      'document';
    try {
      client.setFocus(name.slice(0, 512));
    } catch {
      // Losing a transient focus update does not affect the display session.
    }
  };

  const onFocusOut = (): void => {
    try {
      client.setFocus(null);
    } catch {
      // Losing a transient focus update does not affect the display session.
    }
  };

  const onPageHide = (): void => {
    dispose();
  };

  const recordFrame = (revision: number): void => {
    const frameAtMs = now();
    if (lastFrameAtMs !== null) {
      frameIntervalsMs.push(Math.max(0, frameAtMs - lastFrameAtMs));
      if (frameIntervalsMs.length > MAX_PACING_SAMPLES) frameIntervalsMs.shift();
    }
    if (surfaceRevision >= 0) {
      surfaceSkipped += Math.max(0, revision - surfaceRevision - 1);
    }
    surfaceRevision = revision;
    surfaceFrames += 1;
    lastFrameAtMs = frameAtMs;
  };

  const handleVideoMessage = (message: unknown): void => {
    if (!videoDecoder || !isEncodedVideoFrameMessage(message)) return;
    if (message.revision <= surfaceRevision) return;
    recordFrame(message.revision);
    if (videoFallbackReason === null) {
      videoDecoder.handle(message);
    }
    updateSurfaceState();
  };

  const subscriptions = [
    client.onStatus((next) => {
      if (next === 'connected') reconnectAttempts = 0;
      update();
      updateSurfaceState();
      if (next === 'disconnected' || next === 'failed') scheduleReconnect();
    }),
    client.onError(() => update()),
    client.onDisplayMessage((message) => {
      if (message.type === 'display.video') {
        handleVideoMessage(message);
        return;
      }
      if (message.type !== 'display.surface') return;
      if (
        typeof message.revision !== 'number' ||
        typeof message.mimeType !== 'string' ||
        typeof message.data !== 'string' ||
        message.revision <= surfaceRevision
      ) {
        return;
      }
      recordFrame(message.revision);
      surface.src = `data:${message.mimeType};base64,${message.data}`;
      surface.hidden = videoActive;
      update();
      updateSurfaceState();
    })
  ];

  surfacePollTimer = window.setInterval(updateSurfaceState, surfacePollMs);

  const ResizeObserverConstructor = (
    window as unknown as {
      ResizeObserver?: new (callback: ResizeObserverCallback) => ResizeObserver;
    }
  ).ResizeObserver;
  const resizeObserver =
    typeof ResizeObserverConstructor === 'function'
      ? new ResizeObserverConstructor(() => updateViewport())
      : null;
  resizeObserver?.observe(document.documentElement);
  const toggleFullscreen = (): void => {
    if (document.fullscreenElement) {
      if (typeof document.exitFullscreen === 'function') {
        void Promise.resolve(document.exitFullscreen()).catch(() => {});
      }
      return;
    }
    const target = videoActive ? videoCanvas : surface;
    if (typeof target.requestFullscreen === 'function') {
      void Promise.resolve(target.requestFullscreen()).catch(() => {});
    }
  };

  window.addEventListener('resize', updateViewport);
  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('focusout', onFocusOut);
  document.addEventListener('fullscreenchange', updateFullscreenButton);
  window.addEventListener('pagehide', onPageHide);
  fullscreenButton?.addEventListener('click', toggleFullscreen);
  reconnect.addEventListener('click', () => {
    void reconnectNow();
  });

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    pairingJoinFlow?.dispose();
    pairingRelayChannel?.close();
    videoDecoder?.dispose();
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (surfacePollTimer !== null) {
      window.clearInterval(surfacePollTimer);
      surfacePollTimer = null;
    }
    for (const unsubscribe of subscriptions) unsubscribe();
    resizeObserver?.disconnect();
    window.removeEventListener('resize', updateViewport);
    document.removeEventListener('focusin', onFocusIn);
    document.removeEventListener('focusout', onFocusOut);
    document.removeEventListener('fullscreenchange', updateFullscreenButton);
    window.removeEventListener('pagehide', onPageHide);
    fullscreenButton?.removeEventListener('click', toggleFullscreen);
    void client.stop();
  }

  update();
  void client.start().catch(() => {
    update();
  });

  return {
    client,
    config,
    videoFallback(): string | null {
      return videoFallbackReason;
    },
    pairingRelay(): PairingRelayChannel | null {
      return pairingRelayChannel;
    },
    pairingSignalTransport(): PairingSignalTransport | null {
      return pairingRelayChannel === null ? null : pairingRelaySignalTransport(pairingRelayChannel);
    },
    pairingJoin(): PairingJoinFlow | null {
      return pairingJoinFlow;
    },
    surfacePacing(): SurfacePacing {
      if (frameIntervalsMs.length === 0) {
        return { skippedFrames: surfaceSkipped, medianIntervalMs: null, lastIntervalMs: null };
      }
      const sorted = [...frameIntervalsMs].sort((a, b) => a - b);
      const middle = Math.floor(sorted.length / 2);
      const upper = sorted[middle] ?? sorted[sorted.length - 1] ?? 0;
      const lower = sorted[middle - 1] ?? upper;
      const median = sorted.length % 2 === 1 ? upper : (lower + upper) / 2;
      return {
        skippedFrames: surfaceSkipped,
        medianIntervalMs: median,
        lastIntervalMs: frameIntervalsMs[frameIntervalsMs.length - 1] ?? null
      };
    },
    surfaceLiveness(): SurfaceLiveness {
      return {
        framesReceived: surfaceFrames,
        lastFrameAgeMs:
          surfaceFrames === 0 || lastFrameAtMs === null ? null : Math.max(0, now() - lastFrameAtMs),
        stalled:
          surfaceFrames > 0 &&
          lastFrameAtMs !== null &&
          now() - lastFrameAtMs >= stallAfterMs
      };
    },
    dispose
  };
}
