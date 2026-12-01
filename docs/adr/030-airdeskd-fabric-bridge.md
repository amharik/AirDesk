# ADR-030: Iroh channel bridge for the persistent terminal daemon

- **Status:** Accepted (owner-approved 2026-11-30)
- **Date:** 2026-11-30
- **Deciders:** Engineering lead (owner approval for the dependency gate)
- **Scope:** `core/airdeskd` dependency admission, host-side terminal fabric deployment (P5-04), CUJ-3/CUJ-7 live process resume
- **Supersedes:** None
- **Amends:** ADR-026 (adds a second binary to the airdeskd carve-out); ADR-003 dependency admission for `iroh` in `core/airdeskd`
- **Related:** ADR-024, ADR-026, `docs/product/critical-user-journeys.md` (Still open row 1), `milestones.md`

## Context

The persistent PTY daemon (`core/airdeskd`, ADR-026) serves the ADFP terminal fabric over a local Unix socket. The controller side is complete and unit-tested: `PersistentTerminalSession`, `PersistentTerminalController`, the `FabricFrameChannel` byte-transport adapter and the `AirdeskdTerminalTransport` Unix-socket adapter on the Swift side, plus the `IrohTerminalFabricTransport` frame transport over the new `IrohFabricChannel.terminal` (7) reliable channel. The `protocol/fixtures/adfp/terminal-frames-v1.json` fixture locks the wire format across the Rust encoder and Swift decoder.

No host-side component connects the Iroh fabric to the daemon socket, so live process resume across the fabric is not deployed. ADR-026 correctly keeps `airdeskd` out of the shared core and out of iOS/UniFFI targets, so the bridge must be a separate host process.

## Decision

1. Add a second binary, `airdeskd-fabric`, to the `core/airdeskd` package (the package stays an isolated workspace under the ADR-026 carve-out). It dials the daemon's Unix socket and serves the ADFP terminal fabric to Iroh peers:
   - ALPN `airdesk/terminal-fabric/0`; the accepted handler is a dumb pipe.
   - Controller-to-daemon: each bidirectional stream carries one frame `[channel=7][u32 BE length][ADFP envelope]`; the bridge strips the channel byte and length prefix and writes the length-prefixed envelope to the socket.
   - Daemon-to-controller: each length-prefixed envelope read from the socket is emitted as one `[7][length][envelope]` stream, matching the Swift `IrohFabricConnection` reliable-frame shape.
   - Lease enforcement, replay, PTY ownership and client lifecycle stay entirely inside the daemon; the bridge holds no keys and no session state.
2. Admit `iroh =1.4.1` and `tokio` into `core/airdeskd`'s dependencies (previously research-only in `research/iroh-probe/`). The probe validated this exact version's API on the AirDesk research harness.
3. Networking defaults are conservative: relay disabled and direct IP transports bound to `0.0.0.0:0` unless `--relay` is passed, which switches to `RelayMode::Default` and clears IP transports. The bridge prints its endpoint id and addresses as JSON for controller dialing.
4. The bridge is additive: without it, airdeskd behaves exactly as before; removing the binary restores the ADR-026 baseline.

## Consequences

- The controller-side `IrohTerminalFabricTransport` can reach a live daemon through this bridge; the remaining deployment step is pointing it at the bridge's endpoint id/ticket and running an end-to-end device session.
- `iroh` pulls a large dependency tree into the airdeskd build; this is contained to the carve-out workspace and does not affect the shared core or the applications.
- Version alignment between the bridge (`iroh` 1.4.1) and the controller (`IrohLib` via `airdesk-ffi`) must be checked on the first live two-device run; QUIC interop is expected but not yet evidenced.

## Admission evidence

| Gate | Evidence |
| --- | --- |
| License | iroh is MIT OR Apache-2.0; tokio is MIT — both are product-admissible under the dependency policy |
| Maintenance | iroh is actively maintained by n0; the exact version is pinned (`=1.4.1`) matching the validated research probe |
| Necessity | The terminal fabric needs a NAT-traversing controller-to-host channel; no existing in-repo transport provides one for the host side |
| Isolation | Contained in the ADR-026 carve-out; the shared `core/` workspace and all app targets are unaffected |
| Verification | `core/airdeskd` `cargo test` includes `tests/fabric_bridge.rs`: a real daemon over a Unix socket behind an in-process Iroh pair — attach receives the `attached` frame, a write frame reaches the PTY handle, and PTY output returns as a sequenced data frame |
