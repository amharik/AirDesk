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
