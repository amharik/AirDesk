"use strict";
(() => {
  // src/endpoint/loopback.ts
  var LOOPBACK_HOST = "127.0.0.1";
  var BROWSER_ENDPOINT_ROLE = "display";
  var BROWSER_ENDPOINT_TRANSPORT = "websocket";
  var BrowserEndpointError = class extends Error {
    constructor(code, message2) {
      super(message2);
      this.name = "BrowserEndpointError";
      this.code = code;
    }
  };
  function validPort(port) {
    return Number.isSafeInteger(port) && port > 0 && port <= 65535;
  }
  function parseLoopbackEndpoint(input) {
    let raw;
    if (typeof input === "string") {
      raw = input;
    } else {
      if (!validPort(input.port)) {
        throw new BrowserEndpointError("invalid-port", "invalid loopback port");
      }
      raw = `ws://${LOOPBACK_HOST}:${input.port}`;
    }
    const authority = /^ws:\/\/127\.0\.0\.1(?::([0-9]*))?(?=[/?#]|$)/i.exec(raw);
    if (raw.includes("\\") || !authority) {
      throw new BrowserEndpointError(
        "invalid-loopback-url",
        "browser endpoint must use ws://127.0.0.1:<port>"
      );
    }
    if (!authority[1] || !validPort(Number(authority[1]))) {
      throw new BrowserEndpointError("invalid-port", "loopback port is required");
    }
    let url;
    try {
      url = new URL(raw);
    } catch {
      throw new BrowserEndpointError("invalid-loopback-url", "invalid loopback URL");
    }
    if (url.protocol !== "ws:" || url.hostname !== LOOPBACK_HOST || url.username !== "" || url.password !== "" || url.hash !== "") {
      throw new BrowserEndpointError(
        "invalid-loopback-url",
        "browser endpoint must use ws://127.0.0.1:<port>"
      );
    }
    if (!validPort(Number(url.port)) || url.port === "") {
      throw new BrowserEndpointError("invalid-port", "loopback port is required");
    }
    const port = Number(url.port);
    return {
      url: `ws://${LOOPBACK_HOST}:${port}${url.pathname}${url.search}`,
      port,
      origin: `ws://${LOOPBACK_HOST}:${port}`
    };
  }
  function parseLoopbackOrigin(origin, expectedPort) {
    if (origin.includes("\\")) {
      throw new BrowserEndpointError("invalid-origin", "invalid browser origin");
    }
    const prefix = /^(https?):\/\/127\.0\.0\.1:/.exec(origin);
    if (!prefix) {
      throw new BrowserEndpointError(
        "invalid-origin",
        "browser endpoint origin must be loopback"
      );
    }
    let url;
    try {
      url = new URL(origin);
    } catch {
      throw new BrowserEndpointError("invalid-origin", "invalid browser origin");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:" || url.hostname !== LOOPBACK_HOST || url.username !== "" || url.password !== "" || url.port === "") {
      throw new BrowserEndpointError(
        "invalid-origin",
        "browser endpoint origin must be loopback"
      );
    }
    const port = Number(url.port);
    if (!validPort(port)) {
      throw new BrowserEndpointError("invalid-origin", "invalid browser origin port");
    }
    if (expectedPort !== void 0 && port !== expectedPort) {
      throw new BrowserEndpointError(
        "invalid-origin",
        "browser origin does not match loopback endpoint"
      );
    }
    return {
      origin: `${url.protocol}//${LOOPBACK_HOST}:${port}`,
      port,
      protocol: url.protocol
    };
  }
  function validateSessionToken(token) {
    if (!/^[A-Za-z0-9._~-]{16,4096}$/.test(token)) {
      throw new BrowserEndpointError("invalid-token", "invalid session token");
    }
  }
  function assertBrowserTransport(transport) {
    if (transport.toLowerCase() !== BROWSER_ENDPOINT_TRANSPORT) {
      throw new BrowserEndpointError(
        "unsupported-transport",
        "browser endpoint supports loopback WebSocket only"
      );
    }
  }

  // src/endpoint/video.ts
  var H264_MIME_TYPE = "video/h264";
  function isEncodedVideoFrameMessage(message2) {
    if (typeof message2 !== "object" || message2 === null) return false;
    const candidate = message2;
    return candidate.type === "display.video" && candidate.mimeType === H264_MIME_TYPE && typeof candidate.workspaceId === "string" && typeof candidate.displaySessionId === "string" && typeof candidate.revision === "number" && Number.isSafeInteger(candidate.revision) && candidate.revision >= 0 && typeof candidate.codec === "string" && candidate.codec.length > 0 && candidate.codec.length <= 64 && typeof candidate.data === "string" && candidate.data.length > 0 && candidate.data.length <= 11e6 && typeof candidate.keyFrame === "boolean" && typeof candidate.timestampMicros === "number" && Number.isSafeInteger(candidate.timestampMicros);
  }
  var CODEC_PATTERN = /^[a-zA-Z0-9.-]{1,64}$/;
  function decodeBase64(value) {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }
  var SurfaceVideoDecoder = class {
    constructor(options) {
      this.decoder = null;
      this.configured = false;
      this.lastRevision = -1;
      this.closed = false;
      this.onFrame = options.onFrame;
      this.onFallback = options.onFallback;
      this.dependencies = options.dependencies ?? globalThis;
    }
    get webCodecsAvailable() {
      return typeof this.dependencies.VideoDecoder === "function" && typeof this.dependencies.EncodedVideoChunk === "function";
    }
    fail(reason) {
      if (this.closed) return;
      this.closed = true;
      this.closeDecoder();
      this.onFallback(reason);
    }
    closeDecoder() {
      const decoder = this.decoder;
      this.decoder = null;
      this.configured = false;
      if (decoder && typeof decoder.close === "function") {
        try {
          decoder.close();
        } catch {
          return;
        }
      }
    }
    handle(message2) {
      if (this.closed) return;
      if (!this.webCodecsAvailable) {
        this.fail("webcodecs-unavailable");
        return;
      }
      if (message2.revision <= this.lastRevision) return;
      this.lastRevision = message2.revision;
      if (message2.description !== void 0 && !this.configured) {
        this.configure(message2);
      }
      if (!this.configured) {
        this.fail("missing-description");
        return;
      }
      this.decodeChunk(message2);
    }
    configure(message2) {
      if (!CODEC_PATTERN.test(message2.codec)) {
        this.fail("invalid-codec");
        return;
      }
      try {
        const VideoDecoderConstructor = this.dependencies.VideoDecoder;
        const decoder = new VideoDecoderConstructor({
          output: (frame) => this.onFrame(frame),
          error: () => this.fail("decoder-error")
        });
        const configureTarget = decoder;
        configureTarget.configure({
          codec: message2.codec,
          description: message2.description !== void 0 ? decodeBase64(message2.description) : void 0,
          codedWidth: message2.codedWidth,
          codedHeight: message2.codedHeight,
          optimizeForLatency: true
        });
        this.decoder = decoder;
        this.configured = true;
      } catch {
        this.fail("configure-failed");
      }
    }
    decodeChunk(message2) {
      try {
        const ChunkConstructor = this.dependencies.EncodedVideoChunk;
        const chunk = new ChunkConstructor({
          type: message2.keyFrame ? "key" : "delta",
          timestamp: message2.timestampMicros,
          data: decodeBase64(message2.data)
        });
        const target = this.decoder;
        if (!target) {
          this.fail("missing-description");
          return;
        }
        target.decode(chunk);
      } catch {
        this.fail("decode-failed");
      }
    }
    dispose() {
      this.closed = true;
      this.closeDecoder();
    }
  };

  // src/endpoint/client.ts
  var ID_PATTERN = /^[A-Za-z0-9._:-]{1,256}$/;
  var ENDPOINT_ERROR_CODES = /* @__PURE__ */ new Set([
    "unsupported-transport",
    "invalid-loopback-url",
    "invalid-port",
    "invalid-origin",
    "invalid-token",
    "invalid-state",
    "transport-failure",
    "handshake-rejected",
    "protocol-error",
    "workspace-mismatch",
    "display-session-mismatch",
    "connection-closed",
    "remote-asset-rejected"
  ]);
  function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  function validViewport(value) {
    return isRecord(value) && typeof value.width === "number" && Number.isFinite(value.width) && value.width > 0 && typeof value.height === "number" && Number.isFinite(value.height) && value.height > 0;
  }
  function validIdentifier(value) {
    return ID_PATTERN.test(value);
  }
  function toEndpointError(error) {
    if (error instanceof BrowserEndpointError) return error;
    if (error instanceof Error) {
      return new BrowserEndpointError("transport-failure", error.message);
    }
    return new BrowserEndpointError("transport-failure", "browser endpoint transport failed");
  }
  function errorCode(value) {
    return typeof value === "string" && ENDPOINT_ERROR_CODES.has(value) ? value : "protocol-error";
  }
  var BrowserEndpointClient = class {
    constructor(options) {
      this.role = BROWSER_ENDPOINT_ROLE;
      this.status = "idle";
      this.lastError = null;
      this.registered = false;
      this.connection = null;
      this.unsubscribers = [];
      this.statusHandlers = /* @__PURE__ */ new Set();
      this.errorHandlers = /* @__PURE__ */ new Set();
      this.displayHandlers = /* @__PURE__ */ new Set();
      this.options = options;
      this.state = {
        workspaceId: options.workspaceId,
        displaySessionId: options.displaySessionId,
        viewport: {
          width: options.viewport?.width ?? 0,
          height: options.viewport?.height ?? 0
        },
        focusTarget: options.focusTarget ?? null,
        generation: options.generation ?? 0
      };
    }
    snapshot() {
      return {
        status: this.status,
        role: this.role,
        workspaceId: this.state.workspaceId,
        displaySessionId: this.state.displaySessionId,
        viewport: { ...this.state.viewport },
        focusTarget: this.state.focusTarget,
        generation: this.state.generation,
        connected: this.status === "connected",
        registered: this.registered,
        lastError: this.lastError
      };
    }
    onStatus(handler) {
      this.statusHandlers.add(handler);
      return () => this.statusHandlers.delete(handler);
    }
    onError(handler) {
      this.errorHandlers.add(handler);
      return () => this.errorHandlers.delete(handler);
    }
    onDisplayMessage(handler) {
      this.displayHandlers.add(handler);
      return () => this.displayHandlers.delete(handler);
    }
    async start() {
      if (this.status === "connecting" || this.status === "registering" || this.status === "connected") {
        throw new BrowserEndpointError("invalid-state", "browser endpoint is already active");
      }
      await this.connect();
    }
    async reconnect() {
      if (this.status === "connecting" || this.status === "registering") {
        throw new BrowserEndpointError("invalid-state", "browser endpoint is already connecting");
      }
      if (this.connection) {
        const connection = this.connection;
        this.detach();
        this.connection = null;
        try {
          connection.close(1e3, "reconnect");
        } catch {
          this.lastError = null;
        }
      }
      this.state.generation += 1;
      await this.connect();
    }
    async stop() {
      const connection = this.connection;
      this.detach();
      this.connection = null;
      this.registered = false;
      this.lastError = null;
      if (connection) {
        try {
          connection.close(1e3, "client-stop");
        } catch {
          this.lastError = null;
        }
      }
      this.setStatus("idle");
    }
    setViewport(width, height) {
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        throw new BrowserEndpointError("invalid-state", "invalid viewport");
      }
      this.state.viewport = { width: Math.round(width), height: Math.round(height) };
      this.state.generation += 1;
      this.sendDisplayState("display.viewport");
    }
    setFocus(target) {
      if (target !== null && (target.length === 0 || target.length > 512)) {
        throw new BrowserEndpointError("invalid-state", "invalid focus target");
      }
      this.state.focusTarget = target;
      this.state.generation += 1;
      this.sendDisplayState("display.focus");
    }
    async connect() {
      this.lastError = null;
      this.registered = false;
      this.setStatus("connecting");
      try {
        if (!validIdentifier(this.state.workspaceId)) {
          throw new BrowserEndpointError("invalid-state", "invalid workspace id");
        }
        if (!validIdentifier(this.state.displaySessionId)) {
          throw new BrowserEndpointError("invalid-state", "invalid display session id");
        }
        assertBrowserTransport(BROWSER_ENDPOINT_TRANSPORT);
        validateSessionToken(this.options.token);
        const target = parseLoopbackEndpoint({ port: this.options.port });
        const page = parseLoopbackOrigin(this.options.pageOrigin);
        const connection = await this.options.transport.connect({
          url: target.url,
          origin: page.origin,
          token: this.options.token,
          role: BROWSER_ENDPOINT_ROLE
        });
        this.connection = connection;
        this.unsubscribers = [
          connection.onMessage((message2) => this.handleMessage(message2)),
          connection.onClose((error) => this.handleClose(error)),
          connection.onError((error) => this.fail(error))
        ];
        this.setStatus("registering");
        connection.send(this.registrationMessage());
      } catch (error) {
        const endpointError = toEndpointError(error);
        this.fail(endpointError);
        throw endpointError;
      }
    }
    registrationMessage() {
      return {
        type: "display.register",
        role: BROWSER_ENDPOINT_ROLE,
        authority: "none",
        workspaceId: this.state.workspaceId,
        displaySessionId: this.state.displaySessionId,
        viewport: { ...this.state.viewport },
        focusTarget: this.state.focusTarget,
        generation: this.state.generation,
        canWriteWorkspace: false
      };
    }
    sendDisplayState(type) {
      if (this.status !== "connected" || !this.connection) return;
      this.connection.send({
        type,
        role: BROWSER_ENDPOINT_ROLE,
        authority: "none",
        workspaceId: this.state.workspaceId,
        displaySessionId: this.state.displaySessionId,
        viewport: { ...this.state.viewport },
        focusTarget: this.state.focusTarget,
        generation: this.state.generation,
        canWriteWorkspace: false
      });
    }
    handleMessage(message2) {
      if (!isRecord(message2) || typeof message2.type !== "string") {
        this.fail(new BrowserEndpointError("protocol-error", "invalid control message"));
        return;
      }
      if (message2.type === "display.registered") {
        if (message2.workspaceId !== this.state.workspaceId) {
          this.fail(new BrowserEndpointError("workspace-mismatch", "workspace mismatch"));
          return;
        }
        if (message2.displaySessionId !== this.state.displaySessionId) {
          this.fail(
            new BrowserEndpointError("display-session-mismatch", "display session mismatch")
          );
          return;
        }
        if (message2.authority !== void 0 && message2.authority !== "none") {
          this.fail(new BrowserEndpointError("protocol-error", "display authority escalated"));
          return;
        }
        this.registered = true;
        this.setStatus("connected");
        return;
      }
      if (message2.type === "display.error") {
        this.fail(
          new BrowserEndpointError(
            errorCode(message2.code),
            String(message2.message ?? "display session rejected").slice(0, 500)
          )
        );
        return;
      }
      if (message2.type === "display.video") {
        if (message2.workspaceId !== this.state.workspaceId || message2.displaySessionId !== this.state.displaySessionId) {
          this.fail(new BrowserEndpointError("workspace-mismatch", "workspace mismatch"));
          return;
        }
        if (!isEncodedVideoFrameMessage(message2)) {
          this.fail(new BrowserEndpointError("protocol-error", "invalid video frame"));
          return;
        }
      }
      if (!message2.type.startsWith("display.")) {
        this.fail(new BrowserEndpointError("protocol-error", "unexpected control message"));
        return;
      }
      if (message2.type === "display.surface") {
        if (message2.workspaceId !== this.state.workspaceId) {
          this.fail(new BrowserEndpointError("workspace-mismatch", "workspace mismatch"));
          return;
        }
        if (message2.displaySessionId !== this.state.displaySessionId) {
          this.fail(
            new BrowserEndpointError("display-session-mismatch", "display session mismatch")
          );
          return;
        }
        if (message2.mimeType !== "image/jpeg" && message2.mimeType !== "image/png" || typeof message2.data !== "string" || message2.data.length === 0 || message2.data.length > 11e6 || typeof message2.revision !== "number" || !Number.isSafeInteger(message2.revision) || message2.revision < 0) {
          this.fail(new BrowserEndpointError("protocol-error", "invalid surface frame"));
          return;
        }
      }
      if (message2.type === "display.update") {
        if (message2.workspaceId !== void 0 && message2.workspaceId !== this.state.workspaceId) {
          this.fail(new BrowserEndpointError("workspace-mismatch", "workspace mismatch"));
          return;
        }
        if (message2.displaySessionId !== void 0 && message2.displaySessionId !== this.state.displaySessionId) {
          this.fail(
            new BrowserEndpointError("display-session-mismatch", "display session mismatch")
          );
          return;
        }
        if (validViewport(message2.viewport)) {
          this.state.viewport = {
            width: Math.round(message2.viewport.width),
            height: Math.round(message2.viewport.height)
          };
        }
        if (message2.focusTarget === null || typeof message2.focusTarget === "string") {
          this.state.focusTarget = message2.focusTarget;
        }
        if (typeof message2.generation === "number" && Number.isSafeInteger(message2.generation) && message2.generation >= 0) {
          this.state.generation = message2.generation;
        }
      }
      for (const handler of this.displayHandlers) {
        try {
          handler(message2);
        } catch {
          this.fail(new BrowserEndpointError("protocol-error", "display handler failed"));
        }
      }
    }
    handleClose(error) {
      this.detach();
      this.connection = null;
      this.registered = false;
      if (this.status === "failed") return;
      this.lastError = error ?? null;
      this.setStatus("disconnected");
      if (error) this.emitError(error);
    }
    fail(error) {
      const connection = this.connection;
      this.detach();
      this.connection = null;
      this.registered = false;
      this.lastError = error;
      this.setStatus("failed");
      this.emitError(error);
      if (connection) {
        try {
          connection.close(1008, error.code);
        } catch {
          this.lastError = error;
        }
      }
    }
    detach() {
      for (const unsubscribe of this.unsubscribers) unsubscribe();
      this.unsubscribers = [];
    }
    emitStatus(status) {
      for (const handler of this.statusHandlers) {
        try {
          handler(status);
        } catch {
          this.lastError = new BrowserEndpointError("protocol-error", "status handler failed");
        }
      }
    }
    emitError(error) {
      for (const handler of this.errorHandlers) {
        try {
          handler(error);
        } catch {
          this.lastError = error;
        }
      }
    }
    setStatus(status) {
      if (this.status === status) return;
      this.status = status;
      this.emitStatus(status);
    }
  };

  // src/endpoint/websocket.ts
  var DEFAULT_ENDPOINT_PATH = "/endpoint";
  function socketUrl(request, path) {
    const endpoint = parseLoopbackEndpoint(request.url);
    const url = new URL(endpoint.url);
    url.pathname = path;
    url.search = "";
    url.hash = "";
    url.searchParams.set("token", request.token);
    return url.toString();
  }
  function closeError(event) {
    if (event.code === 1e3) return null;
    const reason = event.reason.trim();
    return new BrowserEndpointError(
      "connection-closed",
      reason.length > 0 ? reason.slice(0, 500) : `browser endpoint closed (${event.code})`
    );
  }
  var WebSocketControlTransport = class {
    constructor(options = {}) {
      const path = options.path ?? DEFAULT_ENDPOINT_PATH;
      if (!path.startsWith("/") || path.includes("?") || path.includes("#")) {
        throw new BrowserEndpointError("invalid-state", "invalid loopback endpoint path");
      }
      this.path = path;
      this.factory = options.factory ?? ((url) => new WebSocket(url));
    }
    connect(request) {
      try {
        assertBrowserTransport(BROWSER_ENDPOINT_TRANSPORT);
        if (request.role !== BROWSER_ENDPOINT_ROLE) {
          throw new BrowserEndpointError("invalid-state", "invalid browser endpoint role");
        }
        validateSessionToken(request.token);
      } catch (error) {
        return Promise.reject(error);
      }
      let socket;
      try {
        socket = this.factory(socketUrl(request, this.path));
      } catch (error) {
        return Promise.reject(
          error instanceof BrowserEndpointError ? error : new BrowserEndpointError("transport-failure", "browser endpoint WebSocket failed")
        );
      }
      return new Promise((resolve, reject) => {
        let opened = false;
        let closed = false;
        let messageHandlers = [];
        let closeHandlers = [];
        let errorHandlers = [];
        const emitError = (error) => {
          for (const handler of [...errorHandlers]) {
            try {
              handler(error);
            } catch {
            }
          }
        };
        const emitClose = (error) => {
          for (const handler of [...closeHandlers]) {
            try {
              handler(error);
            } catch {
            }
          }
        };
        const detach = () => {
          socket.removeEventListener("message", onMessage);
          socket.removeEventListener("close", onClose);
          socket.removeEventListener("error", onError);
        };
        const onOpen = () => {
          if (closed) return;
          opened = true;
          socket.removeEventListener("open", onOpen);
          resolve(connection);
        };
        const onMessage = (event) => {
          if (typeof event.data !== "string") {
            emitError(new BrowserEndpointError("protocol-error", "browser endpoint requires text messages"));
            return;
          }
          let message2;
          try {
            message2 = JSON.parse(event.data);
          } catch {
            emitError(new BrowserEndpointError("protocol-error", "invalid browser endpoint message"));
            return;
          }
          for (const handler of [...messageHandlers]) {
            try {
              handler(message2);
            } catch {
              emitError(new BrowserEndpointError("protocol-error", "browser endpoint message handler failed"));
            }
          }
        };
        const onError = () => {
          const error = new BrowserEndpointError("transport-failure", "browser endpoint WebSocket failed");
          if (!opened) {
            closed = true;
            detach();
            reject(error);
            return;
          }
          emitError(error);
        };
        const onClose = (event) => {
          if (closed) return;
          closed = true;
          detach();
          const error = closeError(event);
          if (!opened) {
            reject(error ?? new BrowserEndpointError("handshake-rejected", "browser endpoint handshake failed"));
            return;
          }
          emitClose(error ?? void 0);
        };
        const connection = {
          send(message2) {
            if (closed || !opened) {
              throw new BrowserEndpointError("invalid-state", "browser endpoint is not connected");
            }
            socket.send(JSON.stringify(message2));
          },
          close(code = 1e3, reason = "client-stop") {
            if (closed) return;
            socket.close(code, reason);
          },
          onMessage(handler) {
            messageHandlers.push(handler);
            return () => {
              messageHandlers = messageHandlers.filter((item) => item !== handler);
            };
          },
          onClose(handler) {
            closeHandlers.push(handler);
            return () => {
              closeHandlers = closeHandlers.filter((item) => item !== handler);
            };
          },
          onError(handler) {
            errorHandlers.push(handler);
            return () => {
              errorHandlers = errorHandlers.filter((item) => item !== handler);
            };
          }
        };
        socket.addEventListener("open", onOpen);
        socket.addEventListener("message", onMessage);
        socket.addEventListener("close", onClose);
        socket.addEventListener("error", onError);
      });
    }
  };

  // src/identity/encoding.ts
  var TEXT_ENCODER = new TextEncoder();
  function utf8(value) {
    return TEXT_ENCODER.encode(value);
  }
  function bytesToHex(bytes) {
    let value = "";
    for (const byte of bytes) value += byte.toString(16).padStart(2, "0");
    return value;
  }
  function hexToBytes(value) {
    if (value.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(value)) {
      throw new Error("invalid hexadecimal value");
    }
    const bytes = new Uint8Array(value.length / 2);
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
    }
    return bytes;
  }
  function bytesToBase64(bytes) {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }
  function base64ToBytes(value) {
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value) || value.length % 4 !== 0) {
      throw new Error("invalid base64 value");
    }
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }
  function bytesToBase64Url(bytes) {
    return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function base64UrlToBytes(value) {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("invalid base64url value");
    const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }
  function concatBytes(...parts) {
    const length = parts.reduce((total, part) => total + part.length, 0);
    const result = new Uint8Array(length);
    let offset = 0;
    for (const part of parts) {
      result.set(part, offset);
      offset += part.length;
    }
    return result;
  }
  function randomBytes(length, source = crypto) {
    if (!Number.isSafeInteger(length) || length <= 0) throw new Error("invalid random length");
    const bytes = new Uint8Array(length);
    source.getRandomValues(bytes);
    return bytes;
  }
  function randomNonce(source = crypto) {
    return bytesToBase64Url(randomBytes(32, source));
  }
  function asBufferSource(bytes) {
    return bytes;
  }
  async function sha256(bytes, subtle = crypto.subtle) {
    return new Uint8Array(await subtle.digest("SHA-256", asBufferSource(bytes)));
  }
  function bytesEqual(left, right) {
    if (left.length !== right.length) return false;
    let difference = 0;
    for (let index = 0; index < left.length; index += 1) {
      difference |= left[index] ^ right[index];
    }
    return difference === 0;
  }

  // src/identity/pairing-payload.ts
  var ADFP_PROTOCOL = "adfp";
  var ADFP_VERSION = "0.1";
  var PairingValidationError = class extends Error {
    constructor(code, message2) {
      super(message2);
      this.name = "PairingValidationError";
      this.code = code;
    }
  };
  var DEVICE_ID_PATTERN = /^ad-device:[0-9a-f]{64}$/;
  var VERSION_PATTERN = /^([0-9]+)\.([0-9]+)$/;
  var MAX_HINT_LENGTH = 2048;
  var MAX_CAPABILITIES = 64;
  var MAX_CAPABILITY_LENGTH = 128;
  var OFFER_FIELDS = /* @__PURE__ */ new Set([
    "protocol",
    "version",
    "type",
    "deviceId",
    "publicKey",
    "nonce",
    "expiresAt",
    "endpointHint",
    "relayHint",
    "capabilities",
    "channelBinding"
  ]);
  var RESPONSE_FIELDS = /* @__PURE__ */ new Set([...OFFER_FIELDS, "replyTo"]);
  function fail(code, message2) {
    throw new PairingValidationError(code, message2);
  }
  function isRecord2(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  function hasOwn(record, key) {
    return Object.prototype.hasOwnProperty.call(record, key);
  }
  function checkFields(record, allowed) {
    for (const key of Object.keys(record)) {
      if (!allowed.has(key)) fail("unknown-field", `unknown pairing field: ${key}`);
    }
  }
  function requiredString(record, key, code, maxLength) {
    const value = record[key];
    if (typeof value !== "string" || value.length === 0 || value.length > maxLength) {
      fail(code, `invalid ${key}`);
    }
    return value;
  }
  function optionalHint(record, key, code) {
    if (!hasOwn(record, key)) return void 0;
    const value = record[key];
    if (typeof value !== "string" || value.length === 0 || value.length > MAX_HINT_LENGTH) {
      fail(code, `invalid ${key}`);
    }
    return value;
  }
  function parseNonce(value, code) {
    let bytes;
    try {
      bytes = base64UrlToBytes(value);
    } catch {
      fail(code, "invalid nonce encoding");
    }
    if (bytes.length < 16 || bytes.length > 128) fail(code, "nonce length out of range");
    return value;
  }
  function parsePublicKey(value) {
    let bytes;
    try {
      bytes = base64UrlToBytes(value);
    } catch {
      fail("invalid-public-key", "invalid public key encoding");
    }
    if (bytes.length < 32 || bytes.length > 1024) {
      fail("invalid-public-key", "public key length out of range");
    }
    return value;
  }
  function parseCapabilities(value) {
    if (!Array.isArray(value) || value.length > MAX_CAPABILITIES) {
      fail("invalid-capabilities", "invalid capabilities");
    }
    const seen = /* @__PURE__ */ new Set();
    const capabilities = [];
    for (const capability of value) {
      if (typeof capability !== "string" || capability.length === 0 || capability.length > MAX_CAPABILITY_LENGTH) {
        fail("invalid-capabilities", "invalid capability");
      }
      if (seen.has(capability)) fail("invalid-capabilities", "duplicate capability");
      seen.add(capability);
      capabilities.push(capability);
    }
    return capabilities;
  }
  function parseBinding(value) {
    if (!isRecord2(value)) fail("missing-binding", "channel binding is required");
    checkFields(value, /* @__PURE__ */ new Set(["kind", "value"]));
    const kind = value.kind;
    if (kind === void 0 || kind === "none") {
      fail("missing-binding", "unbound pairing is not allowed");
    }
    if (kind !== "exporter" && kind !== "certificate-hash") {
      fail("unsupported-binding", "unsupported channel binding");
    }
    const bindingValue = value.value;
    if (typeof bindingValue !== "string" || bindingValue.length === 0 || bindingValue.length > 2048) {
      fail("invalid-binding", "invalid channel binding value");
    }
    if (kind === "certificate-hash") {
      if (!/^[0-9a-fA-F]{64}$/.test(bindingValue)) {
        fail("invalid-binding", "invalid certificate hash");
      }
      return { kind, value: bindingValue.toLowerCase() };
    }
    try {
      if (base64UrlToBytes(bindingValue).length < 16) {
        fail("invalid-binding", "exporter binding is too short");
      }
    } catch {
      fail("invalid-binding", "invalid exporter binding");
    }
    return { kind, value: bindingValue };
  }
  function validatePairingPayload(value, options = {}) {
    if (!isRecord2(value)) fail("malformed-payload", "pairing payload must be an object");
    const type = value.type;
    if (type !== "offer" && type !== "response") {
      fail("unexpected-type", "pairing type must be offer or response");
    }
    if (options.expectedType && type !== options.expectedType) {
      fail("unexpected-type", `expected ${options.expectedType}`);
    }
    checkFields(value, type === "offer" ? OFFER_FIELDS : RESPONSE_FIELDS);
    if (value.protocol !== ADFP_PROTOCOL) {
      fail("unsupported-protocol", "unsupported pairing protocol");
    }
    const version = value.version;
    if (typeof version !== "string") fail("unsupported-version", "pairing version is required");
    const versionMatch = VERSION_PATTERN.exec(version);
    if (!versionMatch) fail("unsupported-version", "invalid pairing version");
    if (Number(versionMatch[1]) !== 0) fail("unknown-major", "unknown pairing major version");
    if (version !== ADFP_VERSION) fail("unsupported-version", "unsupported pairing version");
    const deviceId = requiredString(value, "deviceId", "invalid-device-id", 128);
    if (!DEVICE_ID_PATTERN.test(deviceId)) fail("invalid-device-id", "invalid device id");
    const publicKey = parsePublicKey(requiredString(value, "publicKey", "invalid-public-key", 2048));
    const nonce = parseNonce(requiredString(value, "nonce", "invalid-nonce", 256), "invalid-nonce");
    let replyTo;
    if (type === "response") {
      replyTo = parseNonce(
        requiredString(value, "replyTo", "invalid-reply-to", 256),
        "invalid-reply-to"
      );
    }
    const expiresAt = value.expiresAt;
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= 0) {
      fail("invalid-expiry", "invalid pairing expiry");
    }
    const now = options.now ?? Date.now();
    if (expiresAt <= now) fail("expired", "pairing payload has expired");
    const endpointHint = optionalHint(value, "endpointHint", "invalid-endpoint-hint");
    const relayHint = optionalHint(value, "relayHint", "invalid-relay-hint");
    const capabilities = parseCapabilities(value.capabilities);
    const channelBinding = parseBinding(value.channelBinding);
    if (options.replayGuard) {
      options.replayGuard.consume(nonce, expiresAt);
    }
    const payload = {
      protocol: ADFP_PROTOCOL,
      version,
      type,
      deviceId,
      publicKey,
      nonce,
      expiresAt,
      capabilities,
      channelBinding
    };
    if (replyTo) payload.replyTo = replyTo;
    if (endpointHint) payload.endpointHint = endpointHint;
    if (relayHint) payload.relayHint = relayHint;
    return payload;
  }
  function parsePairingJson(raw, options = {}) {
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      fail("malformed-json", "pairing payload is not valid JSON");
    }
    return validatePairingPayload(value, options);
  }
  function createPairingPayload(input) {
    const now = input.now ?? Date.now();
    const expiresAt = input.expiresAt ?? now + (input.ttlMs ?? 12e4);
    const payload = {
      protocol: ADFP_PROTOCOL,
      version: ADFP_VERSION,
      type: input.type,
      deviceId: input.deviceId,
      publicKey: input.publicKey,
      nonce: input.nonce ?? randomNonce(input.cryptoSource),
      expiresAt,
      capabilities: [...input.capabilities ?? []],
      channelBinding: { ...input.channelBinding }
    };
    if (input.replyTo) payload.replyTo = input.replyTo;
    if (input.endpointHint) payload.endpointHint = input.endpointHint;
    if (input.relayHint) payload.relayHint = input.relayHint;
    return payload;
  }
  function serializePairingPayload(payload) {
    return JSON.stringify(payload);
  }

  // src/identity/identity.ts
  var MemoryKeyStore = class {
    constructor(identity = null) {
      this.identity = identity ? cloneIdentity(identity) : null;
    }
    async load() {
      return this.identity ? cloneIdentity(this.identity) : null;
    }
    async save(identity) {
      this.identity = cloneIdentity(identity);
    }
    async clear() {
      this.identity = null;
    }
  };
  var IdentityExistsError = class extends Error {
    constructor() {
      super("browser identity already exists");
      this.name = "IdentityExistsError";
    }
  };
  var BrowserIdentityLostError = class extends Error {
    constructor(reason) {
      super(`browser identity lost: ${reason}`);
      this.name = "BrowserIdentityLostError";
      this.reason = reason;
    }
  };
  var BrowserIdentityAbsentError = class extends Error {
    constructor() {
      super("browser identity has not been provisioned");
      this.name = "BrowserIdentityAbsentError";
    }
  };
  function cloneIdentity(identity) {
    return { ...identity, publicKeySpki: new Uint8Array(identity.publicKeySpki) };
  }
  function generateKeyPair(subtle, algorithm) {
    if (algorithm === "Ed25519") {
      return subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"]);
    }
    return subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign", "verify"]
    );
  }
  function signAlgorithm(algorithm) {
    return algorithm === "Ed25519" ? { name: "Ed25519" } : { name: "ECDSA", hash: "SHA-256" };
  }
  function keyImportAlgorithm(algorithm) {
    return algorithm === "Ed25519" ? { name: "Ed25519" } : { name: "ECDSA", namedCurve: "P-256" };
  }
  var ED25519_SPKI_OID = new Uint8Array([6, 3, 43, 101, 112]);
  var P256_SPKI_OID = new Uint8Array([
    6,
    8,
    42,
    134,
    72,
    206,
    61,
    3,
    1,
    7
  ]);
  function containsBytes(haystack, needle) {
    if (needle.length === 0 || haystack.length < needle.length) return false;
    outer: for (let index = 0; index <= haystack.length - needle.length; index += 1) {
      for (let offset = 0; offset < needle.length; offset += 1) {
        if (haystack[index + offset] !== needle[offset]) continue outer;
      }
      return true;
    }
    return false;
  }
  function detectDeviceIdentityAlgorithm(publicKeySpki) {
    if (containsBytes(publicKeySpki, ED25519_SPKI_OID)) return "Ed25519";
    if (containsBytes(publicKeySpki, P256_SPKI_OID)) return "P-256";
    return null;
  }
  async function selectIdentityAlgorithm(subtle = crypto.subtle) {
    try {
      await subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"]);
      return "Ed25519";
    } catch {
      await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
      return "P-256";
    }
  }
  async function deriveDeviceId(publicKeySpki, subtle = crypto.subtle) {
    return `ad-device:${bytesToHex(await sha256(publicKeySpki, subtle))}`;
  }
  async function createDeviceSignatureVerifier(publicKeySpki, algorithm, subtle = crypto.subtle) {
    if (publicKeySpki.length === 0) throw new Error("device public key is missing");
    const publicKey = await subtle.importKey(
      "spki",
      asBufferSource(publicKeySpki),
      keyImportAlgorithm(algorithm),
      true,
      ["verify"]
    );
    return {
      deviceId: await deriveDeviceId(publicKeySpki, subtle),
      algorithm,
      publicKeySpki: new Uint8Array(publicKeySpki),
      async verify(data, signature) {
        if (signature.length === 0) return false;
        return subtle.verify(
          signAlgorithm(algorithm),
          publicKey,
          asBufferSource(signature),
          asBufferSource(data)
        );
      }
    };
  }
  async function identityFromRecord(record, subtle) {
    if (record.version !== 1) throw new Error("unsupported identity record");
    if (record.algorithm !== "Ed25519" && record.algorithm !== "P-256") {
      throw new Error("unsupported identity algorithm");
    }
    if (!record.privateKey || !record.publicKey) throw new Error("identity key material missing");
    const publicKeySpki = new Uint8Array(record.publicKeySpki);
    if (publicKeySpki.length === 0) throw new Error("identity public key missing");
    return {
      deviceId: await deriveDeviceId(publicKeySpki, subtle),
      algorithm: record.algorithm,
      publicKeySpki,
      async sign(data) {
        return new Uint8Array(
          await subtle.sign(
            signAlgorithm(record.algorithm),
            record.privateKey,
            asBufferSource(data)
          )
        );
      },
      async verify(data, signature) {
        return subtle.verify(
          signAlgorithm(record.algorithm),
          record.publicKey,
          asBufferSource(signature),
          asBufferSource(data)
        );
      }
    };
  }
  async function createBrowserIdentity(options) {
    const subtle = options.subtle ?? crypto.subtle;
    const existing = await options.store.load();
    if (existing && !options.replace) throw new IdentityExistsError();
    const algorithm = await selectIdentityAlgorithm(subtle);
    const keyPair = await generateKeyPair(subtle, algorithm);
    const publicKeySpki = new Uint8Array(await subtle.exportKey("spki", keyPair.publicKey));
    const record = {
      version: 1,
      algorithm,
      privateKey: keyPair.privateKey,
      publicKey: keyPair.publicKey,
      publicKeySpki,
      createdAt: options.now?.() ?? Date.now()
    };
    await options.store.save(record);
    return identityFromRecord(record, subtle);
  }
  async function loadBrowserIdentity(options) {
    const subtle = options.subtle ?? crypto.subtle;
    let record;
    try {
      record = await options.store.load();
    } catch (error) {
      return {
        state: "lost",
        reason: error instanceof Error ? error.message : "identity-store-unreadable"
      };
    }
    if (!record) {
      return options.previouslyProvisioned ? { state: "lost", reason: "identity-missing" } : { state: "absent" };
    }
    try {
      return { state: "ready", identity: await identityFromRecord(record, subtle) };
    } catch (error) {
      return {
        state: "lost",
        reason: error instanceof Error ? error.message : "identity-record-invalid"
      };
    }
  }
  async function loadOrCreateBrowserIdentity(options) {
    const loaded = await loadBrowserIdentity(options);
    if (loaded.state === "ready") return loaded.identity;
    if (loaded.state === "lost") throw new BrowserIdentityLostError(loaded.reason);
    if (!options.allowCreate) throw new BrowserIdentityAbsentError();
    return createBrowserIdentity(options);
  }

  // src/identity/replay.ts
  var NonceReplayGuard = class {
    constructor(options = {}) {
      this.seen = /* @__PURE__ */ new Map();
      this.now = options.now ?? Date.now;
    }
    has(nonce) {
      this.prune();
      return this.seen.has(nonce);
    }
    consume(nonce, expiresAt) {
      this.prune();
      if (this.seen.has(nonce)) {
        throw new PairingValidationError("replayed-nonce", "pairing nonce was already used");
      }
      this.seen.set(nonce, expiresAt);
    }
    prune() {
      const now = this.now();
      for (const [nonce, expiresAt] of this.seen) {
        if (expiresAt <= now) this.seen.delete(nonce);
      }
    }
    clear() {
      this.seen.clear();
    }
  };

  // src/identity/transcript.ts
  var AD_PAIR_TRANSCRIPT_DOMAIN = "AD-PAIR-1";
  var AD_PAIR_SAS_DOMAIN = "AD-PAIR-1-SAS";
  var CERTIFICATE_HASH_PATTERN = /^[0-9a-fA-F]{64}$/;
  function requireChannelBinding(value) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new PairingValidationError("missing-binding", "channel binding is required");
    }
    const binding = value;
    const kind = binding.kind;
    if (kind === void 0 || kind === "none") {
      throw new PairingValidationError("missing-binding", "unbound pairing is not allowed");
    }
    if (kind !== "exporter" && kind !== "certificate-hash") {
      throw new PairingValidationError("unsupported-binding", "unsupported channel binding");
    }
    const bindingValue = binding.value;
    if (typeof bindingValue !== "string" || bindingValue.length === 0) {
      throw new PairingValidationError("invalid-binding", "channel binding value is required");
    }
    if (kind === "certificate-hash") {
      if (!CERTIFICATE_HASH_PATTERN.test(bindingValue)) {
        throw new PairingValidationError("invalid-binding", "invalid certificate hash");
      }
      return { kind, value: bindingValue.toLowerCase() };
    }
    let bytes;
    try {
      bytes = base64UrlToBytes(bindingValue);
    } catch {
      throw new PairingValidationError("invalid-binding", "invalid exporter binding");
    }
    if (bytes.length < 16) {
      throw new PairingValidationError("invalid-binding", "exporter binding is too short");
    }
    return { kind, value: bindingValue };
  }
  function assertMatchingChannelBinding(left, right) {
    if (left.kind !== right.kind || left.value !== right.value) {
      throw new PairingValidationError(
        "channel-binding-mismatch",
        "pairing channel binding mismatch"
      );
    }
  }
  function canonicalPayload(payload) {
    const channelBinding = requireChannelBinding(payload.channelBinding);
    return {
      type: payload.type,
      deviceId: payload.deviceId,
      publicKey: payload.publicKey,
      nonce: payload.nonce,
      replyTo: payload.replyTo ?? null,
      expiresAt: payload.expiresAt,
      endpointHint: payload.endpointHint ?? null,
      relayHint: payload.relayHint ?? null,
      capabilities: [...payload.capabilities].sort(),
      channelBinding
    };
  }
  function evidenceValue(value, name) {
    let bytes;
    try {
      bytes = base64UrlToBytes(value);
    } catch {
      throw new PairingValidationError("invalid-pake-evidence", `invalid ${name}`);
    }
    if (bytes.length < 16 || bytes.length > 1024) {
      throw new PairingValidationError("invalid-pake-evidence", `${name} length out of range`);
    }
    return value;
  }
  function normalizedPakeEvidence(pake) {
    return {
      initiatorShare: evidenceValue(pake.initiatorShare, "initiator share"),
      responderShare: evidenceValue(pake.responderShare, "responder share"),
      initiatorConfirmation: evidenceValue(pake.initiatorConfirmation, "initiator confirmation"),
      responderConfirmation: evidenceValue(pake.responderConfirmation, "responder confirmation")
    };
  }
  function canonicalPairingTranscript(input) {
    const pake = normalizedPakeEvidence(input.pake);
    const offerBinding = requireChannelBinding(input.offer.channelBinding);
    const responseBinding = requireChannelBinding(input.response.channelBinding);
    assertMatchingChannelBinding(offerBinding, responseBinding);
    const canonical = {
      domain: AD_PAIR_TRANSCRIPT_DOMAIN,
      protocol: input.offer.protocol,
      version: input.offer.version,
      channelBinding: offerBinding,
      offer: canonicalPayload(input.offer),
      response: canonicalPayload(input.response),
      pake: {
        initiatorShare: pake.initiatorShare,
        responderShare: pake.responderShare,
        initiatorConfirmation: pake.initiatorConfirmation,
        responderConfirmation: pake.responderConfirmation
      }
    };
    return concatBytes(utf8(`${AD_PAIR_TRANSCRIPT_DOMAIN}
`), utf8(JSON.stringify(canonical)));
  }
  async function verifyPairingTranscriptSignature(verifier, transcript, signature) {
    if (signature.length === 0) return false;
    try {
      return await verifier.verify(transcript, signature);
    } catch {
      return false;
    }
  }
  async function computePairingTranscriptHash(input, subtle = crypto.subtle) {
    return sha256(canonicalPairingTranscript(input), subtle);
  }
  async function deriveShortAuthenticationString(transcriptHash, subtle = crypto.subtle) {
    const digest = await sha256(
      concatBytes(utf8(`${AD_PAIR_SAS_DOMAIN}
`), transcriptHash),
      subtle
    );
    const view = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
    return (view.getUint32(0, false) % 1e6).toString().padStart(6, "0");
  }
  function assertTranscriptHash(expected, actual) {
    if (!bytesEqual(expected, actual)) {
      throw new PairingValidationError("transcript-mismatch", "pairing transcript mismatch");
    }
  }
  function combineRequestedCapabilities(offer, response) {
    return [.../* @__PURE__ */ new Set([...offer.capabilities, ...response.capabilities])].sort();
  }

  // src/identity/session-keys.ts
  var AD_PAIR_KEY_SCHEDULE_VERSION = 1;
  var AD_PAIR_KEY_SCHEDULE_DOMAIN = "AD-PAIR-1-KS";
  var AD_PAIR_SESSION_KEY_BYTES = 32;
  var KEY_LABELS = Object.freeze([
    { purpose: "initiator-to-responder", label: "i2r" },
    { purpose: "responder-to-initiator", label: "r2i" },
    { purpose: "transport", label: "transport" }
  ]);
  function keyInfo(label, channelBinding, transcriptHash) {
    return utf8(
      JSON.stringify({
        domain: AD_PAIR_KEY_SCHEDULE_DOMAIN,
        version: AD_PAIR_KEY_SCHEDULE_VERSION,
        label,
        channelBinding: {
          kind: channelBinding.kind,
          value: channelBinding.value
        },
        transcriptHash: bytesToHex(transcriptHash)
      })
    );
  }
  async function deriveAdPairSessionKeys(input) {
    if (input.pakeSharedSecret.length < 16 || input.pakeSharedSecret.length > 1024) {
      throw new PairingValidationError(
        "invalid-pake-evidence",
        "PAKE shared secret length out of range"
      );
    }
    if (input.transcriptHash.length !== 32) {
      throw new PairingValidationError(
        "transcript-mismatch",
        "AD-PAIR-1 transcript hash must be 32 bytes"
      );
    }
    const channelBinding = requireChannelBinding(input.channelBinding);
    const subtle = input.subtle ?? crypto.subtle;
    const material = await subtle.importKey(
      "raw",
      asBufferSource(input.pakeSharedSecret),
      "HKDF",
      false,
      ["deriveBits"]
    );
    const derived = /* @__PURE__ */ new Map();
    for (const { purpose, label } of KEY_LABELS) {
      const bits = await subtle.deriveBits(
        {
          name: "HKDF",
          hash: "SHA-256",
          salt: asBufferSource(input.transcriptHash),
          info: asBufferSource(keyInfo(label, channelBinding, input.transcriptHash))
        },
        material,
        AD_PAIR_SESSION_KEY_BYTES * 8
      );
      derived.set(purpose, {
        version: AD_PAIR_KEY_SCHEDULE_VERSION,
        purpose,
        algorithm: "HKDF-SHA256",
        label,
        bytes: new Uint8Array(bits)
      });
    }
    const initiatorToResponder = derived.get("initiator-to-responder");
    const responderToInitiator = derived.get("responder-to-initiator");
    const transport = derived.get("transport");
    if (!initiatorToResponder || !responderToInitiator || !transport) {
      throw new PairingValidationError("invalid-state", "AD-PAIR-1 key schedule incomplete");
    }
    return {
      version: AD_PAIR_KEY_SCHEDULE_VERSION,
      schedule: AD_PAIR_KEY_SCHEDULE_DOMAIN,
      channelBinding,
      transcriptHash: new Uint8Array(input.transcriptHash),
      initiatorToResponder,
      responderToInitiator,
      transport
    };
  }

  // src/identity/pairing.ts
  var PAIRING_GRANT_BOUNDARY = Object.freeze({
    trusted: true,
    workspaceOwnership: false,
    workspaceMembership: false,
    controllerRole: false,
    grantedCapabilities: Object.freeze([])
  });
  function parseRaw(raw, options) {
    return typeof raw === "string" ? parsePairingJson(raw, options) : validatePairingPayload(raw, options);
  }
  function sameBinding(left, right) {
    return left.kind === right.kind && left.value === right.value;
  }
  async function resolveVerifier(role, payload, verifier, subtle) {
    let publicKeySpki;
    try {
      publicKeySpki = base64UrlToBytes(payload.publicKey);
    } catch {
      throw new PairingValidationError("invalid-public-key", `${role} public key is invalid`);
    }
    const expectedDeviceId = await deriveDeviceId(publicKeySpki, subtle);
    if (expectedDeviceId !== payload.deviceId) {
      throw new PairingValidationError(
        "signature-device-mismatch",
        `${role} device id does not match its public key`
      );
    }
    if (verifier) {
      if (verifier.deviceId !== expectedDeviceId || !bytesEqual(new Uint8Array(verifier.publicKeySpki), publicKeySpki)) {
        throw new PairingValidationError(
          "signature-device-mismatch",
          `${role} verifier does not match the pairing payload`
        );
      }
      return verifier;
    }
    const algorithm = detectDeviceIdentityAlgorithm(publicKeySpki);
    if (!algorithm) {
      throw new PairingValidationError(
        "invalid-public-key",
        `${role} public key algorithm is unsupported`
      );
    }
    return createDeviceSignatureVerifier(publicKeySpki, algorithm, subtle);
  }
  function requireSignature(value, role) {
    if (!value || value.length === 0) {
      throw new PairingValidationError("missing-signature", `${role} signature is required`);
    }
    return value;
  }
  function decodePakeSharedSecret(value) {
    let bytes;
    try {
      bytes = base64UrlToBytes(value);
    } catch {
      throw new PairingValidationError("invalid-pake-evidence", "invalid PAKE shared secret");
    }
    if (bytes.length < 16 || bytes.length > 1024) {
      throw new PairingValidationError(
        "invalid-pake-evidence",
        "PAKE shared secret length out of range"
      );
    }
    return bytes;
  }
  function validatePakeExchange(value) {
    const evidence = normalizedPakeEvidence(value);
    decodePakeSharedSecret(value.sharedSecret);
    for (const confirmation of [
      evidence.initiatorConfirmation,
      evidence.responderConfirmation
    ]) {
      let bytes;
      try {
        bytes = base64UrlToBytes(confirmation);
      } catch {
        throw new PairingValidationError(
          "invalid-pake-evidence",
          "invalid PAKE confirmation"
        );
      }
      if (bytes.length !== 32) {
        throw new PairingValidationError(
          "invalid-pake-evidence",
          "PAKE confirmation must be 32 bytes"
        );
      }
    }
    return {
      ...evidence,
      sharedSecret: value.sharedSecret
    };
  }
  var AdPairSession = class {
    constructor(options) {
      this.currentState = "initial";
      this.offerPayload = null;
      this.responsePayload = null;
      this.options = options;
      this.now = options.now ?? Date.now;
      this.replayGuard = options.replayGuard ?? new NonceReplayGuard({ now: this.now });
    }
    get state() {
      return this.currentState;
    }
    get offer() {
      return this.offerPayload;
    }
    get response() {
      return this.responsePayload;
    }
    acceptOffer(raw) {
      if (this.currentState !== "initial") {
        throw new PairingValidationError("invalid-state", "pairing offer is not expected");
      }
      try {
        const offer = parseRaw(raw, {
          now: this.now(),
          expectedType: "offer",
          replayGuard: this.replayGuard
        });
        if (this.options.registry?.isRevoked(offer.deviceId)) {
          throw new PairingValidationError("revoked-device", "offer device has been revoked");
        }
        this.offerPayload = offer;
        this.currentState = "offer-accepted";
        return offer;
      } catch (error) {
        this.currentState = "failed";
        throw error;
      }
    }
    acceptResponse(raw) {
      if (this.currentState !== "offer-accepted" || !this.offerPayload) {
        throw new PairingValidationError("invalid-state", "pairing response is not expected");
      }
      try {
        const offer = this.offerPayload;
        const response = parseRaw(raw, {
          now: this.now(),
          expectedType: "response",
          replayGuard: this.replayGuard
        });
        if (response.replyTo !== offer.nonce) {
          throw new PairingValidationError("offer-nonce-mismatch", "response does not match offer");
        }
        if (!sameBinding(offer.channelBinding, response.channelBinding)) {
          throw new PairingValidationError(
            "channel-binding-mismatch",
            "pairing channel binding mismatch"
          );
        }
        if (this.options.registry?.isRevoked(response.deviceId)) {
          throw new PairingValidationError("revoked-device", "response device has been revoked");
        }
        this.responsePayload = response;
        this.currentState = "response-accepted";
        return response;
      } catch (error) {
        this.currentState = "failed";
        throw error;
      }
    }
    async finish(input) {
      if (this.currentState !== "response-accepted" || !this.offerPayload || !this.responsePayload) {
        throw new PairingValidationError("invalid-state", "pairing is not ready to finish");
      }
      try {
        const offer = this.offerPayload;
        const response = this.responsePayload;
        const subtle = this.options.subtle ?? crypto.subtle;
        if (this.options.registry?.isRevoked(offer.deviceId)) {
          throw new PairingValidationError("revoked-device", "offer device has been revoked");
        }
        if (this.options.registry?.isRevoked(response.deviceId)) {
          throw new PairingValidationError("revoked-device", "response device has been revoked");
        }
        const channelBinding = requireChannelBinding(offer.channelBinding);
        assertMatchingChannelBinding(channelBinding, requireChannelBinding(response.channelBinding));
        let pake;
        if (input.pakeExchange) {
          pake = validatePakeExchange(input.pakeExchange);
        } else if (this.options.pakeExchange) {
          pake = validatePakeExchange(this.options.pakeExchange);
        } else {
          if (!this.options.pake) {
            throw new PairingValidationError("invalid-state", "PAKE provider is required");
          }
          if (!input.secret || input.secret.length === 0) {
            throw new PairingValidationError("invalid-state", "pairing secret is required");
          }
          pake = await this.options.pake.exchange({
            protocolVersion: offer.version,
            secret: input.secret,
            initiatorDeviceId: offer.deviceId,
            responderDeviceId: response.deviceId
          });
        }
        const transcriptInput = { offer, response, pake };
        const transcript = canonicalPairingTranscript(transcriptInput);
        const transcriptHash = await computePairingTranscriptHash(transcriptInput, subtle);
        if (input.expectedTranscriptHash) {
          assertTranscriptHash(input.expectedTranscriptHash, transcriptHash);
        }
        const initiatorVerifier = await resolveVerifier(
          "initiator",
          offer,
          this.options.initiatorVerifier,
          subtle
        );
        const responderVerifier = await resolveVerifier(
          "responder",
          response,
          this.options.responderVerifier,
          subtle
        );
        const initiatorSignature = requireSignature(input.initiatorSignature, "initiator");
        const responderSignature = requireSignature(input.responderSignature, "responder");
        if (!await verifyPairingTranscriptSignature(
          initiatorVerifier,
          transcript,
          initiatorSignature
        )) {
          throw new PairingValidationError(
            "invalid-signature",
            "initiator transcript signature is invalid"
          );
        }
        if (!await verifyPairingTranscriptSignature(
          responderVerifier,
          transcript,
          responderSignature
        )) {
          throw new PairingValidationError(
            "invalid-signature",
            "responder transcript signature is invalid"
          );
        }
        const shortAuthenticationString = await deriveShortAuthenticationString(
          transcriptHash,
          subtle
        );
        const requestedCapabilities = Object.freeze(
          combineRequestedCapabilities(offer, response)
        );
        const sessionKeys = await deriveAdPairSessionKeys({
          pakeSharedSecret: decodePakeSharedSecret(pake.sharedSecret),
          transcriptHash,
          channelBinding,
          subtle
        });
        this.currentState = "completed";
        return {
          state: "completed",
          offer,
          response,
          transcript,
          transcriptHash,
          shortAuthenticationString,
          channelBinding,
          requestedCapabilities,
          signatures: {
            initiator: new Uint8Array(initiatorSignature),
            responder: new Uint8Array(responderSignature)
          },
          sessionKeys,
          keyScheduleVersion: sessionKeys.version,
          grants: PAIRING_GRANT_BOUNDARY
        };
      } catch (error) {
        this.currentState = "failed";
        throw error;
      }
    }
  };

  // node_modules/@noble/hashes/_u64.js
  var fromNumH = (n) => n / 2 ** 32 | 0;
  var fromNumL = (n) => n >>> 0;
  function setU64FromNum(view, byteOffset, n, isLE2) {
    const h = fromNumH(n);
    const l = fromNumL(n);
    view.setUint32(byteOffset, isLE2 ? l : h, isLE2);
    view.setUint32(byteOffset + 4, isLE2 ? h : l, isLE2);
  }

  // node_modules/@noble/hashes/utils.js
  function isBytes(a) {
    return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array" && "BYTES_PER_ELEMENT" in a && a.BYTES_PER_ELEMENT === 1;
  }
  var atitle = (title) => title ? `"${title}" ` : "";
  function anumber(n, title = "") {
    if (typeof n !== "number")
      throw new TypeError(atitle(title) + "expected number, got " + typeof n);
    if (!Number.isSafeInteger(n) || n < 0)
      throw new RangeError(atitle(title) + "expected integer >= 0, got " + n);
    return n;
  }
  function abytes(value, length, title = "") {
    if (isBytes(value) && (length === void 0 || value.length === length))
      return value;
    if (length !== void 0)
      anumber(length, "length");
    const bytes = isBytes(value);
    const ofLen = length !== void 0 ? ` of length ${length}` : "";
    const got = bytes ? `length=${value.length}` : `type=${typeof value}`;
    const message2 = atitle(title) + "expected Uint8Array" + ofLen + ", got " + got;
    if (!bytes)
      throw new TypeError(message2);
    throw new RangeError(message2);
  }
  function ahash(h) {
    if (typeof h !== "function" || typeof h.create !== "function")
      throw new TypeError("expected hash wrapped by utils.createHasher");
    anumber(h.outputLen);
    anumber(h.blockLen);
    if (h.outputLen < 1 || h.blockLen < 1)
      throw new Error("hash blockLen / outputLen must be >= 1");
  }
  var aobject = (value, label) => {
    if (value === null || typeof value !== "object" || Array.isArray(value))
      throw new TypeError((label === "object" ? "" : `"${label}" `) + "expected object, got type=" + typeof value);
  };
  var aopts = (value, label) => {
    aobject(value, label);
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null)
      throw new TypeError(`"${label}" expected plain object`);
    if (Object.hasOwn(value, "__proto__"))
      throw new TypeError(`"${label}.__proto__" is not allowed`);
  };
  function aexists(instance, checkFinished = true) {
    if (instance.destroyed)
      throw new Error("hash was destroyed");
    if (checkFinished && instance.finished)
      throw new Error("digest() was already called");
  }
  function aoutput(out, instance) {
    abytes(out, void 0, "output");
    const min = instance.outputLen;
    if (!(out.length >= min)) {
      throw new RangeError('"output" expected length >= ' + min);
    }
  }
  function u32(arr) {
    return new Uint32Array(arr.buffer, arr.byteOffset, Math.floor(arr.byteLength / 4));
  }
  function clean(...arrays) {
    for (let i = 0; i < arrays.length; i++) {
      arrays[i].fill(0);
    }
  }
  function createView(arr) {
    return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
  }
  function rotr(word, shift) {
    return word << 32 - shift | word >>> shift;
  }
  function rotl(word, shift) {
    return word << shift | word >>> 32 - shift >>> 0;
  }
  var isLE = /* @__PURE__ */ (() => new Uint8Array(new Uint32Array([287454020]).buffer)[0] === 68)();
  function byteSwap(word) {
    return word << 24 & 4278190080 | word << 8 & 16711680 | word >>> 8 & 65280 | word >>> 24 & 255;
  }
  function byteSwap32(arr) {
    for (let i = 0; i < arr.length; i++) {
      arr[i] = byteSwap(arr[i]);
    }
    return arr;
  }
  var swap32IfBE = isLE ? (u) => u : byteSwap32;
  var hasHexBuiltin = /* @__PURE__ */ (() => (
    // @ts-ignore
    typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function"
  ))();
  var hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
  function bytesToHex2(bytes) {
    abytes(bytes);
    if (hasHexBuiltin)
      return bytes.toHex();
    let hex = "";
    for (let i = 0; i < bytes.length; i++) {
      hex += hexes[bytes[i]];
    }
    return hex;
  }
  function asciiToBase16(ch) {
    return ch >= 48 && ch <= 57 ? ch - 48 : ch >= 65 && ch <= 70 ? ch - (65 - 10) : ch >= 97 && ch <= 102 ? ch - (97 - 10) : void 0;
  }
  function hexToBytes2(hex) {
    if (typeof hex !== "string")
      throw new TypeError("hex string expected, got " + typeof hex);
    if (hasHexBuiltin) {
      try {
        return Uint8Array.fromHex(hex);
      } catch (error) {
        if (error instanceof SyntaxError)
          throw new RangeError(error.message);
        throw error;
      }
    }
    const hl = hex.length;
    const al = hl / 2;
    if (hl % 2)
      throw new RangeError("hex string expected, got unpadded hex of length " + hl);
    const array = new Uint8Array(al);
    for (let ai = 0, hi = 0; ai < al; ai++, hi += 2) {
      const n1 = asciiToBase16(hex.charCodeAt(hi));
      const n2 = asciiToBase16(hex.charCodeAt(hi + 1));
      if (n1 === void 0 || n2 === void 0) {
        const char = hex[hi] + hex[hi + 1];
        throw new RangeError('hex string expected, got non-hex character "' + char + '" at index ' + hi);
      }
      array[ai] = n1 * 16 + n2;
    }
    return array;
  }
  function nextTick(onReject) {
    const host = globalThis;
    if (typeof host.scheduler?.yield === "function") {
      const promise = host.scheduler.yield();
      if (onReject)
        promise.catch(onReject);
      return promise;
    }
    return new Promise((resolve) => host.setTimeout(resolve, 0));
  }
  async function asyncLoop(iters, tick, cb, onReject) {
    anumber(iters, "iters");
    anumber(tick, "tick");
    if (typeof cb !== "function")
      throw new TypeError("callback must be a function");
    let ts = Date.now();
    for (let i = 0; i < iters; i++) {
      cb(i);
      const diff = Date.now() - ts;
      if (diff >= 0 && diff < tick)
        continue;
      await nextTick(onReject);
      ts = Date.now();
    }
  }
  function utf8ToBytes(str) {
    if (typeof str !== "string")
      throw new TypeError("string expected");
    const encoded = new TextEncoder().encode(str);
    try {
      return new Uint8Array(encoded);
    } finally {
      clean(encoded);
    }
  }
  function kdfInputToBytes(data, errorTitle = "") {
    if (typeof data === "string")
      return utf8ToBytes(data);
    return abytes(data, void 0, errorTitle);
  }
  function concatBytes2(...arrays) {
    let sum = 0;
    for (let i = 0; i < arrays.length; i++) {
      const a = arrays[i];
      abytes(a);
      sum += a.length;
    }
    const res = new Uint8Array(sum);
    for (let i = 0, pad = 0; i < arrays.length; i++) {
      const a = arrays[i];
      res.set(a, pad);
      pad += a.length;
    }
    return res;
  }
  function checkOpts(defaults, opts, title = "opts") {
    aopts(defaults, "defaults");
    if (opts !== void 0)
      aopts(opts, title);
    const merged = Object.assign(/* @__PURE__ */ Object.create(null), defaults, opts);
    return merged;
  }
  function createHasher(hashCons, info = {}) {
    if (typeof hashCons !== "function")
      throw new TypeError('"hashCons" expected function, got type=' + typeof hashCons);
    info = checkOpts({}, info, "info");
    const hashC = (msg, opts) => hashCons(opts).update(msg).digest();
    const tmp = hashCons(void 0);
    hashC.outputLen = tmp.outputLen;
    hashC.blockLen = tmp.blockLen;
    hashC.canXOF = tmp.canXOF;
    hashC.create = (opts) => hashCons(opts);
    Object.assign(hashC, info);
    return Object.freeze(hashC);
  }
  function randomBytes2(bytesLength = 32) {
    anumber(bytesLength, "bytesLength");
    const cr = typeof globalThis === "object" ? globalThis.crypto : null;
    if (typeof cr?.getRandomValues !== "function")
      throw new Error("crypto.getRandomValues must be defined");
    if (bytesLength > 65536)
      throw new RangeError(`"bytesLength" expected <= 65536, got ${bytesLength}`);
    return cr.getRandomValues(new Uint8Array(bytesLength));
  }
  var oidNist = (suffix) => ({
    // Current NIST hashAlgs suffixes used here fit in one DER subidentifier octet.
    // Larger suffix values would need base-128 OID encoding and a different length byte.
    oid: Uint8Array.from([6, 9, 96, 134, 72, 1, 101, 3, 4, 2, suffix])
  });

  // node_modules/@noble/hashes/_md.js
  function Chi(a, b, c) {
    return a & b ^ ~a & c;
  }
  function Maj(a, b, c) {
    return a & b ^ a & c ^ b & c;
  }
  var HashMD = class {
    blockLen;
    outputLen;
    canXOF = false;
    padOffset;
    isLE;
    // For partial updates less than block size
    buffer;
    view;
    finished = false;
    length = 0;
    pos = 0;
    destroyed = false;
    constructor(blockLen, outputLen, padOffset, isLE2) {
      this.blockLen = blockLen;
      this.outputLen = outputLen;
      this.padOffset = padOffset;
      this.isLE = isLE2;
      this.buffer = new Uint8Array(blockLen);
      this.view = createView(this.buffer);
    }
    update(data) {
      aexists(this);
      abytes(data);
      const { view, buffer, blockLen } = this;
      const len = data.length;
      let processed = false;
      for (let pos = 0; pos < len; ) {
        const take = Math.min(blockLen - this.pos, len - pos);
        if (take === blockLen) {
          const dataView = createView(data);
          for (; blockLen <= len - pos; pos += blockLen)
            this.process(dataView, pos);
          processed = true;
          continue;
        }
        buffer.set(pos === 0 && take === len ? data : data.subarray(pos, pos + take), this.pos);
        this.pos += take;
        pos += take;
        if (this.pos === blockLen) {
          this.process(view, 0);
          this.pos = 0;
          processed = true;
        }
      }
      this.length += data.length;
      if (processed)
        this.roundClean();
      return this;
    }
    digestInto(out) {
      aexists(this);
      aoutput(out, this);
      this.finished = true;
      const { buffer, view, blockLen, isLE: isLE2 } = this;
      let { pos } = this;
      buffer[pos++] = 128;
      buffer.fill(0, pos);
      if (this.padOffset > blockLen - pos) {
        this.process(view, 0);
        buffer.fill(0);
      }
      setU64FromNum(view, blockLen - 8, this.length * 8, isLE2);
      this.process(view, 0);
      this.roundClean();
      const oview = out === buffer ? view : createView(out);
      const len = this.outputLen;
      const outLen = len / 4;
      const state = this.get();
      if (len % 4 || outLen > state.length)
        throw new Error("invalid outputLen");
      for (let i = 0; i < outLen; i++)
        oview.setUint32(4 * i, state[i], isLE2);
    }
    digest() {
      const { buffer, outputLen } = this;
      this.digestInto(buffer);
      const res = buffer.slice(0, outputLen);
      this.destroy();
      return res;
    }
    _cloneIntoMeta(to) {
      const { buffer, length, finished, destroyed, pos } = this;
      to.destroyed = destroyed;
      to.finished = finished;
      to.length = length;
      to.pos = pos;
      if (pos)
        to.buffer.set(buffer);
      return to;
    }
    clone() {
      return this._cloneInto();
    }
  };
  var SHA256_IV = /* @__PURE__ */ Uint32Array.from([
    1779033703,
    3144134277,
    1013904242,
    2773480762,
    1359893119,
    2600822924,
    528734635,
    1541459225
  ]);

  // node_modules/@noble/hashes/sha2.js
  var SHA256_K = /* @__PURE__ */ Uint32Array.from([
    1116352408,
    1899447441,
    3049323471,
    3921009573,
    961987163,
    1508970993,
    2453635748,
    2870763221,
    3624381080,
    310598401,
    607225278,
    1426881987,
    1925078388,
    2162078206,
    2614888103,
    3248222580,
    3835390401,
    4022224774,
    264347078,
    604807628,
    770255983,
    1249150122,
    1555081692,
    1996064986,
    2554220882,
    2821834349,
    2952996808,
    3210313671,
    3336571891,
    3584528711,
    113926993,
    338241895,
    666307205,
    773529912,
    1294757372,
    1396182291,
    1695183700,
    1986661051,
    2177026350,
    2456956037,
    2730485921,
    2820302411,
    3259730800,
    3345764771,
    3516065817,
    3600352804,
    4094571909,
    275423344,
    430227734,
    506948616,
    659060556,
    883997877,
    958139571,
    1322822218,
    1537002063,
    1747873779,
    1955562222,
    2024104815,
    2227730452,
    2361852424,
    2428436474,
    2756734187,
    3204031479,
    3329325298
  ]);
  var SHA256_W = /* @__PURE__ */ new Uint32Array(64);
  var SHA2_32B = class extends HashMD {
    // We cannot use array here since array allows indexing by variable
    // which means optimizer/compiler cannot use registers.
    // Numeric initializers matter: starting the fields as `undefined` changes
    // V8's field representation and makes sha256 3x slower (measured).
    A = 0;
    B = 0;
    C = 0;
    D = 0;
    E = 0;
    F = 0;
    G = 0;
    H = 0;
    constructor(outputLen, IV) {
      super(64, outputLen, 8, false);
      this.A = IV[0] | 0;
      this.B = IV[1] | 0;
      this.C = IV[2] | 0;
      this.D = IV[3] | 0;
      this.E = IV[4] | 0;
      this.F = IV[5] | 0;
      this.G = IV[6] | 0;
      this.H = IV[7] | 0;
    }
    get() {
      const { A, B, C, D, E, F, G, H } = this;
      return [A, B, C, D, E, F, G, H];
    }
    // prettier-ignore
    set(A, B, C, D, E, F, G, H) {
      this.A = A | 0;
      this.B = B | 0;
      this.C = C | 0;
      this.D = D | 0;
      this.E = E | 0;
      this.F = F | 0;
      this.G = G | 0;
      this.H = H | 0;
    }
    _cloneInto(to) {
      (to ||= new this.constructor()).set(...this.get());
      return this._cloneIntoMeta(to);
    }
    process(view, offset) {
      for (let i = 0; i < 16; i++, offset += 4)
        SHA256_W[i] = view.getUint32(offset, false);
      for (let i = 16; i < 64; i++) {
        const W15 = SHA256_W[i - 15];
        const W2 = SHA256_W[i - 2];
        const s0 = rotr(W15, 7) ^ rotr(W15, 18) ^ W15 >>> 3;
        const s1 = rotr(W2, 17) ^ rotr(W2, 19) ^ W2 >>> 10;
        SHA256_W[i] = s1 + SHA256_W[i - 7] + s0 + SHA256_W[i - 16] | 0;
      }
      let { A, B, C, D, E, F, G, H } = this;
      for (let i = 0; i < 64; i++) {
        const sigma1 = rotr(E, 6) ^ rotr(E, 11) ^ rotr(E, 25);
        const T1 = H + sigma1 + Chi(E, F, G) + SHA256_K[i] + SHA256_W[i] | 0;
        const sigma0 = rotr(A, 2) ^ rotr(A, 13) ^ rotr(A, 22);
        const T2 = sigma0 + Maj(A, B, C) | 0;
        H = G;
        G = F;
        F = E;
        E = D + T1 | 0;
        D = C;
        C = B;
        B = A;
        A = T1 + T2 | 0;
      }
      A = A + this.A | 0;
      B = B + this.B | 0;
      C = C + this.C | 0;
      D = D + this.D | 0;
      E = E + this.E | 0;
      F = F + this.F | 0;
      G = G + this.G | 0;
      H = H + this.H | 0;
      this.set(A, B, C, D, E, F, G, H);
    }
    roundClean() {
      clean(SHA256_W);
    }
    destroy() {
      this.destroyed = true;
      this.set(0, 0, 0, 0, 0, 0, 0, 0);
      clean(this.buffer);
    }
  };
  var _SHA256 = class extends SHA2_32B {
    constructor() {
      super(32, SHA256_IV);
    }
  };
  var sha2562 = /* @__PURE__ */ createHasher(
    () => new _SHA256(),
    /* @__PURE__ */ oidNist(1)
  );

  // node_modules/@noble/curves/utils.js
  function aarray(item, title, inner = () => {
  }) {
    if (!Array.isArray(item))
      throw new TypeError(`"${title}" expected array, got type=${typeof item}`);
    for (let i = 0; i < item.length; i++)
      inner(item[i], `${title}[${i}]`);
    return item;
  }
  var abytes2 = (value, length, title) => abytes(value, length, title);
  var anumber2 = anumber;
  function astring(value, title = "") {
    if (typeof value !== "string") {
      const prefix = title && `"${title}" `;
      throw new TypeError(prefix + "expected string, got type=" + typeof value);
    }
    return value;
  }
  function aobject2(value, title = "object") {
    if (value === null || typeof value !== "object" || Array.isArray(value))
      throw new TypeError(title === "object" ? "expected valid options object" : `"${title}" expected object, got type=${typeof value}`);
    return value;
  }
  function afunction(value, title) {
    if (typeof value !== "function")
      throw new TypeError(`"${title}" is invalid: expected function, got ${typeof value}`);
    return value;
  }
  var bytesToHex3 = bytesToHex2;
  var concatBytes3 = (...arrays) => concatBytes2(...arrays);
  var hexToBytes3 = (hex) => hexToBytes2(hex);
  var isBytes2 = isBytes;
  var randomBytes3 = (bytesLength) => randomBytes2(bytesLength);
  var _0n = /* @__PURE__ */ BigInt(0);
  var _1n = /* @__PURE__ */ BigInt(1);
  var atitle2 = (title) => title ? `"${title}" ` : "";
  function abool(value, title = "") {
    if (typeof value !== "boolean")
      throw new TypeError(atitle2(title) + "expected boolean, got type=" + typeof value);
    return value;
  }
  function abignumber(n) {
    if (typeof n === "bigint") {
      if (!isPosBig(n))
        throw new RangeError("positive bigint expected, got " + n);
    } else
      anumber2(n);
    return n;
  }
  function asafenumber(value, title = "") {
    if (typeof value !== "number") {
      const prefix = title && `"${title}" `;
      throw new TypeError(prefix + "expected number, got type=" + typeof value);
    }
    if (!Number.isSafeInteger(value)) {
      const prefix = title && `"${title}" `;
      throw new RangeError(prefix + "expected safe integer, got " + value);
    }
  }
  function numberToHexUnpadded(num) {
    const hex = abignumber(num).toString(16);
    return hex.length & 1 ? "0" + hex : hex;
  }
  function hexToNumber(hex) {
    if (typeof hex !== "string")
      throw new TypeError("hex string expected, got " + typeof hex);
    return hex === "" ? _0n : BigInt("0x" + hex);
  }
  function bytesToNumberBE(bytes) {
    return hexToNumber(bytesToHex2(bytes));
  }
  function bytesToNumberLE(bytes) {
    return hexToNumber(bytesToHex2(copyBytes(abytes(bytes)).reverse()));
  }
  function numberToBytesBE(n, len) {
    anumber(len);
    if (len === 0)
      throw new Error("zero output length is invalid");
    n = abignumber(n);
    const expectedLen = len * 2;
    const hex = n.toString(16);
    if (hex.length > expectedLen)
      throw new RangeError("number is too large");
    return hexToBytes2(hex.padStart(expectedLen, "0"));
  }
  function numberToBytesLE(n, len) {
    return numberToBytesBE(n, len).reverse();
  }
  function copyBytes(bytes) {
    return Uint8Array.from(abytes2(bytes));
  }
  function isPosBig(n) {
    return typeof n === "bigint" && _0n <= n;
  }
  function inRange(n, min, max) {
    return isPosBig(n) && isPosBig(min) && isPosBig(max) && min <= n && n < max;
  }
  function aInRange(title, n, min, max) {
    if (!inRange(n, min, max))
      throw new RangeError("expected valid " + title + ": " + min + " <= n < " + max + ", got " + n);
  }
  function bitLen(n) {
    if (n < _0n)
      throw new Error("expected non-negative bigint, got " + n);
    return n === _0n ? 0 : n.toString(2).length;
  }
  var bitMask = (n) => {
    asafenumber(n, "n");
    return (_1n << BigInt(n)) - _1n;
  };
  function createHmacDrbg(hashLen, qByteLen, hmacFn) {
    anumber(hashLen, "hashLen");
    anumber(qByteLen, "qByteLen");
    if (typeof hmacFn !== "function")
      throw new TypeError("hmacFn must be a function");
    const u8n = (len) => new Uint8Array(len);
    const NULL = Uint8Array.of();
    const byte0 = Uint8Array.of(0);
    const byte1 = Uint8Array.of(1);
    const _maxDrbgIters = 1e3;
    let v = u8n(hashLen);
    let k = u8n(hashLen);
    let i = 0;
    const reset = () => {
      v.fill(1);
      k.fill(0);
      i = 0;
    };
    const h = (...msgs) => hmacFn(k, concatBytes3(v, ...msgs));
    const reseed = (seed = NULL) => {
      k = h(byte0, seed);
      v = h();
      if (seed.length === 0)
        return;
      k = h(byte1, seed);
      v = h();
    };
    const gen = () => {
      if (i++ >= _maxDrbgIters)
        throw new Error("drbg: tried max amount of iterations");
      let len = 0;
      const out = [];
      while (len < qByteLen) {
        v = h();
        const sl = v.slice();
        out.push(sl);
        len += v.length;
      }
      return concatBytes3(...out);
    };
    const genUntil = (seed, pred) => {
      reset();
      reseed(seed);
      let res = void 0;
      while ((res = pred(gen())) === void 0)
        reseed();
      reset();
      return res;
    };
    return genUntil;
  }
  function validateObject(object, fields = {}, optFields = {}, title = "object") {
    aobject2(object, title);
    aobject2(fields, "fields");
    aobject2(optFields, "optFields");
    function checkField(fieldName, expectedType, isOpt) {
      const label = title === "object" ? `param "${String(fieldName)}"` : `"${title}.${String(fieldName)}"`;
      const val = object[fieldName];
      if (!Object.hasOwn(object, fieldName) && (isOpt ? val !== void 0 : expectedType !== "function")) {
        throw new TypeError(`${label} is invalid: expected own property`);
      }
      if (isOpt && val === void 0)
        return;
      const current = typeof val;
      if (current !== expectedType || val === null)
        throw new TypeError(`${label} is invalid: expected ${expectedType}, got ${current}`);
    }
    const iter = (f, isOpt) => Object.entries(f).forEach(([k, v]) => checkField(k, v, isOpt));
    iter(fields, false);
    iter(optFields, true);
  }

  // node_modules/@noble/curves/abstract/modular.js
  var _0n2 = /* @__PURE__ */ BigInt(0);
  var _1n2 = /* @__PURE__ */ BigInt(1);
  var _2n = /* @__PURE__ */ BigInt(2);
  var _3n = /* @__PURE__ */ BigInt(3);
  var _4n = /* @__PURE__ */ BigInt(4);
  var _5n = /* @__PURE__ */ BigInt(5);
  var _7n = /* @__PURE__ */ BigInt(7);
  var _8n = /* @__PURE__ */ BigInt(8);
  var _9n = /* @__PURE__ */ BigInt(9);
  var _15n = /* @__PURE__ */ BigInt(15);
  var _16n = /* @__PURE__ */ BigInt(16);
  var POW_WINDOWED_MIN = /* @__PURE__ */ BigInt("0x10000000000000000");
  function mod(a, b) {
    if (b <= _0n2)
      throw new Error("mod: expected positive modulus, got " + b);
    const result = a % b;
    return result >= _0n2 ? result : b + result;
  }
  function pow(num, power, modulo) {
    if (modulo <= _1n2)
      throw new Error("pow: expected modulus > 1, got " + modulo);
    if (typeof power !== "bigint")
      throw new TypeError("invalid exponent: expected bigint, got " + typeof power);
    if (power < _0n2)
      throw new Error("invalid exponent, negatives unsupported");
    if (power === _0n2)
      return _1n2;
    if (power === _1n2)
      return num;
    let d = num % modulo;
    if (d < _0n2)
      d += modulo;
    if (power < POW_WINDOWED_MIN) {
      let p2 = _1n2;
      while (power > _0n2) {
        if (power & _1n2)
          p2 = p2 * d % modulo;
        d = d * d % modulo;
        power >>= _1n2;
      }
      return p2;
    }
    const digits = [];
    while (power > _0n2) {
      digits.push(Number(power & _15n));
      power >>= _4n;
    }
    const table = new Array(16);
    table[0] = _1n2;
    table[1] = d;
    for (let i = 2; i < 16; i++)
      table[i] = table[i - 1] * d % modulo;
    let p = table[digits[digits.length - 1]];
    for (let w = digits.length - 2; w >= 0; w--) {
      p = p * p % modulo;
      p = p * p % modulo;
      p = p * p % modulo;
      p = p * p % modulo;
      const digit = digits[w];
      if (digit !== 0)
        p = p * table[digit] % modulo;
    }
    return p;
  }
  function invert(number, modulo) {
    if (number === _0n2)
      throw new Error("invert: expected non-zero number");
    if (modulo <= _1n2)
      throw new Error("invert: expected modulus > 1, got " + modulo);
    let a = mod(number, modulo);
    let b = modulo;
    let x = _0n2, u = _1n2;
    while (a !== _0n2) {
      const q = b / a;
      const r = b - a * q;
      const m = x - u * q;
      b = a, a = r, x = u, u = m;
    }
    const gcd = b;
    if (gcd !== _1n2)
      throw new Error("invert: does not exist");
    return mod(x, modulo);
  }
  function invertCt(a, prime) {
    if (prime <= _1n2)
      throw new Error("invertCt: expected prime modulus > 1, got " + prime);
    const an = mod(a, prime);
    if (an === _0n2)
      throw new Error("invertCt: expected non-zero number");
    const inverse = pow(an, prime - _2n, prime);
    if (mod(an * inverse, prime) !== _1n2)
      throw new Error("invertCt: does not exist");
    return inverse;
  }
  function assertIsSquare(Fp, root, n) {
    const F = Fp;
    if (!F.eql(F.sqr(root), n))
      throw new Error("Cannot find square root");
  }
  function aoddModulus(order, fnName) {
    if ((order & _1n2) === _0n2)
      throw new Error(fnName + ": expected odd modulus, got " + order);
  }
  function sqrt3mod4(Fp, n) {
    const F = Fp;
    const p1div4 = (F.ORDER + _1n2) / _4n;
    const root = F.pow(n, p1div4);
    assertIsSquare(F, root, n);
    return root;
  }
  function sqrt5mod8(Fp, n) {
    const F = Fp;
    const p5div8 = (F.ORDER - _5n) / _8n;
    const n2 = F.mul(n, _2n);
    const v = F.pow(n2, p5div8);
    const nv = F.mul(n, v);
    const i = F.mul(F.mul(nv, _2n), v);
    const root = F.mul(nv, F.sub(i, F.ONE));
    assertIsSquare(F, root, n);
    return root;
  }
  function sqrt9mod16(P) {
    const Fp_ = Field(P);
    const tn = tonelliShanks(P);
    const c1 = tn(Fp_, Fp_.neg(Fp_.ONE));
    const c2 = tn(Fp_, c1);
    const c3 = tn(Fp_, Fp_.neg(c1));
    const c4 = (P + _7n) / _16n;
    return ((Fp, n) => {
      const F = Fp;
      let tv1 = F.pow(n, c4);
      let tv2 = F.mul(tv1, c1);
      const tv3 = F.mul(tv1, c2);
      const tv4 = F.mul(tv1, c3);
      const e1 = F.eql(F.sqr(tv2), n);
      const e2 = F.eql(F.sqr(tv3), n);
      tv1 = F.cmov(tv1, tv2, e1);
      tv2 = F.cmov(tv4, tv3, e2);
      const e3 = F.eql(F.sqr(tv2), n);
      const root = F.cmov(tv1, tv2, e3);
      assertIsSquare(F, root, n);
      return root;
    });
  }
  function tonelliShanks(P) {
    if (P < _3n)
      throw new Error("sqrt is not defined for small field");
    aoddModulus(P, "tonelliShanks");
    let Q = P - _1n2;
    let S = 0;
    while (Q % _2n === _0n2) {
      Q /= _2n;
      S++;
    }
    let Z = _2n;
    const _Fp = Field(P);
    while (FpLegendre(_Fp, Z) === 1) {
      if (Z++ > 1e3)
        throw new Error("Cannot find square root: probably non-prime P");
    }
    if (S === 1)
      return sqrt3mod4;
    let cc = _Fp.pow(Z, Q);
    const Q1div2 = (Q + _1n2) / _2n;
    return function tonelliSlow(Fp, n) {
      const F = Fp;
      if (F.is0(n))
        return n;
      if (FpLegendre(F, n) !== 1)
        throw new Error("Cannot find square root");
      let M = S;
      let c = F.mul(F.ONE, cc);
      let t = F.pow(n, Q);
      let R = F.pow(n, Q1div2);
      while (!F.eql(t, F.ONE)) {
        if (F.is0(t))
          throw new Error("Cannot find square root: probably non-prime P");
        let i = 1;
        let t_tmp = F.sqr(t);
        while (!F.eql(t_tmp, F.ONE)) {
          i++;
          t_tmp = F.sqr(t_tmp);
          if (i === M)
            throw new Error("Cannot find square root");
        }
        const exponent = _1n2 << BigInt(M - i - 1);
        const b = F.pow(c, exponent);
        M = i;
        c = F.sqr(b);
        t = F.mul(t, c);
        R = F.mul(R, b);
      }
      return R;
    };
  }
  function FpSqrt(P) {
    aoddModulus(P, "Fp.sqrt");
    if (P % _4n === _3n)
      return sqrt3mod4;
    if (P % _8n === _5n)
      return sqrt5mod8;
    if (P % _16n === _9n)
      return sqrt9mod16(P);
    return tonelliShanks(P);
  }
  var FIELD_FIELDS = [
    "create",
    "isValid",
    "is0",
    "neg",
    "inv",
    "sqrt",
    "sqr",
    "eql",
    "add",
    "sub",
    "mul",
    "pow",
    "div",
    "addN",
    "subN",
    "mulN",
    "sqrN"
  ];
  function validateField(field) {
    aobject2(field, "field");
    if (typeof field.ORDER !== "bigint")
      throw new TypeError('param "ORDER" is invalid: expected bigint, got ' + typeof field.ORDER);
    asafenumber(field.BYTES, "BYTES");
    asafenumber(field.BITS, "BITS");
    for (const name of FIELD_FIELDS)
      afunction(field[name], "field." + name);
    if (field.BYTES < 1 || field.BITS < 1)
      throw new Error("invalid field: expected BYTES/BITS > 0");
    if (field.ORDER <= _1n2)
      throw new Error("invalid field: expected ORDER > 1, got " + field.ORDER);
    return field;
  }
  function FpInvertBatch(Fp, nums, passZero = false) {
    validateField(Fp);
    aarray(nums, "nums");
    abool(passZero, "passZero");
    const F = Fp;
    const inverted = new Array(nums.length).fill(passZero ? F.ZERO : void 0);
    const multipliedAcc = nums.reduce((acc, num, i) => {
      if (F.is0(num))
        return acc;
      inverted[i] = acc;
      return F.mul(acc, num);
    }, F.ONE);
    const invertedAcc = F.inv(multipliedAcc);
    nums.reduceRight((acc, num, i) => {
      if (F.is0(num))
        return acc;
      inverted[i] = F.mul(acc, inverted[i]);
      return F.mul(acc, num);
    }, invertedAcc);
    return inverted;
  }
  function FpLegendre(Fp, n) {
    validateField(Fp);
    const F = Fp;
    aoddModulus(F.ORDER, "FpLegendre");
    const p1mod2 = (F.ORDER - _1n2) / _2n;
    const powered = F.pow(n, p1mod2);
    const yes = F.eql(powered, F.ONE);
    const zero = F.eql(powered, F.ZERO);
    const no = F.eql(powered, F.neg(F.ONE));
    if (!yes && !zero && !no)
      throw new Error("invalid Legendre symbol result");
    return yes ? 1 : zero ? 0 : -1;
  }
  function nLength(n, nBitLength) {
    if (nBitLength !== void 0)
      anumber2(nBitLength);
    if (n <= _0n2)
      throw new Error("invalid n length: expected positive n, got " + n);
    if (nBitLength !== void 0 && nBitLength < 1)
      throw new Error("invalid n length: expected positive bit length, got " + nBitLength);
    const bits = bitLen(n);
    if (nBitLength !== void 0 && nBitLength < bits)
      throw new Error(`invalid n length: expected nBitLength (${nBitLength}) >= bitLen(n) (${bits})`);
    const _nBitLength = nBitLength !== void 0 ? nBitLength : bits;
    const nByteLength = Math.ceil(_nBitLength / 8);
    return { nBitLength: _nBitLength, nByteLength };
  }
  var FIELD_SQRT = /* @__PURE__ */ new WeakMap();
  var _Field = class {
    ORDER;
    BITS;
    BYTES;
    isLE;
    ZERO = _0n2;
    ONE = _1n2;
    _lengths;
    _mod;
    constructor(ORDER, opts = {}) {
      if (ORDER <= _1n2)
        throw new Error("invalid field: expected ORDER > 1, got " + ORDER);
      let _nbitLength = void 0;
      this.isLE = false;
      if (opts != null && typeof opts === "object") {
        if (typeof opts.BITS === "number")
          _nbitLength = opts.BITS;
        if (typeof opts.sqrt === "function")
          Object.defineProperty(this, "sqrt", { value: opts.sqrt, enumerable: true });
        if (typeof opts.isLE === "boolean")
          this.isLE = opts.isLE;
        if (opts.allowedLengths)
          this._lengths = Object.freeze(opts.allowedLengths.slice());
        if (typeof opts.modFromBytes === "boolean")
          this._mod = opts.modFromBytes;
      }
      const { nBitLength, nByteLength } = nLength(ORDER, _nbitLength);
      if (nByteLength > 2048)
        throw new Error("invalid field: expected ORDER of <= 2048 bytes");
      this.ORDER = ORDER;
      this.BITS = nBitLength;
      this.BYTES = nByteLength;
      Object.freeze(this);
    }
    create(num) {
      return mod(num, this.ORDER);
    }
    isValid(num) {
      if (typeof num !== "bigint")
        throw new TypeError("invalid field element: expected bigint, got " + typeof num);
      return _0n2 <= num && num < this.ORDER;
    }
    is0(num) {
      return num === _0n2;
    }
    // is valid and invertible
    isValidNot0(num) {
      return !this.is0(num) && this.isValid(num);
    }
    isOdd(num) {
      return (num & _1n2) === _1n2;
    }
    neg(num) {
      return mod(-num, this.ORDER);
    }
    eql(lhs, rhs) {
      return lhs === rhs;
    }
    sqr(num) {
      return mod(num * num, this.ORDER);
    }
    add(lhs, rhs) {
      return mod(lhs + rhs, this.ORDER);
    }
    sub(lhs, rhs) {
      return mod(lhs - rhs, this.ORDER);
    }
    mul(lhs, rhs) {
      return mod(lhs * rhs, this.ORDER);
    }
    pow(num, power) {
      return pow(num, power, this.ORDER);
    }
    div(lhs, rhs) {
      return mod(lhs * invert(rhs, this.ORDER), this.ORDER);
    }
    // Same as above, but doesn't normalize
    sqrN(num) {
      return num * num;
    }
    addN(lhs, rhs) {
      return lhs + rhs;
    }
    subN(lhs, rhs) {
      return lhs - rhs;
    }
    mulN(lhs, rhs) {
      return lhs * rhs;
    }
    inv(num) {
      return invert(num, this.ORDER);
    }
    sqrt(num) {
      let sqrt = FIELD_SQRT.get(this);
      if (!sqrt)
        FIELD_SQRT.set(this, sqrt = FpSqrt(this.ORDER));
      return sqrt(this, num);
    }
    toBytes(num) {
      return this.isLE ? numberToBytesLE(num, this.BYTES) : numberToBytesBE(num, this.BYTES);
    }
    fromBytes(bytes, skipValidation = false) {
      abytes2(bytes);
      const { _lengths: allowedLengths, BYTES, isLE: isLE2, ORDER, _mod: modFromBytes } = this;
      if (allowedLengths) {
        if (bytes.length < 1 || !allowedLengths.includes(bytes.length) || bytes.length > BYTES) {
          throw new Error("Field.fromBytes: expected " + allowedLengths + " bytes, got " + bytes.length);
        }
        const padded = new Uint8Array(BYTES);
        padded.set(bytes, isLE2 ? 0 : padded.length - bytes.length);
        bytes = padded;
      }
      if (bytes.length !== BYTES)
        throw new Error("Field.fromBytes: expected " + BYTES + " bytes, got " + bytes.length);
      let scalar = isLE2 ? bytesToNumberLE(bytes) : bytesToNumberBE(bytes);
      if (modFromBytes)
        scalar = mod(scalar, ORDER);
      if (!skipValidation) {
        if (!this.isValid(scalar))
          throw new Error("invalid field element: outside of range 0..ORDER");
      }
      return scalar;
    }
    // TODO: we don't need it here, move out to separate fn
    invertBatch(lst) {
      return FpInvertBatch(this, lst, true);
    }
    // We can't move this out because Fp6, Fp12 implement it
    // and it's unclear what to return in there.
    cmov(a, b, condition) {
      abool(condition, "condition");
      return condition ? b : a;
    }
  };
  function Field(ORDER, opts = {}) {
    Object.freeze(_Field.prototype);
    return new _Field(ORDER, opts);
  }
  function getFieldBytesLength(fieldOrder) {
    if (typeof fieldOrder !== "bigint")
      throw new Error("field order must be bigint");
    if (fieldOrder <= _1n2)
      throw new Error("field order must be greater than 1");
    const bitLength = bitLen(fieldOrder - _1n2);
    return Math.ceil(bitLength / 8);
  }
  function getMinHashLength(fieldOrder) {
    const length = getFieldBytesLength(fieldOrder);
    return length + Math.ceil(length / 2);
  }
  function mapHashToField(key, fieldOrder, isLE2 = false) {
    abytes2(key);
    const len = key.length;
    const fieldLen = getFieldBytesLength(fieldOrder);
    const minLen = Math.max(getMinHashLength(fieldOrder), 16);
    if (len < minLen || len > 1024)
      throw new Error("expected " + minLen + "-1024 bytes of input, got " + len);
    const num = isLE2 ? bytesToNumberLE(key) : bytesToNumberBE(key);
    const reduced = mod(num, fieldOrder - _1n2) + _1n2;
    return isLE2 ? numberToBytesLE(reduced, fieldLen) : numberToBytesBE(reduced, fieldLen);
  }

  // node_modules/@noble/curves/abstract/curve.js
  var _0n3 = /* @__PURE__ */ BigInt(0);
  var _1n3 = /* @__PURE__ */ BigInt(1);
  var _4n2 = /* @__PURE__ */ BigInt(4);
  var BLIND_BYTES = 16;
  var BLIND_BITS = 128;
  var FW_WINDOW = 5;
  var TABLE_BYTES_MAX = /* @__PURE__ */ (() => 2 ** 31)();
  function validatePointCons(Point) {
    const pc = Point;
    if (typeof pc !== "function")
      throw new TypeError('"Point" expected constructor, got type=' + typeof Point);
    afunction(pc.fromAffine, "Point.fromAffine");
    afunction(pc.fromBytes, "Point.fromBytes");
    afunction(pc.fromHex, "Point.fromHex");
    aobject2(pc.BASE, "Point.BASE");
    aobject2(pc.ZERO, "Point.ZERO");
    validateField(pc.Fp);
    validateField(pc.Fn);
  }
  function normalizeZ(c, points) {
    validatePointCons(c);
    validateMSMPoints(points, c);
    const invertedZs = FpInvertBatch(c.Fp, points.map((p) => p.Z));
    return points.map((p, i) => c.fromAffine(p.toAffine(invertedZs[i])));
  }
  function validateW(W, bits, min = 1) {
    if (!Number.isSafeInteger(W) || W < min || W > bits)
      throw new Error("invalid window size, expected [" + min + ".." + bits + "], got W=" + W);
  }
  function validateTableBytes(numPoints, fpBytes) {
    const bytes = numPoints * (4 * fpBytes + 128);
    if (bytes > TABLE_BYTES_MAX)
      throw new Error("invalid window size: table would need ~" + Math.ceil(bytes / 2 ** 20) + " MiB, max " + TABLE_BYTES_MAX / 2 ** 20 + " MiB");
  }
  function probeRandomBytes(randomBytes4, length) {
    if (randomBytes4 === void 0)
      return void 0;
    afunction(randomBytes4, "randomBytes");
    try {
      const probe = randomBytes4(length);
      if (!isBytes2(probe) || probe.length !== length)
        return void 0;
    } catch {
      return void 0;
    }
    return randomBytes4;
  }
  function validateMSMPoints(points, c) {
    aarray(points, "points");
    points.forEach((p, i) => {
      if (!(p instanceof c))
        throw new Error("invalid point at index " + i);
    });
  }
  function validateMSMScalars(scalars, field, maxScalar) {
    if (!Array.isArray(scalars))
      throw new Error("array of scalars expected");
    scalars.forEach((s, i) => {
      const ok = maxScalar === void 0 ? field.isValid(s) : isPosBig(s) && s < maxScalar;
      if (!ok)
        throw new Error("invalid scalar at index " + i);
    });
  }
  var pointWindowSizes = /* @__PURE__ */ new WeakMap();
  function getWindowSize(P) {
    return pointWindowSizes.get(P) || 1;
  }
  function oddMultiples(p, size) {
    const dbl = p.double();
    const t = [p];
    for (let j = 1; j < size; j++)
      t.push(t[j - 1].add(dbl));
    return t;
  }
  function wnafDigits(n, W) {
    const size = 2 ** W;
    const half = size / 2;
    const mask = BigInt(size - 1);
    const d = [];
    while (n > _0n3) {
      let w = 0;
      if (n & _1n3) {
        w = Number(n & mask);
        if (w >= half)
          w -= size;
        n -= BigInt(w);
      }
      d.push(w);
      n >>= _1n3;
    }
    return d;
  }
  function signedWindowDigits(n, W, windows) {
    const size = 2 ** W;
    const half = size / 2;
    const mask = BigInt(size - 1);
    const shiftBy = BigInt(W);
    const d = [];
    for (let w = 0; w < windows; w++) {
      let v = Number(n & mask);
      n >>= shiftBy;
      if (v > half) {
        v -= size;
        n += _1n3;
      }
      d.push(v);
    }
    if (n !== _0n3)
      throw new Error("invalid wnaf");
    return d;
  }
  function wnafWalk(zero, tables, digits) {
    let max = 0;
    for (const d of digits)
      max = Math.max(max, d.length);
    let acc = zero;
    for (let bit = max - 1; bit >= 0; bit--) {
      if (bit !== max - 1)
        acc = acc.double();
      for (let i = 0; i < digits.length; i++) {
        const w = digits[i][bit];
        if (w) {
          const item = tables[i][Math.abs(w) - 1 >> 1];
          acc = acc.add(w < 0 ? item.negate() : item);
        }
      }
    }
    return acc;
  }
  var ScalarMultiplier = class {
    Point;
    BASE;
    ZERO;
    randomBytes;
    wnafPrecomputes = /* @__PURE__ */ new WeakMap();
    baseCanBeBlinded;
    bits;
    // Parametrized with a given Point class (not individual point)
    constructor(Point, randomBytes4) {
      validatePointCons(Point);
      this.randomBytes = probeRandomBytes(randomBytes4, BLIND_BYTES);
      this.Point = Point;
      this.BASE = Point.BASE;
      this.ZERO = Point.ZERO;
      this.bits = Point.Fn.BITS;
    }
    /**
     * Creates a signed fixed-window wNAF precomputation table: for every window w, the
     * multiples `[1..2^(W−1)]⋅2^(w⋅W)⋅P`, flattened. All doublings are baked into the table,
     * so cached multiplication is additions-only. `windows = ceil(bits/W) + 1`: the extra
     * window absorbs the final carry of signed-digit recoding.
     * For a 256-bit curve and W=6, the table is 44⋅32 = 1408 points.
     * @param point - Point instance
     * @param W - window size
     * @param bits - scalar bitlength the table must cover
     */
    buildWnafTable(point, W, bits) {
      const windows = Math.ceil(bits / W) + 1;
      const half = 2 ** (W - 1);
      const comp = [];
      let base = point;
      for (let w = 0; w < windows; w++) {
        let acc = base;
        for (let i = 0; i < half; i++) {
          comp.push(acc);
          acc = acc.add(base);
        }
        base = comp[comp.length - 1].double();
      }
      return { W, bits, windows, comp };
    }
    /**
     * Implements ec multiplication using precomputed signed fixed-window wNAF tables.
     * Constant-time: fixed window count with one table addition per window — zero digits feed
     * the fake accumulator — and no doublings; the lookup scans the whole window slice.
     * Scalar bounds are validated by the public entry points ({@link ScalarMultiplier.mulCT},
     * {@link ScalarMultiplier.mulCTBlinded}, {@link ScalarMultiplier.mulUnsafe});
     * signedWindowDigits throws if `n` exceeds the table.
     * @returns real and fake (for const-time) points
     */
    wnafCachedCT(precomputes, n) {
      const { W, windows, comp } = precomputes;
      const half = 2 ** (W - 1);
      const digits = signedWindowDigits(n, W, windows);
      let p = this.ZERO;
      let f = this.BASE;
      for (let w = 0; w < windows; w++) {
        const digit = digits[w];
        const start = w * half;
        const idx = Math.abs(digit) - 1;
        let sel = comp[start];
        for (let i = 1; i < half; i++)
          sel = i === idx ? comp[start + i] : sel;
        const neg = sel.negate();
        if (digit === 0)
          f = f.add(comp[start]);
        else
          p = p.add(digit < 0 ? neg : sel);
      }
      return { p, f };
    }
    // Cache key is point identity plus (W, bits); at most two entries exist per point (public-width
    // `Fn.BITS` and blinded `Fn.BITS + BLIND_BITS`). Callers must not reuse the same point with
    // incompatible `transform(...)` layouts and expect a separate cache entry.
    getWnafPrecomputes(W, point, bits, transform) {
      let entries = this.wnafPrecomputes.get(point);
      let comp = entries?.find((entry) => entry.W === W && entry.bits === bits);
      if (!comp) {
        comp = this.buildWnafTable(point, W, bits);
        if (typeof transform === "function")
          comp = { ...comp, comp: transform(comp.comp) };
        if (!entries) {
          entries = [];
          this.wnafPrecomputes.set(point, entries);
        }
        entries.push(comp);
      }
      return comp;
    }
    assertPoint(point) {
      if (!(point instanceof this.Point))
        throw new TypeError('"point" expected Point instance, got type=' + typeof point);
    }
    // Shared prologue of the constant-time entry points. Rejects scalar 0: in key/signature-style
    // callers a zero scalar means broken upstream plumbing, and concrete Points already reject it.
    // Uses inRange instead of Fn.isValidNot0: validateField() only certifies the arithmetic subset.
    validateMulInput(point, scalar) {
      this.assertPoint(point);
      if (!inRange(scalar, _1n3, this.Point.Fn.ORDER))
        throw new Error("invalid scalar");
    }
    // Constant-time dispatch shared by mulCT / mulCTBlinded. Un-precomputed points (W===1, e.g.
    // ECDH peer keys) skip building a throwaway cached table in favor of a small fixed-window
    // multiply. `n` must be < 2^bits.
    runCT(point, n, bits, transform) {
      const W = getWindowSize(point);
      if (W === 1)
        return this.fixedWindowCT(point, n, bits);
      return this.wnafCachedCT(this.getWnafPrecomputes(W, point, bits, transform), n);
    }
    mulCT(point, scalar, transform) {
      this.validateMulInput(point, scalar);
      return this.runCT(point, scalar, this.bits, transform);
    }
    mulCTBlinded(point, scalar, transform) {
      this.validateMulInput(point, scalar);
      if (this.randomBytes === void 0)
        throw new Error("randomBytes is required for scalar blinding");
      const bits = this.Point.Fn.BITS + BLIND_BITS;
      const blind = this.randomBytes(BLIND_BYTES);
      if (!isBytes2(blind) || blind.length !== BLIND_BYTES)
        throw new Error("randomBytes returned invalid byte array");
      blind[0] = blind[0] & 63 | 128;
      const n = scalar + bytesToNumberBE(blind) * this.Point.Fn.ORDER;
      return this.runCT(point, n, bits, transform);
    }
    /**
     * Constant-time multiplication `n*point` for an un-precomputed point, via a small fixed window.
     * A cached wNAF table only pays off when reused; a flat 2^FW_WINDOW table (`size-1` adds) is
     * far cheaper to build for a single use. The point-operation sequence is independent of `n`:
     * build the table, then per window exactly FW_WINDOW doublings, a data-oblivious scan over
     * every table entry, and one addition (adds the identity when the window digit is 0 — never
     * skipped).
     *
     * `n` must be `< 2^bits`. Assumes complete addition (adding the identity costs the same as any
     * add), which holds for the Weierstrass/Edwards point types used here. The table is left in
     * projective form (no normalizeZ): normalizing this small a table costs more than the
     * mixed-add savings it would buy for a single multiply.
     * @returns real point `p`; `f` duplicates it only to match {@link wnafCachedCT}'s return shape
     * (this path needs no fake accumulator — its op-count is already scalar-independent).
     */
    fixedWindowCT(point, n, bits) {
      const W = FW_WINDOW;
      const size = 1 << W;
      const mask = bitMask(W);
      const table = new Array(size);
      table[0] = this.ZERO;
      for (let i = 1; i < size; i++)
        table[i] = table[i - 1].add(point);
      const windows = Math.ceil(bits / W);
      let acc = this.ZERO;
      for (let window2 = windows - 1; window2 >= 0; window2--) {
        if (window2 !== windows - 1)
          for (let d = 0; d < W; d++)
            acc = acc.double();
        const digit = Number(n >> BigInt(window2 * W) & mask);
        let sel = table[0];
        for (let i = 1; i < size; i++)
          sel = i === digit ? table[i] : sel;
        acc = acc.add(sel);
      }
      return { p: acc, f: acc };
    }
    shouldBlind(point, cofactor) {
      if (this.randomBytes === void 0)
        return false;
      if (cofactor === _1n3)
        return true;
      if (point !== this.BASE)
        return false;
      if (this.baseCanBeBlinded === void 0)
        this.baseCanBeBlinded = this.mulUnsafe(this.BASE, this.Point.Fn.ORDER).is0();
      return this.baseCanBeBlinded;
    }
    mulSecret(point, scalar, cofactor, transform) {
      return this.shouldBlind(point, cofactor) ? this.mulCTBlinded(point, scalar, transform) : this.mulCT(point, scalar, transform);
    }
    mulUnsafe(point, scalar, transform) {
      this.assertPoint(point);
      if (!isPosBig(scalar))
        throw new Error("invalid scalar");
      const W = getWindowSize(point);
      if (W === 1 || scalar >= this.Point.Fn.ORDER)
        return mulAddUnsafe(this.Point, [point], [scalar], true);
      const precomputes = this.getWnafPrecomputes(W, point, this.bits, transform);
      return this.wnafCachedCT(precomputes, scalar).p;
    }
    // Remembers the window size used for precomputed wNAF multiplication of the given point
    // and drops any previously built tables. Usually only the base point is precomputed.
    // W=1 resets the point to the un-precomputed (table-less) paths.
    // W is additionally capped so tables stay under ~2 GiB ({@link TABLE_BYTES_MAX}).
    setWindowSize(point, W) {
      this.assertPoint(point);
      validateW(W, this.bits);
      const windows = Math.ceil((this.bits + BLIND_BITS) / W) + 1;
      validateTableBytes(windows * 2 ** (W - 1), this.Point.Fp.BYTES);
      pointWindowSizes.set(point, W);
      this.wnafPrecomputes.delete(point);
    }
    // True when a window size is set: tables themselves are built lazily on first multiply.
    hasWindowSize(point) {
      return getWindowSize(point) !== 1;
    }
  };
  function mulAddUnsafe(c, points, scalars, allowOversized = false) {
    validatePointCons(c);
    validateMSMPoints(points, c);
    abool(allowOversized, "allowOversized");
    validateMSMScalars(scalars, c.Fn, allowOversized ? c.Fn.ORDER ** _4n2 : void 0);
    if (points.length !== scalars.length)
      throw new Error("arrays of points and scalars must have equal length");
    const tables = points.map((p) => oddMultiples(p, 4));
    const digits = scalars.map((n) => wnafDigits(n, 4));
    return wnafWalk(c.ZERO, tables, digits);
  }
  function createField(order, field, isLE2) {
    if (field) {
      if (field.ORDER !== order)
        throw new Error("Field.ORDER must match order: Fp == p, Fn == n");
      validateField(field);
      return field;
    } else {
      return Field(order, { isLE: isLE2 });
    }
  }
  function createCurveFields(type, CURVE, curveOpts = {}, FpFnLE) {
    if (type !== "weierstrass" && type !== "edwards")
      throw new Error('expected curve type "weierstrass" or "edwards"');
    if (FpFnLE === void 0)
      FpFnLE = type === "edwards";
    if (!CURVE || typeof CURVE !== "object")
      throw new Error(`expected valid ${type} CURVE object`);
    validateObject(curveOpts);
    for (const p of ["p", "n", "h"]) {
      const val = CURVE[p];
      if (!(isPosBig(val) && val !== _0n3))
        throw new Error(`CURVE.${p} must be positive bigint`);
    }
    const Fp = createField(CURVE.p, curveOpts.Fp, FpFnLE);
    const Fn = createField(CURVE.n, curveOpts.Fn, FpFnLE);
    const _b = type === "weierstrass" ? "b" : "d";
    const params = ["Gx", "Gy", "a", _b];
    for (const p of params) {
      if (!Fp.isValid(CURVE[p]))
        throw new Error(`CURVE.${p} must be valid field element of CURVE.Fp`);
    }
    CURVE = Object.freeze(Object.assign({}, CURVE));
    return { CURVE, Fp, Fn };
  }
  function createKeygen(randomSecretKey, getPublicKey) {
    return function keygen(seed) {
      const secretKey = randomSecretKey(seed);
      return { secretKey, publicKey: getPublicKey(secretKey) };
    };
  }

  // node_modules/@noble/hashes/hmac.js
  var _HMAC = class {
    oHash;
    iHash;
    blockLen;
    outputLen;
    canXOF = false;
    finished = false;
    destroyed = false;
    constructor(hash, key) {
      ahash(hash);
      abytes(key, void 0, "key");
      this.iHash = hash.create();
      if (typeof this.iHash.update !== "function")
        throw new Error("expected Hash instance");
      this.blockLen = this.iHash.blockLen;
      this.outputLen = this.iHash.outputLen;
      const blockLen = this.blockLen;
      const pad = new Uint8Array(blockLen);
      pad.set(key.length > blockLen ? hash.create().update(key).digest() : key);
      for (let i = 0; i < pad.length; i++)
        pad[i] ^= 54;
      this.iHash.update(pad);
      this.oHash = hash.create();
      for (let i = 0; i < pad.length; i++)
        pad[i] ^= 54 ^ 92;
      this.oHash.update(pad);
      clean(pad);
    }
    update(buf) {
      aexists(this);
      this.iHash.update(buf);
      return this;
    }
    digestInto(out) {
      aexists(this);
      aoutput(out, this);
      this.finished = true;
      const buf = out.subarray(0, this.outputLen);
      this.iHash.digestInto(buf);
      this.oHash.update(buf);
      this.oHash.digestInto(buf);
      this.destroy();
    }
    digest() {
      const out = new Uint8Array(this.oHash.outputLen);
      this.digestInto(out);
      return out;
    }
    _cloneInto(to) {
      to ||= Object.create(Object.getPrototypeOf(this), {});
      const { oHash, iHash, finished, destroyed, blockLen, outputLen, canXOF } = this;
      to = to;
      to.finished = finished;
      to.destroyed = destroyed;
      to.blockLen = blockLen;
      to.outputLen = outputLen;
      to.canXOF = canXOF;
      to.oHash = oHash._cloneInto(to.oHash);
      to.iHash = iHash._cloneInto(to.iHash);
      return to;
    }
    clone() {
      return this._cloneInto();
    }
    destroy() {
      this.destroyed = true;
      this.oHash.destroy();
      this.iHash.destroy();
    }
  };
  var hmac = /* @__PURE__ */ (() => {
    const hmac_ = ((hash, key, message2) => new _HMAC(hash, key).update(message2).digest());
    hmac_.create = (hash, key) => new _HMAC(hash, key);
    return hmac_;
  })();

  // node_modules/@noble/curves/abstract/der.js
  var _0n4 = /* @__PURE__ */ BigInt(0);
  var DERErr = class extends Error {
    constructor(m = "") {
      super(m);
    }
  };
  var _DER = {
    // asn.1 DER encoding utils
    Err: DERErr,
    // Basic building block is TLV (Tag-Length-Value)
    _tlv: {
      encode: (tag, data) => {
        const { Err: E } = _DER;
        asafenumber(tag, "tag");
        if (tag < 0 || tag > 255)
          throw new E("tlv.encode: wrong tag");
        astring(data, "data");
        if (data.length & 1)
          throw new E("tlv.encode: unpadded data");
        const dataLen = data.length / 2;
        const len = numberToHexUnpadded(dataLen);
        if (len.length / 2 & 128)
          throw new E("tlv.encode: long form length too big");
        const lenLen = dataLen > 127 ? numberToHexUnpadded(len.length / 2 | 128) : "";
        const t = numberToHexUnpadded(tag);
        return t + lenLen + len + data;
      },
      // v - value, l - left bytes (unparsed)
      decode(tag, data) {
        const { Err: E } = _DER;
        data = abytes2(data, void 0, "DER data");
        let pos = 0;
        if (tag < 0 || tag > 255)
          throw new E("tlv.decode: wrong tag");
        if (data.length < 2 || data[pos++] !== tag)
          throw new E("tlv.decode: wrong tlv");
        const first = data[pos++];
        const isLong = !!(first & 128);
        let length = 0;
        if (!isLong)
          length = first;
        else {
          const lenLen = first & 127;
          if (!lenLen)
            throw new E("tlv.decode(long): indefinite length not supported");
          if (lenLen > 4)
            throw new E("tlv.decode(long): byte length is too big");
          const lengthBytes = data.subarray(pos, pos + lenLen);
          if (lengthBytes.length !== lenLen)
            throw new E("tlv.decode: length bytes not complete");
          if (lengthBytes[0] === 0)
            throw new E("tlv.decode(long): zero leftmost byte");
          for (const b of lengthBytes)
            length = length << 8 | b;
          pos += lenLen;
          if (length < 128)
            throw new E("tlv.decode(long): not minimal encoding");
        }
        const v = data.subarray(pos, pos + length);
        if (v.length !== length)
          throw new E("tlv.decode: wrong value length");
        return { v, l: data.subarray(pos + length) };
      }
    },
    // https://crypto.stackexchange.com/a/57734 Leftmost bit of first byte is 'negative' flag,
    // since we always use positive integers here. It must always be empty:
    // - add zero byte if exists
    // - if next byte doesn't have a flag, leading zero is not allowed (minimal encoding)
    _int: {
      encode(num) {
        const { Err: E } = _DER;
        abignumber(num);
        if (num < _0n4)
          throw new E("integer: negative integers are not allowed");
        let hex = numberToHexUnpadded(num);
        if (Number.parseInt(hex[0], 16) & 8)
          hex = "00" + hex;
        if (hex.length & 1)
          throw new E("unexpected DER parsing assertion: unpadded hex");
        return hex;
      },
      decode(data) {
        const { Err: E } = _DER;
        if (data.length < 1)
          throw new E("invalid signature integer: empty");
        if (data[0] & 128)
          throw new E("invalid signature integer: negative");
        if (data.length > 1 && data[0] === 0 && !(data[1] & 128))
          throw new E("invalid signature integer: unnecessary leading zero");
        return bytesToNumberBE(data);
      }
    },
    toSig(bytes, maxScalarBytes) {
      const { Err: E, _int: int, _tlv: tlv } = _DER;
      if (maxScalarBytes !== void 0) {
        asafenumber(maxScalarBytes, "maxScalarBytes");
        if (maxScalarBytes < 1)
          throw new E("invalid signature: maxScalarBytes must be positive");
      }
      const data = abytes2(bytes, void 0, "signature");
      const { v: seqBytes, l: seqLeftBytes } = tlv.decode(48, data);
      if (seqLeftBytes.length)
        throw new E("invalid signature: left bytes after parsing");
      const { v: rBytes, l: rLeftBytes } = tlv.decode(2, seqBytes);
      const { v: sBytes, l: sLeftBytes } = tlv.decode(2, rLeftBytes);
      if (sLeftBytes.length)
        throw new E("invalid signature: left bytes after parsing");
      if (maxScalarBytes !== void 0 && (rBytes.length > maxScalarBytes || sBytes.length > maxScalarBytes))
        throw new E("invalid signature: integer too large");
      return { r: int.decode(rBytes), s: int.decode(sBytes) };
    },
    hexFromSig(sig) {
      const { _tlv: tlv, _int: int } = _DER;
      validateObject(sig, { r: "bigint", s: "bigint" }, {}, "sig");
      const rs = tlv.encode(2, int.encode(sig.r));
      const ss = tlv.encode(2, int.encode(sig.s));
      const seq = rs + ss;
      return tlv.encode(48, seq);
    }
  };
  var DER = /* @__PURE__ */ (() => {
    Object.freeze(_DER._tlv);
    Object.freeze(_DER._int);
    return Object.freeze(_DER);
  })();

  // node_modules/@noble/curves/abstract/weierstrass.js
  var divNearest = (num, den) => (num + (num >= 0 ? den : -den) / _2n2) / den;
  function _splitEndoScalar(k, basis, n) {
    aInRange("scalar", k, _0n5, n);
    const [[a1, b1], [a2, b2]] = basis;
    const c1 = divNearest(b2 * k, n);
    const c2 = divNearest(-b1 * k, n);
    let k1 = k - c1 * a1 - c2 * a2;
    let k2 = -c1 * b1 - c2 * b2;
    const k1neg = k1 < _0n5;
    const k2neg = k2 < _0n5;
    if (k1neg)
      k1 = -k1;
    if (k2neg)
      k2 = -k2;
    const MAX_NUM = bitMask(Math.ceil(bitLen(n) / 2)) + _1n4;
    if (k1 < _0n5 || k1 >= MAX_NUM || k2 < _0n5 || k2 >= MAX_NUM) {
      throw new Error("splitScalar (endomorphism): failed for k");
    }
    return { k1neg, k1, k2neg, k2 };
  }
  function validateSigFormat(format) {
    if (!["compact", "recovered", "der"].includes(format))
      throw new Error('Signature format must be "compact", "recovered", or "der"');
    return format;
  }
  function validateSigOpts(opts, def) {
    validateObject(opts);
    const optsn = {};
    for (let optName of Object.keys(def)) {
      optsn[optName] = opts[optName] === void 0 ? def[optName] : opts[optName];
    }
    abool(optsn.lowS, "lowS");
    abool(optsn.prehash, "prehash");
    if (optsn.format !== void 0)
      validateSigFormat(optsn.format);
    return optsn;
  }
  var _0n5 = /* @__PURE__ */ BigInt(0);
  var _1n4 = /* @__PURE__ */ BigInt(1);
  var _2n2 = /* @__PURE__ */ BigInt(2);
  var _3n2 = /* @__PURE__ */ BigInt(3);
  var _4n3 = /* @__PURE__ */ BigInt(4);
  function weierstrass(params, extraOpts = {}) {
    const validated = createCurveFields("weierstrass", params, extraOpts);
    const Fp = validated.Fp;
    const Fn = validated.Fn;
    let CURVE = validated.CURVE;
    const { h: cofactor, n: CURVE_ORDER } = CURVE;
    validateObject(extraOpts, {}, {
      allowInfinityPoint: "boolean",
      clearCofactor: "function",
      isTorsionFree: "function",
      fromBytes: "function",
      toBytes: "function",
      endo: "object",
      randomBytes: "function"
    });
    const { endo: endoOpts, allowInfinityPoint, clearCofactor, isTorsionFree, fromBytes, toBytes } = extraOpts;
    const randomBytes4 = extraOpts.randomBytes === void 0 ? randomBytes3 : extraOpts.randomBytes;
    if (endoOpts) {
      if (!Fp.is0(CURVE.a) || typeof endoOpts.beta !== "bigint" || !Array.isArray(endoOpts.basises)) {
        throw new Error('invalid endo: expected "beta": bigint and "basises": array');
      }
    }
    const endo = endoOpts ? {
      beta: endoOpts.beta,
      basises: endoOpts.basises.map((basis) => [...basis])
    } : void 0;
    const lengths = getWLengths(Fp, Fn);
    function assertCompressionIsSupported() {
      if (!Fp.isOdd)
        throw new Error("compression is not supported: Field does not have .isOdd()");
    }
    function pointToBytes(_c, point, isCompressed) {
      if (point.is0()) {
        if (!allowInfinityPoint)
          throw new Error("bad point: ZERO");
        return Uint8Array.of(0);
      }
      const { x, y } = point.toAffine();
      const bx = Fp.toBytes(x);
      abool(isCompressed, "isCompressed");
      if (isCompressed) {
        assertCompressionIsSupported();
        const hasEvenY = !Fp.isOdd(y);
        return concatBytes3(pprefix(hasEvenY), bx);
      } else {
        return concatBytes3(Uint8Array.of(4), bx, Fp.toBytes(y));
      }
    }
    function pointFromBytes(bytes) {
      abytes2(bytes, void 0, "Point");
      const { publicKey: comp, publicKeyUncompressed: uncomp } = lengths;
      const length = bytes.length;
      const head = bytes[0];
      const tail = bytes.subarray(1);
      if (allowInfinityPoint && length === 1 && head === 0)
        return { x: Fp.ZERO, y: Fp.ZERO };
      if (length === comp && (head === 2 || head === 3)) {
        const x = Fp.fromBytes(tail);
        if (!Fp.isValid(x))
          throw new Error("bad point: is not on curve, wrong x");
        const y2 = weierstrassEquation(x);
        let y;
        try {
          y = Fp.sqrt(y2);
        } catch (sqrtError) {
          const err = sqrtError instanceof Error ? ": " + sqrtError.message : "";
          throw new Error("bad point: is not on curve, sqrt error" + err);
        }
        assertCompressionIsSupported();
        const evenY = Fp.isOdd(y);
        const evenH = (head & 1) === 1;
        if (evenH !== evenY)
          y = Fp.neg(y);
        return { x, y };
      } else if (length === uncomp && head === 4) {
        const L = Fp.BYTES;
        const x = Fp.fromBytes(tail.subarray(0, L));
        const y = Fp.fromBytes(tail.subarray(L, L * 2));
        if (!isValidXY(x, y))
          throw new Error("bad point: is not on curve");
        return { x, y };
      } else {
        throw new Error(`bad point: got length ${length}, expected compressed=${comp} or uncompressed=${uncomp}`);
      }
    }
    const encodePoint2 = toBytes === void 0 ? pointToBytes : toBytes;
    const decodePoint2 = fromBytes === void 0 ? pointFromBytes : fromBytes;
    const b3 = Fp.mul(CURVE.b, _3n2);
    const mulA = Fp.is0(CURVE.a) ? (_) => Fp.ZERO : (x) => Fp.mul(CURVE.a, x);
    function weierstrassEquation(x) {
      const x2 = Fp.sqr(x);
      const x3 = Fp.mul(x2, x);
      return Fp.add(Fp.add(x3, Fp.mul(x, CURVE.a)), CURVE.b);
    }
    function isValidXY(x, y) {
      const left = Fp.sqr(y);
      const right = weierstrassEquation(x);
      return Fp.eql(left, right);
    }
    if (!isValidXY(CURVE.Gx, CURVE.Gy))
      throw new Error("bad curve params: generator point");
    const _4a3 = Fp.mul(Fp.pow(CURVE.a, _3n2), _4n3);
    const _27b2 = Fp.mul(Fp.sqr(CURVE.b), BigInt(27));
    if (Fp.is0(Fp.add(_4a3, _27b2)))
      throw new Error("bad curve params: a or b");
    function acoord(title, n, banZero = false) {
      if (!Fp.isValid(n) || banZero && Fp.is0(n))
        throw new Error(`bad point coordinate ${title}`);
      return typeof n === "object" && n !== null ? Fp.create(n) : n;
    }
    function aprjpoint(other) {
      if (!(other instanceof Point))
        throw new Error("Weierstrass Point expected");
    }
    function splitEndoScalarN(k) {
      if (!endo || !endo.basises)
        throw new Error("no endo");
      return _splitEndoScalar(k, endo.basises, Fn.ORDER);
    }
    function pushWnafPair(points, scalars, p, k) {
      if (!Fn.isValid(k))
        throw new RangeError("invalid scalar: out of range");
      if (endo) {
        const { k1neg, k1, k2neg, k2 } = splitEndoScalarN(k);
        const psi = new Point(Fp.mul(p.X, endo.beta), p.Y, p.Z);
        points.push(k1neg ? p.negate() : p, k2neg ? psi.negate() : psi);
        scalars.push(k1, k2);
      } else {
        points.push(p);
        scalars.push(k);
      }
    }
    const validityCache = /* @__PURE__ */ new WeakSet();
    class Point {
      static BASE = new Point(CURVE.Gx, CURVE.Gy, Fp.ONE);
      static ZERO = new Point(Fp.ZERO, Fp.ONE, Fp.ZERO);
      static Fp = Fp;
      static Fn = Fn;
      X;
      Y;
      Z;
      /** Does NOT validate if the point is valid. Use `.assertValidity()`. */
      constructor(X, Y, Z) {
        this.X = acoord("x", X);
        this.Y = acoord("y", Y, true);
        this.Z = acoord("z", Z);
        Object.freeze(this);
      }
      static CURVE() {
        return CURVE;
      }
      /** Does NOT validate if the point is valid. Use `.assertValidity()`. */
      static fromAffine(p) {
        const { x, y } = p || {};
        if (!p || !Fp.isValid(x) || !Fp.isValid(y))
          throw new Error("invalid affine point");
        if (p instanceof Point)
          throw new Error("projective point not allowed");
        if (Fp.is0(x) && Fp.is0(y))
          return Point.ZERO;
        return new Point(x, y, Fp.ONE);
      }
      static fromBytes(bytes) {
        const P = Point.fromAffine(decodePoint2(abytes2(bytes, void 0, "point")));
        P.assertValidity();
        return P;
      }
      static fromHex(hex) {
        return Point.fromBytes(hexToBytes3(hex));
      }
      get x() {
        return this.toAffine().x;
      }
      get y() {
        return this.toAffine().y;
      }
      /**
       * @param isLazy - true will defer table computation until the first multiplication
       */
      precompute(windowSize = 6, isLazy = true) {
        wnaf.setWindowSize(this, windowSize);
        if (!isLazy)
          this.multiply(_3n2);
        return this;
      }
      // TODO: return `this`
      /** A point on curve is valid if it conforms to equation. */
      assertValidity() {
        const p = this;
        if (p.is0()) {
          if (allowInfinityPoint && Fp.is0(p.X) && Fp.eql(p.Y, Fp.ONE) && Fp.is0(p.Z))
            return;
          throw new Error("bad point: ZERO");
        }
        if (validityCache.has(p))
          return;
        const { x, y } = p.toAffine();
        if (!Fp.isValid(x) || !Fp.isValid(y))
          throw new Error("bad point: x or y not field elements");
        if (!isValidXY(x, y))
          throw new Error("bad point: equation left != right");
        if (!p.isTorsionFree())
          throw new Error("bad point: not in prime-order subgroup");
        validityCache.add(p);
      }
      hasEvenY() {
        const { y } = this.toAffine();
        if (!Fp.isOdd)
          throw new Error("Field doesn't support isOdd");
        return !Fp.isOdd(y);
      }
      /** Compare one point to another. */
      equals(other) {
        aprjpoint(other);
        const { X: X1, Y: Y1, Z: Z1 } = this;
        const { X: X2, Y: Y2, Z: Z2 } = other;
        const U1 = Fp.eql(Fp.mul(X1, Z2), Fp.mul(X2, Z1));
        const U2 = Fp.eql(Fp.mul(Y1, Z2), Fp.mul(Y2, Z1));
        return U1 && U2;
      }
      /** Flips point to one corresponding to (x, -y) in Affine coordinates. */
      negate() {
        return new Point(this.X, Fp.neg(this.Y), this.Z);
      }
      // Renes-Costello-Batina exception-free doubling formula.
      // There is 30% faster Jacobian formula, but it is not complete.
      // https://eprint.iacr.org/2015/1060, algorithm 3
      // Cost: 8M + 3S + 3*a + 2*b3 + 15add.
      double() {
        const { X: X1, Y: Y1, Z: Z1 } = this;
        let X3 = Fp.ZERO, Y3 = Fp.ZERO, Z3 = Fp.ZERO;
        let t0 = Fp.mul(X1, X1);
        let t1 = Fp.mul(Y1, Y1);
        let t2 = Fp.mul(Z1, Z1);
        let t3 = Fp.mul(X1, Y1);
        t3 = Fp.add(t3, t3);
        Z3 = Fp.mul(X1, Z1);
        Z3 = Fp.add(Z3, Z3);
        X3 = mulA(Z3);
        Y3 = Fp.mul(b3, t2);
        Y3 = Fp.add(X3, Y3);
        X3 = Fp.sub(t1, Y3);
        Y3 = Fp.add(t1, Y3);
        Y3 = Fp.mul(X3, Y3);
        X3 = Fp.mul(t3, X3);
        Z3 = Fp.mul(b3, Z3);
        t2 = mulA(t2);
        t3 = Fp.sub(t0, t2);
        t3 = mulA(t3);
        t3 = Fp.add(t3, Z3);
        Z3 = Fp.add(t0, t0);
        t0 = Fp.add(Z3, t0);
        t0 = Fp.add(t0, t2);
        t0 = Fp.mul(t0, t3);
        Y3 = Fp.add(Y3, t0);
        t2 = Fp.mul(Y1, Z1);
        t2 = Fp.add(t2, t2);
        t0 = Fp.mul(t2, t3);
        X3 = Fp.sub(X3, t0);
        Z3 = Fp.mul(t2, t1);
        Z3 = Fp.add(Z3, Z3);
        Z3 = Fp.add(Z3, Z3);
        return new Point(X3, Y3, Z3);
      }
      // Renes-Costello-Batina exception-free addition formula.
      // There is 30% faster Jacobian formula, but it is not complete.
      // https://eprint.iacr.org/2015/1060, algorithm 1
      // Cost: 12M + 0S + 3*a + 3*b3 + 23add.
      add(other) {
        aprjpoint(other);
        const { X: X1, Y: Y1, Z: Z1 } = this;
        const { X: X2, Y: Y2, Z: Z2 } = other;
        let X3 = Fp.ZERO, Y3 = Fp.ZERO, Z3 = Fp.ZERO;
        let t0 = Fp.mul(X1, X2);
        let t1 = Fp.mul(Y1, Y2);
        let t2 = Fp.mul(Z1, Z2);
        let t3 = Fp.add(X1, Y1);
        let t4 = Fp.add(X2, Y2);
        t3 = Fp.mul(t3, t4);
        t4 = Fp.add(t0, t1);
        t3 = Fp.sub(t3, t4);
        t4 = Fp.add(X1, Z1);
        let t5 = Fp.add(X2, Z2);
        t4 = Fp.mul(t4, t5);
        t5 = Fp.add(t0, t2);
        t4 = Fp.sub(t4, t5);
        t5 = Fp.add(Y1, Z1);
        X3 = Fp.add(Y2, Z2);
        t5 = Fp.mul(t5, X3);
        X3 = Fp.add(t1, t2);
        t5 = Fp.sub(t5, X3);
        Z3 = mulA(t4);
        X3 = Fp.mul(b3, t2);
        Z3 = Fp.add(X3, Z3);
        X3 = Fp.sub(t1, Z3);
        Z3 = Fp.add(t1, Z3);
        Y3 = Fp.mul(X3, Z3);
        t1 = Fp.add(t0, t0);
        t1 = Fp.add(t1, t0);
        t2 = mulA(t2);
        t4 = Fp.mul(b3, t4);
        t1 = Fp.add(t1, t2);
        t2 = Fp.sub(t0, t2);
        t2 = mulA(t2);
        t4 = Fp.add(t4, t2);
        t0 = Fp.mul(t1, t4);
        Y3 = Fp.add(Y3, t0);
        t0 = Fp.mul(t5, t4);
        X3 = Fp.mul(t3, X3);
        X3 = Fp.sub(X3, t0);
        t0 = Fp.mul(t3, t1);
        Z3 = Fp.mul(t5, Z3);
        Z3 = Fp.add(Z3, t0);
        return new Point(X3, Y3, Z3);
      }
      subtract(other) {
        aprjpoint(other);
        return this.add(other.negate());
      }
      is0() {
        return this.equals(Point.ZERO);
      }
      /**
       * Constant time multiplication.
       * Uses precomputed tables (signed fixed-window wNAF) when available.
       * Uses scalar blinding and avoids endomorphism splitting in the secret-scalar path.
       * @param scalar - by which the point would be multiplied
       * @returns New point
       */
      multiply(scalar) {
        if (!Fn.isValidNot0(scalar))
          throw new RangeError("invalid scalar: out of range");
        const { p, f } = wnaf.mulSecret(this, scalar, cofactor, normalize);
        return normalize([p, f])[0];
      }
      /**
       * Non-constant-time multiplication. Uses width-4 wNAF with GLV endomorphism splitting
       * when available (two half-width scalars sharing one halved doubling chain).
       * It's faster, but should only be used when you don't care about
       * an exposed secret key e.g. sig verification, which works over *public* keys.
       */
      multiplyUnsafe(scalar) {
        const p = this;
        const sc = scalar;
        if (!Fn.isValid(sc))
          throw new RangeError("invalid scalar: out of range");
        if (sc === _0n5 || p.is0())
          return Point.ZERO;
        if (sc === _1n4)
          return p;
        if (wnaf.hasWindowSize(this))
          return wnaf.mulUnsafe(p, sc, normalize);
        const points = [];
        const scalars = [];
        pushWnafPair(points, scalars, p, sc);
        return mulAddUnsafe(Point, points, scalars);
      }
      /**
       * Non-constant-time double-scalar multiplication `a⋅this + b⋅other` (Strauss–Shamir).
       * Both walks share one doubling chain via {@link mulAddUnsafe}, and GLV endomorphism
       * (when available) halves the chain again by splitting each scalar into two half-width
       * parts. Used by ECDSA verification and public-key recovery for `R = u1⋅G + u2⋅P`.
       * Only for public scalars.
       */
      mulAddUnsafe(a, other, b) {
        aprjpoint(other);
        const points = [];
        const scalars = [];
        pushWnafPair(points, scalars, this, a);
        pushWnafPair(points, scalars, other, b);
        return mulAddUnsafe(Point, points, scalars);
      }
      /**
       * Converts Projective point to affine (x, y) coordinates.
       * (X, Y, Z) ∋ (x=X/Z, y=Y/Z).
       * @param invertedZ - Z^-1 (inverted zero) - optional, precomputation is useful for invertBatch
       */
      toAffine(invertedZ) {
        const p = this;
        let iz = invertedZ;
        if (iz != null && !Fp.isValid(iz))
          throw new RangeError('"invertedZ" expected valid field element');
        const { X, Y, Z } = p;
        if (Fp.eql(Z, Fp.ONE))
          return { x: X, y: Y };
        const is0 = p.is0();
        if (iz == null)
          iz = is0 ? Fp.ONE : Fp.inv(Z);
        const x = Fp.mul(X, iz);
        const y = Fp.mul(Y, iz);
        const zz = Fp.mul(Z, iz);
        if (is0)
          return { x: Fp.ZERO, y: Fp.ZERO };
        if (!Fp.eql(zz, Fp.ONE))
          throw new Error("invZ was invalid");
        return { x, y };
      }
      /**
       * Checks whether Point is free of torsion elements (is in prime subgroup).
       * Always torsion-free for cofactor=1 curves.
       */
      isTorsionFree() {
        if (cofactor === _1n4)
          return true;
        if (isTorsionFree)
          return isTorsionFree(Point, this);
        return wnaf.mulUnsafe(this, CURVE_ORDER).is0();
      }
      clearCofactor() {
        if (cofactor === _1n4)
          return this;
        if (clearCofactor)
          return clearCofactor(Point, this);
        return this.multiplyUnsafe(cofactor);
      }
      isSmallOrder() {
        if (cofactor === _1n4)
          return this.is0();
        return this.clearCofactor().is0();
      }
      toBytes(isCompressed = true) {
        abool(isCompressed, "isCompressed");
        this.assertValidity();
        return encodePoint2(Point, this, isCompressed);
      }
      toHex(isCompressed = true) {
        return bytesToHex3(this.toBytes(isCompressed));
      }
      toString() {
        return `<Point ${this.is0() ? "ZERO" : this.toHex()}>`;
      }
    }
    const normalize = (points) => normalizeZ(Point, points);
    const wnaf = new ScalarMultiplier(Point, randomBytes4);
    if (wnaf.bits >= 6)
      Point.BASE.precompute(6);
    Object.freeze(Point.prototype);
    Object.freeze(Point);
    return Point;
  }
  function pprefix(hasEvenY) {
    return Uint8Array.of(hasEvenY ? 2 : 3);
  }
  function getWLengths(Fp, Fn) {
    return {
      secretKey: Fn.BYTES,
      publicKey: 1 + Fp.BYTES,
      publicKeyUncompressed: 1 + 2 * Fp.BYTES,
      publicKeyHasPrefix: true,
      // Raw compact `(r || s)` signature width; DER and recovered signatures use
      // different lengths outside this helper.
      signature: 2 * Fn.BYTES
    };
  }
  function ecdh(Point, ecdhOpts = {}) {
    validatePointCons(Point);
    const { Fn } = Point;
    const randomBytes_ = ecdhOpts.randomBytes === void 0 ? randomBytes3 : ecdhOpts.randomBytes;
    const lengths = Object.assign(getWLengths(Point.Fp, Fn), {
      seed: Math.max(getMinHashLength(Fn.ORDER), 16)
    });
    function isValidSecretKey(secretKey) {
      try {
        const num = Fn.fromBytes(secretKey);
        return Fn.isValidNot0(num);
      } catch (error) {
        return false;
      }
    }
    function isValidPublicKey(publicKey, isCompressed) {
      const { publicKey: comp, publicKeyUncompressed } = lengths;
      try {
        const l = publicKey.length;
        if (isCompressed === true && l !== comp)
          return false;
        if (isCompressed === false && l !== publicKeyUncompressed)
          return false;
        return !Point.fromBytes(publicKey).is0();
      } catch (error) {
        return false;
      }
    }
    function randomSecretKey(seed) {
      seed = seed === void 0 ? randomBytes_(lengths.seed) : seed;
      return mapHashToField(abytes2(seed, lengths.seed, "seed"), Fn.ORDER);
    }
    function getPublicKey(secretKey, isCompressed = true) {
      return Point.BASE.multiply(Fn.fromBytes(secretKey)).toBytes(isCompressed);
    }
    function isProbPub(item) {
      const { secretKey, publicKey, publicKeyUncompressed } = lengths;
      const allowedLengths = Fn._lengths;
      if (!isBytes2(item))
        return void 0;
      const l = abytes2(item, void 0, "key").length;
      const isPub = l === publicKey || l === publicKeyUncompressed;
      const isSec = l === secretKey || !!allowedLengths?.includes(l);
      if (isPub && isSec)
        return void 0;
      return isPub;
    }
    function getSharedSecret(secretKeyA, publicKeyB, isCompressed = true) {
      if (isProbPub(secretKeyA) === true)
        throw new Error("first arg must be private key");
      if (isProbPub(publicKeyB) === false)
        throw new Error("second arg must be public key");
      const s = Fn.fromBytes(secretKeyA);
      const b = Point.fromBytes(publicKeyB);
      if (b.is0())
        throw new Error("invalid public key: point at infinity");
      return b.multiply(s).toBytes(isCompressed);
    }
    const utils = {
      isValidSecretKey,
      isValidPublicKey,
      randomSecretKey
    };
    const keygen = createKeygen(randomSecretKey, getPublicKey);
    Object.freeze(utils);
    Object.freeze(lengths);
    return Object.freeze({ getPublicKey, getSharedSecret, keygen, Point, utils, lengths });
  }
  function ecdsa(Point, hash, ecdsaOpts = {}) {
    validatePointCons(Point);
    const hash_ = hash;
    ahash(hash_);
    validateObject(ecdsaOpts, {}, {
      hmac: "function",
      lowS: "boolean",
      randomBytes: "function",
      bits2int: "function",
      bits2int_modN: "function"
    });
    const opts = Object.assign({}, ecdsaOpts);
    const randomBytes4 = opts.randomBytes === void 0 ? randomBytes3 : opts.randomBytes;
    const hmac2 = opts.hmac === void 0 ? (key, msg) => hmac(hash_, key, msg) : opts.hmac;
    const { Fp, Fn } = Point;
    const { ORDER: CURVE_ORDER, BITS: fnBits } = Fn;
    const blindLength = getMinHashLength(CURVE_ORDER);
    const csprng = probeRandomBytes(randomBytes4, blindLength);
    const { keygen, getPublicKey, getSharedSecret, utils, lengths } = ecdh(Point, opts);
    const defaultSigOpts = {
      prehash: true,
      lowS: typeof opts.lowS === "boolean" ? opts.lowS : true,
      format: "compact",
      extraEntropy: false
    };
    const hasLargeRecoveryLifts = CURVE_ORDER * _2n2 + _1n4 < Fp.ORDER;
    function isBiggerThanHalfOrder(number) {
      const HALF = CURVE_ORDER >> _1n4;
      return number > HALF;
    }
    function validateRS(title, num) {
      if (!Fn.isValidNot0(num))
        throw new Error(`invalid signature ${title}: out of range 1..Point.Fn.ORDER`);
      return num;
    }
    function assertFieldSignIsSupported() {
      if (!Fp.isOdd)
        throw new Error("Field doesn't support isOdd");
    }
    function getRecoveryBit(x, y, r) {
      assertFieldSignIsSupported();
      return (x === r ? 0 : 2) | Number(Fp.isOdd(y));
    }
    function assertRecoverableCurve() {
      if (hasLargeRecoveryLifts)
        throw new Error('"recovered" sig type is not supported for cofactor >2 curves');
    }
    function validateSigLength(bytes, format) {
      validateSigFormat(format);
      const size = lengths.signature;
      const sizer = format === "compact" ? size : format === "recovered" ? size + 1 : void 0;
      return abytes2(bytes, sizer);
    }
    class Signature {
      r;
      s;
      recovery;
      constructor(r, s, recovery) {
        this.r = validateRS("r", r);
        this.s = validateRS("s", s);
        if (recovery != null) {
          assertRecoverableCurve();
          if (![0, 1, 2, 3].includes(recovery))
            throw new Error("invalid recovery id");
          this.recovery = recovery;
        }
        Object.freeze(this);
      }
      static fromBytes(bytes, format = defaultSigOpts.format) {
        validateSigLength(bytes, format);
        let recid;
        if (format === "der") {
          if (bytes.length > 2 * Fn.BYTES + 16)
            throw new DER.Err("invalid signature: DER signature too long");
          const { r: r2, s: s2 } = DER.toSig(abytes2(bytes), Fn.BYTES + 1);
          return new Signature(r2, s2);
        }
        if (format === "recovered") {
          recid = bytes[0];
          format = "compact";
          bytes = bytes.subarray(1);
        }
        const L = lengths.signature / 2;
        const r = bytes.subarray(0, L);
        const s = bytes.subarray(L, L * 2);
        return new Signature(Fn.fromBytes(r), Fn.fromBytes(s), recid);
      }
      static fromHex(hex, format) {
        return this.fromBytes(hexToBytes3(hex), format);
      }
      assertRecovery() {
        const { recovery } = this;
        if (recovery == null)
          throw new Error("invalid recovery id: must be present");
        return recovery;
      }
      addRecoveryBit(recovery) {
        return new Signature(this.r, this.s, recovery);
      }
      // Unlike the top-level helper below, this method expects a digest that has
      // already been hashed to the curve's message representative.
      recoverPublicKey(messageHash) {
        const { r, s } = this;
        const recovery = this.assertRecovery();
        const radj = recovery === 2 || recovery === 3 ? r + CURVE_ORDER : r;
        if (!Fp.isValid(radj))
          throw new Error("invalid recovery id: sig.r+curve.n != R.x");
        const x = Fp.toBytes(radj);
        const R = Point.fromBytes(concatBytes3(pprefix((recovery & 1) === 0), x));
        const ir = Fn.inv(radj);
        const h = bits2int_modN(abytes2(messageHash, void 0, "msgHash"));
        const u1 = Fn.create(-h * ir);
        const u2 = Fn.create(s * ir);
        const Q = Point.BASE.mulAddUnsafe(u1, R, u2);
        if (Q.is0())
          throw new Error("invalid recovery: point at infinify");
        Q.assertValidity();
        return Q;
      }
      // Signatures should be low-s, to prevent malleability.
      hasHighS() {
        return isBiggerThanHalfOrder(this.s);
      }
      toBytes(format = defaultSigOpts.format) {
        validateSigFormat(format);
        if (format === "der")
          return hexToBytes3(DER.hexFromSig(this));
        const { r, s } = this;
        const rb = Fn.toBytes(r);
        const sb = Fn.toBytes(s);
        if (format === "recovered") {
          assertRecoverableCurve();
          return concatBytes3(Uint8Array.of(this.assertRecovery()), rb, sb);
        }
        return concatBytes3(rb, sb);
      }
      toHex(format) {
        return bytesToHex3(this.toBytes(format));
      }
    }
    Object.freeze(Signature.prototype);
    Object.freeze(Signature);
    const bits2int = opts.bits2int === void 0 ? function bits2int_def(bytes) {
      if (bytes.length > 8192)
        throw new Error("input is too large");
      const num = bytesToNumberBE(bytes);
      const delta = bytes.length * 8 - fnBits;
      return delta > 0 ? num >> BigInt(delta) : num;
    } : opts.bits2int;
    const bits2int_modN = opts.bits2int_modN === void 0 ? function bits2int_modN_def(bytes) {
      return Fn.create(bits2int(bytes));
    } : opts.bits2int_modN;
    const ORDER_MASK = bitMask(fnBits);
    function int2octets(num) {
      aInRange("num < 2^" + fnBits, num, _0n5, ORDER_MASK);
      return Fn.toBytes(num);
    }
    function validateMsgAndHash(message2, prehash) {
      abytes2(message2, void 0, "message");
      return prehash ? abytes2(hash_(message2), void 0, "prehashed message") : message2;
    }
    function prepSig(message2, secretKey, opts2) {
      const { lowS, prehash, extraEntropy } = validateSigOpts(opts2, defaultSigOpts);
      message2 = validateMsgAndHash(message2, prehash);
      const h1int = bits2int_modN(message2);
      const d = Fn.fromBytes(secretKey);
      if (!Fn.isValidNot0(d))
        throw new Error("invalid private key");
      const seedArgs = [int2octets(d), int2octets(h1int)];
      if (extraEntropy != null && extraEntropy !== false) {
        const e = extraEntropy === true ? randomBytes4(lengths.secretKey) : extraEntropy;
        seedArgs.push(abytes2(e, void 0, "extraEntropy"));
      }
      const seed = concatBytes3(...seedArgs);
      const m = h1int;
      function k2sig(kBytes) {
        const k = bits2int(kBytes);
        if (!Fn.isValidNot0(k))
          return;
        const q = Point.BASE.multiply(k).toAffine();
        const r = Fn.create(q.x);
        if (r === _0n5)
          return;
        let s;
        if (csprng !== void 0) {
          const b = bytesToNumberBE(mapHashToField(csprng(blindLength), CURVE_ORDER));
          const ibk = Fn.inv(Fn.mul(b, k));
          const bm = Fn.mul(b, m);
          const bd = Fn.mul(b, d);
          s = Fn.create(ibk * Fn.create(bm + bd * r));
        } else {
          const ik = invertCt(k, CURVE_ORDER);
          s = Fn.create(ik * Fn.create(m + r * d));
        }
        if (s === _0n5)
          return;
        let recovery = getRecoveryBit(q.x, q.y, r);
        let normS = s;
        if (lowS && isBiggerThanHalfOrder(s)) {
          normS = Fn.neg(s);
          recovery ^= 1;
        }
        return new Signature(r, normS, hasLargeRecoveryLifts ? void 0 : recovery);
      }
      return { seed, k2sig };
    }
    function sign(message2, secretKey, opts2 = {}) {
      const { seed, k2sig } = prepSig(message2, secretKey, opts2);
      const drbg = createHmacDrbg(hash_.outputLen, Fn.BYTES, hmac2);
      const sig = drbg(seed, k2sig);
      return sig.toBytes(opts2.format);
    }
    function verify(signature, message2, publicKey, opts2 = {}) {
      const { lowS, prehash, format } = validateSigOpts(opts2, defaultSigOpts);
      publicKey = abytes2(publicKey, void 0, "publicKey");
      message2 = validateMsgAndHash(message2, prehash);
      if (!isBytes2(signature)) {
        const end = signature instanceof Signature ? ", use sig.toBytes()" : "";
        throw new Error("verify expects Uint8Array signature" + end);
      }
      validateSigLength(signature, format);
      try {
        const sig = Signature.fromBytes(signature, format);
        const P = Point.fromBytes(publicKey);
        if (P.is0())
          return false;
        if (lowS && sig.hasHighS())
          return false;
        const { r, s } = sig;
        const h = bits2int_modN(message2);
        const is = Fn.inv(s);
        const u1 = Fn.create(h * is);
        const u2 = Fn.create(r * is);
        const R = Point.BASE.mulAddUnsafe(u1, P, u2);
        if (R.is0())
          return false;
        const q = R.toAffine();
        const v = Fn.create(q.x);
        if (v !== r)
          return false;
        if (format === "recovered" && sig.recovery !== getRecoveryBit(q.x, q.y, r))
          return false;
        return true;
      } catch (e) {
        return false;
      }
    }
    function recoverPublicKey(signature, message2, opts2 = {}) {
      const { prehash } = validateSigOpts(opts2, defaultSigOpts);
      message2 = validateMsgAndHash(message2, prehash);
      return Signature.fromBytes(signature, "recovered").recoverPublicKey(message2).toBytes();
    }
    return Object.freeze({
      keygen,
      getPublicKey,
      getSharedSecret,
      utils,
      lengths,
      Point,
      sign,
      verify,
      recoverPublicKey,
      Signature,
      hash: hash_
    });
  }

  // node_modules/@noble/curves/nist.js
  var p256_CURVE = /* @__PURE__ */ (() => ({
    p: BigInt("0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff"),
    n: BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551"),
    h: BigInt(1),
    a: BigInt("0xffffffff00000001000000000000000000000000fffffffffffffffffffffffc"),
    b: BigInt("0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b"),
    Gx: BigInt("0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296"),
    Gy: BigInt("0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5")
  }))();
  var p256_Point = /* @__PURE__ */ weierstrass(p256_CURVE);
  var p256 = /* @__PURE__ */ ecdsa(p256_Point, sha2562);

  // node_modules/@noble/hashes/pbkdf2.js
  function pbkdf2Init(hash, _password, _salt, _opts) {
    ahash(hash);
    const opts = checkOpts({ dkLen: 32, asyncTick: 10 }, _opts);
    const { c, dkLen, asyncTick } = opts;
    anumber(c, "c");
    anumber(dkLen, "dkLen");
    anumber(asyncTick, "asyncTick");
    if (c < 1)
      throw new Error('"c" (iterations) must be >= 1');
    if (dkLen < 1)
      throw new Error('"dkLen" must be >= 1');
    if (dkLen > (2 ** 32 - 1) * hash.outputLen)
      throw new Error("derived key too long");
    const p = kdfInputToBytes(_password, "password");
    try {
      const s = kdfInputToBytes(_salt, "salt");
      try {
        const DK = new Uint8Array(dkLen);
        const { iHash, oHash, outputLen } = hmac.create(hash, p);
        const u = new Uint8Array(outputLen);
        const eng = pbkdf2Engine(iHash, oHash, s, u);
        return { c, dkLen, asyncTick, DK, outputLen, eng };
      } finally {
        if (typeof _salt === "string")
          clean(s);
      }
    } finally {
      if (typeof _password === "string")
        clean(p);
    }
  }
  function pbkdf2Engine(iHash, oHash, salt, u) {
    const counter = new Uint8Array(4);
    const view = createView(counter);
    const salted = iHash._cloneInto().update(salt);
    const work = oHash._cloneInto();
    const iClone = iHash._cloneInto;
    const oClone = oHash._cloneInto;
    return {
      u1: (ti, Ti) => {
        view.setInt32(0, ti, false);
        salted._cloneInto(work).update(counter).digestInto(u);
        oHash._cloneInto(work).update(u).digestInto(u);
        Ti.set(u.subarray(0, Ti.length));
      },
      // Whole `F` inner loop for the sync variant: one optimized function owns the hot loop.
      rounds: (c, Ti) => {
        for (let ui = 1; ui < c; ui++) {
          iClone.call(iHash, work).update(u).digestInto(u);
          oClone.call(oHash, work).update(u).digestInto(u);
          for (let i = 0; i < Ti.length; i++)
            Ti[i] ^= u[i];
        }
      },
      output: (DK) => {
        iHash.destroy();
        oHash.destroy();
        salted.destroy();
        work.destroy();
        clean(u);
        return DK;
      }
    };
  }
  function pbkdf2(hash, password, salt, opts) {
    const { c, dkLen, DK, outputLen, eng } = pbkdf2Init(hash, password, salt, opts);
    for (let ti = 1, pos = 0; pos < dkLen; ti++, pos += outputLen) {
      const Ti = DK.subarray(pos, pos + outputLen);
      eng.u1(ti, Ti);
      eng.rounds(c, Ti);
    }
    return eng.output(DK);
  }

  // node_modules/@noble/hashes/scrypt.js
  function XorAndSalsa(prev, pi, input, ii, out, oi) {
    let y00 = prev[pi++] ^ input[ii++], y01 = prev[pi++] ^ input[ii++];
    let y02 = prev[pi++] ^ input[ii++], y03 = prev[pi++] ^ input[ii++];
    let y04 = prev[pi++] ^ input[ii++], y05 = prev[pi++] ^ input[ii++];
    let y06 = prev[pi++] ^ input[ii++], y07 = prev[pi++] ^ input[ii++];
    let y08 = prev[pi++] ^ input[ii++], y09 = prev[pi++] ^ input[ii++];
    let y10 = prev[pi++] ^ input[ii++], y11 = prev[pi++] ^ input[ii++];
    let y12 = prev[pi++] ^ input[ii++], y13 = prev[pi++] ^ input[ii++];
    let y14 = prev[pi++] ^ input[ii++], y15 = prev[pi++] ^ input[ii++];
    let x00 = y00, x01 = y01, x02 = y02, x03 = y03, x04 = y04, x05 = y05, x06 = y06, x07 = y07, x08 = y08, x09 = y09, x10 = y10, x11 = y11, x12 = y12, x13 = y13, x14 = y14, x15 = y15;
    for (let i = 0; i < 8; i += 2) {
      x04 ^= rotl(x00 + x12 | 0, 7);
      x08 ^= rotl(x04 + x00 | 0, 9);
      x12 ^= rotl(x08 + x04 | 0, 13);
      x00 ^= rotl(x12 + x08 | 0, 18);
      x09 ^= rotl(x05 + x01 | 0, 7);
      x13 ^= rotl(x09 + x05 | 0, 9);
      x01 ^= rotl(x13 + x09 | 0, 13);
      x05 ^= rotl(x01 + x13 | 0, 18);
      x14 ^= rotl(x10 + x06 | 0, 7);
      x02 ^= rotl(x14 + x10 | 0, 9);
      x06 ^= rotl(x02 + x14 | 0, 13);
      x10 ^= rotl(x06 + x02 | 0, 18);
      x03 ^= rotl(x15 + x11 | 0, 7);
      x07 ^= rotl(x03 + x15 | 0, 9);
      x11 ^= rotl(x07 + x03 | 0, 13);
      x15 ^= rotl(x11 + x07 | 0, 18);
      x01 ^= rotl(x00 + x03 | 0, 7);
      x02 ^= rotl(x01 + x00 | 0, 9);
      x03 ^= rotl(x02 + x01 | 0, 13);
      x00 ^= rotl(x03 + x02 | 0, 18);
      x06 ^= rotl(x05 + x04 | 0, 7);
      x07 ^= rotl(x06 + x05 | 0, 9);
      x04 ^= rotl(x07 + x06 | 0, 13);
      x05 ^= rotl(x04 + x07 | 0, 18);
      x11 ^= rotl(x10 + x09 | 0, 7);
      x08 ^= rotl(x11 + x10 | 0, 9);
      x09 ^= rotl(x08 + x11 | 0, 13);
      x10 ^= rotl(x09 + x08 | 0, 18);
      x12 ^= rotl(x15 + x14 | 0, 7);
      x13 ^= rotl(x12 + x15 | 0, 9);
      x14 ^= rotl(x13 + x12 | 0, 13);
      x15 ^= rotl(x14 + x13 | 0, 18);
    }
    out[oi++] = y00 + x00 | 0;
    out[oi++] = y01 + x01 | 0;
    out[oi++] = y02 + x02 | 0;
    out[oi++] = y03 + x03 | 0;
    out[oi++] = y04 + x04 | 0;
    out[oi++] = y05 + x05 | 0;
    out[oi++] = y06 + x06 | 0;
    out[oi++] = y07 + x07 | 0;
    out[oi++] = y08 + x08 | 0;
    out[oi++] = y09 + x09 | 0;
    out[oi++] = y10 + x10 | 0;
    out[oi++] = y11 + x11 | 0;
    out[oi++] = y12 + x12 | 0;
    out[oi++] = y13 + x13 | 0;
    out[oi++] = y14 + x14 | 0;
    out[oi++] = y15 + x15 | 0;
  }
  function BlockMix(input, ii, out, oi, r) {
    let head = oi + 0;
    let tail = oi + 16 * r;
    for (let i = 0; i < 16; i++)
      out[tail + i] = input[ii + (2 * r - 1) * 16 + i];
    for (let i = 0; i < r; i++, head += 16, ii += 16) {
      XorAndSalsa(out, tail, input, ii, out, head);
      if (i > 0)
        tail += 16;
      XorAndSalsa(out, head, input, ii += 16, out, tail);
    }
  }
  var SCRYPT_DEFAULT_MAXMEM = 128 * 8 * (2 ** 20 + 1 + 1);
  function scryptInit(password, salt, _opts) {
    const opts = checkOpts({
      dkLen: 32,
      asyncTick: 10,
      maxmem: SCRYPT_DEFAULT_MAXMEM
    }, _opts);
    const { N, r, p, dkLen, asyncTick, maxmem, onProgress } = opts;
    anumber(N, "N");
    anumber(r, "r");
    anumber(p, "p");
    anumber(dkLen, "dkLen");
    anumber(asyncTick, "asyncTick");
    anumber(maxmem, "maxmem");
    if (onProgress !== void 0 && typeof onProgress !== "function")
      throw new Error('"onProgress" must be a function');
    if (r < 1)
      throw new Error('"r" expected integer >= 1');
    const blockSize = 128 * r;
    const blockSize32 = blockSize / 4;
    const pow32 = Math.pow(2, 32);
    if (N <= 1 || (N & N - 1) !== 0 || N > pow32)
      throw new Error('"N" expected a power of 2, and 2^1 <= N <= 2^32');
    if (p < 1 || p > (pow32 - 1) * 32 / blockSize)
      throw new Error('"p" expected integer 1..((2^32 - 1) * 32) / (128 * r)');
    if (dkLen < 1 || dkLen > (pow32 - 1) * 32)
      throw new Error('"dkLen" expected integer 1..(2^32 - 1) * 32');
    const memUsed = blockSize * (N + p + 1);
    if (memUsed > maxmem)
      throw new Error('"maxmem" limit was hit: memUsed(128*r*(N+p+1))=' + memUsed + ", maxmem=" + maxmem);
    const B = pbkdf2(sha2562, password, salt, { c: 1, dkLen: blockSize * p });
    const B32 = u32(B);
    const V = u32(new Uint8Array(blockSize * N));
    const tmp = u32(new Uint8Array(blockSize));
    let blockMixCb = () => {
    };
    if (onProgress) {
      const totalBlockMix = 2 * N * p;
      const callbackPer = Math.max(Math.floor(totalBlockMix / 1e4), 1);
      let blockMixCnt = 0;
      blockMixCb = () => {
        blockMixCnt++;
        if (onProgress && (!(blockMixCnt % callbackPer) || blockMixCnt === totalBlockMix)) {
          try {
            onProgress(blockMixCnt / totalBlockMix);
          } catch (e) {
            clean(B, V, tmp);
            throw e;
          }
        }
      };
    }
    return { N, r, p, dkLen, blockSize32, V, B32, B, tmp, blockMixCb, asyncTick };
  }
  function scryptOutput(password, dkLen, B, V, tmp) {
    const res = pbkdf2(sha2562, password, B, { c: 1, dkLen });
    clean(B, V, tmp);
    return res;
  }
  async function scryptAsync(password, salt, opts) {
    const { N, r, p, dkLen, blockSize32, V, B32, B, tmp, blockMixCb, asyncTick } = scryptInit(password, salt, opts);
    const abort = () => clean(B, V, tmp);
    swap32IfBE(B32);
    for (let pi = 0; pi < p; pi++) {
      const Pi = blockSize32 * pi;
      for (let i = 0; i < blockSize32; i++)
        V[i] = B32[Pi + i];
      let pos = 0;
      await asyncLoop(N - 1, asyncTick, () => {
        BlockMix(V, pos, V, pos += blockSize32, r);
        blockMixCb();
      }, abort);
      BlockMix(V, (N - 1) * blockSize32, B32, Pi, r);
      blockMixCb();
      await asyncLoop(N, asyncTick, () => {
        const j = (B32[Pi + blockSize32 - 16] & N - 1) >>> 0;
        for (let k = 0; k < blockSize32; k++)
          tmp[k] = B32[Pi + k] ^ V[j * blockSize32 + k];
        BlockMix(tmp, 0, B32, Pi, r);
        blockMixCb();
      }, abort);
    }
    swap32IfBE(B32);
    return scryptOutput(password, dkLen, B, V, tmp);
  }

  // src/identity/spake2plus.ts
  var SPAKE2PLUS_P256_M_COMPRESSED_HEX = "02886e2f97ace46e55ba9dd7242579f2993b64e16ef3dcab95afd497333d8fa12f";
  var SPAKE2PLUS_P256_N_COMPRESSED_HEX = "03d8bbd6c639c62937b04d997f38c3770719c629d7014d49a24b4f98baa1292b49";
  var SPAKE2PLUS_P256_M = hexToBytes(SPAKE2PLUS_P256_M_COMPRESSED_HEX);
  var SPAKE2PLUS_P256_N = hexToBytes(SPAKE2PLUS_P256_N_COMPRESSED_HEX);
  var Spake2PlusError = class extends Error {
    constructor(code, message2) {
      super(message2);
      this.code = code;
      this.name = "Spake2PlusError";
    }
  };
  var POINT_BYTES = 65;
  var SCALAR_BYTES = 32;
  var CONFIRMATION_BYTES = 32;
  var P256_ORDER = p256.Point.CURVE().n;
  var M_POINT = p256.Point.fromHex(SPAKE2PLUS_P256_M_COMPRESSED_HEX);
  var N_POINT = p256.Point.fromHex(SPAKE2PLUS_P256_N_COMPRESSED_HEX);
  function inputBytes(value, name) {
    if (typeof value === "string") return utf8(value);
    if (value instanceof Uint8Array) return new Uint8Array(value);
    throw new Spake2PlusError("invalid-input", `${name} must be bytes or a string`);
  }
  function scalarBytes(value, name) {
    const bytes = inputBytes(value, name);
    if (bytes.length !== SCALAR_BYTES) {
      throw new Spake2PlusError("invalid-length", `${name} must be 32 bytes`);
    }
    return bytes;
  }
  function scalarValue(bytes) {
    return BigInt(`0x${bytesToHex(bytes)}`);
  }
  function ephemeralScalarBytes(value, name) {
    if (value === void 0) {
      for (; ; ) {
        const candidate = randomBytes(SCALAR_BYTES);
        const scalar2 = scalarValue(candidate);
        if (scalar2 > 0n && scalar2 < P256_ORDER) return candidate;
      }
    }
    const bytes = scalarBytes(value, name);
    const scalar = scalarValue(bytes);
    if (scalar === 0n || scalar >= P256_ORDER) {
      throw new Spake2PlusError(
        "invalid-scalar",
        `${name} must be in the range [1, n-1]`
      );
    }
    return bytes;
  }
  function registrationScalar(value, name, allowZero) {
    const bytes = scalarBytes(value, name);
    const scalar = scalarValue(bytes);
    if (scalar >= P256_ORDER || !allowZero && scalar === 0n) {
      const range = allowZero ? "[0, n-1]" : "[1, n-1]";
      throw new Spake2PlusError(
        "invalid-scalar",
        `${name} must be in the range ${range}`
      );
    }
    return { bytes, scalar };
  }
  function multiplyPoint(point, scalar) {
    const reduced = scalar % P256_ORDER;
    if (reduced === 0n) return p256.Point.ZERO;
    return point.multiply(reduced);
  }
  function decodePoint(value, name) {
    const bytes = inputBytes(value, name);
    if (bytes.length === 1 && bytes[0] === 0) {
      throw new Spake2PlusError("identity-point", `${name} is the identity point`);
    }
    if (bytes.length !== POINT_BYTES || bytes[0] !== 4) {
      throw new Spake2PlusError(
        "invalid-length",
        `${name} must be an uncompressed SEC1 P-256 point`
      );
    }
    let point;
    try {
      point = p256.Point.fromBytes(bytes);
    } catch {
      throw new Spake2PlusError("invalid-point", `${name} is not a valid P-256 point`);
    }
    if (point.is0()) {
      throw new Spake2PlusError("identity-point", `${name} is the identity point`);
    }
    if (!point.isTorsionFree()) {
      throw new Spake2PlusError(
        "non-subgroup-point",
        `${name} is not in the prime-order subgroup`
      );
    }
    return point;
  }
  function encodePoint(point, name) {
    if (point.is0()) {
      throw new Spake2PlusError("identity-point", `${name} is the identity point`);
    }
    try {
      return point.toBytes(false);
    } catch {
      throw new Spake2PlusError("invalid-point", `${name} is not a valid P-256 point`);
    }
  }
  function lengthPrefix(length) {
    if (!Number.isSafeInteger(length) || length < 0) {
      throw new Spake2PlusError("invalid-length", "transcript component length is invalid");
    }
    const prefix = new Uint8Array(8);
    let remaining = BigInt(length);
    for (let index = 0; index < prefix.length; index += 1) {
      prefix[index] = Number(remaining & 0xffn);
      remaining >>= 8n;
    }
    return prefix;
  }
  function lengthPrefixed(value) {
    return concatBytes(lengthPrefix(value.length), value);
  }
  function computeSpake2PlusTranscript(input) {
    const context = inputBytes(input.context, "context");
    const idProver = inputBytes(input.idProver, "idProver");
    const idVerifier = inputBytes(input.idVerifier, "idVerifier");
    const shareP = encodePoint(decodePoint(input.shareP, "shareP"), "shareP");
    const shareV = encodePoint(decodePoint(input.shareV, "shareV"), "shareV");
    const z = encodePoint(decodePoint(input.z, "Z"), "Z");
    const v = encodePoint(decodePoint(input.v, "V"), "V");
    const w0 = registrationScalar(input.w0, "w0", true).bytes;
    return concatBytes(
      lengthPrefixed(context),
      lengthPrefixed(idProver),
      lengthPrefixed(idVerifier),
      lengthPrefixed(encodePoint(M_POINT, "M")),
      lengthPrefixed(encodePoint(N_POINT, "N")),
      lengthPrefixed(shareP),
      lengthPrefixed(shareV),
      lengthPrefixed(z),
      lengthPrefixed(v),
      lengthPrefixed(w0)
    );
  }
  async function hkdfSha256(ikm, info, length, subtle) {
    const key = await subtle.importKey("raw", asBufferSource(ikm), "HKDF", false, [
      "deriveBits"
    ]);
    const bits = await subtle.deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: asBufferSource(new Uint8Array(0)),
        info: asBufferSource(utf8(info))
      },
      key,
      length * 8
    );
    return new Uint8Array(bits);
  }
  async function hmacSha256(key, message2, subtle) {
    const handle = await subtle.importKey(
      "raw",
      asBufferSource(key),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    return new Uint8Array(
      await subtle.sign("HMAC", handle, asBufferSource(message2))
    );
  }
  async function deriveSpake2PlusKeys(transcript, subtle = crypto.subtle) {
    const kMain = await sha256(transcript, subtle);
    const confirmationKeys = await hkdfSha256(
      kMain,
      "ConfirmationKeys",
      CONFIRMATION_BYTES * 2,
      subtle
    );
    const kShared = await hkdfSha256(kMain, "SharedKey", 32, subtle);
    return {
      kMain,
      kConfirmP: confirmationKeys.slice(0, CONFIRMATION_BYTES),
      kConfirmV: confirmationKeys.slice(CONFIRMATION_BYTES),
      kShared
    };
  }
  async function computeSpake2PlusConfirmations(input) {
    const subtle = input.subtle ?? crypto.subtle;
    const shareP = encodePoint(decodePoint(input.shareP, "shareP"), "shareP");
    const shareV = encodePoint(decodePoint(input.shareV, "shareV"), "shareV");
    return {
      confirmP: await hmacSha256(input.keys.kConfirmP, shareV, subtle),
      confirmV: await hmacSha256(input.keys.kConfirmV, shareP, subtle)
    };
  }
  function assertSpake2PlusConfirmation(expected, received) {
    if (expected.length !== CONFIRMATION_BYTES || received.length !== CONFIRMATION_BYTES) {
      throw new Spake2PlusError(
        "invalid-length",
        "confirmation must be 32 bytes"
      );
    }
    if (!bytesEqual(expected, received)) {
      throw new Spake2PlusError("confirmation-mismatch", "confirmation mismatch");
    }
  }
  function computeSpake2PlusRegistrationRecord(w1) {
    const { scalar: w1Value } = registrationScalar(w1, "w1", false);
    return encodePoint(p256.Point.BASE.multiply(w1Value), "L");
  }
  var SPAKE2PLUS_P256_PBKDF_PROFILE = Object.freeze({
    name: "scrypt",
    N: 32768,
    r: 8,
    p: 1,
    dkLen: 80
  });
  function createSpake2PlusPasswordSalt(source) {
    return randomBytes(32, source);
  }
  function passwordBytes(password) {
    if (typeof password === "string") {
      const normalized = password.normalize("NFKC");
      if (normalized.length === 0) {
        throw new Spake2PlusError("invalid-input", "password must not be empty");
      }
      return utf8(normalized);
    }
    if (password instanceof Uint8Array) {
      if (password.length === 0) {
        throw new Spake2PlusError("invalid-input", "password must not be empty");
      }
      return new Uint8Array(password);
    }
    throw new Spake2PlusError("invalid-input", "password must be a string or bytes");
  }
  function passwordSalt(value) {
    const salt = inputBytes(value, "salt");
    if (salt.length < 16 || salt.length > 64) {
      throw new Spake2PlusError("invalid-length", "salt must be 16 to 64 bytes");
    }
    return salt;
  }
  function wideScalar(bytes) {
    const reduced = BigInt(`0x${bytesToHex(bytes)}`) % P256_ORDER;
    const result = new Uint8Array(SCALAR_BYTES);
    let value = reduced;
    for (let index = SCALAR_BYTES - 1; index >= 0; index -= 1) {
      result[index] = Number(value & 0xffn);
      value >>= 8n;
    }
    return result;
  }
  function canonicalSpake2PlusPasswordMaterial(input) {
    return concatBytes(
      lengthPrefixed(passwordBytes(input.password)),
      lengthPrefixed(inputBytes(input.idProver ?? new Uint8Array(0), "idProver")),
      lengthPrefixed(inputBytes(input.idVerifier ?? new Uint8Array(0), "idVerifier"))
    );
  }
  async function deriveSpake2PlusPasswordScalars(input) {
    const material = canonicalSpake2PlusPasswordMaterial(input);
    const salt = passwordSalt(input.salt);
    const output = await scryptAsync(material, salt, SPAKE2PLUS_P256_PBKDF_PROFILE);
    if (output.length !== SPAKE2PLUS_P256_PBKDF_PROFILE.dkLen) {
      throw new Spake2PlusError("invalid-length", "PBKDF output length mismatch");
    }
    const half = SPAKE2PLUS_P256_PBKDF_PROFILE.dkLen / 2;
    const w0 = wideScalar(output.subarray(0, half));
    const w1 = wideScalar(output.subarray(half));
    if (registrationScalar(w1, "w1", false).scalar === 0n) {
      throw new Spake2PlusError("invalid-scalar", "derived w1 must not be zero");
    }
    return { w0, w1 };
  }
  async function createSpake2PlusPasswordRegistration(input) {
    const salt = input.salt === void 0 ? createSpake2PlusPasswordSalt() : inputBytes(input.salt, "salt");
    const { w0, w1 } = await deriveSpake2PlusPasswordScalars({ ...input, salt });
    return {
      w0,
      w1,
      salt: new Uint8Array(salt),
      L: computeSpake2PlusRegistrationRecord(w1),
      profile: SPAKE2PLUS_P256_PBKDF_PROFILE
    };
  }
  function spake2PlusProverInit(input) {
    const { scalar: w0 } = registrationScalar(input.w0, "w0", true);
    const xBytes = ephemeralScalarBytes(input.x, "x");
    const x = scalarValue(xBytes);
    const shareP = p256.Point.BASE.multiply(x).add(multiplyPoint(M_POINT, w0));
    return {
      x: new Uint8Array(xBytes),
      shareP: encodePoint(shareP, "shareP")
    };
  }
  async function spake2PlusProverFinish(input) {
    const subtle = input.subtle ?? crypto.subtle;
    const w0Bytes = registrationScalar(input.w0, "w0", true).bytes;
    const w1Bytes = registrationScalar(input.w1, "w1", false).bytes;
    const xBytes = ephemeralScalarBytes(input.x, "x");
    const w0 = scalarValue(w0Bytes);
    const w1 = scalarValue(w1Bytes);
    const x = scalarValue(xBytes);
    const shareVPoint = decodePoint(input.shareV, "shareV");
    const sharePPoint = p256.Point.BASE.multiply(x).add(multiplyPoint(M_POINT, w0));
    const shareP = encodePoint(sharePPoint, "shareP");
    const shareV = encodePoint(shareVPoint, "shareV");
    const unblindedShareV = shareVPoint.subtract(multiplyPoint(N_POINT, w0));
    if (unblindedShareV.is0()) {
      throw new Spake2PlusError(
        "identity-point",
        "shareV unblinds to the identity point"
      );
    }
    const zPoint = multiplyPoint(unblindedShareV, x);
    const vPoint = multiplyPoint(unblindedShareV, w1);
    const z = encodePoint(zPoint, "Z");
    const v = encodePoint(vPoint, "V");
    const transcript = computeSpake2PlusTranscript({
      context: input.context,
      idProver: input.idProver,
      idVerifier: input.idVerifier,
      shareP,
      shareV,
      z,
      v,
      w0: w0Bytes
    });
    const keys = await deriveSpake2PlusKeys(transcript, subtle);
    const confirmations = await computeSpake2PlusConfirmations({
      keys,
      shareP,
      shareV,
      subtle
    });
    return {
      shareP,
      shareV,
      z,
      v,
      transcript,
      keys,
      confirmation: confirmations.confirmP,
      expectedConfirmation: confirmations.confirmV
    };
  }
  async function spake2PlusVerifierFinish(input) {
    const subtle = input.subtle ?? crypto.subtle;
    const w0Bytes = registrationScalar(input.w0, "w0", true).bytes;
    const w0 = scalarValue(w0Bytes);
    const yBytes = ephemeralScalarBytes(input.y, "y");
    const y = scalarValue(yBytes);
    const LPoint = decodePoint(input.L, "L");
    const sharePPoint = decodePoint(input.shareP, "shareP");
    const shareP = encodePoint(sharePPoint, "shareP");
    const shareVPoint = p256.Point.BASE.multiply(y).add(multiplyPoint(N_POINT, w0));
    const shareV = encodePoint(shareVPoint, "shareV");
    const unblindedShareP = sharePPoint.subtract(multiplyPoint(M_POINT, w0));
    if (unblindedShareP.is0()) {
      throw new Spake2PlusError(
        "identity-point",
        "shareP unblinds to the identity point"
      );
    }
    const zPoint = multiplyPoint(unblindedShareP, y);
    const vPoint = multiplyPoint(LPoint, y);
    const z = encodePoint(zPoint, "Z");
    const v = encodePoint(vPoint, "V");
    const transcript = computeSpake2PlusTranscript({
      context: input.context,
      idProver: input.idProver,
      idVerifier: input.idVerifier,
      shareP,
      shareV,
      z,
      v,
      w0: w0Bytes
    });
    const keys = await deriveSpake2PlusKeys(transcript, subtle);
    const confirmations = await computeSpake2PlusConfirmations({
      keys,
      shareP,
      shareV,
      subtle
    });
    return {
      y: new Uint8Array(yBytes),
      shareP,
      shareV,
      z,
      v,
      transcript,
      keys,
      confirmation: confirmations.confirmV,
      expectedConfirmation: confirmations.confirmP
    };
  }
  function sessionError(message2) {
    return new Spake2PlusError("invalid-state", message2);
  }
  function finishResult(result, confirmationP, confirmationV) {
    return {
      exchange: {
        initiatorShare: bytesToBase64Url(result.shareP),
        responderShare: bytesToBase64Url(result.shareV),
        initiatorConfirmation: bytesToBase64Url(confirmationP),
        responderConfirmation: bytesToBase64Url(confirmationV),
        sharedSecret: bytesToBase64Url(result.keys.kShared)
      },
      transcript: new Uint8Array(result.transcript),
      keys: result.keys,
      confirmation: new Uint8Array(result.confirmation),
      expectedConfirmation: new Uint8Array(result.expectedConfirmation)
    };
  }
  var Spake2PlusSession = class {
    constructor(options) {
      this.phase = "initial";
      this.proverInit = null;
      this.verifierPending = null;
      this.options = options;
      this.role = options.role;
    }
    proverStart() {
      if (this.role !== "prover") {
        throw sessionError("only the prover starts the exchange");
      }
      if (this.phase !== "initial") {
        throw sessionError("prover exchange already started");
      }
      const start = spake2PlusProverInit({
        w0: this.options.w0,
        ...this.options.x !== void 0 ? { x: this.options.x } : {}
      });
      this.proverInit = start;
      this.phase = "awaiting-share";
      return new Uint8Array(start.shareP);
    }
    async verifierRespond(shareP) {
      if (this.role !== "verifier") {
        throw sessionError("only the verifier responds to a prover share");
      }
      if (this.phase !== "initial") {
        throw sessionError("verifier response already produced");
      }
      if (this.options.L === void 0) {
        throw new Spake2PlusError("invalid-input", "verifier registration record L is required");
      }
      const result = await spake2PlusVerifierFinish({
        w0: this.options.w0,
        L: this.options.L,
        shareP,
        context: this.options.context,
        idProver: this.options.idProver,
        idVerifier: this.options.idVerifier,
        ...this.options.y !== void 0 ? { y: this.options.y } : {},
        ...this.options.subtle !== void 0 ? { subtle: this.options.subtle } : {}
      });
      this.verifierPending = result;
      this.phase = "awaiting-confirmation";
      return {
        share: new Uint8Array(result.shareV),
        confirmation: new Uint8Array(result.confirmation),
        expectedConfirmation: new Uint8Array(result.expectedConfirmation)
      };
    }
    async proverFinish(shareV, confirmationV) {
      if (this.role !== "prover") {
        throw sessionError("only the prover finishes with a verifier response");
      }
      if (this.phase !== "awaiting-share" || !this.proverInit) {
        throw sessionError("prover is not awaiting a verifier share");
      }
      if (this.options.w1 === void 0) {
        throw new Spake2PlusError("invalid-input", "prover witness w1 is required");
      }
      const result = await spake2PlusProverFinish({
        w0: this.options.w0,
        w1: this.options.w1,
        x: this.proverInit.x,
        shareV,
        context: this.options.context,
        idProver: this.options.idProver,
        idVerifier: this.options.idVerifier,
        ...this.options.subtle !== void 0 ? { subtle: this.options.subtle } : {}
      });
      assertSpake2PlusConfirmation(result.expectedConfirmation, confirmationV);
      this.phase = "completed";
      return finishResult(
        result,
        result.confirmation,
        result.expectedConfirmation
      );
    }
    async verifierFinish(confirmationP) {
      if (this.role !== "verifier") {
        throw sessionError("only the verifier finishes with a prover confirmation");
      }
      if (this.phase !== "awaiting-confirmation" || !this.verifierPending) {
        throw sessionError("verifier is not awaiting a prover confirmation");
      }
      assertSpake2PlusConfirmation(
        this.verifierPending.expectedConfirmation,
        confirmationP
      );
      this.phase = "completed";
      return finishResult(
        this.verifierPending,
        this.verifierPending.expectedConfirmation,
        this.verifierPending.confirmation
      );
    }
  };

  // src/identity/pairing-code.ts
  var PAIRING_CODE_PROTOCOL = "adpair1";
  var PAIRING_CODE_PREFIX = "ADPAIR1:";
  var PAIRING_CODE_VERSION = 1;
  var PAIRING_PIN_DIGITS = 6;
  var PairingCodeError = class extends Error {
    constructor(code, message2) {
      super(message2);
      this.name = "PairingCodeError";
      this.code = code;
    }
  };
  var CODE_FIELDS = /* @__PURE__ */ new Set([
    "protocol",
    "version",
    "mode",
    "salt",
    "secret",
    "offer"
  ]);
  var MIN_SALT_BYTES = 16;
  var MAX_SALT_BYTES = 64;
  var MIN_SECRET_BYTES = 16;
  var MAX_SECRET_BYTES = 64;
  var PIN_PATTERN = /^\d{6}$/;
  var TEXT_DECODER = new TextDecoder();
  function fail2(code, message2) {
    throw new PairingCodeError(code, message2);
  }
  function isRecord3(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  function decodeSalt(value) {
    if (typeof value !== "string" || value.length === 0 || value.length > 128) {
      fail2("invalid-salt", "invalid pairing salt");
    }
    let bytes;
    try {
      bytes = base64UrlToBytes(value);
    } catch {
      fail2("invalid-salt", "invalid pairing salt encoding");
    }
    if (bytes.length < MIN_SALT_BYTES || bytes.length > MAX_SALT_BYTES) {
      fail2("invalid-salt", "pairing salt length out of range");
    }
    return value;
  }
  function decodeSecret(value) {
    if (typeof value !== "string" || value.length === 0 || value.length > 128) {
      fail2("invalid-secret", "invalid QR pairing secret");
    }
    let bytes;
    try {
      bytes = base64UrlToBytes(value);
    } catch {
      fail2("invalid-secret", "invalid QR pairing secret encoding");
    }
    if (bytes.length < MIN_SECRET_BYTES || bytes.length > MAX_SECRET_BYTES) {
      fail2("invalid-secret", "QR pairing secret length out of range");
    }
    return value;
  }
  function assertPin(pin) {
    if (typeof pin !== "string" || !PIN_PATTERN.test(pin)) {
      fail2("invalid-pin", `PIN must be ${PAIRING_PIN_DIGITS} digits`);
    }
    return pin;
  }
  function validateCode(value, options) {
    if (!isRecord3(value)) fail2("malformed-code", "pairing code must be an object");
    for (const key of Object.keys(value)) {
      if (!CODE_FIELDS.has(key)) fail2("unknown-field", `unknown pairing code field: ${key}`);
    }
    if (value.protocol !== PAIRING_CODE_PROTOCOL) {
      fail2("invalid-code", "unsupported pairing code protocol");
    }
    if (value.version !== PAIRING_CODE_VERSION) {
      fail2("unsupported-code-version", "unsupported pairing code version");
    }
    if (value.mode !== "pin" && value.mode !== "qr-secret") {
      fail2("invalid-mode", "pairing code mode must be pin or qr-secret");
    }
    if (options.expectedMode && value.mode !== options.expectedMode) {
      fail2("invalid-mode", `expected ${options.expectedMode} pairing code`);
    }
    const salt = decodeSalt(value.salt);
    let offer;
    try {
      offer = validatePairingPayload(value.offer, {
        ...options,
        expectedType: "offer"
      });
    } catch (error) {
      if (error instanceof PairingValidationError && error.code === "expired") {
        fail2("expired-code", "pairing code has expired");
      }
      throw error;
    }
    if (offer.expiresAt <= (options.now ?? Date.now())) {
      fail2("expired-code", "pairing code has expired");
    }
    if (value.mode === "pin") {
      if (Object.prototype.hasOwnProperty.call(value, "secret")) {
        throw new PairingCodeError("invalid-secret", "PIN codes must not carry a secret");
      }
      return {
        protocol: PAIRING_CODE_PROTOCOL,
        version: PAIRING_CODE_VERSION,
        mode: "pin",
        salt,
        offer
      };
    }
    return {
      protocol: PAIRING_CODE_PROTOCOL,
      version: PAIRING_CODE_VERSION,
      mode: "qr-secret",
      salt,
      secret: decodeSecret(value.secret),
      offer
    };
  }
  function serializePairingCode(code) {
    const value = {
      protocol: code.protocol,
      version: code.version,
      mode: code.mode,
      salt: code.salt,
      offer: code.offer
    };
    if (code.secret !== void 0) value.secret = code.secret;
    return `${PAIRING_CODE_PREFIX}${bytesToBase64Url(utf8(JSON.stringify(value)))}`;
  }
  function parsePairingCode(raw, options = {}) {
    if (typeof raw !== "string" || raw.length === 0 || raw.length > 16384) {
      fail2("invalid-code", "invalid pairing code");
    }
    if (!raw.startsWith(PAIRING_CODE_PREFIX)) {
      fail2("invalid-code", "pairing code prefix is missing");
    }
    let value;
    try {
      const json = TEXT_DECODER.decode(
        base64UrlToBytes(raw.slice(PAIRING_CODE_PREFIX.length))
      );
      value = JSON.parse(json);
    } catch {
      fail2("malformed-code", "pairing code is not valid JSON");
    }
    return validateCode(value, options);
  }
  function randomPin(source) {
    const limit = 2 ** 32 - 2 ** 32 % 1e6;
    const words = new Uint32Array(1);
    do {
      source.getRandomValues(words);
    } while (words[0] >= limit);
    return String(words[0] % 1e6).padStart(PAIRING_PIN_DIGITS, "0");
  }
  function challenge(code, pin, secret) {
    return {
      code,
      serialized: serializePairingCode(code),
      mode: code.mode,
      salt: base64UrlToBytes(code.salt),
      expiresAt: code.offer.expiresAt,
      ...pin === void 0 ? {} : { pin },
      ...secret === void 0 ? {} : { secret }
    };
  }
  function createPairingPinChallenge(offer, options = {}) {
    if (offer.type !== "offer") fail2("invalid-code", "pairing challenge requires an offer");
    if (offer.expiresAt <= (options.now ?? Date.now())) {
      fail2("expired-code", "pairing offer has expired");
    }
    const source = options.cryptoSource ?? crypto;
    const pin = randomPin(source);
    const salt = bytesToBase64Url(randomBytes(32, source));
    return challenge(
      {
        protocol: PAIRING_CODE_PROTOCOL,
        version: PAIRING_CODE_VERSION,
        mode: "pin",
        salt,
        offer
      },
      pin
    );
  }
  function createPairingQrSecretChallenge(offer, options = {}) {
    if (offer.type !== "offer") fail2("invalid-code", "pairing challenge requires an offer");
    if (offer.expiresAt <= (options.now ?? Date.now())) {
      fail2("expired-code", "pairing offer has expired");
    }
    const source = options.cryptoSource ?? crypto;
    const secret = randomBytes(32, source);
    const salt = randomBytes(32, source);
    return challenge(
      {
        protocol: PAIRING_CODE_PROTOCOL,
        version: PAIRING_CODE_VERSION,
        mode: "qr-secret",
        salt: bytesToBase64Url(salt),
        secret: bytesToBase64Url(secret),
        offer
      },
      void 0,
      secret
    );
  }
  async function derivePairingCodeRegistration(input) {
    const { code } = input;
    if (code.mode === "pin" && code.secret !== void 0) {
      fail2("invalid-secret", "PIN codes must not carry a secret");
    }
    if (!input.initiatorDeviceId || !input.responderDeviceId) {
      fail2("invalid-code", "pairing device ids are required");
    }
    if (input.initiatorDeviceId === input.responderDeviceId) {
      fail2("invalid-code", "pairing device ids must differ");
    }
    const password = code.mode === "pin" ? assertPin(input.pin) : base64UrlToBytes(code.secret);
    return createSpake2PlusPasswordRegistration({
      password,
      salt: base64UrlToBytes(code.salt),
      idProver: utf8(input.initiatorDeviceId),
      idVerifier: utf8(input.responderDeviceId)
    });
  }

  // src/identity/pairing-coordinator.ts
  function invalidState(message2) {
    return new PairingValidationError("invalid-state", message2);
  }
  var AdPairCoordinator = class {
    constructor(role, identity, options = {}) {
      this.session = null;
      this.offer = null;
      this.response = null;
      this.code = null;
      this.spake = null;
      this.shareP = null;
      this.shareV = null;
      this.responderSignature = null;
      this.currentState = "initial";
      this.role = role;
      this.identity = identity;
      this.registry = options.registry;
      this.now = options.now ?? Date.now;
    }
    get state() {
      return this.currentState;
    }
    startInitiator(mode, channelBinding, expiresIn = 6e4, endpointHint, capabilities = []) {
      if (this.role !== "initiator") {
        throw invalidState("only the initiator creates an offer");
      }
      if (this.currentState !== "initial") {
        throw invalidState("pairing offer is not expected");
      }
      const now = this.now();
      const offer = createPairingPayload({
        type: "offer",
        deviceId: this.identity.deviceId,
        publicKey: bytesToBase64Url(this.identity.publicKeySpki),
        channelBinding,
        capabilities,
        expiresAt: now + Math.max(1e3, expiresIn),
        now,
        ...endpointHint === void 0 ? {} : { endpointHint }
      });
      const challenge2 = mode === "pin" ? createPairingPinChallenge(offer, { now }) : createPairingQrSecretChallenge(offer, { now });
      const session = new AdPairSession({
        now: this.now,
        ...this.registry === void 0 ? {} : { registry: this.registry }
      });
      session.acceptOffer(serializePairingPayload(offer));
      this.offer = offer;
      this.code = challenge2.code;
      this.pin = challenge2.pin;
      this.session = session;
      this.currentState = "offer-created";
      return { offer, challenge: challenge2 };
    }
    async joinResponder(code, pin, expiresIn = 6e4, endpointHint, capabilities = []) {
      if (this.role !== "responder") {
        throw invalidState("only the responder scans a pairing code");
      }
      if (this.currentState !== "initial") {
        throw invalidState("pairing code is not expected");
      }
      const now = this.now();
      const parsed = parsePairingCode(code, { now });
      const offer = parsed.offer;
      if (offer.deviceId === this.identity.deviceId) {
        throw new PairingValidationError("invalid-device-id", "cannot pair with the local device");
      }
      this.assertNotRevoked(offer.deviceId);
      const session = new AdPairSession({
        now: this.now,
        ...this.registry === void 0 ? {} : { registry: this.registry }
      });
      session.acceptOffer(serializePairingPayload(offer));
      const remaining = offer.expiresAt - now;
      if (remaining <= 0) {
        throw new PairingValidationError("expired", "pairing offer has expired");
      }
      const response = createPairingPayload({
        type: "response",
        deviceId: this.identity.deviceId,
        publicKey: bytesToBase64Url(this.identity.publicKeySpki),
        channelBinding: offer.channelBinding,
        capabilities,
        replyTo: offer.nonce,
        expiresAt: now + Math.max(1e3, Math.min(expiresIn, remaining)),
        now,
        ...endpointHint === void 0 ? {} : { endpointHint }
      });
      const responseData = serializePairingPayload(response);
      session.acceptResponse(responseData);
      const registration = await this.registration(parsed, offer, response, pin);
      this.spake = new Spake2PlusSession({
        role: "verifier",
        context: utf8(AD_PAIR_TRANSCRIPT_DOMAIN),
        idProver: utf8(offer.deviceId),
        idVerifier: utf8(response.deviceId),
        w0: registration.w0,
        L: registration.L
      });
      this.offer = offer;
      this.response = response;
      this.code = parsed;
      this.session = session;
      this.currentState = "joined";
      return { offer, response, responseData };
    }
    async acceptResponse(data) {
      if (this.role !== "initiator") {
        throw invalidState("only the initiator accepts a response");
      }
      if (this.currentState !== "offer-created" || !this.session || !this.offer || !this.code) {
        throw invalidState("pairing response is not expected");
      }
      const response = this.session.acceptResponse(decodeText(data));
      if (response.deviceId === this.identity.deviceId) {
        throw new PairingValidationError("invalid-device-id", "cannot pair with the local device");
      }
      this.assertNotRevoked(response.deviceId);
      const registration = await this.registration(this.code, this.offer, response, this.pin);
      const spake = new Spake2PlusSession({
        role: "prover",
        context: utf8(AD_PAIR_TRANSCRIPT_DOMAIN),
        idProver: utf8(this.offer.deviceId),
        idVerifier: utf8(response.deviceId),
        w0: registration.w0,
        w1: registration.w1
      });
      const shareP = spake.proverStart();
      this.response = response;
      this.spake = spake;
      this.shareP = shareP;
      this.currentState = "awaiting-verifier-response";
      return new Uint8Array(shareP);
    }
    async respond(shareP) {
      if (this.role !== "responder") {
        throw invalidState("only the responder responds to an initiator share");
      }
      if (this.currentState !== "joined" || !this.offer || !this.response || !this.spake) {
        throw invalidState("responder is not awaiting an initiator share");
      }
      const reply = await this.spake.verifierRespond(shareP);
      const evidence = this.evidence(
        shareP,
        reply.share,
        reply.expectedConfirmation,
        reply.confirmation
      );
      const transcript = canonicalPairingTranscript({
        offer: this.offer,
        response: this.response,
        pake: evidence
      });
      const signature = await this.identity.sign(transcript);
      this.shareP = new Uint8Array(shareP);
      this.shareV = new Uint8Array(reply.share);
      this.responderSignature = new Uint8Array(signature);
      this.currentState = "awaiting-initiator";
      return {
        share: new Uint8Array(reply.share),
        confirmation: new Uint8Array(reply.confirmation),
        signature: new Uint8Array(signature)
      };
    }
    async finishInitiator(shareV, responderConfirmation, responderSignature) {
      if (this.role !== "initiator") {
        throw invalidState("only the initiator finishes the initiator exchange");
      }
      if (this.currentState !== "awaiting-verifier-response" || !this.session || !this.offer || !this.response || !this.spake || !this.shareP) {
        throw invalidState("initiator is not awaiting a responder response");
      }
      const result = await this.spake.proverFinish(shareV, responderConfirmation);
      const evidence = this.evidence(
        this.shareP,
        shareV,
        result.confirmation,
        result.expectedConfirmation,
        new Uint8Array(result.keys.kShared)
      );
      const transcript = canonicalPairingTranscript({
        offer: this.offer,
        response: this.response,
        pake: evidence
      });
      const signature = await this.identity.sign(transcript);
      this.assertNotRevoked(this.response.deviceId);
      const pairing = await this.session.finish({
        pakeExchange: evidence,
        initiatorSignature: signature,
        responderSignature,
        expectedTranscriptHash: await this.transcriptHash(evidence)
      });
      this.currentState = "completed";
      return {
        result: pairing,
        share: new Uint8Array(this.shareP),
        confirmation: new Uint8Array(result.confirmation),
        signature: new Uint8Array(signature)
      };
    }
    async finishResponder(initiatorConfirmation, initiatorSignature) {
      if (this.role !== "responder") {
        throw invalidState("only the responder finishes the responder exchange");
      }
      if (this.currentState !== "awaiting-initiator" || !this.session || !this.offer || !this.response || !this.spake || !this.shareP || !this.shareV || !this.responderSignature) {
        throw invalidState("responder is not awaiting an initiator confirmation");
      }
      const result = await this.spake.verifierFinish(initiatorConfirmation);
      const evidence = this.evidence(
        this.shareP,
        this.shareV,
        initiatorConfirmation,
        result.confirmation,
        new Uint8Array(result.keys.kShared)
      );
      this.assertNotRevoked(this.offer.deviceId);
      const pairing = await this.session.finish({
        pakeExchange: evidence,
        initiatorSignature,
        responderSignature: this.responderSignature,
        expectedTranscriptHash: await this.transcriptHash(evidence)
      });
      this.currentState = "completed";
      return {
        result: pairing,
        share: new Uint8Array(this.shareV),
        confirmation: new Uint8Array(result.confirmation),
        signature: new Uint8Array(this.responderSignature)
      };
    }
    async registration(code, offer, response, pin) {
      return derivePairingCodeRegistration({
        code,
        initiatorDeviceId: offer.deviceId,
        responderDeviceId: response.deviceId,
        ...pin === void 0 ? {} : { pin }
      });
    }
    evidence(initiatorShare, responderShare, initiatorConfirmation, responderConfirmation, sharedSecret = new Uint8Array()) {
      return {
        initiatorShare: bytesToBase64Url(initiatorShare),
        responderShare: bytesToBase64Url(responderShare),
        initiatorConfirmation: bytesToBase64Url(initiatorConfirmation),
        responderConfirmation: bytesToBase64Url(responderConfirmation),
        sharedSecret: bytesToBase64Url(sharedSecret)
      };
    }
    async transcriptHash(evidence) {
      if (!this.offer || !this.response) {
        throw invalidState("pairing payloads are missing");
      }
      return sha256(
        canonicalPairingTranscript({
          offer: this.offer,
          response: this.response,
          pake: evidence
        })
      );
    }
    assertNotRevoked(deviceId) {
      if (this.registry?.isRevoked(deviceId)) {
        throw new PairingValidationError("revoked-device", "pairing device has been revoked");
      }
    }
  };
  function decodeText(value) {
    return typeof value === "string" ? value : new TextDecoder().decode(value);
  }

  // src/sync/envelope.ts
  var SYNC_TAG_BYTES = 16;
  var SYNC_KEY_BYTES = 32;
  var SyncKeyError = class extends Error {
    constructor(message2) {
      super(`InvalidSyncKey: ${message2}`);
      this.code = "InvalidSyncKey";
      this.name = "SyncKeyError";
    }
  };
  var textEncoder = new TextEncoder();
  function ownedBytes(value) {
    const copy = new Uint8Array(new ArrayBuffer(value.byteLength));
    copy.set(value);
    return copy;
  }
  async function importWorkspaceSyncKey(rawKey) {
    if (rawKey.length !== SYNC_KEY_BYTES) {
      throw new SyncKeyError(`a workspace sync key must be ${SYNC_KEY_BYTES} bytes.`);
    }
    return crypto.subtle.importKey("raw", ownedBytes(rawKey), { name: "AES-GCM" }, false, [
      "encrypt",
      "decrypt"
    ]);
  }
  var PAIRING_SYNC_SALT = "airdesk.sync.v1";
  var PAIRING_SYNC_INFO = "pairing-workspace-sync";
  async function derivePairingWorkspaceSyncKeyBytes(secret) {
    if (secret.length < SYNC_TAG_BYTES) {
      throw new SyncKeyError("pairing sync key material is too short.");
    }
    const material = await crypto.subtle.importKey("raw", ownedBytes(secret), "HKDF", false, [
      "deriveBits"
    ]);
    const bits = await crypto.subtle.deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: textEncoder.encode(PAIRING_SYNC_SALT),
        info: textEncoder.encode(PAIRING_SYNC_INFO)
      },
      material,
      SYNC_KEY_BYTES * 8
    );
    return new Uint8Array(bits);
  }
  async function derivePairingWorkspaceSyncKey(secret) {
    return importWorkspaceSyncKey(await derivePairingWorkspaceSyncKeyBytes(secret));
  }

  // src/identity/pairing-wire.ts
  var PAIRING_WIRE_PROTOCOL = "adpair-wire";
  var PAIRING_WIRE_VERSION = 1;
  var MAX_PAYLOAD_BYTES = 1048576;
  var PairingWireError = class extends Error {
    constructor(code, message2) {
      super(message2);
      this.name = "PairingWireError";
      this.code = code;
    }
  };
  function validatePayload(bytes, name) {
    if (!(bytes instanceof Uint8Array) || bytes.length === 0 || bytes.length > MAX_PAYLOAD_BYTES) {
      throw new PairingWireError("invalid-payload", `Invalid pairing wire payload: ${name}.`);
    }
    return bytes;
  }
  function message(kind, payload) {
    const result = {
      protocol: PAIRING_WIRE_PROTOCOL,
      version: PAIRING_WIRE_VERSION,
      kind,
      ...payload
    };
    validateMessage(result);
    return result;
  }
  function pairingWireResponse(response) {
    return message("response", { response });
  }
  function pairingWireShare(share) {
    return message("share", { share });
  }
  function pairingWireVerifierResponse(share, confirmation, signature) {
    return message("verifier-response", { share, confirmation, signature });
  }
  function pairingWireInitiatorFinish(confirmation, signature) {
    return message("initiator-finish", { confirmation, signature });
  }
  function pairingWireResponderFinish(confirmation, signature) {
    return message("responder-finish", { confirmation, signature });
  }
  function validateMessage(value) {
    if (value.protocol !== PAIRING_WIRE_PROTOCOL) {
      throw new PairingWireError("unsupported-protocol", "Unsupported pairing message protocol.");
    }
    if (value.version !== PAIRING_WIRE_VERSION) {
      throw new PairingWireError("unsupported-version", "Unsupported pairing message version.");
    }
    switch (value.kind) {
      case "response":
        requireOnly(value, ["response"]);
        break;
      case "share":
        requireOnly(value, ["share"]);
        break;
      case "verifier-response":
        requireOnly(value, ["share", "confirmation", "signature"]);
        break;
      case "initiator-finish":
      case "responder-finish":
        requireOnly(value, ["confirmation", "signature"]);
        break;
      default:
        throw new PairingWireError("invalid-payload", `Invalid pairing wire kind: ${String(value.kind)}.`);
    }
  }
  function requireOnly(value, names) {
    const allowed = new Set(names);
    for (const name of ["response", "share", "confirmation", "signature"]) {
      if (allowed.has(name)) {
        validatePayload(value[name], name);
      } else if (value[name] !== void 0) {
        throw new PairingWireError("invalid-payload", `Invalid pairing wire message: ${value.kind}.`);
      }
    }
  }
  function encodePairingWireMessage(value) {
    validateMessage(value);
    const encoded = {
      protocol: value.protocol,
      version: value.version,
      kind: value.kind
    };
    for (const name of ["response", "share", "confirmation", "signature"]) {
      const payload = value[name];
      if (payload !== void 0) encoded[name] = bytesToBase64(payload);
    }
    return new TextEncoder().encode(JSON.stringify(encoded));
  }
  function decodePairingWireMessage(serialized) {
    let parsed;
    try {
      const text = typeof serialized === "string" ? serialized : new TextDecoder().decode(serialized);
      parsed = JSON.parse(text);
    } catch {
      throw new PairingWireError("malformed", "Pairing message is malformed.");
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new PairingWireError("malformed", "Pairing message is malformed.");
    }
    const record = parsed;
    if (typeof record.protocol !== "string") {
      throw new PairingWireError("malformed", "Pairing message is malformed.");
    }
    if (record.protocol !== PAIRING_WIRE_PROTOCOL) {
      throw new PairingWireError("unsupported-protocol", "Unsupported pairing message protocol.");
    }
    if (record.version !== PAIRING_WIRE_VERSION) {
      throw new PairingWireError("unsupported-version", "Unsupported pairing message version.");
    }
    if (typeof record.kind !== "string") {
      throw new PairingWireError("malformed", "Pairing message is malformed.");
    }
    const payload = {};
    for (const name of ["response", "share", "confirmation", "signature"]) {
      const value = record[name];
      if (value === void 0) continue;
      if (typeof value !== "string") {
        throw new PairingWireError("invalid-payload", `Invalid pairing wire payload: ${name}.`);
      }
      try {
        payload[name] = base64ToBytes(value);
      } catch {
        throw new PairingWireError("invalid-payload", `Invalid pairing wire payload: ${name}.`);
      }
    }
    const result = {
      protocol: PAIRING_WIRE_PROTOCOL,
      version: PAIRING_WIRE_VERSION,
      kind: record.kind,
      ...payload
    };
    validateMessage(result);
    return result;
  }

  // src/identity/pairing-live.ts
  var PairingLiveError = class extends Error {
    constructor(code, message2) {
      super(message2);
      this.name = "PairingLiveError";
      this.code = code;
    }
  };
  var AdPairLiveSession = class {
    constructor(role, identity, options = {}) {
      this.currentState = "idle";
      this.role = role;
      this.registry = options.registry;
      this.coordinator = new AdPairCoordinator(
        role === "initiator" ? "initiator" : "responder",
        identity,
        {
          ...options.now === void 0 ? {} : { now: options.now },
          ...options.registry === void 0 ? {} : { registry: options.registry }
        }
      );
    }
    get state() {
      return this.currentState;
    }
    get code() {
      return this.serializedCode;
    }
    get pin() {
      return this.personalIdentificationNumber;
    }
    get shortAuthenticationString() {
      return this.sas;
    }
    get peerDeviceId() {
      return this.peer;
    }
    get result() {
      return this.pairingResult;
    }
    get lastError() {
      return this.errorMessage;
    }
    startInitiator(mode, channelBinding, options = {}) {
      if (this.role !== "initiator" || this.currentState !== "idle") {
        throw this.fail(new PairingLiveError("invalid-state", "pairing host is not idle"));
      }
      try {
        const start = this.coordinator.startInitiator(
          mode,
          channelBinding,
          options.expiresIn ?? 6e4,
          options.endpointHint,
          options.capabilities ?? []
        );
        this.serializedCode = start.challenge.serialized;
        this.personalIdentificationNumber = start.challenge.pin;
        this.currentState = "waiting-for-response";
        return {
          code: start.challenge.serialized,
          ...start.challenge.pin === void 0 ? {} : { pin: start.challenge.pin }
        };
      } catch (error) {
        throw this.fail(error);
      }
    }
    async joinResponder(code, pin, options = {}) {
      if (this.role !== "responder" || this.currentState !== "idle") {
        throw this.fail(new PairingLiveError("invalid-state", "pairing controller is not idle"));
      }
      try {
        const join = await this.coordinator.joinResponder(
          code,
          pin,
          options.expiresIn ?? 6e4,
          options.endpointHint,
          options.capabilities ?? []
        );
        this.peer = join.offer.deviceId;
        this.currentState = "awaiting-share";
        return encodePairingWireMessage(pairingWireResponse(utf8(join.responseData)));
      } catch (error) {
        throw this.fail(error);
      }
    }
    async receive(data) {
      try {
        const message2 = decodePairingWireMessage(data);
        if (this.role === "initiator") {
          return await this.receiveInitiator(message2);
        }
        return await this.receiveResponder(message2);
      } catch (error) {
        throw this.fail(error);
      }
    }
    confirmShortAuthenticationString(entered) {
      if (this.currentState !== "awaiting-sas" || !this.pairingResult) {
        throw this.fail(new PairingLiveError("invalid-state", "pairing is not awaiting verification"));
      }
      if (entered.trim() !== this.pairingResult.shortAuthenticationString) {
        throw this.fail(
          new PairingLiveError("sas-mismatch", "pairing verification code does not match")
        );
      }
      if (this.registry && this.peer) this.registry.trust(this.peer);
      this.currentState = "completed";
      return this.pairingResult;
    }
    async workspaceSyncKey() {
      if (this.currentState !== "completed" || !this.pairingResult) {
        throw new PairingLiveError("invalid-state", "pairing is not verified");
      }
      return derivePairingWorkspaceSyncKey(this.pairingResult.sessionKeys.transport.bytes);
    }
    cancel() {
      this.currentState = "idle";
      this.serializedCode = void 0;
      this.personalIdentificationNumber = void 0;
      this.sas = void 0;
      this.peer = void 0;
      this.pairingResult = void 0;
      this.errorMessage = void 0;
    }
    async receiveInitiator(message2) {
      if (message2.kind === "response" && this.currentState === "waiting-for-response") {
        if (!message2.response) throw new PairingLiveError("invalid-state", "response payload missing");
        const response = this.coordinator.state === "offer-created" ? this.peerFromResponse(message2.response) : void 0;
        const share = await this.coordinator.acceptResponse(message2.response);
        this.peer = response;
        this.currentState = "awaiting-verifier-response";
        return [encodePairingWireMessage(pairingWireShare(share))];
      }
      if (message2.kind === "verifier-response" && this.currentState === "awaiting-verifier-response") {
        if (!message2.share || !message2.confirmation || !message2.signature) {
          throw new PairingLiveError("invalid-state", "verifier response is incomplete");
        }
        const completion = await this.coordinator.finishInitiator(
          message2.share,
          message2.confirmation,
          message2.signature
        );
        this.complete(completion.result);
        return [
          encodePairingWireMessage(
            pairingWireInitiatorFinish(completion.confirmation, completion.signature)
          )
        ];
      }
      if (message2.kind === "responder-finish") {
        return [];
      }
      throw new PairingLiveError("invalid-state", "pairing message is not expected");
    }
    async receiveResponder(message2) {
      if (message2.kind === "share" && this.currentState === "awaiting-share") {
        if (!message2.share) throw new PairingLiveError("invalid-state", "share payload missing");
        const response = await this.coordinator.respond(message2.share);
        this.currentState = "awaiting-initiator-finish";
        return [
          encodePairingWireMessage(
            pairingWireVerifierResponse(
              response.share,
              response.confirmation,
              response.signature
            )
          )
        ];
      }
      if (message2.kind === "initiator-finish" && this.currentState === "awaiting-initiator-finish") {
        if (!message2.confirmation || !message2.signature) {
          throw new PairingLiveError("invalid-state", "initiator finish is incomplete");
        }
        const completion = await this.coordinator.finishResponder(
          message2.confirmation,
          message2.signature
        );
        this.complete(completion.result);
        return [
          encodePairingWireMessage(
            pairingWireResponderFinish(completion.confirmation, completion.signature)
          )
        ];
      }
      throw new PairingLiveError("invalid-state", "pairing message is not expected");
    }
    complete(result) {
      const peer = this.role === "initiator" ? result.response : result.offer;
      this.pairingResult = result;
      this.sas = result.shortAuthenticationString;
      this.peer = peer.deviceId;
      this.registry?.enrollPending({
        deviceId: peer.deviceId,
        publicKey: peer.publicKey
      });
      this.currentState = "awaiting-sas";
    }
    peerFromResponse(response) {
      try {
        const payload = JSON.parse(new TextDecoder().decode(response));
        return typeof payload.deviceId === "string" ? payload.deviceId : void 0;
      } catch {
        return void 0;
      }
    }
    fail(error) {
      const value = error instanceof Error ? error : new Error(String(error));
      this.errorMessage = value.message;
      this.currentState = "failed";
      return value;
    }
  };

  // src/identity/registry.ts
  var DEVICE_ID_PATTERN2 = /^ad-device:[0-9a-f]{64}$/;
  var DeviceRegistryError = class extends Error {
    constructor(code, message2) {
      super(message2);
      this.name = "DeviceRegistryError";
      this.code = code;
    }
  };
  function cloneRecord(record) {
    return { ...record, requestedCapabilities: [...record.requestedCapabilities] };
  }
  var DeviceRegistry = class {
    constructor(options = {}) {
      this.devices = /* @__PURE__ */ new Map();
      this.now = options.now ?? Date.now;
      this.createLeaseId = options.createLeaseId ?? (() => bytesToBase64Url(randomBytes(16)));
    }
    pair(enrollment) {
      if (!DEVICE_ID_PATTERN2.test(enrollment.deviceId)) {
        throw new DeviceRegistryError("invalid-device-id", "invalid device id");
      }
      if (!enrollment.publicKey || enrollment.publicKey.length > 2048) {
        throw new DeviceRegistryError("invalid-public-key", "invalid public key");
      }
      const existing = this.devices.get(enrollment.deviceId);
      if (existing && existing.revokedAt !== null) {
        throw new DeviceRegistryError("device-revoked", "revoked device cannot be re-paired");
      }
      const requestedCapabilities = Object.freeze([
        ...new Set(enrollment.requestedCapabilities ?? [])
      ]);
      const record = {
        deviceId: enrollment.deviceId,
        publicKey: enrollment.publicKey,
        pairedAt: enrollment.pairedAt ?? this.now(),
        revokedAt: null,
        trustState: existing?.trustState === "trusted" ? "trusted" : enrollment.trustState ?? "trusted",
        requestedCapabilities,
        epoch: existing?.epoch ?? 0
      };
      this.devices.set(record.deviceId, record);
      return cloneRecord(record);
    }
    enrollPending(enrollment) {
      return this.pair({ ...enrollment, trustState: "pending" });
    }
    trust(deviceId) {
      const record = this.devices.get(deviceId);
      if (!record) throw new DeviceRegistryError("device-unknown", "device is not paired");
      if (record.revokedAt !== null) {
        throw new DeviceRegistryError("device-revoked", "revoked device cannot be trusted");
      }
      record.trustState = "trusted";
      return cloneRecord(record);
    }
    revoke(deviceId) {
      const record = this.devices.get(deviceId);
      if (!record || record.revokedAt !== null) return false;
      record.revokedAt = this.now();
      record.trustState = "revoked";
      record.epoch += 1;
      return true;
    }
    get(deviceId) {
      const record = this.devices.get(deviceId);
      return record ? cloneRecord(record) : null;
    }
    list() {
      return [...this.devices.values()].map(cloneRecord);
    }
    isTrusted(deviceId) {
      const record = this.devices.get(deviceId);
      return Boolean(record && record.revokedAt === null && record.trustState === "trusted");
    }
    isRevoked(deviceId) {
      const record = this.devices.get(deviceId);
      return Boolean(record && record.revokedAt !== null);
    }
    capabilities(deviceId) {
      void deviceId;
      return Object.freeze([]);
    }
    issueSession(deviceId, ttlMs) {
      if (!Number.isSafeInteger(ttlMs) || ttlMs <= 0) {
        throw new DeviceRegistryError("invalid-ttl", "invalid lease lifetime");
      }
      const record = this.devices.get(deviceId);
      if (!record) throw new DeviceRegistryError("device-unknown", "device is not paired");
      if (record.revokedAt !== null) {
        throw new DeviceRegistryError("device-revoked", "device has been revoked");
      }
      if (record.trustState !== "trusted") {
        throw new DeviceRegistryError("device-pending", "device has not been trusted");
      }
      const issuedAt = this.now();
      return {
        deviceId,
        leaseId: this.createLeaseId(),
        issuedAt,
        expiresAt: issuedAt + ttlMs,
        epoch: record.epoch
      };
    }
    validateLease(lease) {
      const record = this.devices.get(lease.deviceId);
      if (!record || record.revokedAt !== null || record.trustState !== "trusted") return false;
      if (lease.epoch !== record.epoch) return false;
      return lease.expiresAt > this.now();
    }
  };

  // src/identity/persistent-store.ts
  var PersistentKeyStore = class {
    constructor(storage) {
      this.storage = storage;
    }
    async load() {
      return this.storage.get();
    }
    async save(identity) {
      await this.storage.set(identity);
    }
    async clear() {
      await this.storage.delete();
    }
  };
  var DEFAULT_IDENTITY_DB_NAME = "airdesk-identity";
  var DEFAULT_IDENTITY_STORE_NAME = "identity";
  var IDENTITY_RECORD_KEY = "browser-identity";
  function openIdentityDatabase(factory, dbName, storeName) {
    return new Promise((resolve, reject) => {
      const request = factory.open(dbName);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(storeName)) {
          database.createObjectStore(storeName);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("identity database failed to open"));
      request.onblocked = () => reject(new Error("identity database is blocked"));
    });
  }
  function withIdentityStore(database, storeName, mode, run) {
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      const request = run(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? new Error("identity transaction aborted"));
      transaction.onerror = () => reject(transaction.error ?? new Error("identity transaction failed"));
    });
  }
  function createIndexedDbIdentityStorage(options = {}) {
    const factory = options.factory ?? (typeof indexedDB === "undefined" ? null : indexedDB);
    const databaseName = options.databaseName ?? DEFAULT_IDENTITY_DB_NAME;
    const storeName = options.storeName ?? DEFAULT_IDENTITY_STORE_NAME;
    const unavailable = Promise.reject(
      new Error("indexeddb is unavailable for identity persistence")
    );
    void unavailable.catch(() => {
    });
    const withDatabase = async (run) => {
      if (!factory) throw new Error("indexeddb is unavailable for identity persistence");
      const database = await openIdentityDatabase(factory, databaseName, storeName);
      try {
        return await run(database);
      } finally {
        database.close();
      }
    };
    return {
      async get() {
        return withDatabase(async (database) => {
          const record = await withIdentityStore(
            database,
            storeName,
            "readonly",
            (store) => store.get(IDENTITY_RECORD_KEY)
          );
          return record ?? null;
        });
      },
      async set(record) {
        await withDatabase(async (database) => {
          await withIdentityStore(
            database,
            storeName,
            "readwrite",
            (store) => store.put(record, IDENTITY_RECORD_KEY)
          );
        });
      },
      async delete() {
        await withDatabase(async (database) => {
          await withIdentityStore(
            database,
            storeName,
            "readwrite",
            (store) => store.delete(IDENTITY_RECORD_KEY)
          );
        });
      }
    };
  }

  // src/endpoint/pairing-join.ts
  var utf82 = new TextEncoder();
  var utf16 = new TextDecoder();
  var PairingJoinFlow = class {
    constructor(dependencies) {
      this.detachSignal = null;
      this.currentPhase = "idle";
      this.delivering = false;
      this.disposed = false;
      this.queue = [];
      this.session = dependencies.session;
      this.transport = dependencies.transport;
      this.onPhase = dependencies.onPhase;
    }
    get phase() {
      return this.currentPhase;
    }
    async join(code, pin) {
      if (this.currentPhase !== "idle" && this.currentPhase !== "failed") {
        throw new Error("pairing join is already running");
      }
      try {
        this.listen();
        const response = await this.session.joinResponder(code, pin);
        this.transport.send(utf16.decode(response));
        this.setPhase("joining");
        await this.deliverIncomingUntilSettled();
      } catch (error) {
        this.fail(error instanceof Error ? error : new Error(String(error)));
      }
    }
    confirm(entered) {
      if (this.currentPhase !== "awaiting-sas") {
        throw new Error("pairing join is not awaiting verification");
      }
      try {
        this.session.confirmShortAuthenticationString(entered);
        this.setPhase("completed");
      } catch (error) {
        this.fail(error instanceof Error ? error : new Error(String(error)));
      }
    }
    dispose() {
      this.disposed = true;
      this.detachSignal?.();
      this.detachSignal = null;
    }
    listen() {
      if (this.detachSignal) return;
      this.detachSignal = this.transport.onSignal((signal) => {
        void this.ingest(signal);
      });
    }
    async ingest(signal) {
      if (this.disposed) return;
      this.queue.push(signal);
      if (this.delivering) return;
      await this.deliverIncomingUntilSettled();
    }
    async deliverIncomingUntilSettled() {
      this.delivering = true;
      try {
        while (this.queue.length > 0) {
          if (this.disposed) return;
          const signal = this.queue.shift();
          const outputs = await this.session.receive(utf82.encode(signal));
          for (const output of outputs) {
            this.transport.send(utf16.decode(output));
          }
          if (this.session.state === "awaiting-sas") {
            this.setPhase("awaiting-sas", { sas: this.session.shortAuthenticationString });
            return;
          }
          if (this.session.state === "completed") {
            this.setPhase("completed");
            return;
          }
        }
      } catch (error) {
        this.fail(error instanceof Error ? error : new Error(String(error)));
      } finally {
        this.delivering = false;
      }
    }
    setPhase(phase, detail) {
      this.currentPhase = phase;
      this.onPhase(phase, detail);
    }
    fail(error) {
      this.setPhase("failed", { error: error.message });
    }
  };

  // src/endpoint/pairing.ts
  var OPEN = 1;
  function bytesFrom(data) {
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) {
      return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    }
    return null;
  }
  var PairingRelayChannel = class {
    constructor(url, dependencies = {}) {
      this.currentState = "connecting";
      this.signalsSent = 0;
      this.signalsReceived = 0;
      this.relayError = null;
      this.signalHandlers = /* @__PURE__ */ new Set();
      this.binaryHandlers = /* @__PURE__ */ new Set();
      this.stateHandlers = /* @__PURE__ */ new Set();
      this.teardown = [];
      const factory = dependencies.socketFactory ?? ((socketUrl2) => new WebSocket(socketUrl2));
      this.socket = factory(url);
      this.socket.binaryType = "arraybuffer";
      const messageListener = (event) => {
        if (typeof event.data === "string") {
          this.signalsReceived += 1;
          for (const handler of [...this.signalHandlers]) handler(event.data);
          return;
        }
        const bytes = bytesFrom(event.data);
        if (!bytes) return;
        for (const handler of [...this.binaryHandlers]) handler(bytes);
      };
      const closeListener = () => {
        this.currentState = "closed";
        for (const handler of [...this.stateHandlers]) handler(this.currentState);
      };
      const openListener = () => {
        this.currentState = "open";
        for (const handler of [...this.stateHandlers]) handler(this.currentState);
      };
      const errorListener = () => {
        this.relayError = "relay-error";
      };
      this.socket.addEventListener("message", messageListener);
      this.socket.addEventListener("close", closeListener);
      this.socket.addEventListener("open", openListener);
      this.socket.addEventListener("error", errorListener);
      this.teardown.push(() => {
        this.socket.removeEventListener("message", messageListener);
        this.socket.removeEventListener("close", closeListener);
        this.socket.removeEventListener("open", openListener);
        this.socket.removeEventListener("error", errorListener);
      });
      if (this.socket.readyState === OPEN) openListener();
    }
    get state() {
      return this.currentState;
    }
    get lastError() {
      return this.relayError;
    }
    status() {
      return {
        state: this.currentState,
        signalsSent: this.signalsSent,
        signalsReceived: this.signalsReceived,
        lastError: this.relayError
      };
    }
    onSignal(handler) {
      this.signalHandlers.add(handler);
      return () => {
        this.signalHandlers.delete(handler);
      };
    }
    onBinary(handler) {
      this.binaryHandlers.add(handler);
      return () => {
        this.binaryHandlers.delete(handler);
      };
    }
    onStateChange(handler) {
      this.stateHandlers.add(handler);
      return () => {
        this.stateHandlers.delete(handler);
      };
    }
    sendSignal(signal) {
      this.assertOpen();
      this.socket.send(signal);
      this.signalsSent += 1;
    }
    sendBinary(data) {
      this.assertOpen();
      this.socket.send(data);
    }
    close() {
      for (const dispose of this.teardown) dispose();
      this.teardown.length = 0;
      this.signalHandlers.clear();
      this.binaryHandlers.clear();
      this.stateHandlers.clear();
      if (this.currentState !== "closed") {
        this.currentState = "closed";
        this.socket.close(1e3, "pairing-relay-close");
      }
    }
    assertOpen() {
      if (this.currentState !== "open" || this.socket.readyState !== OPEN) {
        throw new Error("pairing relay is not open");
      }
    }
  };
  function pairingRelaySignalTransport(channel) {
    return {
      send(signal) {
        channel.sendSignal(signal);
      },
      onSignal(handler) {
        return channel.onSignal(handler);
      }
    };
  }
  function derivePairingURL(endpointURL, token) {
    const url = new URL(endpointURL);
    url.pathname = "/pairing";
    if (token !== void 0) {
      url.searchParams.set("token", token);
    }
    return url.toString();
  }

  // src/endpoint/page.ts
  var ID_PATTERN2 = /^[A-Za-z0-9._:-]{1,256}$/;
  var createDefaultPairingJoinSession = async () => {
    let identity;
    try {
      identity = await loadOrCreateBrowserIdentity({
        store: new PersistentKeyStore(createIndexedDbIdentityStorage()),
        allowCreate: true
      });
    } catch {
      identity = await createBrowserIdentity({ store: new MemoryKeyStore() });
    }
    return new AdPairLiveSession("responder", identity, { registry: new DeviceRegistry() });
  };
  var MAX_AUTO_RECONNECTS = 8;
  var MAX_PACING_SAMPLES = 16;
  var DEFAULT_SURFACE_STALL_MS = 5e3;
  var DEFAULT_SURFACE_POLL_MS = 1e3;
  var DEFAULT_RECONNECT_BASE_MS = 500;
  var DEFAULT_RECONNECT_MAX_MS = 5e3;
  function identifier(value, name) {
    if (!value || !ID_PATTERN2.test(value)) {
      throw new BrowserEndpointError("invalid-state", `invalid ${name}`);
    }
    return value;
  }
  function readPresentationConfig(location) {
    const params = new URLSearchParams(location.search);
    const endpoint = parseLoopbackEndpoint(params.get("endpoint") ?? "");
    const endpointURL = new URL(endpoint.url);
    const token = params.get("token") ?? "";
    validateSessionToken(token);
    const page = parseLoopbackOrigin(location.origin);
    const videoParam = params.get("video");
    if (videoParam !== null && videoParam !== "" && videoParam !== "1") {
      throw new BrowserEndpointError("invalid-state", "invalid video flag");
    }
    const pairingParam = params.get("pairing");
    if (pairingParam !== null && pairingParam !== "" && pairingParam !== "1") {
      throw new BrowserEndpointError("invalid-state", "invalid pairing flag");
    }
    return {
      endpoint: endpoint.url,
      endpointPath: endpointURL.pathname || "/endpoint",
      port: endpoint.port,
      token,
      workspaceId: identifier(params.get("workspace"), "workspace id"),
      displaySessionId: identifier(params.get("display"), "display session id"),
      pageOrigin: page.origin,
      video: videoParam === "1",
      pairing: pairingParam === "1"
    };
  }
  function statusLabel(status) {
    switch (status) {
      case "idle":
        return "Idle";
      case "connecting":
        return "Connecting";
      case "registering":
        return "Registering";
      case "connected":
        return "Connected";
      case "disconnected":
        return "Disconnected";
      case "failed":
        return "Failed";
    }
  }
  function requireElement(document, id) {
    const element = document.getElementById(id);
    if (!element) {
      throw new Error(`missing endpoint page element: ${id}`);
    }
    return element;
  }
  function startEndpointPage(window2, transport, options = {}) {
    const config = readPresentationConfig(window2.location);
    const document = window2.document;
    const client = new BrowserEndpointClient({
      port: config.port,
      pageOrigin: config.pageOrigin,
      token: config.token,
      workspaceId: config.workspaceId,
      displaySessionId: config.displaySessionId,
      transport: transport ?? new WebSocketControlTransport({ path: config.endpointPath }),
      viewport: {
        width: Math.max(1, Math.round(window2.innerWidth)),
        height: Math.max(1, Math.round(window2.innerHeight))
      }
    });
    const status = requireElement(document, "endpoint-status");
    const detail = requireElement(document, "endpoint-detail");
    const error = requireElement(document, "endpoint-error");
    const reconnect = requireElement(document, "endpoint-reconnect");
    const fullscreenButton = document.getElementById("endpoint-fullscreen");
    const workspace = requireElement(document, "endpoint-workspace");
    const display = requireElement(document, "endpoint-display");
    const endpoint = requireElement(document, "endpoint-url");
    const indicator = requireElement(document, "endpoint-indicator");
    const surface = requireElement(document, "endpoint-surface");
    const videoCanvas = requireElement(document, "endpoint-video");
    const surfaceState = requireElement(document, "endpoint-surface-state");
    const now = options.now ?? (() => performance.now());
    const stallAfterMs = Math.max(1, options.stallAfterMs ?? DEFAULT_SURFACE_STALL_MS);
    const surfacePollMs = Math.max(1, options.surfacePollMs ?? DEFAULT_SURFACE_POLL_MS);
    const reconnectBaseDelayMs = Math.max(1, options.reconnectBaseDelayMs ?? DEFAULT_RECONNECT_BASE_MS);
    const reconnectMaxDelayMs = Math.max(
      reconnectBaseDelayMs,
      options.reconnectMaxDelayMs ?? DEFAULT_RECONNECT_MAX_MS
    );
    let disposed = false;
    let reconnectTimer = null;
    let reconnectAttempts = 0;
    let surfaceRevision = -1;
    let surfaceFrames = 0;
    let lastFrameAtMs = null;
    let surfaceSkipped = 0;
    let frameIntervalsMs = [];
    let surfacePollTimer = null;
    let videoActive = false;
    let videoFallbackReason = null;
    let videoDecoder = null;
    let pairingRelayChannel = null;
    let pairingJoinFlow = null;
    const drawVideoFrame = (raw) => {
      const frame = raw;
      if (!frame || typeof frame.displayWidth !== "number" || typeof frame.displayHeight !== "number" || typeof frame.close !== "function") {
        return;
      }
      const context = videoCanvas.getContext("2d");
      if (context) {
        videoCanvas.width = frame.displayWidth;
        videoCanvas.height = frame.displayHeight;
        context.drawImage(frame, 0, 0);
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
    function setupPairingPanel() {
      const panel = requireElement(document, "endpoint-pairing");
      const codeInput = requireElement(document, "pairing-code");
      const pinInput = requireElement(document, "pairing-pin");
      const joinButton = requireElement(document, "pairing-join");
      const resetButton = document.getElementById("pairing-reset");
      const joinError = requireElement(document, "pairing-error");
      const sasBox = requireElement(document, "pairing-sas");
      const sasValue = requireElement(document, "pairing-sas-value");
      const sasInput = requireElement(document, "pairing-sas-input");
      const confirmButton = requireElement(document, "pairing-confirm");
      const note = requireElement(document, "pairing-note");
      panel.hidden = false;
      const updatePhase = (phase, detail2) => {
        joinError.textContent = phase === "failed" ? detail2?.error ?? "Pairing failed." : "";
        sasBox.hidden = phase !== "awaiting-sas" && phase !== "completed";
        if (phase === "awaiting-sas" && detail2?.sas) {
          sasValue.textContent = detail2.sas;
          sasInput.focus();
        }
        if (phase === "completed") {
          note.hidden = false;
          note.textContent = "The host registered this tab as a trusted peer for this session.";
        } else if (phase === "idle" || phase === "joining") {
          note.hidden = true;
          note.textContent = "";
        }
        joinButton.disabled = phase === "joining" || phase === "awaiting-sas" || phase === "completed";
        confirmButton.disabled = phase !== "awaiting-sas";
        if (resetButton) {
          resetButton.hidden = phase !== "failed" && phase !== "awaiting-sas";
        }
      };
      const resetFlow = () => {
        pairingJoinFlow?.dispose();
        pairingJoinFlow = null;
        sasInput.value = "";
        sasValue.textContent = "";
        updatePhase("idle");
        codeInput.focus();
      };
      const ensureFlow = async () => {
        if (pairingJoinFlow && pairingJoinFlow.phase !== "failed") return pairingJoinFlow;
        if (pairingJoinFlow) {
          pairingJoinFlow.dispose();
          pairingJoinFlow = null;
        }
        const relay = pairingRelayChannel;
        if (!relay) throw new Error("pairing relay is not enabled");
        const factory = options.pairingJoinSessionFactory ?? createDefaultPairingJoinSession;
        const session = await factory(pairingRelaySignalTransport(relay));
        pairingJoinFlow = new PairingJoinFlow({
          session,
          transport: pairingRelaySignalTransport(relay),
          onPhase: updatePhase
        });
        return pairingJoinFlow;
      };
      const submitJoin = () => {
        void (async () => {
          const code = codeInput.value.trim();
          if (!code) {
            updatePhase("failed", { error: "Enter the host pairing code first." });
            return;
          }
          const pin = pinInput.value.trim();
          sasInput.value = "";
          try {
            const flow = await ensureFlow();
            updatePhase("joining");
            await flow.join(code, pin === "" ? void 0 : pin);
          } catch (joinError2) {
            updatePhase("failed", {
              error: joinError2 instanceof Error ? joinError2.message : String(joinError2)
            });
          }
        })();
      };
      const submitConfirm = () => {
        if (!pairingJoinFlow) return;
        try {
          pairingJoinFlow.confirm(sasInput.value);
        } catch {
          updatePhase("failed", { error: "The verification code does not match." });
        }
      };
      joinButton.addEventListener("click", submitJoin);
      confirmButton.addEventListener("click", submitConfirm);
      resetButton?.addEventListener("click", resetFlow);
      pinInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !joinButton.disabled) {
          event.preventDefault();
          submitJoin();
        }
      });
      sasInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !confirmButton.disabled) {
          event.preventDefault();
          submitConfirm();
        }
      });
    }
    const formatAge = (ageMs) => `${(ageMs / 1e3).toFixed(ageMs < 1e4 ? 1 : 0)}s`;
    const updateSurfaceState = () => {
      const snapshot = client.snapshot();
      if (snapshot.status !== "connected") {
        surfaceState.hidden = true;
        surfaceState.removeAttribute("data-stale");
        surfaceState.textContent = "";
        return;
      }
      const fallbackNote = videoFallbackReason !== null ? ` Video fallback: ${videoFallbackReason}.` : "";
      if (surfaceFrames === 0 || lastFrameAtMs === null) {
        surfaceState.hidden = false;
        surfaceState.removeAttribute("data-stale");
        surfaceState.textContent = `Waiting for the first surface frame.${fallbackNote}`;
        return;
      }
      const ageMs = Math.max(0, now() - lastFrameAtMs);
      const stalled = ageMs >= stallAfterMs;
      surfaceState.hidden = false;
      if (stalled) {
        surfaceState.setAttribute("data-stale", "true");
        surfaceState.textContent = `Stalled \u2014 last surface frame ${formatAge(ageMs)} ago.${fallbackNote}`;
      } else {
        surfaceState.removeAttribute("data-stale");
        const skippedNote = surfaceSkipped > 0 ? ` ${surfaceSkipped} skipped.` : "";
        surfaceState.textContent = `Live \u2014 ${surfaceFrames} ${surfaceFrames === 1 ? "frame" : "frames"}, last ${formatAge(ageMs)} ago.${skippedNote}${fallbackNote}`;
      }
    };
    const clearSurface = () => {
      surfaceRevision = -1;
      surfaceFrames = 0;
      lastFrameAtMs = null;
      surfaceSkipped = 0;
      frameIntervalsMs = [];
      videoActive = false;
      videoCanvas.hidden = true;
      const context = videoCanvas.getContext("2d");
      if (context) context.clearRect(0, 0, videoCanvas.width, videoCanvas.height);
      surface.hidden = true;
      surface.removeAttribute("src");
      updateSurfaceState();
    };
    const updateFullscreenButton = () => {
      if (!fullscreenButton) return;
      const hasSurface = !surface.hidden || !videoCanvas.hidden;
      const activeTarget = videoActive ? videoCanvas : surface;
      const canFullscreen = document.fullscreenEnabled !== false && typeof activeTarget.requestFullscreen === "function";
      fullscreenButton.hidden = !(client.snapshot().status === "connected" && hasSurface && canFullscreen);
      fullscreenButton.textContent = document.fullscreenElement ? "Exit fullscreen" : "Fullscreen";
    };
    const update = () => {
      const snapshot = client.snapshot();
      if (snapshot.status !== "connected" && surfaceRevision >= 0) clearSurface();
      status.textContent = statusLabel(snapshot.status);
      detail.textContent = detailText(snapshot.status);
      error.textContent = snapshot.lastError ? `${snapshot.lastError.code}: ${snapshot.lastError.message}` : "";
      reconnect.disabled = snapshot.status === "connecting" || snapshot.status === "registering" || snapshot.status === "connected";
      workspace.textContent = snapshot.workspaceId;
      display.textContent = snapshot.displaySessionId;
      endpoint.textContent = config.endpoint;
      indicator.dataset.status = snapshot.status;
      updateFullscreenButton();
    };
    const detailText = (statusValue) => {
      if (statusValue === "connected") {
        return surfaceRevision >= 0 ? "Workspace surface live. This display is view-only." : "Display registered. Waiting for workspace surface frames.";
      }
      if (statusValue === "registering") {
        return "Waiting for the loopback host to confirm this display session.";
      }
      if (statusValue === "connecting") {
        return reconnectAttempts > 0 ? `Reconnecting (attempt ${reconnectAttempts} of ${MAX_AUTO_RECONNECTS})\u2026` : "Dialing the loopback host.";
      }
      if (reconnectAttempts >= MAX_AUTO_RECONNECTS) {
        return `Auto-reconnect stopped after ${MAX_AUTO_RECONNECTS} attempts. Check that the AirDesk host is running, then use Reconnect.`;
      }
      if (reconnectAttempts > 0) {
        return `The display session is not connected. Reconnecting (attempt ${reconnectAttempts} of ${MAX_AUTO_RECONNECTS})\u2026`;
      }
      return "The display session is not connected.";
    };
    const scheduleReconnect = () => {
      if (disposed || reconnectTimer !== null || reconnectAttempts >= MAX_AUTO_RECONNECTS) return;
      const delay = Math.min(reconnectMaxDelayMs, reconnectBaseDelayMs * 2 ** reconnectAttempts);
      reconnectAttempts += 1;
      update();
      reconnectTimer = window2.setTimeout(() => {
        reconnectTimer = null;
        if (disposed) return;
        void client.reconnect().catch(() => {
          update();
          scheduleReconnect();
        });
      }, delay);
    };
    const reconnectNow = async () => {
      if (disposed) return;
      if (reconnectTimer !== null) {
        window2.clearTimeout(reconnectTimer);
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
    const updateViewport = () => {
      try {
        client.setViewport(
          Math.max(1, Math.round(window2.innerWidth)),
          Math.max(1, Math.round(window2.innerHeight))
        );
      } catch {
      }
    };
    const onFocusIn = (event) => {
      const target = event.target;
      const name = target?.getAttribute("data-focus-target") ?? target?.id ?? target?.tagName.toLowerCase() ?? "document";
      try {
        client.setFocus(name.slice(0, 512));
      } catch {
      }
    };
    const onFocusOut = () => {
      try {
        client.setFocus(null);
      } catch {
      }
    };
    const onPageHide = () => {
      dispose();
    };
    const recordFrame = (revision) => {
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
    const handleVideoMessage = (message2) => {
      if (!videoDecoder || !isEncodedVideoFrameMessage(message2)) return;
      if (message2.revision <= surfaceRevision) return;
      recordFrame(message2.revision);
      if (videoFallbackReason === null) {
        videoDecoder.handle(message2);
      }
      updateSurfaceState();
    };
    const subscriptions = [
      client.onStatus((next) => {
        if (next === "connected") reconnectAttempts = 0;
        update();
        updateSurfaceState();
        if (next === "disconnected" || next === "failed") scheduleReconnect();
      }),
      client.onError(() => update()),
      client.onDisplayMessage((message2) => {
        if (message2.type === "display.video") {
          handleVideoMessage(message2);
          return;
        }
        if (message2.type !== "display.surface") return;
        if (typeof message2.revision !== "number" || typeof message2.mimeType !== "string" || typeof message2.data !== "string" || message2.revision <= surfaceRevision) {
          return;
        }
        recordFrame(message2.revision);
        surface.src = `data:${message2.mimeType};base64,${message2.data}`;
        surface.hidden = videoActive;
        update();
        updateSurfaceState();
      })
    ];
    surfacePollTimer = window2.setInterval(updateSurfaceState, surfacePollMs);
    const ResizeObserverConstructor = window2.ResizeObserver;
    const resizeObserver = typeof ResizeObserverConstructor === "function" ? new ResizeObserverConstructor(() => updateViewport()) : null;
    resizeObserver?.observe(document.documentElement);
    const toggleFullscreen = () => {
      if (document.fullscreenElement) {
        if (typeof document.exitFullscreen === "function") {
          void Promise.resolve(document.exitFullscreen()).catch(() => {
          });
        }
        return;
      }
      const target = videoActive ? videoCanvas : surface;
      if (typeof target.requestFullscreen === "function") {
        void Promise.resolve(target.requestFullscreen()).catch(() => {
        });
      }
    };
    window2.addEventListener("resize", updateViewport);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("fullscreenchange", updateFullscreenButton);
    window2.addEventListener("pagehide", onPageHide);
    fullscreenButton?.addEventListener("click", toggleFullscreen);
    reconnect.addEventListener("click", () => {
      void reconnectNow();
    });
    function dispose() {
      if (disposed) return;
      disposed = true;
      pairingJoinFlow?.dispose();
      pairingRelayChannel?.close();
      videoDecoder?.dispose();
      if (reconnectTimer !== null) {
        window2.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (surfacePollTimer !== null) {
        window2.clearInterval(surfacePollTimer);
        surfacePollTimer = null;
      }
      for (const unsubscribe of subscriptions) unsubscribe();
      resizeObserver?.disconnect();
      window2.removeEventListener("resize", updateViewport);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("fullscreenchange", updateFullscreenButton);
      window2.removeEventListener("pagehide", onPageHide);
      fullscreenButton?.removeEventListener("click", toggleFullscreen);
      void client.stop();
    }
    update();
    void client.start().catch(() => {
      update();
    });
    return {
      client,
      config,
      videoFallback() {
        return videoFallbackReason;
      },
      pairingRelay() {
        return pairingRelayChannel;
      },
      pairingSignalTransport() {
        return pairingRelayChannel === null ? null : pairingRelaySignalTransport(pairingRelayChannel);
      },
      pairingJoin() {
        return pairingJoinFlow;
      },
      surfacePacing() {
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
      surfaceLiveness() {
        return {
          framesReceived: surfaceFrames,
          lastFrameAgeMs: surfaceFrames === 0 || lastFrameAtMs === null ? null : Math.max(0, now() - lastFrameAtMs),
          stalled: surfaceFrames > 0 && lastFrameAtMs !== null && now() - lastFrameAtMs >= stallAfterMs
        };
      },
      dispose
    };
  }

  // src/endpoint/entry.ts
  function showFatal(error) {
    const document = window.document;
    const status = document.getElementById("endpoint-status");
    const detail = document.getElementById("endpoint-detail");
    const message2 = document.getElementById("endpoint-error");
    const indicator = document.getElementById("endpoint-indicator");
    if (status) status.textContent = "Unavailable";
    if (detail) detail.textContent = "This display link is incomplete or invalid.";
    if (message2) {
      message2.textContent = error instanceof Error ? error.message : "The browser endpoint could not be started.";
    }
    if (indicator) indicator.dataset.status = "failed";
  }
  try {
    startEndpointPage(window);
  } catch (error) {
    showFatal(error);
  }
})();
//# sourceMappingURL=endpoint.js.map
