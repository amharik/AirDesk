# Research Runs Archive

Consolidated archive of 96 historical files from `docs/research/runs/`.

## 2026-11-04-loopback-websocket-baseline.md

# Loopback WebSocket Baseline — 2026-11-04

- **Scenario:** T1 — loopback WebSocket reference transport
- **Commit:** `341bed041afd`
- **Runner:** Mac mini (Macmini8,1), Intel Core i5-4278U, 8 GB, macOS 15.5
- **Toolchain:** Deno 2.9.4
- **Samples:** 30 per payload size
- **Scope:** reference measurement only; no candidate comparison

| Payload | p50 RTT | p95 RTT | p99 RTT | Reconnect | Delivered | Result |
| --- | --- | --- | --- | --- | --- | --- |
| 64 B | 0.212 ms | 1.177 ms | 1.350 ms | 2.118 ms | 30/30 | pass |
| 1 KiB | 0.448 ms | 1.393 ms | 1.773 ms | 4.053 ms | 30/30 | pass |
| 16 KiB | 0.339 ms | 1.667 ms | 2.441 ms | 1.840 ms | 30/30 | pass |

All runs completed without delivery failures or reconnect failures. The loopback numbers are dominated by local scheduling and are not a network budget. The 16 KiB p50 should not be read as faster than 1 KiB; the difference is within local noise.

Raw runs:

- `2026-11-04T133926Z-loopback-websocket-baseline-64b/`
- `2026-11-04T133931Z-loopback-websocket-baseline-1024b/`
- `2026-11-04T133936Z-loopback-websocket-baseline-16384b/`

Next: run the same T1 procedure against WebTransport, WebRTC, Iroh/QUIC and SSH/tmux adapters once each adapter exists.

## 2026-11-04-webrtc-baseline.md

# Loopback WebRTC Data Channel Baseline — 2026-11-04

- **Scenario:** T3 — WKWebView WebRTC data channel between two local peers
- **Commit:** `375951351389`
- **Runner:** Mac mini (Macmini8,1), Intel Core i5-4278U, 8 GB, macOS 15.5
- **Runtime:** macOS WKWebView, Swift 6.1.2
- **Samples:** 30 per payload size
- **Network:** loopback
- **ICE:** host candidates only; no STUN or TURN
- **Scope:** macOS WKWebView harness only; not iOS 18.6 device evidence

| Payload | p50 RTT | p95 RTT | p99 RTT | Channel open | Reconnect | Delivered | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 64 B | 1 ms | 2 ms | 4 ms | 142 ms | 239 ms | 30/30 | pass |
| 1 KiB | 1 ms | 2 ms | 2 ms | 187 ms | 237 ms | 30/30 | pass |
| 16 KiB | 7 ms | 11 ms | 11 ms | 141 ms | 236 ms | 30/30 | pass |

All runs completed without delivery, echo or reconnect failures. ICE gathering completed with two host candidates on each side. Reconnect includes an intentional 100 ms settle delay, so the transport-specific renegotiation cost is roughly 137–147 ms beyond that delay.

## Comparison with T1 and T2

| Payload | T1 WebSocket p50 | T2 WebTransport p50 | T3 WebRTC p50 | T3 channel open |
| --- | --- | --- | --- | --- |
| 64 B | 0.212 ms | 1.389 ms | 1 ms | 142 ms |
| 1 KiB | 0.448 ms | 1.073 ms | 1 ms | 187 ms |
| 16 KiB | 0.339 ms | 4.042 ms | 7 ms | 141 ms |

For an established loopback channel, WebRTC data-channel RTT is close to the WebSocket reference and substantially better than the T2 WebTransport stream baseline. Its setup and reconnect costs are much higher: ICE negotiation and channel opening take roughly 140–190 ms even on loopback with host candidates.

That trade-off is acceptable only for long-lived sessions where setup is amortized. It is not a drop-in replacement for WebSocket reconnects. Real Wi-Fi, cellular and NAT paths still need separate runs, and TURN may be required when host candidates are unavailable.

## Platform scope

This run proves WebRTC data channels work in **macOS** WKWebView without TURN. It does not prove iOS 18.6 behavior. The iOS repeat must run on the physical-device runner or simulator with the same scenario and must not be inferred from this result.

## Not covered

- iOS or iPadOS WKWebView.
- STUN, TURN or relay paths.
- Silent data-channel loss under packet loss.
- Messages larger than 16 KiB or send-buffer backpressure.
- Battery, CPU and binary-size cost.

Raw runs:

- `2026-11-04T230753Z-webrtc-baseline-64b/`
- `2026-11-04T230810Z-webrtc-baseline-1024b/`
- `2026-11-04T230823Z-webrtc-baseline-16384b/`

Next: repeat T3 inside iOS WKWebView, then add a labeled Wi-Fi/tailnet path before deciding between WebRTC, Iroh/QUIC and the WebSocket fallback.

## 2026-11-04-webrtc-ios-baseline.md

# iOS WKWebView WebRTC Probe — 2026-11-04

- **Scenario:** T3 repeat — WKWebView WebRTC data channel between two local peers
- **Environment:** iPhone 16 Pro simulator, iOS 18.6
- **Host:** Mac mini (Macmini8,1), Intel Core i5-4278U, 8 GB, macOS 15.5
- **Toolchain:** Xcode 16.4, Swift 6.1.2, Deno not used
- **Samples:** 30 per payload size
- **Network:** simulator loopback
- **ICE:** host candidates only; no STUN or TURN
- **Scope:** simulator API and loopback behavior only; not physical-device or real-network evidence

| Payload | p50 RTT | p95 RTT | p99 RTT | Channel open | Reconnect | Delivered | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 64 B | 1 ms | 4 ms | 7 ms | 165 ms | 283 ms | 30/30 | pass |
| 1 KiB | 2 ms | 5 ms | 6 ms | 193 ms | 256 ms | 30/30 | pass |
| 16 KiB | 12 ms | 29 ms | 31 ms | 186 ms | 314 ms | 30/30 | pass |

All runs completed with host candidates on both sides, no TURN, no delivery failures and no reconnect failures. Reconnect includes an intentional 100 ms settle delay, so the observed renegotiation cost is roughly 156–214 ms beyond that delay.

## Interpretation

The iOS 18.6 simulator exposes `RTCPeerConnection` and `RTCDataChannel`, negotiates a reliable ordered data channel, and echoes binary messages up to 16 KiB without TURN on loopback. This removes the API-availability risk for the WebRTC candidate on the current iOS baseline.

It does not establish physical-device performance, Wi-Fi/cellular behavior, TURN fallback, silent data-channel loss handling or battery cost. Those remain separate runs.

## Reproduce

```bash
scripts/research/run-webrtc-ios.sh
```

The runner sets the probe defaults in the simulator, builds once, records 64 B, 1 KiB and 16 KiB results, and writes raw probe JSON under the run directory. The probe test skips in normal CI unless explicitly enabled.

Raw results:

- `2026-11-04T231742Z-webrtc-ios-baseline/`

Next: repeat on the physical iPhone 16 Pro when signing is available, then run a labeled Wi-Fi/tailnet path with and without TURN.

## 2026-11-04-webtransport-baseline.md

# Loopback WebTransport Baseline — 2026-11-04

- **Scenario:** T2 — loopback WebTransport over HTTP/3
- **Commit:** `1ea8d855e0ab`
- **Runner:** Mac mini (Macmini8,1), Intel Core i5-4278U, 8 GB, macOS 15.5
- **Toolchain:** Deno 2.9.4 (`--unstable-net`), OpenSSL
- **Samples:** 30 per payload size
- **Network:** loopback
- **Scope:** harness reference only; not a candidate comparison against a deployed network

| Payload | p50 RTT | p95 RTT | p99 RTT | Reconnect | Delivered | Result |
| --- | --- | --- | --- | --- | --- | --- |
| 64 B | 1.389 ms | 7.104 ms | 15.612 ms | 7.778 ms | 30/30 | pass |
| 1 KiB | 1.073 ms | 3.207 ms | 9.672 ms | 8.101 ms | 30/30 | pass |
| 16 KiB | 4.042 ms | 22.912 ms | 29.830 ms | 8.609 ms | 30/30 | pass |

All runs completed without delivery failures or reconnect failures. Each sample uses one bidirectional stream with a 4-byte length frame, so the measurement includes stream setup and teardown rather than only a message echo.

## Comparison with T1 WebSocket

| Payload | T1 p50 | T2 p50 | T1 p95 | T2 p95 | T1 reconnect | T2 reconnect |
| --- | --- | --- | --- | --- | --- | --- |
| 64 B | 0.212 ms | 1.389 ms | 1.177 ms | 7.104 ms | 2.118 ms | 7.778 ms |
| 1 KiB | 0.448 ms | 1.073 ms | 1.393 ms | 3.207 ms | 4.053 ms | 8.101 ms |
| 16 KiB | 0.339 ms | 4.042 ms | 1.667 ms | 22.912 ms | 1.840 ms | 8.609 ms |

On loopback, WebTransport does not beat the WebSocket reference. The gap is consistent with QUIC/TLS and per-message stream setup, but loopback cannot show a WAN traversal or head-of-line benefit. Do not generalize these numbers to LAN, tailnet or relay paths.

## Platform constraint

Safari and iOS Safari support WebTransport from 26.4, and WKWebView compatibility data lists iOS 26.4. The current iPhone 16 Pro baseline is iOS 18.6, so the product's current WKWebView cannot use this transport. WebTransport is therefore a `hold` for the current product baseline and a possible future/native-controller candidate only. WebSocket remains the required fallback.

## Failure found during setup

The first 16 KiB attempt failed because the stream echo read only the first QUIC chunk and closed the stream. The harness now uses a length-framed reader that buffers until the declared frame length is available. The failed run was removed rather than recorded as transport evidence; the fix is committed in `1ea8d85`.

Raw runs:

- `2026-11-04T135713Z-webtransport-baseline-64b/`
- `2026-11-04T135720Z-webtransport-baseline-1024b/`
- `2026-11-04T135726Z-webtransport-baseline-16384b/`

Next: record the WKWebView support gap in the R1 pre-screen, then compare WebRTC, Iroh/QUIC and SSH/tmux using separate labeled network scopes.

## 2026-11-04T112403Z-transport-harness-smoke/report.md

# Transport Harness Smoke

- Date: 2026-11-04T11:24:07.792Z
- Scenario: `S0` transport-harness-smoke
- Candidate: `loopback-websocket-baseline`
- Commit: `dc46125c3687` (dirty)
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Network: loopback
- Build configuration: research
- Samples: 30
- Result: pass

## Hypothesis

The R0 transport runner can produce a reproducible raw result and report without credentials, external services or workspace contents.

## Method

1. Start a loopback WebSocket echo endpoint
2. Exchange bounded binary control messages
3. Disconnect the client and establish a fresh connection
4. Write the raw result before generating the report

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T112403Z-transport-harness-smoke",
  "scenario": "S0",
  "scenario_name": "transport-harness-smoke",
  "evidence_scope": "harness-smoke",
  "candidate": "loopback-websocket-baseline",
  "commit": "dc46125c3687",
  "dirty": true,
  "build": "research",
  "date": "2026-11-04T11:24:07.792Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 0.224,
      "p95": 1.066,
      "p99": 2.011,
      "min": 0.116,
      "max": 2.011
    },
    "messages_delivered": 30,
    "reconnect_ms": 1.941
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 64,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "R0 harness smoke; not candidate evidence. Working tree was dirty; preserve the diff with this run. Server received 31 messages.",
  "license_notes": "Deno runtime and WebSocket standard only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 1.941 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured.

## License/SBOM notes

Deno runtime and the WebSocket standard only; no runtime dependency was added.

## Comparison to baseline

Baseline self-test only; this run is not a candidate comparison.

## Decision

trial

## What would change the decision

A failed smoke keeps R1 blocked. Candidate evidence requires the S1-S8 scenarios on recorded hardware and networks.

## 2026-11-04T112403Z-transport-harness-smoke/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T112403Z-transport-harness-smoke",
  "scenario": "S0",
  "scenario_name": "transport-harness-smoke",
  "evidence_scope": "harness-smoke",
  "candidate": "loopback-websocket-baseline",
  "commit": "dc46125c3687",
  "dirty": true,
  "build": "research",
  "date": "2026-11-04T11:24:07.792Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 0.224,
      "p95": 1.066,
      "p99": 2.011,
      "min": 0.116,
      "max": 2.011
    },
    "messages_delivered": 30,
    "reconnect_ms": 1.941
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 64,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "R0 harness smoke; not candidate evidence. Working tree was dirty; preserve the diff with this run. Server received 31 messages.",
  "license_notes": "Deno runtime and WebSocket standard only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-04T133926Z-loopback-websocket-baseline-64b/report.md

# T1 — loopback-websocket-baseline

- Date: 2026-11-04T13:39:30.832Z
- Scenario: `T1` loopback-websocket-baseline
- Candidate: `loopback-websocket-baseline`
- Commit: `341bed041afd`
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Network: loopback
- Build configuration: research
- Samples: 30
- Result: pass

## Hypothesis

The R0 transport runner can produce a reproducible raw result and report without credentials, external services or workspace contents.

## Method

1. Start a loopback WebSocket echo endpoint
2. Exchange bounded binary control messages at the recorded payload size
3. Disconnect the client and establish a fresh connection
4. Write the raw result before generating the report

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T133926Z-loopback-websocket-baseline-64b",
  "scenario": "T1",
  "scenario_name": "loopback-websocket-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "loopback-websocket-baseline",
  "commit": "341bed041afd",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T13:39:30.832Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 0.212,
      "p95": 1.177,
      "p99": 1.35,
      "min": 0.164,
      "max": 1.35
    },
    "messages_delivered": 30,
    "reconnect_ms": 2.118
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 64,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "R0 harness smoke; not candidate evidence. Working tree was clean. Server received 31 messages.",
  "license_notes": "Deno runtime and WebSocket standard only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 2.118 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured.

## License/SBOM notes

Deno runtime and the WebSocket standard only; no runtime dependency was added.

## Comparison to baseline

Baseline self-test only; this run is not a candidate comparison.

## Decision

trial

## What would change the decision

A failed smoke keeps R1 blocked. Candidate evidence requires the S1-S8 scenarios on recorded hardware and networks.

## 2026-11-04T133926Z-loopback-websocket-baseline-64b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T133926Z-loopback-websocket-baseline-64b",
  "scenario": "T1",
  "scenario_name": "loopback-websocket-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "loopback-websocket-baseline",
  "commit": "341bed041afd",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T13:39:30.832Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 0.212,
      "p95": 1.177,
      "p99": 1.35,
      "min": 0.164,
      "max": 1.35
    },
    "messages_delivered": 30,
    "reconnect_ms": 2.118
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 64,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "R0 harness smoke; not candidate evidence. Working tree was clean. Server received 31 messages.",
  "license_notes": "Deno runtime and WebSocket standard only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-04T133931Z-loopback-websocket-baseline-1024b/report.md

# T1 — loopback-websocket-baseline

- Date: 2026-11-04T13:39:35.508Z
- Scenario: `T1` loopback-websocket-baseline
- Candidate: `loopback-websocket-baseline`
- Commit: `341bed041afd`
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Network: loopback
- Build configuration: research
- Samples: 30
- Result: pass

## Hypothesis

The R0 transport runner can produce a reproducible raw result and report without credentials, external services or workspace contents.

## Method

1. Start a loopback WebSocket echo endpoint
2. Exchange bounded binary control messages at the recorded payload size
3. Disconnect the client and establish a fresh connection
4. Write the raw result before generating the report

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T133931Z-loopback-websocket-baseline-1024b",
  "scenario": "T1",
  "scenario_name": "loopback-websocket-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "loopback-websocket-baseline",
  "commit": "341bed041afd",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T13:39:35.508Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 0.448,
      "p95": 1.393,
      "p99": 1.773,
      "min": 0.189,
      "max": 1.773
    },
    "messages_delivered": 30,
    "reconnect_ms": 4.053
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 1024,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "R0 harness smoke; not candidate evidence. Working tree was clean. Server received 31 messages.",
  "license_notes": "Deno runtime and WebSocket standard only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 4.053 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured.

## License/SBOM notes

Deno runtime and the WebSocket standard only; no runtime dependency was added.

## Comparison to baseline

Baseline self-test only; this run is not a candidate comparison.

## Decision

trial

## What would change the decision

A failed smoke keeps R1 blocked. Candidate evidence requires the S1-S8 scenarios on recorded hardware and networks.

## 2026-11-04T133931Z-loopback-websocket-baseline-1024b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T133931Z-loopback-websocket-baseline-1024b",
  "scenario": "T1",
  "scenario_name": "loopback-websocket-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "loopback-websocket-baseline",
  "commit": "341bed041afd",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T13:39:35.508Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 0.448,
      "p95": 1.393,
      "p99": 1.773,
      "min": 0.189,
      "max": 1.773
    },
    "messages_delivered": 30,
    "reconnect_ms": 4.053
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 1024,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "R0 harness smoke; not candidate evidence. Working tree was clean. Server received 31 messages.",
  "license_notes": "Deno runtime and WebSocket standard only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-04T133936Z-loopback-websocket-baseline-16384b/report.md

# T1 — loopback-websocket-baseline

- Date: 2026-11-04T13:39:40.576Z
- Scenario: `T1` loopback-websocket-baseline
- Candidate: `loopback-websocket-baseline`
- Commit: `341bed041afd`
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Network: loopback
- Build configuration: research
- Samples: 30
- Result: pass

## Hypothesis

The R0 transport runner can produce a reproducible raw result and report without credentials, external services or workspace contents.

## Method

1. Start a loopback WebSocket echo endpoint
2. Exchange bounded binary control messages at the recorded payload size
3. Disconnect the client and establish a fresh connection
4. Write the raw result before generating the report

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T133936Z-loopback-websocket-baseline-16384b",
  "scenario": "T1",
  "scenario_name": "loopback-websocket-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "loopback-websocket-baseline",
  "commit": "341bed041afd",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T13:39:40.576Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 0.339,
      "p95": 1.667,
      "p99": 2.441,
      "min": 0.183,
      "max": 2.441
    },
    "messages_delivered": 30,
    "reconnect_ms": 1.84
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 16384,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "R0 harness smoke; not candidate evidence. Working tree was clean. Server received 31 messages.",
  "license_notes": "Deno runtime and WebSocket standard only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 1.84 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured.

## License/SBOM notes

Deno runtime and the WebSocket standard only; no runtime dependency was added.

## Comparison to baseline

Baseline self-test only; this run is not a candidate comparison.

## Decision

trial

## What would change the decision

A failed smoke keeps R1 blocked. Candidate evidence requires the S1-S8 scenarios on recorded hardware and networks.

## 2026-11-04T133936Z-loopback-websocket-baseline-16384b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T133936Z-loopback-websocket-baseline-16384b",
  "scenario": "T1",
  "scenario_name": "loopback-websocket-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "loopback-websocket-baseline",
  "commit": "341bed041afd",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T13:39:40.576Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 0.339,
      "p95": 1.667,
      "p99": 2.441,
      "min": 0.183,
      "max": 2.441
    },
    "messages_delivered": 30,
    "reconnect_ms": 1.84
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 16384,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "R0 harness smoke; not candidate evidence. Working tree was clean. Server received 31 messages.",
  "license_notes": "Deno runtime and WebSocket standard only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-04T135713Z-webtransport-baseline-64b/report.md

# T2 — webtransport-loopback-baseline

- Date: 2026-11-04T13:57:19.291Z
- Scenario: `T2` webtransport-loopback-baseline
- Candidate: `webtransport-over-http3`
- Transport: `webtransport`
- Commit: `1ea8d855e0ab`
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Network: loopback
- Build configuration: research
- Samples: 30
- Payload: 64 bytes
- Result: pass

## Hypothesis

Measure loopback WebTransport over HTTP/3 as a direct-path candidate reference

## Method

1. Generate an ephemeral local TLS certificate and DER hash
2. Start a loopback QUIC endpoint and accept WebTransport sessions
3. Exchange bounded binary control messages on bidirectional streams
4. Disconnect the client and establish a fresh WebTransport session
5. Write the raw result before generating the report

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T135713Z-webtransport-baseline-64b",
  "scenario": "T2",
  "scenario_name": "webtransport-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webtransport-over-http3",
  "transport": "webtransport",
  "commit": "1ea8d855e0ab",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T13:57:19.291Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 1.389,
      "p95": 7.104,
      "p99": 15.612,
      "min": 0.953,
      "max": 15.612
    },
    "messages_delivered": 30,
    "reconnect_ms": 7.778
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 64,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was clean. Transport webtransport. Server received 31 messages.",
  "license_notes": "Deno unstable WebTransport/QUIC runtime only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 7.778 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured. The generated TLS certificate is ephemeral and scoped to this run.

## License/SBOM notes

Deno unstable WebTransport/QUIC runtime only; no added dependency.

## Comparison to baseline

Compare with T1 only when host, network and payload are matched.

## Decision

trial

## What would change the decision

A failed run keeps the candidate on hold. Candidate evidence requires the scenario corpus on recorded hardware and networks.

## 2026-11-04T135713Z-webtransport-baseline-64b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T135713Z-webtransport-baseline-64b",
  "scenario": "T2",
  "scenario_name": "webtransport-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webtransport-over-http3",
  "transport": "webtransport",
  "commit": "1ea8d855e0ab",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T13:57:19.291Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 1.389,
      "p95": 7.104,
      "p99": 15.612,
      "min": 0.953,
      "max": 15.612
    },
    "messages_delivered": 30,
    "reconnect_ms": 7.778
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 64,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was clean. Transport webtransport. Server received 31 messages.",
  "license_notes": "Deno unstable WebTransport/QUIC runtime only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-04T135720Z-webtransport-baseline-1024b/report.md

# T2 — webtransport-loopback-baseline

- Date: 2026-11-04T13:57:25.381Z
- Scenario: `T2` webtransport-loopback-baseline
- Candidate: `webtransport-over-http3`
- Transport: `webtransport`
- Commit: `1ea8d855e0ab`
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Network: loopback
- Build configuration: research
- Samples: 30
- Payload: 1024 bytes
- Result: pass

## Hypothesis

Measure loopback WebTransport over HTTP/3 as a direct-path candidate reference

## Method

1. Generate an ephemeral local TLS certificate and DER hash
2. Start a loopback QUIC endpoint and accept WebTransport sessions
3. Exchange bounded binary control messages on bidirectional streams
4. Disconnect the client and establish a fresh WebTransport session
5. Write the raw result before generating the report

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T135720Z-webtransport-baseline-1024b",
  "scenario": "T2",
  "scenario_name": "webtransport-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webtransport-over-http3",
  "transport": "webtransport",
  "commit": "1ea8d855e0ab",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T13:57:25.381Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 1.073,
      "p95": 3.207,
      "p99": 9.672,
      "min": 0.794,
      "max": 9.672
    },
    "messages_delivered": 30,
    "reconnect_ms": 8.101
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 1024,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was clean. Transport webtransport. Server received 31 messages.",
  "license_notes": "Deno unstable WebTransport/QUIC runtime only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 8.101 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured. The generated TLS certificate is ephemeral and scoped to this run.

## License/SBOM notes

Deno unstable WebTransport/QUIC runtime only; no added dependency.

## Comparison to baseline

Compare with T1 only when host, network and payload are matched.

## Decision

trial

## What would change the decision

A failed run keeps the candidate on hold. Candidate evidence requires the scenario corpus on recorded hardware and networks.

## 2026-11-04T135720Z-webtransport-baseline-1024b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T135720Z-webtransport-baseline-1024b",
  "scenario": "T2",
  "scenario_name": "webtransport-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webtransport-over-http3",
  "transport": "webtransport",
  "commit": "1ea8d855e0ab",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T13:57:25.381Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 1.073,
      "p95": 3.207,
      "p99": 9.672,
      "min": 0.794,
      "max": 9.672
    },
    "messages_delivered": 30,
    "reconnect_ms": 8.101
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 1024,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was clean. Transport webtransport. Server received 31 messages.",
  "license_notes": "Deno unstable WebTransport/QUIC runtime only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-04T135726Z-webtransport-baseline-16384b/report.md

# T2 — webtransport-loopback-baseline

- Date: 2026-11-04T13:57:31.343Z
- Scenario: `T2` webtransport-loopback-baseline
- Candidate: `webtransport-over-http3`
- Transport: `webtransport`
- Commit: `1ea8d855e0ab`
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Network: loopback
- Build configuration: research
- Samples: 30
- Payload: 16384 bytes
- Result: pass

## Hypothesis

Measure loopback WebTransport over HTTP/3 as a direct-path candidate reference

## Method

1. Generate an ephemeral local TLS certificate and DER hash
2. Start a loopback QUIC endpoint and accept WebTransport sessions
3. Exchange bounded binary control messages on bidirectional streams
4. Disconnect the client and establish a fresh WebTransport session
5. Write the raw result before generating the report

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T135726Z-webtransport-baseline-16384b",
  "scenario": "T2",
  "scenario_name": "webtransport-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webtransport-over-http3",
  "transport": "webtransport",
  "commit": "1ea8d855e0ab",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T13:57:31.343Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 4.042,
      "p95": 22.912,
      "p99": 29.83,
      "min": 2.594,
      "max": 29.83
    },
    "messages_delivered": 30,
    "reconnect_ms": 8.609
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 16384,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was clean. Transport webtransport. Server received 31 messages.",
  "license_notes": "Deno unstable WebTransport/QUIC runtime only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 8.609 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured. The generated TLS certificate is ephemeral and scoped to this run.

## License/SBOM notes

Deno unstable WebTransport/QUIC runtime only; no added dependency.

## Comparison to baseline

Compare with T1 only when host, network and payload are matched.

## Decision

trial

## What would change the decision

A failed run keeps the candidate on hold. Candidate evidence requires the scenario corpus on recorded hardware and networks.

## 2026-11-04T135726Z-webtransport-baseline-16384b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T135726Z-webtransport-baseline-16384b",
  "scenario": "T2",
  "scenario_name": "webtransport-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webtransport-over-http3",
  "transport": "webtransport",
  "commit": "1ea8d855e0ab",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T13:57:31.343Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 4.042,
      "p95": 22.912,
      "p99": 29.83,
      "min": 2.594,
      "max": 29.83
    },
    "messages_delivered": 30,
    "reconnect_ms": 8.609
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 16384,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was clean. Transport webtransport. Server received 31 messages.",
  "license_notes": "Deno unstable WebTransport/QUIC runtime only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-04T230753Z-webrtc-baseline-64b/report.md

# T3 — webrtc-datachannel-loopback-baseline

- Date: 2026-11-04T23:08:09.854Z
- Scenario: `T3` webrtc-datachannel-loopback-baseline
- Candidate: `webrtc-datachannel`
- Transport: `webrtc`
- Commit: `375951351389`
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Network: loopback
- Build configuration: research
- Samples: 30
- Payload: 64 bytes
- Result: pass

## Hypothesis

Measure a WKWebView WebRTC data channel as a direct peer transport without TURN

## Method

1. Create two local RTCPeerConnections inside one WKWebView
2. Create a reliable ordered data channel before the initial offer
3. Exchange host ICE candidates with non-trickle negotiation
4. Echo bounded binary messages and record round-trip time
5. Close both peers and repeat negotiation to measure reconnect

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T230753Z-webrtc-baseline-64b",
  "scenario": "T3",
  "scenario_name": "webrtc-datachannel-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webrtc-datachannel",
  "transport": "webrtc",
  "commit": "375951351389",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T23:08:09.854Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 1,
      "p95": 2,
      "p99": 4,
      "min": 1,
      "max": 4
    },
    "messages_delivered": 30,
    "reconnect_ms": 239
  },
  "diagnostics": {
    "server_messages_received": 30,
    "payload_bytes": 64,
    "timeout_ms": 5000,
    "transport_specific": {
      "ice_gathering_state": "complete",
      "local_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "remote_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "channel_open_ms": 142,
      "reconnect_echo_ms": 2
    }
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was clean. Transport webrtc. Receiver handled 30 messages.",
  "license_notes": "WebKit WebRTC data channels only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 239 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured. The generated TLS certificate is ephemeral and scoped to this run.

## License/SBOM notes

WebKit WebRTC data channels only; no added dependency.

## Comparison to baseline

Compare with T1/T2 only when host, network, payload and controller runtime are matched; this run uses macOS WKWebView.

## Decision

trial

## What would change the decision

A failed run keeps the candidate on hold. Candidate evidence requires the scenario corpus on recorded hardware and networks.

## 2026-11-04T230753Z-webrtc-baseline-64b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T230753Z-webrtc-baseline-64b",
  "scenario": "T3",
  "scenario_name": "webrtc-datachannel-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webrtc-datachannel",
  "transport": "webrtc",
  "commit": "375951351389",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T23:08:09.854Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 1,
      "p95": 2,
      "p99": 4,
      "min": 1,
      "max": 4
    },
    "messages_delivered": 30,
    "reconnect_ms": 239
  },
  "diagnostics": {
    "server_messages_received": 30,
    "payload_bytes": 64,
    "timeout_ms": 5000,
    "transport_specific": {
      "ice_gathering_state": "complete",
      "local_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "remote_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "channel_open_ms": 142,
      "reconnect_echo_ms": 2
    }
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was clean. Transport webrtc. Receiver handled 30 messages.",
  "license_notes": "WebKit WebRTC data channels only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-04T230810Z-webrtc-baseline-1024b/report.md

# T3 — webrtc-datachannel-loopback-baseline

- Date: 2026-11-04T23:08:22.686Z
- Scenario: `T3` webrtc-datachannel-loopback-baseline
- Candidate: `webrtc-datachannel`
- Transport: `webrtc`
- Commit: `375951351389`
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Network: loopback
- Build configuration: research
- Samples: 30
- Payload: 1024 bytes
- Result: pass

## Hypothesis

Measure a WKWebView WebRTC data channel as a direct peer transport without TURN

## Method

1. Create two local RTCPeerConnections inside one WKWebView
2. Create a reliable ordered data channel before the initial offer
3. Exchange host ICE candidates with non-trickle negotiation
4. Echo bounded binary messages and record round-trip time
5. Close both peers and repeat negotiation to measure reconnect

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T230810Z-webrtc-baseline-1024b",
  "scenario": "T3",
  "scenario_name": "webrtc-datachannel-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webrtc-datachannel",
  "transport": "webrtc",
  "commit": "375951351389",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T23:08:22.686Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 1,
      "p95": 2,
      "p99": 2,
      "min": 1,
      "max": 2
    },
    "messages_delivered": 30,
    "reconnect_ms": 237
  },
  "diagnostics": {
    "server_messages_received": 30,
    "payload_bytes": 1024,
    "timeout_ms": 5000,
    "transport_specific": {
      "ice_gathering_state": "complete",
      "local_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "remote_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "channel_open_ms": 187.0000000000001,
      "reconnect_echo_ms": 1
    }
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was clean. Transport webrtc. Receiver handled 30 messages.",
  "license_notes": "WebKit WebRTC data channels only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 237 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured. The generated TLS certificate is ephemeral and scoped to this run.

## License/SBOM notes

WebKit WebRTC data channels only; no added dependency.

## Comparison to baseline

Compare with T1/T2 only when host, network, payload and controller runtime are matched; this run uses macOS WKWebView.

## Decision

trial

## What would change the decision

A failed run keeps the candidate on hold. Candidate evidence requires the scenario corpus on recorded hardware and networks.

## 2026-11-04T230810Z-webrtc-baseline-1024b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T230810Z-webrtc-baseline-1024b",
  "scenario": "T3",
  "scenario_name": "webrtc-datachannel-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webrtc-datachannel",
  "transport": "webrtc",
  "commit": "375951351389",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T23:08:22.686Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 1,
      "p95": 2,
      "p99": 2,
      "min": 1,
      "max": 2
    },
    "messages_delivered": 30,
    "reconnect_ms": 237
  },
  "diagnostics": {
    "server_messages_received": 30,
    "payload_bytes": 1024,
    "timeout_ms": 5000,
    "transport_specific": {
      "ice_gathering_state": "complete",
      "local_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "remote_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "channel_open_ms": 187.0000000000001,
      "reconnect_echo_ms": 1
    }
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was clean. Transport webrtc. Receiver handled 30 messages.",
  "license_notes": "WebKit WebRTC data channels only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-04T230823Z-webrtc-baseline-16384b/report.md

# T3 — webrtc-datachannel-loopback-baseline

- Date: 2026-11-04T23:08:36.030Z
- Scenario: `T3` webrtc-datachannel-loopback-baseline
- Candidate: `webrtc-datachannel`
- Transport: `webrtc`
- Commit: `375951351389`
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Network: loopback
- Build configuration: research
- Samples: 30
- Payload: 16384 bytes
- Result: pass

## Hypothesis

Measure a WKWebView WebRTC data channel as a direct peer transport without TURN

## Method

1. Create two local RTCPeerConnections inside one WKWebView
2. Create a reliable ordered data channel before the initial offer
3. Exchange host ICE candidates with non-trickle negotiation
4. Echo bounded binary messages and record round-trip time
5. Close both peers and repeat negotiation to measure reconnect

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T230823Z-webrtc-baseline-16384b",
  "scenario": "T3",
  "scenario_name": "webrtc-datachannel-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webrtc-datachannel",
  "transport": "webrtc",
  "commit": "375951351389",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T23:08:36.030Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 7,
      "p95": 11,
      "p99": 11,
      "min": 5,
      "max": 11
    },
    "messages_delivered": 30,
    "reconnect_ms": 236
  },
  "diagnostics": {
    "server_messages_received": 30,
    "payload_bytes": 16384,
    "timeout_ms": 5000,
    "transport_specific": {
      "ice_gathering_state": "complete",
      "local_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "remote_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "channel_open_ms": 141,
      "reconnect_echo_ms": 9
    }
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was clean. Transport webrtc. Receiver handled 30 messages.",
  "license_notes": "WebKit WebRTC data channels only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 236 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured. The generated TLS certificate is ephemeral and scoped to this run.

## License/SBOM notes

WebKit WebRTC data channels only; no added dependency.

## Comparison to baseline

Compare with T1/T2 only when host, network, payload and controller runtime are matched; this run uses macOS WKWebView.

## Decision

trial

## What would change the decision

A failed run keeps the candidate on hold. Candidate evidence requires the scenario corpus on recorded hardware and networks.

## 2026-11-04T230823Z-webrtc-baseline-16384b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-04T230823Z-webrtc-baseline-16384b",
  "scenario": "T3",
  "scenario_name": "webrtc-datachannel-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webrtc-datachannel",
  "transport": "webrtc",
  "commit": "375951351389",
  "dirty": false,
  "build": "research",
  "date": "2026-11-04T23:08:36.030Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 7,
      "p95": 11,
      "p99": 11,
      "min": 5,
      "max": 11
    },
    "messages_delivered": 30,
    "reconnect_ms": 236
  },
  "diagnostics": {
    "server_messages_received": 30,
    "payload_bytes": 16384,
    "timeout_ms": 5000,
    "transport_specific": {
      "ice_gathering_state": "complete",
      "local_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "remote_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "channel_open_ms": 141,
      "reconnect_echo_ms": 9
    }
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was clean. Transport webrtc. Receiver handled 30 messages.",
  "license_notes": "WebKit WebRTC data channels only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-04T231742Z-webrtc-ios-baseline/1024b.json

```json
{"dataChannel":"function","failures":[],"iceGatheringState":"complete","localCandidateTypes":["host","host","host","host"],"openMs":193,"payloadBytes":1024,"peerConnection":"function","reconnectEchoMs":2,"reconnectMs":256,"remoteCandidateTypes":["host","host","host","host"],"rtts":[2,2,1,2,2,2,2,1,1,3,2,2,1,2,1,6,4,5,4,2,2,2,2,2.0000000000000568,1,2,1,1,2,0.99999999999994316],"samples":30}
```

## 2026-11-04T231742Z-webrtc-ios-baseline/16384b.json

```json
{"dataChannel":"function","failures":[],"iceGatheringState":"complete","localCandidateTypes":["host","host","host","host"],"openMs":185.99999999999997,"payloadBytes":16384,"peerConnection":"function","reconnectEchoMs":17,"reconnectMs":314,"remoteCandidateTypes":["host","host","host","host"],"rtts":[9,7.0000000000000568,9.9999999999999432,22,12,11,22,15,10,31,11,10.000000000000114,28.999999999999886,9,12,14,19,11,15,18.000000000000114,9,15.999999999999886,24,8,10,10,20,13,18.000000000000114,22.999999999999886],"samples":30}
```

## 2026-11-04T231742Z-webrtc-ios-baseline/64b.json

```json
{"dataChannel":"function","failures":[],"iceGatheringState":"complete","localCandidateTypes":["host","host","host","host"],"openMs":165,"payloadBytes":64,"peerConnection":"function","reconnectEchoMs":2,"reconnectMs":283,"remoteCandidateTypes":["host","host","host","host"],"rtts":[1,2,1,1,1,1,3.0000000000000568,2,3,0,1,1,1,3,4,7,4,2,2,1,1,3,1,1,2,1,1,1,0,1],"samples":30}
```

## 2026-11-05-iroh-baseline.md

# Iroh/QUIC Loopback Baseline (T4 transport) — 2026-11-05

- **Scenario:** T4 — relay-free Iroh/QUIC endpoint pair on loopback
- **Environment:** Mac mini (Macmini8,1), Intel Core i5-4278U, 8 GB, macOS 15.5, x86_64
- **Toolchain:** Cargo 1.98.1, Rust release build, iroh 1.4.1
- **Commit:** `46e9341727b3` with a clean working tree
- **Samples:** 30 per payload size, two clean runs
- **Network:** loopback only, client and server bound to `127.0.0.1`
- **Relay:** `RelayMode::Disabled`; zero relay addresses and no address lookup configured
- **Scope:** Rust library API, direct addressing and loopback behavior only; not NAT traversal, relay fallback, iOS or distribution evidence

| Payload | p50 RTT (run A / B) | p95 RTT range | p99 RTT range | Reconnect (run A / B) | Delivered | Result |
| --- | --- | --- | --- | --- | --- | --- |
| 64 B | 0.337 / 0.293 ms | 0.358–1.125 ms | 1.415–2.696 ms | 3.865 / 8.374 ms | 30/30 | pass |
| 1 KiB | 0.303 / 0.309 ms | 0.768–0.947 ms | 1.445–10.511 ms | 2.694 / 2.570 ms | 30/30 | pass |
| 16 KiB | 1.274 / 1.123 ms | 1.320–11.078 ms | 2.178–14.810 ms | 3.743 / 4.537 ms | 30/30 | pass |

The 64 B process is always the first in a runner invocation. First-connect time was noisy across runs (roughly 3–25 ms) and is not used for comparison. Reconnect also showed occasional single-run jitter, but remained in the low-single-digit millisecond range in every run.

## Comparison with recorded loopback baselines

| Payload | T1 WebSocket p50 | T2 WebTransport p50 | T3 WebRTC p50 | T4 Iroh p50 range | T4 reconnect range |
| --- | --- | --- | --- | --- | --- |
| 64 B | 0.212 ms | 1.389 ms | 1 ms | 0.293–0.337 ms | 3.865–8.374 ms |
| 1 KiB | 0.448 ms | 1.073 ms | 1 ms | 0.303–0.309 ms | 2.570–2.694 ms |
| 16 KiB | 0.339 ms | 4.042 ms | 7 ms | 1.123–1.274 ms | 3.743–4.537 ms |

Established Iroh RTT is close to the WebSocket reference at the small payloads and better than the WebTransport and WKWebView WebRTC baselines at 16 KiB. Reconnect is in the same low-single-digit millisecond range as WebSocket and WebTransport, far below WebRTC's ICE renegotiation. These comparisons are loopback-only and use different controller runtimes.

## Interpretation

Iroh 1.4.1 can establish a direct QUIC connection between two explicitly addressed endpoints with relays disabled. The probe verified the endpoint ID plus direct `127.0.0.1` address, bidirectional stream echo up to 16 KiB, connection close and reconnect with zero delivery failures and zero relay addresses.

This removes the basic API-risk question for a Rust Iroh path. It does **not** prove:

- hole punching or NAT traversal across real networks;
- public-key-only dialing once the direct address is not supplied;
- relay fallback behavior or operational cost;
- an iOS/WKWebView path;
- Swift/UniFFI integration, binary-size impact or App Store constraints;
- packet-loss, sleep/wake or network-change behavior.

The current result therefore keeps Iroh at **trial for a labeled two-host network spike**, not an adoption candidate. The public relay default remains unaccepted under the no-hidden-relay policy.

## Reproduce

```bash
scripts/research/run-iroh.sh
```

The runner builds `research/iroh-probe` with the pinned `Cargo.lock`, runs 64 B, 1 KiB and 16 KiB payloads, and writes one JSON result per payload plus `run-index.json`.

Raw results:

- `2026-11-05T081359Z-iroh-loopback-baseline/` — run A
- `2026-11-05T081449Z-iroh-loopback-baseline/` — run B

The labeled two-host tailnet comparison is recorded in `docs/research/runs/2026-11-05-iroh-tailnet-baseline.md`. That run used a direct tailnet IPv4 address with Iroh relays disabled, but the Tailscale underlay reported DERP and no direct connection, so it is not a direct-underlay result.

Next: establish a direct Tailscale or LAN underlay, test relay fallback as a separate scenario, and measure Rust/Swift integration size before the R1 transport decision.

## 2026-11-05-iroh-relay-fallback.md

# T4 Iroh/QUIC Relay Fallback Baseline

- **Run:** `2026-11-05T175723Z-iroh-relay-fallback`
- **Commit:** `e4f9eeeb6b09`
- **Date:** 2026-11-05
- **Controller:** macOS 15.5 x86_64, Cargo 1.98.1
- **Server:** Debian 13 x86_64, Cargo 1.99.1, remote `sillygirl`
- **Network:** Iroh data path over the public n0 relay `https://aps1-1.relay.n0.iroh.link./`; SSH control path over a DERP-relayed tailnet
- **Probe:** pinned `iroh` 1.4.1, research-only

## Method

1. Build the same `research/iroh-probe` crate on the Mac client and the remote Linux host.
2. Bind the server with `RelayMode::Default`, clear all IP transports, and wait for the home relay to become online.
3. Read the server endpoint ID and assigned relay URL from the ready event.
4. Bind the client with `RelayMode::Default` and clear all IP transports.
5. Connect by endpoint ID plus the explicit relay URL, with no direct address.
6. Echo 30 framed payloads on bidirectional QUIC streams, close, reconnect, and echo once more.
7. Fail if no relay address is present, the selected path is not relay, delivery is incomplete or the reconnect is missing.

This is a **forced relay-only** run. Both endpoints had IP transports removed, so it does not observe an automatic direct-to-relay transition after a direct path fails.

## Result

| Payload | Delivered | RTT p50 | RTT p95 | RTT p99 | Connect | Reconnect | Relay paths | Direct paths |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 64 B | 30/30 | 108.812 ms | 129.822 ms | 141.821 ms | 117.068 ms | 249.128 ms | 1 | 0 |
| 1 KiB | 30/30 | 106.112 ms | 178.652 ms | 193.070 ms | 111.782 ms | 262.049 ms | 1 | 0 |
| 16 KiB | 30/30 | 183.924 ms | 289.732 ms | 310.788 ms | 106.956 ms | 466.295 ms | 1 | 0 |

All three payload runs passed: 90/90 deliveries, empty failure lists, `relay_addrs = 1`, `selected_path = relay`, and zero direct paths.

## Comparison

- T4 loopback p50 was `0.293–0.337 / 0.303–0.309 / 1.123–1.274 ms` at 64 B / 1 KiB / 16 KiB.
- T4 two-host tailnet p50 was `54.752–60.641 / 61.215–72.195 / 143.939–162.760 ms`; that run used a Tailscale DERP underlay.
- This relay-only run p50 was `108.812 / 106.112 / 183.924 ms`.

The relay path adds roughly 45–55 ms at 64 B and 1 KiB, and about 20–40 ms at 16 KiB, against the recorded DERP-relayed tailnet direct-address run. These are different routes and not a controlled relay-versus-direct comparison. The relay connection also costs about 107–117 ms to establish and 249–466 ms to reconnect.

## Caveats

- The public n0 relay map is a hidden third-party dependency and is **not** accepted for the product under ADR-013. This is research evidence only.
- The relay sees encrypted QUIC packets but still observes connection metadata. Self-hosted relay operation, access control, retention and availability remain unmeasured.
- IP transports were cleared on both ends, so this is a relay-only path, not an observed fallback after a failed direct attempt.
- Relay loss, relay migration, NAT failure and long-idle behavior were not injected.
- The SSH control channel used a DERP-relayed tailnet; that is separate from the Iroh data path.
- No WKWebView, Swift or iOS-client path was measured.

## Evidence

- `docs/research/runs/2026-11-05T175723Z-iroh-relay-fallback/64b.json`
- `docs/research/runs/2026-11-05T175723Z-iroh-relay-fallback/1024b.json`
- `docs/research/runs/2026-11-05T175723Z-iroh-relay-fallback/16384b.json`
- `docs/research/runs/2026-11-05T175723Z-iroh-relay-fallback/run-index.json`

## 2026-11-05-iroh-tailnet-baseline.md

# Iroh/QUIC Two-Host Tailnet Baseline (T4 transport) — 2026-11-05

- **Scenario:** T4 — relay-free Iroh/QUIC endpoint pair over two hosts on the same tailnet
- **Client environment:** Mac mini (Macmini8,1), Intel Core i5-4278U, 8 GB, macOS 15.5, x86_64
- **Server environment:** Debian 13 Linux, x86_64, kernel 6.12.101
- **Toolchain:** Cargo 1.98.1 on the client, Cargo 1.99.1 on the server, Rust release build, iroh 1.4.1
- **Commit:** `2beb77a37cdd` with a clean working tree
- **Samples:** 30 per payload size, two clean runs
- **Network:** Tailscale tailnet IPv4; client on macOS, server bound to its tailnet address
- **Underlay:** `tailscale ping` reported `via DERP(blr)` and `direct connection not established` in both runs
- **Relay:** Iroh `RelayMode::Disabled`; zero Iroh relay addresses and no address lookup configured
- **Scope:** Two-host direct IP path on the tailnet overlay; not a direct underlay, public NAT traversal, Iroh relay fallback, iOS or distribution evidence

| Payload | p50 RTT (run A / B) | p95 RTT range | p99 RTT range | Reconnect (run A / B) | Delivered | Result |
| --- | --- | --- | --- | --- | --- | --- |
| 64 B | 60.641 / 54.752 ms | 120.875–143.688 ms | 128.810–207.724 ms | 220.245 / 167.977 ms | 30/30 | pass |
| 1 KiB | 72.195 / 61.215 ms | 100.160–191.793 ms | 160.386–192.238 ms | 202.835 / 152.588 ms | 30/30 | pass |
| 16 KiB | 143.939 / 162.760 ms | 287.589–372.132 ms | 300.272–1308.685 ms | 198.756 / 300.290 ms | 30/30 | pass |

Tailnet ping was 70.505 ms in run A and 63.039 ms in run B. Small-payload Iroh p50 is close to that network RTT. The 16 KiB p50 is roughly two times the network RTT, and one run recorded a 1308.685 ms p99 outlier. Reconnect is 152–300 ms, far above loopback but without WebRTC ICE negotiation.

## Comparison with the Iroh loopback baseline

| Payload | T4 loopback p50 range | T4 tailnet p50 (run A / B) | T4 loopback reconnect range | T4 tailnet reconnect (run A / B) |
| --- | --- | --- | --- | --- |
| 64 B | 0.293–0.337 ms | 60.641 / 54.752 ms | 3.865–8.374 ms | 220.245 / 167.977 ms |
| 1 KiB | 0.303–0.309 ms | 72.195 / 61.215 ms | 2.570–2.694 ms | 202.835 / 152.588 ms |
| 16 KiB | 1.123–1.274 ms | 143.939 / 162.760 ms | 3.743–4.537 ms | 198.756 / 300.290 ms |

The difference is almost entirely network path and connection setup, not the Iroh transport loop. Do not compare these numbers with loopback or WebRTC results without the network label.

## Interpretation

Iroh 1.4.1 established, echoed and reconnected a two-host QUIC session using an explicit endpoint ID plus a direct tailnet IPv4 address, with Iroh relays disabled. Every run selected one direct IP path, opened zero relay paths, delivered 30/30 samples and passed.

This is evidence that the relay-free API and direct-addressing model work across two hosts. It is **not** evidence of a direct underlay path: Tailscale reported a DERP relay and no direct connection. The Iroh path is direct on the tailnet interface, while the tailnet itself is relayed. That is a visible, external relay rather than an Iroh relay, but it still invalidates any claim that the measured path was relay-free end to end.

The result therefore keeps Iroh at **trial**. Still unproven:

- public NAT traversal and direct underlay establishment;
- Iroh relay fallback and self-hosted relay cost;
- public-key-only dialing without an explicitly supplied direct address;
- packet loss, sleep/wake, network change and DERP outage behavior;
- an iOS/WKWebView path, Swift/UniFFI integration, binary size or App Store constraints.

The public Iroh relay default remains unaccepted under the no-hidden-relay policy. Tailnet DERP is likewise a relay dependency and must be labeled in any future comparison.

## Reproduce

```bash
AIRDESK_IROH_SERVER_SSH=user@tailnet-host \
AIRDESK_IROH_SERVER_IP=<tailnet-ipv4> \
scripts/research/run-iroh-net.sh
```

The runner copies `research/iroh-probe` to the remote host, builds it there with the pinned `Cargo.lock`, starts a relay-disabled server bound to the tailnet IPv4 address, records the Tailscale underlay path, and runs 64 B, 1 KiB and 16 KiB payloads from the Mac client. It writes one JSON result per payload plus `run-index.json`.

Raw results:

- `2026-11-05T094700Z-iroh-tailnet-baseline/` — run A
- `2026-11-05T094733Z-iroh-tailnet-baseline/` — run B

Next: establish a direct Tailscale or LAN underlay and repeat T4 without any relayed network hop, then run Iroh relay fallback as a separate explicitly authorized scenario. The SSH/tmux pre-screen remains the next no-hardware R1 comparison.

## 2026-11-05T081359Z-iroh-loopback-baseline/1024b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "46e9341727b3",
  "date": "2026-11-05T08:14:33Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [
      "127.0.0.1:56322"
    ],
    "payload_bytes": 1024,
    "peer_id": "382cd4c7c33649970e80c9095ef3b4a01a513fc7c7607cfa6423526784441cb5",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "server_messages_received": 31,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "loopback"
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 3.28,
    "control_rtt_ms": {
      "max": 1.445,
      "min": 0.215,
      "p50": 0.303,
      "p95": 0.947,
      "p99": 1.445
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 1.972,
    "reconnect_echo_ms": 0.722,
    "reconnect_ms": 2.694
  },
  "observations": "Research measurement; not a product commitment. Relay-free loopback endpoint pair. Transport iroh. Server handled 31 messages.",
  "pass": true,
  "run_id": "2026-11-05T081359Z-iroh-loopback-baseline-1024b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-loopback-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-05T081359Z-iroh-loopback-baseline/16384b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "46e9341727b3",
  "date": "2026-11-05T08:14:33Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [
      "127.0.0.1:61164"
    ],
    "payload_bytes": 16384,
    "peer_id": "1f95aaf915ed18ebf215a223508d5ed77cddef9508b814910f5ed1f67f47bcc8",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "server_messages_received": 31,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "loopback"
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 4.355,
    "control_rtt_ms": {
      "max": 14.81,
      "min": 1.028,
      "p50": 1.274,
      "p95": 11.078,
      "p99": 14.81
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 1.761,
    "reconnect_echo_ms": 1.983,
    "reconnect_ms": 3.743
  },
  "observations": "Research measurement; not a product commitment. Relay-free loopback endpoint pair. Transport iroh. Server handled 31 messages.",
  "pass": true,
  "run_id": "2026-11-05T081359Z-iroh-loopback-baseline-16384b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-loopback-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-05T081359Z-iroh-loopback-baseline/64b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "46e9341727b3",
  "date": "2026-11-05T08:14:32Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [
      "127.0.0.1:55740"
    ],
    "payload_bytes": 64,
    "peer_id": "daba4fa183a536e4fe1d49f4c38b82ded11bb58b0881dadf797e9c4ce4323873",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "server_messages_received": 31,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "loopback"
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 11.799,
    "control_rtt_ms": {
      "max": 2.696,
      "min": 0.212,
      "p50": 0.337,
      "p95": 1.125,
      "p99": 2.696
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 2.533,
    "reconnect_echo_ms": 1.332,
    "reconnect_ms": 3.865
  },
  "observations": "Research measurement; not a product commitment. Relay-free loopback endpoint pair. Transport iroh. Server handled 31 messages.",
  "pass": true,
  "run_id": "2026-11-05T081359Z-iroh-loopback-baseline-64b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-loopback-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-05T081359Z-iroh-loopback-baseline/run-index.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-05T081359Z-iroh-loopback-baseline",
  "scenario": "T4",
  "scenario_name": "iroh-quic-loopback-baseline",
  "candidate": "iroh-quic",
  "transport": "iroh",
  "commit": "46e9341727b3",
  "dirty": false,
  "samples": 30,
  "payloads": [64, 1024, 16384],
  "environment": {
    "host": "macOS 15.5 x86_64",
    "controller": "cargo 1.98.1",
    "network": "loopback",
    "relay_mode": "disabled"
  }
}
```

## 2026-11-05T081449Z-iroh-loopback-baseline/1024b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "46e9341727b3",
  "date": "2026-11-05T08:14:53Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [
      "127.0.0.1:56734"
    ],
    "payload_bytes": 1024,
    "peer_id": "b9949260c2f0afa31f1add3e78deb07b3079618677b85df6ceee21038577c745",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "server_messages_received": 31,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "loopback"
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 24.549,
    "control_rtt_ms": {
      "max": 10.511,
      "min": 0.2,
      "p50": 0.309,
      "p95": 0.768,
      "p99": 10.511
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 1.551,
    "reconnect_echo_ms": 1.019,
    "reconnect_ms": 2.57
  },
  "observations": "Research measurement; not a product commitment. Relay-free loopback endpoint pair. Transport iroh. Server handled 31 messages.",
  "pass": true,
  "run_id": "2026-11-05T081449Z-iroh-loopback-baseline-1024b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-loopback-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-05T081449Z-iroh-loopback-baseline/16384b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "46e9341727b3",
  "date": "2026-11-05T08:14:53Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [
      "127.0.0.1:59402"
    ],
    "payload_bytes": 16384,
    "peer_id": "5076e7438631b066aa046de58c700c227b7ce8edb51cf0cf4e1ef740106c216b",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "server_messages_received": 31,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "loopback"
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 3.108,
    "control_rtt_ms": {
      "max": 2.178,
      "min": 0.872,
      "p50": 1.123,
      "p95": 1.32,
      "p99": 2.178
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 2.4,
    "reconnect_echo_ms": 2.136,
    "reconnect_ms": 4.537
  },
  "observations": "Research measurement; not a product commitment. Relay-free loopback endpoint pair. Transport iroh. Server handled 31 messages.",
  "pass": true,
  "run_id": "2026-11-05T081449Z-iroh-loopback-baseline-16384b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-loopback-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-05T081449Z-iroh-loopback-baseline/64b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "46e9341727b3",
  "date": "2026-11-05T08:14:52Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [
      "127.0.0.1:52918"
    ],
    "payload_bytes": 64,
    "peer_id": "81081df7557ff8ca8342a687b8833431696f5b141287105481df274a2d6bf438",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "server_messages_received": 31,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "loopback"
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 11.353,
    "control_rtt_ms": {
      "max": 1.415,
      "min": 0.214,
      "p50": 0.293,
      "p95": 0.358,
      "p99": 1.415
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 7.804,
    "reconnect_echo_ms": 0.57,
    "reconnect_ms": 8.374
  },
  "observations": "Research measurement; not a product commitment. Relay-free loopback endpoint pair. Transport iroh. Server handled 31 messages.",
  "pass": true,
  "run_id": "2026-11-05T081449Z-iroh-loopback-baseline-64b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-loopback-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-05T081449Z-iroh-loopback-baseline/run-index.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-05T081449Z-iroh-loopback-baseline",
  "scenario": "T4",
  "scenario_name": "iroh-quic-loopback-baseline",
  "candidate": "iroh-quic",
  "transport": "iroh",
  "commit": "46e9341727b3",
  "dirty": false,
  "samples": 30,
  "payloads": [64, 1024, 16384],
  "environment": {
    "host": "macOS 15.5 x86_64",
    "controller": "cargo 1.98.1",
    "network": "loopback",
    "relay_mode": "disabled"
  }
}
```

## 2026-11-05T094700Z-iroh-tailnet-baseline/1024b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "2beb77a37cdd",
  "date": "2026-11-05T09:47:15Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [],
    "direct_paths": 1,
    "path_count": 1,
    "payload_bytes": 1024,
    "peer_addrs_count": 1,
    "peer_id": "afe88af89041226cdc763dbfb3b4dec1d96d274a2d7bd4c63eb4c7b11dbbad16",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "relay_paths": 0,
    "selected_path": "direct",
    "server_messages_received": null,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "tailnet"
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 76.971,
    "control_rtt_ms": {
      "max": 192.238,
      "min": 37.889,
      "p50": 72.195,
      "p95": 191.793,
      "p99": 192.238
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 74.71,
    "reconnect_echo_ms": 128.124,
    "reconnect_ms": 202.835
  },
  "observations": "Research measurement; not a product commitment. Relay-free direct IP endpoint pair over tailnet. No relay addresses configured. Transport iroh.",
  "pass": true,
  "run_id": "2026-11-05T094700Z-iroh-tailnet-baseline-1024b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-tailnet-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-05T094700Z-iroh-tailnet-baseline/16384b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "2beb77a37cdd",
  "date": "2026-11-05T09:47:18Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [],
    "direct_paths": 1,
    "path_count": 1,
    "payload_bytes": 16384,
    "peer_addrs_count": 1,
    "peer_id": "afe88af89041226cdc763dbfb3b4dec1d96d274a2d7bd4c63eb4c7b11dbbad16",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "relay_paths": 0,
    "selected_path": "direct",
    "server_messages_received": null,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "tailnet"
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 121.712,
    "control_rtt_ms": {
      "max": 1308.685,
      "min": 101.984,
      "p50": 143.939,
      "p95": 372.132,
      "p99": 1308.685
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 41.069,
    "reconnect_echo_ms": 157.687,
    "reconnect_ms": 198.756
  },
  "observations": "Research measurement; not a product commitment. Relay-free direct IP endpoint pair over tailnet. No relay addresses configured. Transport iroh.",
  "pass": true,
  "run_id": "2026-11-05T094700Z-iroh-tailnet-baseline-16384b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-tailnet-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-05T094700Z-iroh-tailnet-baseline/64b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "2beb77a37cdd",
  "date": "2026-11-05T09:47:11Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [],
    "direct_paths": 1,
    "path_count": 1,
    "payload_bytes": 64,
    "peer_addrs_count": 1,
    "peer_id": "afe88af89041226cdc763dbfb3b4dec1d96d274a2d7bd4c63eb4c7b11dbbad16",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "relay_paths": 0,
    "selected_path": "direct",
    "server_messages_received": null,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "tailnet"
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 78.679,
    "control_rtt_ms": {
      "max": 207.724,
      "min": 33.438,
      "p50": 60.641,
      "p95": 143.688,
      "p99": 207.724
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 141.444,
    "reconnect_echo_ms": 78.8,
    "reconnect_ms": 220.245
  },
  "observations": "Research measurement; not a product commitment. Relay-free direct IP endpoint pair over tailnet. No relay addresses configured. Transport iroh.",
  "pass": true,
  "run_id": "2026-11-05T094700Z-iroh-tailnet-baseline-64b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-tailnet-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-05T094700Z-iroh-tailnet-baseline/run-index.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-05T094700Z-iroh-tailnet-baseline",
  "scenario": "T4",
  "scenario_name": "iroh-quic-tailnet-baseline",
  "candidate": "iroh-quic",
  "transport": "iroh",
  "commit": "2beb77a37cdd",
  "dirty": false,
  "samples": 30,
  "payloads": [64, 1024, 16384],
  "environment": {
    "host": "macOS 15.5 x86_64",
    "controller": "cargo 1.98.1",
    "network": "tailnet",
    "underlay": "tailscale-derp",
    "relay_mode": "disabled",
    "server": {
      "role": "remote-linux",
      "os": "Linux 6.12.101+deb13-amd64 x86_64",
      "controller": "cargo 1.99.1"
    },
    "tailnet_ping_ms": 70.505
  }
}
```

## 2026-11-05T094733Z-iroh-tailnet-baseline/1024b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "2beb77a37cdd",
  "date": "2026-11-05T09:47:46Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [],
    "direct_paths": 1,
    "path_count": 1,
    "payload_bytes": 1024,
    "peer_addrs_count": 1,
    "peer_id": "de80d3f470ba5d407b0edd553454d40f5b5c26d67c9494ed3d399a78374c7a34",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "relay_paths": 0,
    "selected_path": "direct",
    "server_messages_received": null,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "tailnet"
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 51.759,
    "control_rtt_ms": {
      "max": 160.386,
      "min": 33.801,
      "p50": 61.215,
      "p95": 100.16,
      "p99": 160.386
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 56.194,
    "reconnect_echo_ms": 96.394,
    "reconnect_ms": 152.588
  },
  "observations": "Research measurement; not a product commitment. Relay-free direct IP endpoint pair over tailnet. No relay addresses configured. Transport iroh.",
  "pass": true,
  "run_id": "2026-11-05T094733Z-iroh-tailnet-baseline-1024b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-tailnet-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-05T094733Z-iroh-tailnet-baseline/16384b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "2beb77a37cdd",
  "date": "2026-11-05T09:47:49Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [],
    "direct_paths": 1,
    "path_count": 1,
    "payload_bytes": 16384,
    "peer_addrs_count": 1,
    "peer_id": "de80d3f470ba5d407b0edd553454d40f5b5c26d67c9494ed3d399a78374c7a34",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "relay_paths": 0,
    "selected_path": "direct",
    "server_messages_received": null,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "tailnet"
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 85.368,
    "control_rtt_ms": {
      "max": 300.272,
      "min": 103.421,
      "p50": 162.76,
      "p95": 287.589,
      "p99": 300.272
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 52.708,
    "reconnect_echo_ms": 247.582,
    "reconnect_ms": 300.29
  },
  "observations": "Research measurement; not a product commitment. Relay-free direct IP endpoint pair over tailnet. No relay addresses configured. Transport iroh.",
  "pass": true,
  "run_id": "2026-11-05T094733Z-iroh-tailnet-baseline-16384b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-tailnet-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-05T094733Z-iroh-tailnet-baseline/64b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "2beb77a37cdd",
  "date": "2026-11-05T09:47:44Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [],
    "direct_paths": 1,
    "path_count": 1,
    "payload_bytes": 64,
    "peer_addrs_count": 1,
    "peer_id": "de80d3f470ba5d407b0edd553454d40f5b5c26d67c9494ed3d399a78374c7a34",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "relay_paths": 0,
    "selected_path": "direct",
    "server_messages_received": null,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "tailnet"
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 62.213,
    "control_rtt_ms": {
      "max": 128.81,
      "min": 31.123,
      "p50": 54.752,
      "p95": 120.875,
      "p99": 128.81
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 77.679,
    "reconnect_echo_ms": 90.298,
    "reconnect_ms": 167.977
  },
  "observations": "Research measurement; not a product commitment. Relay-free direct IP endpoint pair over tailnet. No relay addresses configured. Transport iroh.",
  "pass": true,
  "run_id": "2026-11-05T094733Z-iroh-tailnet-baseline-64b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-tailnet-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-05T094733Z-iroh-tailnet-baseline/run-index.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-05T094733Z-iroh-tailnet-baseline",
  "scenario": "T4",
  "scenario_name": "iroh-quic-tailnet-baseline",
  "candidate": "iroh-quic",
  "transport": "iroh",
  "commit": "2beb77a37cdd",
  "dirty": false,
  "samples": 30,
  "payloads": [64, 1024, 16384],
  "environment": {
    "host": "macOS 15.5 x86_64",
    "controller": "cargo 1.98.1",
    "network": "tailnet",
    "underlay": "tailscale-derp",
    "relay_mode": "disabled",
    "server": {
      "role": "remote-linux",
      "os": "Linux 6.12.101+deb13-amd64 x86_64",
      "controller": "cargo 1.99.1"
    },
    "tailnet_ping_ms": 63.039
  }
}
```

## 2026-11-05T171939Z-ssh-reattach-baseline/report.md

# S2 SSH/tmux Reattach Baseline

- **Run:** `2026-11-05T171939Z-ssh-reattach-baseline`
- **Commit:** `0bacc6c7f222` (dirty: `false`)
- **Date:** 2026-11-05T17:21:59Z
- **Controller:** iPhone 16 Pro (3B46FDF8-1482-4517-99F3-D6EF46A85133) (Booted)  / iOS 18.6 simulator
- **Host:** macOS 15.5 x86_64
- **Server:** Linux 6.12.101+deb13-amd64 x86_64 (`sillygirl`, `tmux 3.5a`)
- **Network:** tailnet; underlay `tailscale-derp`

## Result

| Metric | Value |
| --- | --- |
| Samples | 3 |
| Reattach p50 | 5714 ms |
| Reattach p95 | 14204 ms |
| Reattach p99 | 14204 ms |
| Reattach min / max | 4708 / 14204 ms |
| Remote process survived | yes, 3/3 |
| Transcript truthful | yes, 3/3 |

The scenario started a remote heartbeat inside the tmux session, backgrounded the app to drop the SSH session, returned to the foreground, waited for a fresh `terminal.ssh.ready`, and verified a new heartbeat marker arrived after each reattach.

## Scope

This is a simulator-to-tailnet baseline. It does not prove physical-device background behavior, a second controller device, a direct-underlay path, or app termination recovery. The Tailscale underlay is recorded separately from the SSH/tmux session.

Raw evidence: `run.json`, `test-summary.log`.

## 2026-11-05T171939Z-ssh-reattach-baseline/run.json

```json
{
  "schema_version": 1,
  "scenario": "S2",
  "candidate": "ssh-tmux-baseline",
  "transport": "ssh",
  "run_id": "2026-11-05T171939Z-ssh-reattach-baseline",
  "commit": "0bacc6c7f222",
  "dirty": false,
  "date": "2026-11-05T17:21:59Z",
  "samples": 3,
  "environment": {
    "controller": "iPhone 16 Pro (3B46FDF8-1482-4517-99F3-D6EF46A85133) (Booted)  / iOS 18.6 simulator",
    "simulator_id": "3B46FDF8-1482-4517-99F3-D6EF46A85133",
    "xcode": "Xcode 16.4 Build version 16F6",
    "host": "macOS 15.5 x86_64",
    "server": "Linux 6.12.101+deb13-amd64 x86_64",
    "server_user": "sillygirl",
    "server_tmux": "tmux 3.5a",
    "network": "tailnet",
    "underlay": "tailscale-derp",
    "underlay_probe": "pong from sillygirl (100.109.90.66) via DERP(blr) in 49ms",
    "ping_avg_ms": 55.84,
    "background_seconds": 5
  },
  "metrics": {
    "reattach_ms": {
      "p50": 5714,
      "p95": 14204,
      "p99": 14204,
      "min": 4708,
      "max": 14204,
      "values": [
        5714,
        14204,
        4708
      ]
    },
    "process_survived": true,
    "transcript_truthful": true
  },
  "failures": [],
  "pass": {
    "process_survived": true,
    "transcript_truthful": true,
    "reattach_ms": true
  }
}
```

## 2026-11-05T171939Z-ssh-reattach-baseline/test-summary.log

```log
Test Suite 'Selected tests' started at 2026-11-05 22:47:02.398.
Test Suite 'AirDeskUITests.xctest' started at 2026-11-05 22:47:02.400.
Test Suite 'RemoteSSHReattachTests' started at 2026-11-05 22:47:02.400.
Test Case '-[AirDeskUITests.RemoteSSHReattachTests testRemoteSSHReattachesAfterBackground]' started.
AIRDESK_S2_CYCLES=3
AIRDESK_S2_CYCLE_REATTACH_MS=5714
AIRDESK_S2_CYCLE_PROCESS_SURVIVED=true
AIRDESK_S2_CYCLE_TRANSCRIPT_TRUTHFUL=true
AIRDESK_S2_CYCLE_REATTACH_MS=14204
AIRDESK_S2_CYCLE_PROCESS_SURVIVED=true
AIRDESK_S2_CYCLE_TRANSCRIPT_TRUTHFUL=true
AIRDESK_S2_CYCLE_REATTACH_MS=4708
AIRDESK_S2_CYCLE_PROCESS_SURVIVED=true
AIRDESK_S2_CYCLE_TRANSCRIPT_TRUTHFUL=true
AIRDESK_S2_DONE=true
Test Case '-[AirDeskUITests.RemoteSSHReattachTests testRemoteSSHReattachesAfterBackground]' passed (155.430 seconds).
Test Suite 'RemoteSSHReattachTests' passed at 2026-11-05 22:49:37.834.
Test Suite 'AirDeskUITests.xctest' passed at 2026-11-05 22:49:37.835.
Test Suite 'Selected tests' passed at 2026-11-05 22:49:37.836.
```

## 2026-11-05T175723Z-iroh-relay-fallback/1024b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "e4f9eeeb6b09",
  "date": "2026-11-05T17:57:40Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [],
    "direct_paths": 0,
    "path_count": 1,
    "payload_bytes": 1024,
    "peer_addrs_count": 1,
    "peer_id": "93dca2cbe2a51b38b8e94e4c1b19584b4723b392d6a5b52f4154d6db0b7c1db5",
    "relay_addrs": 1,
    "relay_mode": "default",
    "relay_paths": 1,
    "selected_path": "relay",
    "server_messages_received": null,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "relay"
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 111.782,
    "control_rtt_ms": {
      "max": 193.07,
      "min": 104.228,
      "p50": 106.112,
      "p95": 178.652,
      "p99": 193.07
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 108.143,
    "reconnect_echo_ms": 153.906,
    "reconnect_ms": 262.049
  },
  "observations": "Research measurement; not a product commitment. Iroh default relay path with IP transports disabled. This uses the public n0 relay map and is not an Adopt signal.",
  "pass": true,
  "run_id": "2026-11-05T175723Z-iroh-relay-fallback-1024b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-relay-fallback",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-05T175723Z-iroh-relay-fallback/16384b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "e4f9eeeb6b09",
  "date": "2026-11-05T17:57:46Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [],
    "direct_paths": 0,
    "path_count": 1,
    "payload_bytes": 16384,
    "peer_addrs_count": 1,
    "peer_id": "93dca2cbe2a51b38b8e94e4c1b19584b4723b392d6a5b52f4154d6db0b7c1db5",
    "relay_addrs": 1,
    "relay_mode": "default",
    "relay_paths": 1,
    "selected_path": "relay",
    "server_messages_received": null,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "relay"
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 106.956,
    "control_rtt_ms": {
      "max": 310.788,
      "min": 163.615,
      "p50": 183.924,
      "p95": 289.732,
      "p99": 310.788
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 109.102,
    "reconnect_echo_ms": 357.192,
    "reconnect_ms": 466.295
  },
  "observations": "Research measurement; not a product commitment. Iroh default relay path with IP transports disabled. This uses the public n0 relay map and is not an Adopt signal.",
  "pass": true,
  "run_id": "2026-11-05T175723Z-iroh-relay-fallback-16384b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-relay-fallback",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-05T175723Z-iroh-relay-fallback/64b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "e4f9eeeb6b09",
  "date": "2026-11-05T17:57:34Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [],
    "direct_paths": 0,
    "path_count": 1,
    "payload_bytes": 64,
    "peer_addrs_count": 1,
    "peer_id": "93dca2cbe2a51b38b8e94e4c1b19584b4723b392d6a5b52f4154d6db0b7c1db5",
    "relay_addrs": 1,
    "relay_mode": "default",
    "relay_paths": 1,
    "selected_path": "relay",
    "server_messages_received": null,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "relay"
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 117.068,
    "control_rtt_ms": {
      "max": 141.821,
      "min": 107.454,
      "p50": 108.812,
      "p95": 129.822,
      "p99": 141.821
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 116.61,
    "reconnect_echo_ms": 132.518,
    "reconnect_ms": 249.128
  },
  "observations": "Research measurement; not a product commitment. Iroh default relay path with IP transports disabled. This uses the public n0 relay map and is not an Adopt signal.",
  "pass": true,
  "run_id": "2026-11-05T175723Z-iroh-relay-fallback-64b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-relay-fallback",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-05T175723Z-iroh-relay-fallback/run-index.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-05T175723Z-iroh-relay-fallback",
  "scenario": "T4",
  "scenario_name": "iroh-quic-relay-fallback",
  "candidate": "iroh-quic",
  "transport": "iroh",
  "commit": "e4f9eeeb6b09",
  "dirty": false,
  "samples": 30,
  "payloads": [64, 1024, 16384],
  "environment": {
    "host": "macOS 15.5 x86_64",
    "controller": "cargo 1.98.1",
    "network": "iroh-relay",
    "ssh_underlay": "tailscale-derp",
    "relay_mode": "default",
    "relay_url": "https://aps1-1.relay.n0.iroh.link./",
    "server": {
      "role": "remote-linux",
      "os": "Linux 6.12.101+deb13-amd64 x86_64",
      "controller": "cargo 1.99.1"
    },
    "tailnet_ping_ms": 43.371
  }
}
```

## 2026-11-05T184314Z-ssh-reattach-baseline/report.md

# S2 SSH/tmux Reattach Baseline

- **Run:** `2026-11-05T184314Z-ssh-reattach-baseline`
- **Commit:** `472537a22a19` (dirty: `false`)
- **Date:** 2026-11-05T18:43:24Z
- **Controller:** iPhone 16 Pro (3B46FDF8-1482-4517-99F3-D6EF46A85133) (Booted)  / iOS 18.6 simulator
- **Host:** macOS 15.5 x86_64
- **Server:** Linux 6.12.101+deb13-amd64 x86_64 (`sillygirl`, `tmux 3.5a`)
- **Network:** tailnet; underlay `tailscale-derp`

## Result

| Metric | Value |
| --- | --- |
| Samples | 3 |
| Reattach p50 | 6891 ms |
| Reattach p95 | 8208 ms |
| Reattach p99 | 8208 ms |
| Reattach min / max | 5345 / 8208 ms |
| Remote process survived | yes, 3/3 |
| Transcript truthful | yes, 3/3 |

The scenario started a remote heartbeat inside the tmux session and backgrounded the app to drop the SSH session, returned to the foreground, waited for a fresh `terminal.ssh.ready`, and verified a new heartbeat marker arrived after each reattach.

## Scope

This is a simulator-to-tailnet baseline. It does not prove physical-device background behavior, a second controller device, a direct-underlay path, or app termination recovery. The Tailscale underlay is recorded separately from the SSH/tmux session.

Raw evidence: `run.json`, `test-summary.log`.

## 2026-11-05T184314Z-ssh-reattach-baseline/run.json

```json
{
  "schema_version": 1,
  "scenario": "S2",
  "scenario_name": "ssh-tmux-reattach-baseline",
  "candidate": "ssh-tmux-baseline",
  "transport": "ssh",
  "run_id": "2026-11-05T184314Z-ssh-reattach-baseline",
  "commit": "472537a22a19",
  "dirty": false,
  "date": "2026-11-05T18:43:24Z",
  "samples": 3,
  "failure_injection": [
    "app-background-and-ssh-drop"
  ],
  "environment": {
    "controller": "iPhone 16 Pro (3B46FDF8-1482-4517-99F3-D6EF46A85133) (Booted)  / iOS 18.6 simulator",
    "simulator_id": "3B46FDF8-1482-4517-99F3-D6EF46A85133",
    "xcode": "Xcode 16.4 Build version 16F6",
    "host": "macOS 15.5 x86_64",
    "server": "Linux 6.12.101+deb13-amd64 x86_64",
    "server_user": "sillygirl",
    "server_tmux": "tmux 3.5a",
    "network": "tailnet",
    "underlay": "tailscale-derp",
    "underlay_probe": "pong from sillygirl (100.109.90.66) via DERP(blr) in 31ms",
    "ping_avg_ms": 40.667,
    "mode": "background",
    "background_seconds": 5,
    "termination_seconds": null
  },
  "metrics": {
    "reattach_ms": {
      "p50": 6891,
      "p95": 8208,
      "p99": 8208,
      "min": 5345,
      "max": 8208,
      "values": [
        8208,
        6891,
        5345
      ]
    },
    "process_survived": true,
    "transcript_truthful": true
  },
  "failures": [],
  "pass": {
    "process_survived": true,
    "transcript_truthful": true,
    "reattach_ms": true
  }
}
```

## 2026-11-05T184314Z-ssh-reattach-baseline/test-summary.log

```log
Test Suite 'Selected tests' started at 2026-11-06 00:11:17.596.
Test Suite 'AirDeskUITests.xctest' started at 2026-11-06 00:11:17.598.
Test Suite 'RemoteSSHReattachTests' started at 2026-11-06 00:11:17.598.
Test Case '-[AirDeskUITests.RemoteSSHReattachTests testRemoteSSHReattachesAfterBackground]' started.
AIRDESK_S2_CYCLES=3
AIRDESK_S2_CYCLE_REATTACH_MS=8208
AIRDESK_S2_CYCLE_PROCESS_SURVIVED=true
AIRDESK_S2_CYCLE_TRANSCRIPT_TRUTHFUL=true
AIRDESK_S2_CYCLE_REATTACH_MS=6891
AIRDESK_S2_CYCLE_PROCESS_SURVIVED=true
AIRDESK_S2_CYCLE_TRANSCRIPT_TRUTHFUL=true
AIRDESK_S2_CYCLE_REATTACH_MS=5345
AIRDESK_S2_CYCLE_PROCESS_SURVIVED=true
AIRDESK_S2_CYCLE_TRANSCRIPT_TRUTHFUL=true
AIRDESK_S2_DONE=true
Test Case '-[AirDeskUITests.RemoteSSHReattachTests testRemoteSSHReattachesAfterBackground]' passed (115.630 seconds).
Test Suite 'RemoteSSHReattachTests' passed at 2026-11-06 00:13:13.230.
Test Suite 'AirDeskUITests.xctest' passed at 2026-11-06 00:13:13.232.
Test Suite 'Selected tests' passed at 2026-11-06 00:13:13.234.
```

## 2026-11-05T185114Z-ssh-termination-baseline/report.md

# S2 SSH/tmux Termination Recovery Baseline

- **Run:** `2026-11-05T185114Z-ssh-termination-baseline`
- **Commit:** `472537a22a19` (dirty: `false`)
- **Date:** 2026-11-05T18:51:24Z
- **Controller:** iPhone 16 Pro (3B46FDF8-1482-4517-99F3-D6EF46A85133) (Booted)  / iOS 18.6 simulator
- **Host:** macOS 15.5 x86_64
- **Server:** Linux 6.12.101+deb13-amd64 x86_64 (`sillygirl`, `tmux 3.5a`)
- **Network:** tailnet; underlay `tailscale-derp`

## Result

| Metric | Value |
| --- | --- |
| Samples | 3 |
| Relaunch recovery p50 | 57555 ms |
| Relaunch recovery p95 | 70799 ms |
| Relaunch recovery p99 | 70799 ms |
| Relaunch recovery min / max | 43513 / 70799 ms |
| Remote process survived | yes, 3/3 |
| Transcript truthful | yes, 3/3 |

The scenario started a remote heartbeat inside the tmux session and terminated the app process, waited, relaunched it, reopened the preview, waited for a fresh `terminal.ssh.ready`, and verified a new heartbeat marker arrived after each relaunch.

## Scope

`relaunch_ms` covers the full cold recovery from `app.launch()` through app startup, preview presentation, SSH reconnect and the first fresh ready event; it is not a transport-only reconnect measurement. This is a simulator-to-tailnet baseline. It does not prove physical-device termination behavior, a second controller device or a direct-underlay path; background behavior is covered separately.

Raw evidence: `run.json`, `test-summary.log`.

## 2026-11-05T185114Z-ssh-termination-baseline/run.json

```json
{
  "schema_version": 1,
  "scenario": "S2",
  "scenario_name": "ssh-tmux-termination-baseline",
  "candidate": "ssh-tmux-baseline",
  "transport": "ssh",
  "run_id": "2026-11-05T185114Z-ssh-termination-baseline",
  "commit": "472537a22a19",
  "dirty": false,
  "date": "2026-11-05T18:51:24Z",
  "samples": 3,
  "failure_injection": [
    "app-termination"
  ],
  "environment": {
    "controller": "iPhone 16 Pro (3B46FDF8-1482-4517-99F3-D6EF46A85133) (Booted)  / iOS 18.6 simulator",
    "simulator_id": "3B46FDF8-1482-4517-99F3-D6EF46A85133",
    "xcode": "Xcode 16.4 Build version 16F6",
    "host": "macOS 15.5 x86_64",
    "server": "Linux 6.12.101+deb13-amd64 x86_64",
    "server_user": "sillygirl",
    "server_tmux": "tmux 3.5a",
    "network": "tailnet",
    "underlay": "tailscale-derp",
    "underlay_probe": "pong from sillygirl (100.109.90.66) via DERP(blr) in 52ms",
    "ping_avg_ms": 34.415,
    "mode": "termination",
    "background_seconds": null,
    "termination_seconds": 2
  },
  "metrics": {
    "relaunch_ms": {
      "p50": 57555,
      "p95": 70799,
      "p99": 70799,
      "min": 43513,
      "max": 70799,
      "values": [
        70799,
        57555,
        43513
      ]
    },
    "process_survived": true,
    "transcript_truthful": true
  },
  "failures": [],
  "pass": {
    "process_survived": true,
    "transcript_truthful": true,
    "relaunch_ms": true
  }
}
```

## 2026-11-05T185114Z-ssh-termination-baseline/test-summary.log

```log
Test Suite 'Selected tests' started at 2026-11-06 00:16:42.133.
Test Suite 'AirDeskUITests.xctest' started at 2026-11-06 00:16:42.135.
Test Suite 'RemoteSSHReattachTests' started at 2026-11-06 00:16:42.135.
Test Case '-[AirDeskUITests.RemoteSSHReattachTests testRemoteSSHReattachesAfterTermination]' started.
AIRDESK_S2_CYCLES=3
AIRDESK_S2_CYCLE_REATTACH_MS=70799
AIRDESK_S2_CYCLE_PROCESS_SURVIVED=true
AIRDESK_S2_CYCLE_TRANSCRIPT_TRUTHFUL=true
AIRDESK_S2_CYCLE_REATTACH_MS=57555
AIRDESK_S2_CYCLE_PROCESS_SURVIVED=true
AIRDESK_S2_CYCLE_TRANSCRIPT_TRUTHFUL=true
AIRDESK_S2_CYCLE_REATTACH_MS=43513
AIRDESK_S2_CYCLE_PROCESS_SURVIVED=true
AIRDESK_S2_CYCLE_TRANSCRIPT_TRUTHFUL=true
AIRDESK_S2_DONE=true
Test Case '-[AirDeskUITests.RemoteSSHReattachTests testRemoteSSHReattachesAfterTermination]' passed (270.670 seconds).
Test Suite 'RemoteSSHReattachTests' passed at 2026-11-06 00:21:12.809.
Test Suite 'AirDeskUITests.xctest' passed at 2026-11-06 00:21:12.810.
Test Suite 'Selected tests' passed at 2026-11-06 00:21:12.812.
```

## 2026-11-06T015637Z-ssh-second-device-baseline/report.md

# S2 SSH/tmux Second-Device Handoff Baseline

- **Run:** `2026-11-06T015637Z-ssh-second-device-baseline`
- **Commit:** `3fcac85083ff` (dirty: `false`)
- **Date:** 2026-11-06T01:56:48Z
- **Primary controller:** iPhone 16 Pro (3B46FDF8-1482-4517-99F3-D6EF46A85133) / iOS 18.6 simulator (`3B46FDF8-1482-4517-99F3-D6EF46A85133`)
- **Secondary controller:** iPhone 16 Pro Max (DB9D5BBC-3996-440A-8641-4A236F42A0E0) / iOS 18.6 simulator (`DB9D5BBC-3996-440A-8641-4A236F42A0E0`)
- **Host:** macOS 15.5 x86_64
- **Server:** Linux 6.12.101+deb13-amd64 x86_64 (`sillygirl`, tmux 3.5a)
- **Network:** tailnet; underlay `tailscale-derp`

## Result

| Metric | Value |
| --- | --- |
| Primary heartbeat marker | 9 |
| Secondary heartbeat marker | 109 |
| Heartbeat advanced after handoff | yes |
| Secondary cold connect | 40363 ms |
| Secondary test attempts | 1 |
| Remote process survived | yes |
| Transcript truthful | yes |

The primary simulator attached to a unique tmux session, observed the heartbeat and terminated its app. The secondary simulator then attached to the same session, observed a later heartbeat marker and verified a fresh `terminal.ssh.ready`. `secondary_connect_ms` covers the full cold recovery from `app.launch()` through app startup, preview presentation, SSH attach and the ready event.

## Scope

This is a two-simulator handoff on one Mac, not two physical devices and not a simultaneous two-controller session. It does not prove direct-underlay behavior, long-idle survival or key hygiene across a real handoff.

Raw evidence: `run.json`, `test-summary.log`.

## 2026-11-06T015637Z-ssh-second-device-baseline/run.json

```json
{
  "schema_version": 1,
  "scenario": "S2",
  "scenario_name": "ssh-tmux-second-device-baseline",
  "candidate": "ssh-tmux-baseline",
  "transport": "ssh",
  "run_id": "2026-11-06T015637Z-ssh-second-device-baseline",
  "commit": "3fcac85083ff",
  "dirty": false,
  "date": "2026-11-06T01:56:48Z",
  "samples": 1,
  "failure_injection": [
    "primary-controller-terminated",
    "second-device-takeover"
  ],
  "environment": {
    "controller_a": "iPhone 16 Pro (3B46FDF8-1482-4517-99F3-D6EF46A85133) / iOS 18.6 simulator",
    "simulator_id_a": "3B46FDF8-1482-4517-99F3-D6EF46A85133",
    "controller_b": "iPhone 16 Pro Max (DB9D5BBC-3996-440A-8641-4A236F42A0E0) / iOS 18.6 simulator",
    "simulator_id_b": "DB9D5BBC-3996-440A-8641-4A236F42A0E0",
    "xcode": "Xcode 16.4 Build version 16F6",
    "host": "macOS 15.5 x86_64",
    "server": "Linux 6.12.101+deb13-amd64 x86_64",
    "server_user": "sillygirl",
    "server_tmux": "tmux 3.5a",
    "network": "tailnet",
    "underlay": "tailscale-derp",
    "underlay_probe": "pong from sillygirl (100.109.90.66) via DERP(bom) in 57ms",
    "ping_avg_ms": 56.785,
    "mode": "second-device"
  },
  "metrics": {
    "secondary_connect_ms": 40363,
    "secondary_attempts": 1,
    "primary_marker": 9,
    "secondary_marker": 109,
    "heartbeat_advanced": true,
    "process_survived": true,
    "transcript_truthful": true
  },
  "failures": [],
  "pass": {
    "process_survived": true,
    "transcript_truthful": true,
    "heartbeat_advanced": true,
    "secondary_connect_ms": true
  }
}
```

## 2026-11-06T015637Z-ssh-second-device-baseline/test-summary.log

```log
PRIMARY
Test Suite 'Selected tests' started at 2026-11-06 07:22:04.458.
Test Suite 'AirDeskUITests.xctest' started at 2026-11-06 07:22:04.460.
Test Suite 'RemoteSSHReattachTests' started at 2026-11-06 07:22:04.461.
Test Case '-[AirDeskUITests.RemoteSSHReattachTests testRemoteSSHSecondDevicePrimary]' started.
AIRDESK_S2_PRIMARY_MARKER=9
AIRDESK_S2_PRIMARY_READY=true
AIRDESK_S2_DONE=true
Test Case '-[AirDeskUITests.RemoteSSHReattachTests testRemoteSSHSecondDevicePrimary]' passed (87.336 seconds).
Test Suite 'RemoteSSHReattachTests' passed at 2026-11-06 07:23:31.800.
Test Suite 'AirDeskUITests.xctest' passed at 2026-11-06 07:23:31.802.
Test Suite 'Selected tests' passed at 2026-11-06 07:23:31.803.
SECONDARY
Test Suite 'Selected tests' started at 2026-11-06 07:25:50.779.
Test Suite 'AirDeskUITests.xctest' started at 2026-11-06 07:25:50.781.
Test Suite 'RemoteSSHReattachTests' started at 2026-11-06 07:25:50.781.
Test Case '-[AirDeskUITests.RemoteSSHReattachTests testRemoteSSHSecondDeviceSecondary]' started.
AIRDESK_S2_SECONDARY_CONNECT_MS=40363
AIRDESK_S2_SECONDARY_MARKER=109
AIRDESK_S2_SECONDARY_READY=true
AIRDESK_S2_DONE=true
Test Case '-[AirDeskUITests.RemoteSSHReattachTests testRemoteSSHSecondDeviceSecondary]' passed (45.060 seconds).
Test Suite 'RemoteSSHReattachTests' passed at 2026-11-06 07:26:35.842.
Test Suite 'AirDeskUITests.xctest' passed at 2026-11-06 07:26:35.844.
Test Suite 'Selected tests' passed at 2026-11-06 07:26:35.846.
```

## 2026-11-12T034902Z-loopback-websocket-baseline-1024b/report.md

# T1 — loopback-websocket-baseline

- Date: 2026-11-12T03:49:08.268Z
- Scenario: `T1` loopback-websocket-baseline
- Candidate: `loopback-websocket-baseline`
- Transport: `websocket`
- Commit: `1c1f5e8e2501` (dirty)
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Hardware: Macmini8,1; Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz; 8589934592 bytes RAM
- Network: loopback
- Build configuration: research
- Samples: 30
- Payload: 1024 bytes
- CPU: 120.764%
- Peak memory: n/a
- Result: pass

## Hypothesis

Measure the loopback WebSocket reference transport under the transport metric protocol

## Method

1. Start a loopback WebSocket echo endpoint
2. Exchange bounded binary control messages at the recorded payload size
3. Disconnect the client and establish a fresh connection
4. Write the raw result before generating the report

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T034902Z-loopback-websocket-baseline-1024b",
  "scenario": "T1",
  "scenario_name": "loopback-websocket-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "loopback-websocket-baseline",
  "transport": "websocket",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:49:08.268Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 0.254,
      "p95": 1.298,
      "p99": 2.185,
      "min": 0.136,
      "max": 2.185
    },
    "messages_delivered": 30,
    "reconnect_ms": 2.501,
    "cpu_percent": 120.764,
    "process_cpu_seconds": 0.059,
    "peak_memory_bytes": null,
    "controller_rss_bytes": 49999872
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 1024,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport websocket. Receiver handled 31 messages.",
  "license_notes": "Deno runtime and WebSocket standard only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 2.501 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured. The generated TLS certificate is ephemeral and scoped to this run.

## License/SBOM notes

Deno runtime and WebSocket standard only; no added dependency.

## Comparison to baseline

Reference baseline only; this run is not a candidate comparison.

## Decision

trial

## What would change the decision

A failed run keeps the candidate on hold. Candidate evidence requires the scenario corpus on recorded hardware and networks.

## 2026-11-12T034902Z-loopback-websocket-baseline-1024b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T034902Z-loopback-websocket-baseline-1024b",
  "scenario": "T1",
  "scenario_name": "loopback-websocket-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "loopback-websocket-baseline",
  "transport": "websocket",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:49:08.268Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 0.254,
      "p95": 1.298,
      "p99": 2.185,
      "min": 0.136,
      "max": 2.185
    },
    "messages_delivered": 30,
    "reconnect_ms": 2.501,
    "cpu_percent": 120.764,
    "process_cpu_seconds": 0.059,
    "peak_memory_bytes": null,
    "controller_rss_bytes": 49999872
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 1024,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport websocket. Receiver handled 31 messages.",
  "license_notes": "Deno runtime and WebSocket standard only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-12T034908Z-loopback-websocket-baseline-16384b/report.md

# T1 — loopback-websocket-baseline

- Date: 2026-11-12T03:49:14.235Z
- Scenario: `T1` loopback-websocket-baseline
- Candidate: `loopback-websocket-baseline`
- Transport: `websocket`
- Commit: `1c1f5e8e2501` (dirty)
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Hardware: Macmini8,1; Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz; 8589934592 bytes RAM
- Network: loopback
- Build configuration: research
- Samples: 30
- Payload: 16384 bytes
- CPU: 92.825%
- Peak memory: n/a
- Result: pass

## Hypothesis

Measure the loopback WebSocket reference transport under the transport metric protocol

## Method

1. Start a loopback WebSocket echo endpoint
2. Exchange bounded binary control messages at the recorded payload size
3. Disconnect the client and establish a fresh connection
4. Write the raw result before generating the report

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T034908Z-loopback-websocket-baseline-16384b",
  "scenario": "T1",
  "scenario_name": "loopback-websocket-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "loopback-websocket-baseline",
  "transport": "websocket",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:49:14.235Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 0.384,
      "p95": 1.939,
      "p99": 3.014,
      "min": 0.191,
      "max": 3.014
    },
    "messages_delivered": 30,
    "reconnect_ms": 3.279,
    "cpu_percent": 92.825,
    "process_cpu_seconds": 0.056,
    "peak_memory_bytes": null,
    "controller_rss_bytes": 51056640
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 16384,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport websocket. Receiver handled 31 messages.",
  "license_notes": "Deno runtime and WebSocket standard only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 3.279 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured. The generated TLS certificate is ephemeral and scoped to this run.

## License/SBOM notes

Deno runtime and WebSocket standard only; no added dependency.

## Comparison to baseline

Reference baseline only; this run is not a candidate comparison.

## Decision

trial

## What would change the decision

A failed run keeps the candidate on hold. Candidate evidence requires the scenario corpus on recorded hardware and networks.

## 2026-11-12T034908Z-loopback-websocket-baseline-16384b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T034908Z-loopback-websocket-baseline-16384b",
  "scenario": "T1",
  "scenario_name": "loopback-websocket-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "loopback-websocket-baseline",
  "transport": "websocket",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:49:14.235Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 0.384,
      "p95": 1.939,
      "p99": 3.014,
      "min": 0.191,
      "max": 3.014
    },
    "messages_delivered": 30,
    "reconnect_ms": 3.279,
    "cpu_percent": 92.825,
    "process_cpu_seconds": 0.056,
    "peak_memory_bytes": null,
    "controller_rss_bytes": 51056640
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 16384,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport websocket. Receiver handled 31 messages.",
  "license_notes": "Deno runtime and WebSocket standard only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-12T034928Z-webtransport-baseline-64b/report.md

# T2 — webtransport-loopback-baseline

- Date: 2026-11-12T03:49:33.692Z
- Scenario: `T2` webtransport-loopback-baseline
- Candidate: `webtransport-over-http3`
- Transport: `webtransport`
- Commit: `1c1f5e8e2501` (dirty)
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Hardware: Macmini8,1; Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz; 8589934592 bytes RAM
- Network: loopback
- Build configuration: research
- Samples: 30
- Payload: 64 bytes
- CPU: 110.801%
- Peak memory: n/a
- Result: pass

## Hypothesis

Measure loopback WebTransport over HTTP/3 as a direct-path candidate reference

## Method

1. Generate an ephemeral local TLS certificate and DER hash
2. Start a loopback QUIC endpoint and accept WebTransport sessions
3. Exchange bounded binary control messages on bidirectional streams
4. Disconnect the client and establish a fresh WebTransport session
5. Write the raw result before generating the report

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T034928Z-webtransport-baseline-64b",
  "scenario": "T2",
  "scenario_name": "webtransport-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webtransport-over-http3",
  "transport": "webtransport",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:49:33.692Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 1.295,
      "p95": 2.7,
      "p99": 8.741,
      "min": 0.947,
      "max": 8.741
    },
    "messages_delivered": 30,
    "reconnect_ms": 7.694,
    "cpu_percent": 110.801,
    "process_cpu_seconds": 0.186,
    "peak_memory_bytes": null,
    "controller_rss_bytes": 46718976
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 64,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport webtransport. Receiver handled 31 messages.",
  "license_notes": "Deno unstable WebTransport/QUIC runtime only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 7.694 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured. The generated TLS certificate is ephemeral and scoped to this run.

## License/SBOM notes

Deno unstable WebTransport/QUIC runtime only; no added dependency.

## Comparison to baseline

Compare with T1 only when host, network and payload are matched.

## Decision

trial

## What would change the decision

A failed run keeps the candidate on hold. Candidate evidence requires the scenario corpus on recorded hardware and networks.

## 2026-11-12T034928Z-webtransport-baseline-64b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T034928Z-webtransport-baseline-64b",
  "scenario": "T2",
  "scenario_name": "webtransport-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webtransport-over-http3",
  "transport": "webtransport",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:49:33.692Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 1.295,
      "p95": 2.7,
      "p99": 8.741,
      "min": 0.947,
      "max": 8.741
    },
    "messages_delivered": 30,
    "reconnect_ms": 7.694,
    "cpu_percent": 110.801,
    "process_cpu_seconds": 0.186,
    "peak_memory_bytes": null,
    "controller_rss_bytes": 46718976
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 64,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport webtransport. Receiver handled 31 messages.",
  "license_notes": "Deno unstable WebTransport/QUIC runtime only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-12T034934Z-webtransport-baseline-1024b/report.md

# T2 — webtransport-loopback-baseline

- Date: 2026-11-12T03:49:39.809Z
- Scenario: `T2` webtransport-loopback-baseline
- Candidate: `webtransport-over-http3`
- Transport: `webtransport`
- Commit: `1c1f5e8e2501` (dirty)
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Hardware: Macmini8,1; Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz; 8589934592 bytes RAM
- Network: loopback
- Build configuration: research
- Samples: 30
- Payload: 1024 bytes
- CPU: 104.256%
- Peak memory: n/a
- Result: pass

## Hypothesis

Measure loopback WebTransport over HTTP/3 as a direct-path candidate reference

## Method

1. Generate an ephemeral local TLS certificate and DER hash
2. Start a loopback QUIC endpoint and accept WebTransport sessions
3. Exchange bounded binary control messages on bidirectional streams
4. Disconnect the client and establish a fresh WebTransport session
5. Write the raw result before generating the report

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T034934Z-webtransport-baseline-1024b",
  "scenario": "T2",
  "scenario_name": "webtransport-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webtransport-over-http3",
  "transport": "webtransport",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:49:39.809Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 1.328,
      "p95": 7.17,
      "p99": 7.878,
      "min": 0.896,
      "max": 7.878
    },
    "messages_delivered": 30,
    "reconnect_ms": 6.219,
    "cpu_percent": 104.256,
    "process_cpu_seconds": 0.175,
    "peak_memory_bytes": null,
    "controller_rss_bytes": 49917952
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 1024,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport webtransport. Receiver handled 31 messages.",
  "license_notes": "Deno unstable WebTransport/QUIC runtime only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 6.219 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured. The generated TLS certificate is ephemeral and scoped to this run.

## License/SBOM notes

Deno unstable WebTransport/QUIC runtime only; no added dependency.

## Comparison to baseline

Compare with T1 only when host, network and payload are matched.

## Decision

trial

## What would change the decision

A failed run keeps the candidate on hold. Candidate evidence requires the scenario corpus on recorded hardware and networks.

## 2026-11-12T034934Z-webtransport-baseline-1024b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T034934Z-webtransport-baseline-1024b",
  "scenario": "T2",
  "scenario_name": "webtransport-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webtransport-over-http3",
  "transport": "webtransport",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:49:39.809Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 1.328,
      "p95": 7.17,
      "p99": 7.878,
      "min": 0.896,
      "max": 7.878
    },
    "messages_delivered": 30,
    "reconnect_ms": 6.219,
    "cpu_percent": 104.256,
    "process_cpu_seconds": 0.175,
    "peak_memory_bytes": null,
    "controller_rss_bytes": 49917952
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 1024,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport webtransport. Receiver handled 31 messages.",
  "license_notes": "Deno unstable WebTransport/QUIC runtime only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-12T034940Z-webtransport-baseline-16384b/report.md

# T2 — webtransport-loopback-baseline

- Date: 2026-11-12T03:49:46.015Z
- Scenario: `T2` webtransport-loopback-baseline
- Candidate: `webtransport-over-http3`
- Transport: `webtransport`
- Commit: `1c1f5e8e2501` (dirty)
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Hardware: Macmini8,1; Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz; 8589934592 bytes RAM
- Network: loopback
- Build configuration: research
- Samples: 30
- Payload: 16384 bytes
- CPU: 112.153%
- Peak memory: n/a
- Result: pass

## Hypothesis

Measure loopback WebTransport over HTTP/3 as a direct-path candidate reference

## Method

1. Generate an ephemeral local TLS certificate and DER hash
2. Start a loopback QUIC endpoint and accept WebTransport sessions
3. Exchange bounded binary control messages on bidirectional streams
4. Disconnect the client and establish a fresh WebTransport session
5. Write the raw result before generating the report

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T034940Z-webtransport-baseline-16384b",
  "scenario": "T2",
  "scenario_name": "webtransport-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webtransport-over-http3",
  "transport": "webtransport",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:49:46.015Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 2.945,
      "p95": 9.005,
      "p99": 11.698,
      "min": 2.243,
      "max": 11.698
    },
    "messages_delivered": 30,
    "reconnect_ms": 6.877,
    "cpu_percent": 112.153,
    "process_cpu_seconds": 0.229,
    "peak_memory_bytes": null,
    "controller_rss_bytes": 56143872
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 16384,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport webtransport. Receiver handled 31 messages.",
  "license_notes": "Deno unstable WebTransport/QUIC runtime only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 6.877 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured. The generated TLS certificate is ephemeral and scoped to this run.

## License/SBOM notes

Deno unstable WebTransport/QUIC runtime only; no added dependency.

## Comparison to baseline

Compare with T1 only when host, network and payload are matched.

## Decision

trial

## What would change the decision

A failed run keeps the candidate on hold. Candidate evidence requires the scenario corpus on recorded hardware and networks.

## 2026-11-12T034940Z-webtransport-baseline-16384b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T034940Z-webtransport-baseline-16384b",
  "scenario": "T2",
  "scenario_name": "webtransport-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webtransport-over-http3",
  "transport": "webtransport",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:49:46.015Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 2.945,
      "p95": 9.005,
      "p99": 11.698,
      "min": 2.243,
      "max": 11.698
    },
    "messages_delivered": 30,
    "reconnect_ms": 6.877,
    "cpu_percent": 112.153,
    "process_cpu_seconds": 0.229,
    "peak_memory_bytes": null,
    "controller_rss_bytes": 56143872
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 16384,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport webtransport. Receiver handled 31 messages.",
  "license_notes": "Deno unstable WebTransport/QUIC runtime only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-12T034952Z-webrtc-baseline-64b/report.md

# T3 — webrtc-datachannel-loopback-baseline

- Date: 2026-11-12T03:50:08.952Z
- Scenario: `T3` webrtc-datachannel-loopback-baseline
- Candidate: `webrtc-datachannel`
- Transport: `webrtc`
- Commit: `1c1f5e8e2501` (dirty)
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Hardware: Macmini8,1; Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz; 8589934592 bytes RAM
- Network: loopback
- Build configuration: research
- Samples: 30
- Payload: 64 bytes
- CPU: 46.694%
- Peak memory: 293150720 bytes
- Result: pass

## Hypothesis

Measure a WKWebView WebRTC data channel as a direct peer transport without TURN

## Method

1. Create two local RTCPeerConnections inside one WKWebView
2. Create a reliable ordered data channel before the initial offer
3. Exchange host ICE candidates with non-trickle negotiation
4. Echo bounded binary messages and record round-trip time
5. Close both peers and repeat negotiation to measure reconnect

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T034952Z-webrtc-baseline-64b",
  "scenario": "T3",
  "scenario_name": "webrtc-datachannel-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webrtc-datachannel",
  "transport": "webrtc",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:50:08.952Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 1,
      "p95": 3,
      "p99": 4,
      "min": 1,
      "max": 4
    },
    "messages_delivered": 30,
    "reconnect_ms": 242,
    "cpu_percent": 46.694,
    "process_cpu_seconds": 4.583,
    "peak_memory_bytes": 293150720,
    "controller_rss_bytes": 42942464
  },
  "diagnostics": {
    "server_messages_received": 30,
    "payload_bytes": 64,
    "timeout_ms": 5000,
    "transport_specific": {
      "ice_gathering_state": "complete",
      "local_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "remote_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "channel_open_ms": 216,
      "reconnect_echo_ms": 1
    }
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport webrtc. Receiver handled 30 messages.",
  "license_notes": "WebKit WebRTC data channels only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 242 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured. The generated TLS certificate is ephemeral and scoped to this run.

## License/SBOM notes

WebKit WebRTC data channels only; no added dependency.

## Comparison to baseline

Compare with T1/T2 only when host, network, payload and controller runtime are matched; this run uses macOS WKWebView.

## Decision

trial

## What would change the decision

A failed run keeps the candidate on hold. Candidate evidence requires the scenario corpus on recorded hardware and networks.

## 2026-11-12T034952Z-webrtc-baseline-64b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T034952Z-webrtc-baseline-64b",
  "scenario": "T3",
  "scenario_name": "webrtc-datachannel-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webrtc-datachannel",
  "transport": "webrtc",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:50:08.952Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 1,
      "p95": 3,
      "p99": 4,
      "min": 1,
      "max": 4
    },
    "messages_delivered": 30,
    "reconnect_ms": 242,
    "cpu_percent": 46.694,
    "process_cpu_seconds": 4.583,
    "peak_memory_bytes": 293150720,
    "controller_rss_bytes": 42942464
  },
  "diagnostics": {
    "server_messages_received": 30,
    "payload_bytes": 64,
    "timeout_ms": 5000,
    "transport_specific": {
      "ice_gathering_state": "complete",
      "local_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "remote_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "channel_open_ms": 216,
      "reconnect_echo_ms": 1
    }
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport webrtc. Receiver handled 30 messages.",
  "license_notes": "WebKit WebRTC data channels only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-12T035009Z-webrtc-baseline-1024b/report.md

# T3 — webrtc-datachannel-loopback-baseline

- Date: 2026-11-12T03:50:20.238Z
- Scenario: `T3` webrtc-datachannel-loopback-baseline
- Candidate: `webrtc-datachannel`
- Transport: `webrtc`
- Commit: `1c1f5e8e2501` (dirty)
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Hardware: Macmini8,1; Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz; 8589934592 bytes RAM
- Network: loopback
- Build configuration: research
- Samples: 30
- Payload: 1024 bytes
- CPU: 61.541%
- Peak memory: 294707200 bytes
- Result: pass

## Hypothesis

Measure a WKWebView WebRTC data channel as a direct peer transport without TURN

## Method

1. Create two local RTCPeerConnections inside one WKWebView
2. Create a reliable ordered data channel before the initial offer
3. Exchange host ICE candidates with non-trickle negotiation
4. Echo bounded binary messages and record round-trip time
5. Close both peers and repeat negotiation to measure reconnect

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T035009Z-webrtc-baseline-1024b",
  "scenario": "T3",
  "scenario_name": "webrtc-datachannel-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webrtc-datachannel",
  "transport": "webrtc",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:50:20.238Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 1,
      "p95": 1,
      "p99": 1,
      "min": 0,
      "max": 1
    },
    "messages_delivered": 30,
    "reconnect_ms": 236,
    "cpu_percent": 61.541,
    "process_cpu_seconds": 2.822,
    "peak_memory_bytes": 294707200,
    "controller_rss_bytes": 43073536
  },
  "diagnostics": {
    "server_messages_received": 30,
    "payload_bytes": 1024,
    "timeout_ms": 5000,
    "transport_specific": {
      "ice_gathering_state": "complete",
      "local_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "remote_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "channel_open_ms": 147,
      "reconnect_echo_ms": 1
    }
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport webrtc. Receiver handled 30 messages.",
  "license_notes": "WebKit WebRTC data channels only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 236 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured. The generated TLS certificate is ephemeral and scoped to this run.

## License/SBOM notes

WebKit WebRTC data channels only; no added dependency.

## Comparison to baseline

Compare with T1/T2 only when host, network, payload and controller runtime are matched; this run uses macOS WKWebView.

## Decision

trial

## What would change the decision

A failed run keeps the candidate on hold. Candidate evidence requires the scenario corpus on recorded hardware and networks.

## 2026-11-12T035009Z-webrtc-baseline-1024b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T035009Z-webrtc-baseline-1024b",
  "scenario": "T3",
  "scenario_name": "webrtc-datachannel-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webrtc-datachannel",
  "transport": "webrtc",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:50:20.238Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 1,
      "p95": 1,
      "p99": 1,
      "min": 0,
      "max": 1
    },
    "messages_delivered": 30,
    "reconnect_ms": 236,
    "cpu_percent": 61.541,
    "process_cpu_seconds": 2.822,
    "peak_memory_bytes": 294707200,
    "controller_rss_bytes": 43073536
  },
  "diagnostics": {
    "server_messages_received": 30,
    "payload_bytes": 1024,
    "timeout_ms": 5000,
    "transport_specific": {
      "ice_gathering_state": "complete",
      "local_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "remote_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "channel_open_ms": 147,
      "reconnect_echo_ms": 1
    }
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport webrtc. Receiver handled 30 messages.",
  "license_notes": "WebKit WebRTC data channels only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-12T035020Z-webrtc-baseline-16384b/report.md

# T3 — webrtc-datachannel-loopback-baseline

- Date: 2026-11-12T03:50:30.417Z
- Scenario: `T3` webrtc-datachannel-loopback-baseline
- Candidate: `webrtc-datachannel`
- Transport: `webrtc`
- Commit: `1c1f5e8e2501` (dirty)
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Hardware: Macmini8,1; Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz; 8589934592 bytes RAM
- Network: loopback
- Build configuration: research
- Samples: 30
- Payload: 16384 bytes
- CPU: 59.018%
- Peak memory: 294608896 bytes
- Result: pass

## Hypothesis

Measure a WKWebView WebRTC data channel as a direct peer transport without TURN

## Method

1. Create two local RTCPeerConnections inside one WKWebView
2. Create a reliable ordered data channel before the initial offer
3. Exchange host ICE candidates with non-trickle negotiation
4. Echo bounded binary messages and record round-trip time
5. Close both peers and repeat negotiation to measure reconnect

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T035020Z-webrtc-baseline-16384b",
  "scenario": "T3",
  "scenario_name": "webrtc-datachannel-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webrtc-datachannel",
  "transport": "webrtc",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:50:30.417Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 6,
      "p95": 7,
      "p99": 9,
      "min": 5,
      "max": 9
    },
    "messages_delivered": 30,
    "reconnect_ms": 276,
    "cpu_percent": 59.018,
    "process_cpu_seconds": 2.752,
    "peak_memory_bytes": 294608896,
    "controller_rss_bytes": 42598400
  },
  "diagnostics": {
    "server_messages_received": 30,
    "payload_bytes": 16384,
    "timeout_ms": 5000,
    "transport_specific": {
      "ice_gathering_state": "complete",
      "local_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "remote_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "channel_open_ms": 144.0000000000001,
      "reconnect_echo_ms": 8.999999999999773
    }
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport webrtc. Receiver handled 30 messages.",
  "license_notes": "WebKit WebRTC data channels only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 276 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured. The generated TLS certificate is ephemeral and scoped to this run.

## License/SBOM notes

WebKit WebRTC data channels only; no added dependency.

## Comparison to baseline

Compare with T1/T2 only when host, network, payload and controller runtime are matched; this run uses macOS WKWebView.

## Decision

trial

## What would change the decision

A failed run keeps the candidate on hold. Candidate evidence requires the scenario corpus on recorded hardware and networks.

## 2026-11-12T035020Z-webrtc-baseline-16384b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T035020Z-webrtc-baseline-16384b",
  "scenario": "T3",
  "scenario_name": "webrtc-datachannel-loopback-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "webrtc-datachannel",
  "transport": "webrtc",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:50:30.417Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 6,
      "p95": 7,
      "p99": 9,
      "min": 5,
      "max": 9
    },
    "messages_delivered": 30,
    "reconnect_ms": 276,
    "cpu_percent": 59.018,
    "process_cpu_seconds": 2.752,
    "peak_memory_bytes": 294608896,
    "controller_rss_bytes": 42598400
  },
  "diagnostics": {
    "server_messages_received": 30,
    "payload_bytes": 16384,
    "timeout_ms": 5000,
    "transport_specific": {
      "ice_gathering_state": "complete",
      "local_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "remote_candidate_types": [
        "host",
        "host",
        "host",
        "host"
      ],
      "channel_open_ms": 144.0000000000001,
      "reconnect_echo_ms": 8.999999999999773
    }
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport webrtc. Receiver handled 30 messages.",
  "license_notes": "WebKit WebRTC data channels only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-12T035043Z-iroh-loopback-baseline/1024b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "1c1f5e8e2501",
  "date": "2026-11-12T03:50:48Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [
      "127.0.0.1:62396"
    ],
    "direct_paths": 1,
    "path_count": 1,
    "payload_bytes": 1024,
    "peer_addrs_count": 1,
    "peer_id": "c352fd9ad8344b0a212909d5062dac843128a2bf1db9b8524292402c9b8d51ad",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "relay_paths": 0,
    "selected_path": "direct",
    "server_messages_received": 31,
    "timeout_ms": 5000
  },
  "dirty": true,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "loopback",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 2.66,
    "control_rtt_ms": {
      "max": 0.89,
      "min": 0.192,
      "p50": 0.235,
      "p95": 0.537,
      "p99": 0.89
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 2.361,
    "reconnect_echo_ms": 0.591,
    "reconnect_ms": 2.953,
    "cpu_percent": 55.000,
    "peak_memory_bytes": 14909440
  },
  "observations": "Research measurement; not a product commitment. Relay-free loopback endpoint pair. Transport iroh. Server handled 31 messages.",
  "pass": true,
  "run_id": "2026-11-12T035043Z-iroh-loopback-baseline-1024b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-loopback-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-12T035043Z-iroh-loopback-baseline/16384b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "1c1f5e8e2501",
  "date": "2026-11-12T03:50:50Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [
      "127.0.0.1:51336"
    ],
    "direct_paths": 1,
    "path_count": 1,
    "payload_bytes": 16384,
    "peer_addrs_count": 1,
    "peer_id": "3161587c23a681301cc180d052b21d8600e485ea933b5bf30b43c170e8927ea8",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "relay_paths": 0,
    "selected_path": "direct",
    "server_messages_received": 31,
    "timeout_ms": 5000
  },
  "dirty": true,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "loopback",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 2.473,
    "control_rtt_ms": {
      "max": 1.72,
      "min": 0.822,
      "p50": 1.021,
      "p95": 1.177,
      "p99": 1.72
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 4.945,
    "reconnect_echo_ms": 1.584,
    "reconnect_ms": 6.53,
    "cpu_percent": 70.588,
    "peak_memory_bytes": 15024128
  },
  "observations": "Research measurement; not a product commitment. Relay-free loopback endpoint pair. Transport iroh. Server handled 31 messages.",
  "pass": true,
  "run_id": "2026-11-12T035043Z-iroh-loopback-baseline-16384b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-loopback-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-12T035043Z-iroh-loopback-baseline/64b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "1c1f5e8e2501",
  "date": "2026-11-12T03:50:47Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [
      "127.0.0.1:49259"
    ],
    "direct_paths": 1,
    "path_count": 1,
    "payload_bytes": 64,
    "peer_addrs_count": 1,
    "peer_id": "a9abc9ac6513f33915aade79721975bc80eb693f813e85c4723fcbdc7b38129e",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "relay_paths": 0,
    "selected_path": "direct",
    "server_messages_received": 31,
    "timeout_ms": 5000
  },
  "dirty": true,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "loopback",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 12.372,
    "control_rtt_ms": {
      "max": 0.634,
      "min": 0.169,
      "p50": 0.23,
      "p95": 0.559,
      "p99": 0.634
    },
    "messages_delivered": 30,
    "reconnect_connect_ms": 1.993,
    "reconnect_echo_ms": 0.722,
    "reconnect_ms": 2.715,
    "cpu_percent": 52.632,
    "peak_memory_bytes": 14802944
  },
  "observations": "Research measurement; not a product commitment. Relay-free loopback endpoint pair. Transport iroh. Server handled 31 messages.",
  "pass": true,
  "run_id": "2026-11-12T035043Z-iroh-loopback-baseline-64b",
  "samples": 30,
  "scenario": "T4",
  "scenario_name": "iroh-quic-loopback-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-12T035043Z-iroh-loopback-baseline/run-index.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T035043Z-iroh-loopback-baseline",
  "scenario": "T4",
  "scenario_name": "iroh-quic-loopback-baseline",
  "candidate": "iroh-quic",
  "transport": "iroh",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "samples": 30,
  "payloads": [64, 1024, 16384],
  "environment": {
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "controller": "cargo 1.98.1",
    "network": "loopback",
    "relay_mode": "disabled"
  }
}
```

## 2026-11-12T035410Z-loopback-websocket-baseline-64b/report.md

# T1 — loopback-websocket-baseline

- Date: 2026-11-12T03:54:16.046Z
- Scenario: `T1` loopback-websocket-baseline
- Candidate: `loopback-websocket-baseline`
- Transport: `websocket`
- Commit: `1c1f5e8e2501` (dirty)
- Owner: R0 harness
- Environment: macOS 15.5 x86_64; deno 2.9.4
- Hardware: Macmini8,1; Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz; 8589934592 bytes RAM
- Network: loopback
- Build configuration: research
- Samples: 30
- Payload: 64 bytes
- CPU: 98.827%
- Peak memory: n/a
- Result: pass

## Hypothesis

Measure the loopback WebSocket reference transport under the transport metric protocol

## Method

1. Start a loopback WebSocket echo endpoint
2. Exchange bounded binary control messages at the recorded payload size
3. Disconnect the client and establish a fresh connection
4. Write the raw result before generating the report

## Raw measurements

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T035410Z-loopback-websocket-baseline-64b",
  "scenario": "T1",
  "scenario_name": "loopback-websocket-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "loopback-websocket-baseline",
  "transport": "websocket",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:54:16.046Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 0.257,
      "p95": 1.254,
      "p99": 1.666,
      "min": 0.14,
      "max": 1.666
    },
    "messages_delivered": 30,
    "reconnect_ms": 3.038,
    "cpu_percent": 98.827,
    "process_cpu_seconds": 0.055,
    "peak_memory_bytes": null,
    "controller_rss_bytes": 52621312
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 64,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport websocket. Receiver handled 31 messages.",
  "license_notes": "Deno runtime and WebSocket standard only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## Observed failures

None.

## Recovery behavior

Client reconnected in 3.038 ms and completed an echo exchange.

## Security notes

Loopback only. No credentials, terminal output, prompts or workspace contents were captured. The generated TLS certificate is ephemeral and scoped to this run.

## License/SBOM notes

Deno runtime and WebSocket standard only; no added dependency.

## Comparison to baseline

Reference baseline only; this run is not a candidate comparison.

## Decision

trial

## What would change the decision

A failed run keeps the candidate on hold. Candidate evidence requires the scenario corpus on recorded hardware and networks.

## 2026-11-12T035410Z-loopback-websocket-baseline-64b/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-12T035410Z-loopback-websocket-baseline-64b",
  "scenario": "T1",
  "scenario_name": "loopback-websocket-baseline",
  "evidence_scope": "transport-baseline",
  "candidate": "loopback-websocket-baseline",
  "transport": "websocket",
  "commit": "1c1f5e8e2501",
  "dirty": true,
  "build": "research",
  "date": "2026-11-12T03:54:16.046Z",
  "environment": {
    "controller": "deno 2.9.4",
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "browser": "n/a",
    "network": "loopback"
  },
  "samples": 30,
  "metrics": {
    "control_rtt_ms": {
      "p50": 0.257,
      "p95": 1.254,
      "p99": 1.666,
      "min": 0.14,
      "max": 1.666
    },
    "messages_delivered": 30,
    "reconnect_ms": 3.038,
    "cpu_percent": 98.827,
    "process_cpu_seconds": 0.055,
    "peak_memory_bytes": null,
    "controller_rss_bytes": 52621312
  },
  "diagnostics": {
    "server_messages_received": 31,
    "payload_bytes": 64,
    "timeout_ms": 5000
  },
  "failures": [],
  "observations": "Research measurement; not a product commitment. Working tree was dirty; preserve the diff with this run. Transport websocket. Receiver handled 31 messages.",
  "license_notes": "Deno runtime and WebSocket standard only; no added dependency.",
  "decision": "trial",
  "pass": true
}
```

## 2026-11-13T095647Z-iroh-tailnet-baseline/1024b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "0df9309db8f8",
  "date": "2026-11-13T09:56:58Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [],
    "direct_paths": 1,
    "path_count": 1,
    "payload_bytes": 1024,
    "peer_addrs_count": 1,
    "peer_id": "b679b3a4f0950908cfd8167be64f81ee56527f451286f0a154c5230b48408215",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "relay_paths": 0,
    "selected_path": "direct",
    "server_messages_received": null,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "tailnet",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 35.694,
    "control_rtt_ms": {
      "max": 41.044,
      "min": 30.684,
      "p50": 34.55,
      "p95": 41.044,
      "p99": 41.044
    },
    "messages_delivered": 5,
    "reconnect_connect_ms": 31.924,
    "reconnect_echo_ms": 38.597,
    "reconnect_ms": 70.522,
    "cpu_percent": 19.608,
    "peak_memory_bytes": 14356480
  },
  "observations": "Research measurement; not a product commitment. Relay-free direct IP endpoint pair over tailnet. No relay addresses configured. Transport iroh.",
  "pass": true,
  "run_id": "2026-11-13T095647Z-iroh-tailnet-baseline-1024b",
  "samples": 5,
  "scenario": "T4",
  "scenario_name": "iroh-quic-tailnet-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-13T095647Z-iroh-tailnet-baseline/16384b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "0df9309db8f8",
  "date": "2026-11-13T09:57:00Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [],
    "direct_paths": 1,
    "path_count": 1,
    "payload_bytes": 16384,
    "peer_addrs_count": 1,
    "peer_id": "b679b3a4f0950908cfd8167be64f81ee56527f451286f0a154c5230b48408215",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "relay_paths": 0,
    "selected_path": "direct",
    "server_messages_received": null,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "tailnet",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 39.328,
    "control_rtt_ms": {
      "max": 143.554,
      "min": 56.098,
      "p50": 56.719,
      "p95": 143.554,
      "p99": 143.554
    },
    "messages_delivered": 5,
    "reconnect_connect_ms": 86.116,
    "reconnect_echo_ms": 150.453,
    "reconnect_ms": 236.57,
    "cpu_percent": 12.791,
    "peak_memory_bytes": 14331904
  },
  "observations": "Research measurement; not a product commitment. Relay-free direct IP endpoint pair over tailnet. No relay addresses configured. Transport iroh.",
  "pass": true,
  "run_id": "2026-11-13T095647Z-iroh-tailnet-baseline-16384b",
  "samples": 5,
  "scenario": "T4",
  "scenario_name": "iroh-quic-tailnet-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-13T095647Z-iroh-tailnet-baseline/64b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "0df9309db8f8",
  "date": "2026-11-13T09:56:56Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [],
    "direct_paths": 1,
    "path_count": 1,
    "payload_bytes": 64,
    "peer_addrs_count": 1,
    "peer_id": "b679b3a4f0950908cfd8167be64f81ee56527f451286f0a154c5230b48408215",
    "relay_addrs": 0,
    "relay_mode": "disabled",
    "relay_paths": 0,
    "selected_path": "direct",
    "server_messages_received": null,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "tailnet",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 55.435,
    "control_rtt_ms": {
      "max": 40.168,
      "min": 31.162,
      "p50": 34.693,
      "p95": 40.168,
      "p99": 40.168
    },
    "messages_delivered": 5,
    "reconnect_connect_ms": 32.085,
    "reconnect_echo_ms": 45.176,
    "reconnect_ms": 77.261,
    "cpu_percent": 16.364,
    "peak_memory_bytes": 14245888
  },
  "observations": "Research measurement; not a product commitment. Relay-free direct IP endpoint pair over tailnet. No relay addresses configured. Transport iroh.",
  "pass": true,
  "run_id": "2026-11-13T095647Z-iroh-tailnet-baseline-64b",
  "samples": 5,
  "scenario": "T4",
  "scenario_name": "iroh-quic-tailnet-baseline",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-13T095647Z-iroh-tailnet-baseline/run-index.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-13T095647Z-iroh-tailnet-baseline",
  "scenario": "T4",
  "scenario_name": "iroh-quic-tailnet-baseline",
  "candidate": "iroh-quic",
  "transport": "iroh",
  "commit": "0df9309db8f8",
  "dirty": false,
  "samples": 5,
  "payloads": [64, 1024, 16384],
  "environment": {
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "controller": "cargo 1.98.1",
    "network": "tailnet",
    "underlay": "tailscale-direct",
    "relay_mode": "disabled",
    "server": {
      "role": "remote-linux",
      "os": "Linux 6.8.0-1058-oracle aarch64",
      "controller": "cargo 1.98.1"
    },
    "tailnet_ping_ms": 31.516
  }
}
```

## 2026-11-13T100030Z-iroh-relay-fallback/1024b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "0df9309db8f8",
  "date": "2026-11-13T10:00:45Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [],
    "direct_paths": 0,
    "path_count": 1,
    "payload_bytes": 1024,
    "peer_addrs_count": 1,
    "peer_id": "8e7bf02f413e6cacd21143ab81ddacc5f9f935f257ae4e2365a29ffc4c5601f4",
    "relay_addrs": 1,
    "relay_mode": "default",
    "relay_paths": 1,
    "selected_path": "relay",
    "server_messages_received": null,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "relay",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 118.515,
    "control_rtt_ms": {
      "max": 191.325,
      "min": 135.254,
      "p50": 188.082,
      "p95": 191.325,
      "p99": 191.325
    },
    "messages_delivered": 5,
    "reconnect_connect_ms": 137.154,
    "reconnect_echo_ms": 301.669,
    "reconnect_ms": 438.823,
    "cpu_percent": 4.928,
    "peak_memory_bytes": 18460672
  },
  "observations": "Research measurement; not a product commitment. Iroh default relay path with IP transports disabled. This uses the public n0 relay map and is not an Adopt signal.",
  "pass": true,
  "run_id": "2026-11-13T100030Z-iroh-relay-fallback-1024b",
  "samples": 5,
  "scenario": "T4",
  "scenario_name": "iroh-quic-relay-fallback",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-13T100030Z-iroh-relay-fallback/16384b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "0df9309db8f8",
  "date": "2026-11-13T10:00:50Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [],
    "direct_paths": 0,
    "path_count": 1,
    "payload_bytes": 16384,
    "peer_addrs_count": 1,
    "peer_id": "8e7bf02f413e6cacd21143ab81ddacc5f9f935f257ae4e2365a29ffc4c5601f4",
    "relay_addrs": 1,
    "relay_mode": "default",
    "relay_paths": 1,
    "selected_path": "relay",
    "server_messages_received": null,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "relay",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 199.854,
    "control_rtt_ms": {
      "max": 881.724,
      "min": 373.08,
      "p50": 570.686,
      "p95": 881.724,
      "p99": 881.724
    },
    "messages_delivered": 5,
    "reconnect_connect_ms": 612.274,
    "reconnect_echo_ms": 656.915,
    "reconnect_ms": 1269.189,
    "cpu_percent": 3.065,
    "peak_memory_bytes": 18518016
  },
  "observations": "Research measurement; not a product commitment. Iroh default relay path with IP transports disabled. This uses the public n0 relay map and is not an Adopt signal.",
  "pass": true,
  "run_id": "2026-11-13T100030Z-iroh-relay-fallback-16384b",
  "samples": 5,
  "scenario": "T4",
  "scenario_name": "iroh-quic-relay-fallback",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-13T100030Z-iroh-relay-fallback/64b.json

```json
{
  "build": "release",
  "candidate": "iroh-quic",
  "commit": "0df9309db8f8",
  "date": "2026-11-13T10:00:41Z",
  "decision": "trial",
  "diagnostics": {
    "alpn": "airdesk/iroh-probe/0",
    "direct_addrs": [],
    "direct_paths": 0,
    "path_count": 1,
    "payload_bytes": 64,
    "peer_addrs_count": 1,
    "peer_id": "8e7bf02f413e6cacd21143ab81ddacc5f9f935f257ae4e2365a29ffc4c5601f4",
    "relay_addrs": 1,
    "relay_mode": "default",
    "relay_paths": 1,
    "selected_path": "relay",
    "server_messages_received": null,
    "timeout_ms": 5000
  },
  "dirty": false,
  "environment": {
    "browser": "n/a",
    "controller": "cargo 1.98.1",
    "host": "macOS 15.5 x86_64",
    "network": "relay",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592
  },
  "evidence_scope": "transport-baseline",
  "failures": [],
  "license_notes": "Iroh crate 1.4.1, MIT OR Apache-2.0; research-only pinned dependency outside the product graph.",
  "metrics": {
    "connect_ms": 121.057,
    "control_rtt_ms": {
      "max": 180.724,
      "min": 117.214,
      "p50": 119.081,
      "p95": 180.724,
      "p99": 180.724
    },
    "messages_delivered": 5,
    "reconnect_connect_ms": 120.386,
    "reconnect_echo_ms": 227.033,
    "reconnect_ms": 347.42,
    "cpu_percent": 5.538,
    "peak_memory_bytes": 20979712
  },
  "observations": "Research measurement; not a product commitment. Iroh default relay path with IP transports disabled. This uses the public n0 relay map and is not an Adopt signal.",
  "pass": true,
  "run_id": "2026-11-13T100030Z-iroh-relay-fallback-64b",
  "samples": 5,
  "scenario": "T4",
  "scenario_name": "iroh-quic-relay-fallback",
  "schema_version": 1,
  "transport": "iroh"
}
```

## 2026-11-13T100030Z-iroh-relay-fallback/run-index.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-13T100030Z-iroh-relay-fallback",
  "scenario": "T4",
  "scenario_name": "iroh-quic-relay-fallback",
  "candidate": "iroh-quic",
  "transport": "iroh",
  "commit": "0df9309db8f8",
  "dirty": false,
  "samples": 5,
  "payloads": [64, 1024, 16384],
  "environment": {
    "host": "macOS 15.5 x86_64",
    "host_model": "Macmini8,1",
    "cpu": "Intel(R) Core(TM) i5-4278U CPU @ 2.60GHz",
    "memory_bytes": 8589934592,
    "controller": "cargo 1.98.1",
    "network": "iroh-relay",
    "ssh_underlay": "tailscale-direct",
    "relay_mode": "default",
    "relay_url": "https://aps1-1.relay.n0.iroh.link./",
    "server": {
      "role": "remote-linux",
      "os": "Linux 6.8.0-1058-oracle aarch64",
      "controller": "cargo 1.98.1"
    },
    "tailnet_ping_ms": 34.936
  }
}
```

## 2026-11-30T164232Z-unkernel-baseline/report.md

# unkernel baseline run — 2026-11-30T164232Z-unkernel-baseline

- **Scenario:** S6 (portable-tier Linux CLI) — aarch64 Linux-ABI variant
- **Candidate:** unkernel-linux-abi (0.3.0-261130-3ef745b)
- **Host:** linux x64, INTEL(R) XEON(R) PLATINUM 8581C CPU @ 2.30GHz, Node v24.22.3
- **Network:** none (base shell, no distro image, no disk)

| Metric | Value |
| --- | --- |
| Boot to first kernel output | 110.937 ms |
| exec RTT p50 / p95 / p99 | 1.674 / 2.556 / 4.784 ms |
| 10000-iteration busybox sh loop | 541.228 ms |
| Kernel release | Linux unkernel 7.3.4+ #603f80190af8 Mon Nov 30 11:42:45 UTC 2026 aarch64 Linux |

## Pass

PASS — boot, exec and loop completed with recorded samples.

## Notes

- Research measurement under ADR-003 Spike status. No product adoption claim and no Wanix replacement claim.
- The measured guest is the unkernel base shell (busybox + unkernel tools); Alpine/Debian distro workloads are a follow-up scenario and are not measured here.
- JSPI gate: this probe fails typed with `jspi-unavailable` on runtimes without `WebAssembly.Suspending` (for example Node 22 and iOS WKWebView before Safari 27), which is itself recorded evidence for the RF-05 capability gate.

## 2026-11-30T164232Z-unkernel-baseline/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-30T164232Z-unkernel-baseline",
  "date": "2026-11-30T16:42:33.851Z",
  "scenario": "S6",
  "scenario_name": "unkernel-baseline",
  "candidate": "unkernel-linux-abi",
  "evidence_scope": "portable-tier-baseline",
  "build": "0.3.0-261130-3ef745b",
  "commit": "62b8a94f2418",
  "dirty": false,
  "decision": "trial",
  "samples": 20,
  "environment": {
    "runtime": "node v24.22.3",
    "jspi": true,
    "jspi_flagged": false,
    "platform": "linux x64",
    "host_model": "Linux",
    "cpu": "INTEL(R) XEON(R) PLATINUM 8581C CPU @ 2.30GHz",
    "cpu_count": 5,
    "memory_bytes": 6359326720,
    "network": "none",
    "distro": "base-shell (no distro image, no disk)"
  },
  "metrics": {
    "boot_first_output_ms": 110.937,
    "exec_rtt_ms": {
      "min": 1.333,
      "p50": 1.674,
      "p95": 2.556,
      "p99": 4.784,
      "max": 4.784
    },
    "busybox_loop_ms": 541.228,
    "busybox_loop_iterations": 10000,
    "guest_memory_bytes": null
  },
  "diagnostics": {
    "kernel_release": "Linux unkernel 7.3.4+ #603f80190af8 Mon Nov 30 11:42:45 UTC 2026 aarch64 Linux",
    "kernel_stats_keys": [
      "block",
      "bluetooth",
      "camera",
      "compileMs",
      "cpus",
      "display",
      "evdev",
      "gpu",
      "idles",
      "jit",
      "jitCpus",
      "kwemu",
      "kwemuCpus",
      "net",
      "serial",
      "shm",
      "sound",
      "soundIn",
      "switches",
      "uptimeMs",
      "usb",
      "vsock",
      "yields"
    ]
  },
  "license_notes": "unkernel SDK is MIT; the kernel module is Linux (GPL-2.0). Research-only pinned dependency outside the product graph (research/unkernel-probe); App Store bundling is not evaluated.",
  "observations": "Research measurement under ADR-003 Spike status; RF-05/S6 portable-tier candidate. Base shell without a distro image and without networking; no product adoption claim and no Wanix replacement claim.",
  "failures": [],
  "pass": true
}
```

## 2026-11-30T164527Z-unkernel-alpine-baseline/report.md

# unkernel baseline run — 2026-11-30T164527Z-unkernel-alpine-baseline

- **Scenario:** S6 (portable-tier Linux CLI) — aarch64 Linux-ABI variant, mode: distro-alpine
- **Candidate:** unkernel-linux-abi (0.3.0-261130-3ef745b)
- **Host:** linux x64, INTEL(R) XEON(R) PLATINUM 8581C CPU @ 2.30GHz, Node v24.22.3
- **Network:** host-sockets (directBackend)

| Metric | Value |
| --- | --- |
| Boot to first kernel output | 94.6 ms |
| exec RTT p50 / p95 / p99 | 2.686 / 3.534 / 5.274 ms |
| 10000-iteration shell loop | 563.919 ms |
| Distro fetch (cached run) | 152.817 ms |
| sudo apk add jq | 1095.26731 ms (jq-1.8.2) |
| jq --version RTT | 7.745285999999851 ms |
| sort 200000 lines | 12694.01426 ms |
| Kernel release | Linux unkernel 7.3.4+ #603f80190af8 Mon Nov 30 11:42:45 UTC 2026 aarch64 Linux |

## Pass

PASS — boot, exec and workload steps completed with recorded samples.

## Notes

- Research measurement under ADR-003 Spike status. No product adoption claim and no Wanix replacement claim.
- Base-shell mode boots the bundled busybox system with no distro image and no networking; distro mode boots unmodified aarch64 Alpine with guest TCP/IP over host sockets.
- JSPI gate: this probe fails typed with `jspi-unavailable` on runtimes without `WebAssembly.Suspending` (for example Node 22 and iOS WKWebView before Safari 27), which is itself recorded evidence for the RF-05 capability gate.
- CPU-bound guest code runs on the kwemu aarch64 interpreter/JIT and is well behind native; kernel-path latency (boot, fork/exec RTT) is the strong dimension.

## 2026-11-30T164527Z-unkernel-alpine-baseline/run.json

```json
{
  "schema_version": 1,
  "run_id": "2026-11-30T164527Z-unkernel-alpine-baseline",
  "date": "2026-11-30T16:45:42.967Z",
  "scenario": "S6",
  "scenario_name": "unkernel-distro-baseline",
  "candidate": "unkernel-linux-abi",
  "evidence_scope": "portable-tier-baseline",
  "build": "0.3.0-261130-3ef745b",
  "commit": "6c5cbd329a47",
  "dirty": true,
  "decision": "trial",
  "samples": 20,
  "environment": {
    "runtime": "node v24.22.3",
    "jspi": true,
    "jspi_flagged": false,
    "platform": "linux x64",
    "host_model": "Linux",
    "cpu": "INTEL(R) XEON(R) PLATINUM 8581C CPU @ 2.30GHz",
    "cpu_count": 5,
    "memory_bytes": 6359326720,
    "network": "host-sockets (directBackend)",
    "distro": "alpine"
  },
  "metrics": {
    "boot_first_output_ms": 94.6,
    "distro_fetch_ms": 152.817,
    "exec_rtt_ms": {
      "min": 2.278,
      "p50": 2.686,
      "p95": 3.534,
      "p99": 5.274,
      "max": 5.274
    },
    "busybox_loop_ms": 563.919,
    "busybox_loop_iterations": 10000,
    "package_install_ms": 1095.26731,
    "package_cli_rtt_ms": 7.745285999999851,
    "sort_pipeline_ms": 12694.01426,
    "sort_lines": 200000,
    "guest_memory_bytes": null
  },
  "diagnostics": {
    "kernel_release": "Linux unkernel 7.3.4+ #603f80190af8 Mon Nov 30 11:42:45 UTC 2026 aarch64 Linux",
    "package_cli_version": "jq-1.8.2",
    "sort_verified": true,
    "kernel_stats_keys": [
      "block",
      "bluetooth",
      "camera",
      "compileMs",
      "cpus",
      "display",
      "evdev",
      "gpu",
      "idles",
      "jit",
      "jitCpus",
      "kwemu",
      "kwemuCpus",
      "net",
      "serial",
      "shm",
      "sound",
      "soundIn",
      "switches",
      "uptimeMs",
      "usb",
      "vsock",
      "yields"
    ]
  },
  "license_notes": "unkernel SDK is MIT; the kernel module is Linux (GPL-2.0); the Alpine distro image is fetched from the unkernel GitHub release with SHA-256 verification. Research-only pinned dependency outside the product graph (research/unkernel-probe); App Store bundling is not evaluated.",
  "observations": "Research measurement under ADR-003 Spike status; RF-05/S6 portable-tier candidate. Distro mode runs unmodified aarch64 Alpine binaries with guest networking over host sockets. No product adoption claim and no Wanix replacement claim.",
  "failures": [],
  "pass": true
}
```

