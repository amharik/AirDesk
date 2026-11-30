# ADR-029: unkernel as a Linux-ABI execution provider

- **Status:** Accepted — research trial, no product cutover (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-11-30
- **Deciders:** Engineering lead
- **Scope:** Runtime provider registry, execution engine strategy (RT-04), portable tier (RF-05/S6), dependency admission
- **Supersedes:** None
- **Amends:** ADR-004 runtime and execution baseline (adds a candidate Linux-ABI provider); ADR-003 dependency admission for `research/unkernel-probe`
- **Related:** ADR-003, ADR-004, ADR-010, ADR-017, ADR-024, `docs/planning/universal-compute-fabric-research.md` (Q6, RF-05, S6), `docs/research/unkernel-evaluation-2026-11-30.md`

## Context

RT-04 (a native provider path that works without Wanix) is blocked on "an embedded native/WASI 0.2 execution engine and native package format". The universal compute fabric research needs a portable tier that can run existing Linux CLI workloads (scenario S6), and the Wanix path cannot run unmodified distribution binaries.

unkernel (pithings/unkernel) compiles the Linux 7.x kernel to a single wasm module with real Sv48 page tables and runs unmodified aarch64 Linux user space on an in-kernel emulator with a runtime JIT. Measured on the AirDesk research harness (`docs/research/runs/2026-11-30T164232Z-unkernel-baseline/`, `docs/research/runs/2026-11-30T164527Z-unkernel-alpine-baseline/`):

- boot to first kernel output 94.6–110.9 ms;
- `exec(true)` RTT p50 1.67–2.69 ms, p95 2.56–3.53 ms;
- `sudo apk add jq` 1095 ms on Alpine; `jq --version` RTT 8 ms;
- a 200k-line `sort` pipeline 12694 ms (emulated compute, well behind native).

It is fast in the kernel dimension and slow in guest compute, the inverse of the compiled-wasm Wanix path.

## Decision (proposed)

Adopt unkernel as an **additional runtime provider** — a Linux-ABI execution provider — not as a Wanix replacement, subject to the gates below:

1. The provider registers in the existing runtime provider registry (ADR-017) with a pinned provider/world pair `(unkernel, linux/aarch64-abi)`. It is not a WASI 0.2 world; runtime selection that requires a WASI world fails closed with the existing typed errors.
2. Hosts without JSPI report the provider unavailable through the typed provider path; capability detection is explicit and no silent fallback runs a different engine (principle 14).
3. The dependency stays pinned in `research/unkernel-probe/` (SDK MIT, kernel Linux GPL-2.0) and is **not admitted into the product graph** until: (a) a licensing review decides the App Store boundary for the GPL kernel module; (b) an offline-hosting decision covers distro images (no runtime CDN principle); (c) snapshot save/resume and PTY-resize behavior are measured by the RF-05 follow-up scenarios.
4. Wanix remains the portable WASI 0.2 baseline and the default local runtime (principles 4 and 13: Wanix where it fits; vendor extension for a named workload — here, unmodified Linux ABI compatibility).

## Admission evidence

| Gate | Evidence |
| --- | --- |
| License | SDK MIT; kernel Linux GPL-2.0 — product bundling requires a licensing review (gate 3a), research use is unconstrained |
| Maintenance | Active upstream; npm `unkernel` 0.3.0-261130-3ef745b pinned exactly in the probe |
| Platform fit | Node >= 24 and JSPI browsers (Chrome 137+, Safari 27+ per upstream); typed `jspi-unavailable` gate implemented in the probe |
| Upstream evidence | Vendor benchmarks for syscall/fork/JIT tiers reproduced directionally by the AirDesk runs above |
| AirDesk evidence | Two passing S6 runs recorded 2026-11-30 with boot, exec RTT, package install and sort pipeline |
| Supply chain | Distro images fetched from the upstream release with SHA-256 verification; no runtime dependency added to `web/`, iOS or Android |
| Exit strategy | The probe is a self-contained `research/` directory; removing it touches no product code |

## Consequences

- If adopted after the gates, the Linux-ABI provider would give the workspace access to distribution packages (apk/apt) and real PTY semantics (true `SIGWINCH` resize, machine snapshot/resume), addressing RT-04 and two known Wanix-path limitations.
- The GPL kernel module constrains how the provider can ship: host-side (`airdeskd`/Node) or AirDesk-hosted browser page first; App Store iOS bundling only after the licensing review.
- Guest compute throughput stays well behind native and behind compiled-wasm; placement policies (REM-02) must treat the Linux-ABI provider as an I/O-and-ecosystem tier, not a compute tier.
- unkernel's known limits (no IPv6, placeholder DNS without `lookup`, no inbound TCP outside tailnet mode, SMP snapshot resume on same CPU count) become documented provider limitations if adopted.
