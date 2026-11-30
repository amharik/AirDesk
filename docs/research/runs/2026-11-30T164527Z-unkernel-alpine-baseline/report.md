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
