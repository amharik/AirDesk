# unkernel evaluation — RF-05 / S6 portable-tier candidate

- **Status:** Research evidence — ADR-003 `Spike`; no product adoption
- **Date:** 2026-11-30
- **Parent:** `docs/planning/universal-compute-fabric-research.md` (Q6, RF-05, scenario S6)
- **Candidate:** [pithings/unkernel](https://github.com/pithings/unkernel) `unkernel@0.3.0-261130-3ef745b` (npm SDK, MIT) with the Linux 7.3.4+ wasm kernel module (GPL-2.0)
- **Runs:** `docs/research/runs/2026-11-30T164232Z-unkernel-baseline/`, `docs/research/runs/2026-11-30T164527Z-unkernel-alpine-baseline/`
- **Probe:** `research/unkernel-probe/` + `scripts/research/run-unkernel.sh`

## 1. What was measured

unkernel is a real Linux kernel compiled to a single wasm module with Sv48 page tables, running unmodified aarch64 Linux user space on kwemu (an in-kernel Zig emulator with a runtime JIT). The probe boots it under Node 24 (JSPI) and measures the base shell and an Alpine distro mode.

| Metric | Base shell | Alpine distro |
| --- | --- | --- |
| Boot to first kernel output | 110.9 ms | 94.6 ms |
| `exec(true)` RTT p50 / p95 | 1.67 / 2.56 ms | 2.69 / 3.53 ms |
| 10,000-iteration shell loop | 541.2 ms | 563.9 ms |
| `sudo apk add jq` | n/a | 1095.3 ms ("OK: 9493 KiB in 20 packages") |
| `jq --version` RTT | n/a | 8.0 ms |
| `seq 200000 \| shuf \| sort -n` | n/a | 12694.0 ms, verified |

Environment: Linux x86_64 sandbox, Node 24.22.3 with the new JSPI API (`WebAssembly.Suspending`/`promising`), no distro disk, guest networking over host sockets in distro mode.

Interpretation:

- **Kernel-path latency is the strong dimension.** Boot is sub-second, process spawn + syscall RTT is low single-digit milliseconds, and the kernel reaches `/init` in tens of milliseconds of guest time. This confirms the project's own claim that syscalls, fork and page faults run at wasm speed.
- **Guest compute is the weak dimension.** A 200k-line sort pipeline takes ~12.7 s; this is kwemu-interpreter territory and is "well behind native" by the project's own statement. Compiled-wasm workloads (the Wanix model) remain faster for pure compute.
- **The distro ecosystem works.** Unmodified Alpine aarch64 binaries install and run; `apk add` completed in ~1.1 s; guest TCP/IP reaches the host's sockets. This is the capability Wanix does not provide.

## 2. Capability gates (recorded, not projected)

| Gate | Evidence |
| --- | --- |
| JSPI required | The probe fails typed with `jspi-unavailable` on Node 22 (only the removed `WebAssembly.Suspender` API exists). unkernel's own support table requires Safari 27+ / iOS+iPadOS 27 / Chrome 137+. The current AirDesk app baseline is iOS 17.5, and the iOS 18.6 WKWebView already fails the WebTransport gate — so in-WKWebView unkernel is **not available on the supported fleet** and cannot replace the on-device Wanix runtime. |
| Licensing | The SDK is MIT; the kernel module is Linux GPL-2.0. Research probing is unconstrained, but bundling a GPL kernel binary in the App Store iOS app requires a licensing review before any product ADR could move past `Proposed`. Hosting the kernel server-side (`airdeskd`, Node) or in an AirDesk-hosted browser page has a different (smaller) distribution boundary. |
| Distribution size | SDK package 18 MB on disk (~10 MB page download for the demo); Alpine image ~4 MB, Debian ~57 MB, fetched by range from a mirror with SHA-256 verification. AirDesk's no-CDN offline-bundling principle needs a hosting decision before any product use. |
| Maturity | Benchmarks and APIs are weeks old; SMP snapshots resume only on the same CPU count; no IPv6/inbound TCP outside tailnet mode. Pinned exactly in `research/unkernel-probe/package.json`; not admitted into `web/package.json` (ADR-003). |

## 3. Answers to the research questions touched

- **Q6 (cross-ISA/legacy in the portable tier):** unkernel is a *fourth approach* alongside v86 (whole-machine emulation), elfconv/CheerpX (recompiled userspace) and POSIX runtimes: real kernel at wasm speed + emulated user space. It improves the portable tier's *ecosystem compatibility* (unmodified distro packages) at the cost of *compute throughput*. For the S6 pass condition — startup, throughput, memory and failure modes measured and bounded — the numbers above are the bound.
- **RF-05 (checkpoint and cross-ISA feasibility):** unkernel advertises machine snapshot save/resume ("save a running machine and resume it later"), which maps directly onto the fabric's S2/session-continuity ambitions; snapshot semantics under SMP are a follow-up measurement. A true-PTY-resume measurement (real SIGWINCH via `vm.resize()`) would also close a known Wanix-path limitation if adopted.
- **Q3/S4 adjacency:** because unkernel mounts host filesystems over 9P and exposes vsock, a Linux-ABI provider would fit the existing runtime-provider contract shape (pinned `(provider, world)` pair with `world = linux/aarch64-abi` instead of a WASI world); typed `WorldUnsupported` on JSPI-less hosts satisfies the fail-closed principle.

## 4. Verdict

- **Not a Wanix replacement.** The JSPI gate excludes the supported iOS fleet, the GPL boundary complicates App Store bundling, and compiled-wasm compute remains faster under Wanix. The "unkernel is fast enough to replace Wanix" hypothesis is rejected as stated.
- **Qualified trial as an additional execution provider.** With measured boot (<150 ms), millisecond exec RTT and a working distro package ecosystem, unkernel is the strongest observed candidate for the stalled RT-04 "native/execution engine and package format" gap — as a *named-workload Linux-ABI provider* (principle 13) behind the provider registry, first on host/Node and JSPI-capable browser contexts. See ADR-029 (Proposed).
- **Next measurements for the trial:** snapshot save/resume fidelity and time-to-resume; PTY resize (`SIGWINCH`) behavior; Alpine disk persistence across reload (OPFS); memory ceiling under the 48 MiB-class guest; Debian/box64 x86-64 path for S6 as literally written.

## 5. Related observation — 9/UX

[9/UX](https://progrium.github.io/9ux/) (progrium, v0.1) is a 9front/rio Macintosh-style desktop whose central idea — every app's UI state and commands exposed as 9P files (`echo activate > .../ctl`) — maps onto AirDesk's ADFP resource surface. It is not a shell replacement candidate for the WKWebView stack (Plan 9 userspace, 386 emulation, unstable v0.1 interfaces), but its resource-driven UI pattern is recorded here as the design reference for a future ADFP-exposed UI control-tree spike. No code was adopted from it.
