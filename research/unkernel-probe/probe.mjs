#!/usr/bin/env node
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import os from "node:os";
import { createKernel } from "unkernel";

function failTyped(code, message) {
  console.error(JSON.stringify({ error: code, message }));
  process.exit(2);
}

function percentile(sortedValues, p) {
  if (sortedValues.length === 0) {
    return null;
  }
  const index = Math.min(sortedValues.length - 1, Math.ceil((p / 100) * sortedValues.length) - 1);
  return sortedValues[Math.max(0, index)];
}

function summarizeMs(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    min: Number(sorted[0].toFixed(3)),
    p50: Number(percentile(sorted, 50).toFixed(3)),
    p95: Number(percentile(sorted, 95).toFixed(3)),
    p99: Number(percentile(sorted, 99).toFixed(3)),
    max: Number(sorted[sorted.length - 1].toFixed(3)),
  };
}

if (typeof WebAssembly.Suspending !== "function" || typeof WebAssembly.promising !== "function") {
  failTyped(
    "jspi-unavailable",
    "unkernel requires WebAssembly JSPI (WebAssembly.Suspending/promising). Use Node >= 24 or another JSPI-enabled runtime. No result written.",
  );
}

const outPath = process.argv[2];
if (!outPath) {
  failTyped("missing-output-path", "usage: probe.mjs <run.json path>");
}

const samples = Math.max(1, Number(process.env.UNKERNEL_SAMPLES ?? 20));
const loopIterations = Math.max(1, Number(process.env.UNKERNEL_LOOP_ITERS ?? 10000));
const commit = process.env.AIRDESK_COMMIT ?? "unknown";
const jspiFlagged = process.env.NODE_OPTIONS?.includes("jspi") ?? false;

const bootStartMs = performance.now();
let firstOutputMs = null;
const kernelBoot = createKernel();
const vm = await kernelBoot;
vm.onOutput(() => {
  if (firstOutputMs === null) {
    firstOutputMs = performance.now() - bootStartMs;
  }
});

const uname = await vm.exec("uname", ["-a"]);
if (uname.exitCode !== 0) {
  failTyped("uname-failed", `uname -a exited ${uname.exitCode}: ${uname.stderr}`);
}

const execSamplesMs = [];
for (let index = 0; index < samples; index += 1) {
  const started = performance.now();
  const result = await vm.exec("true", []);
  const elapsed = performance.now() - started;
  if (result.exitCode !== 0) {
    failTyped("exec-failed", `exec true exited ${result.exitCode}`);
  }
  execSamplesMs.push(elapsed);
}

const loopStarted = performance.now();
const loop = await vm.exec("sh", [
  "-c",
  `i=0; while [ $i -lt ${loopIterations} ]; do i=$((i+1)); done; echo $i`,
]);
const loopMs = performance.now() - loopStarted;
if (loop.exitCode !== 0 || loop.stdout.trim() !== String(loopIterations)) {
  failTyped("loop-failed", `loop exited ${loop.exitCode} with output ${JSON.stringify(loop.stdout.trim())}`);
}

let kernelStats = null;
try {
  kernelStats = typeof vm.stats === "function" ? vm.stats() : null;
} catch {
  kernelStats = null;
}

await vm.stop();

const failures = [];
if (firstOutputMs === null) {
  failures.push("no-kernel-output");
}
const run = {
  schema_version: 1,
  run_id: process.env.AIRDESK_RUN_ID ?? "unkernel-baseline",
  date: new Date().toISOString(),
  scenario: "S6",
  scenario_name: "unkernel-baseline",
  candidate: "unkernel-linux-abi",
  evidence_scope: "portable-tier-baseline",
  build: process.env.UNKERNEL_VERSION ?? "unkernel@0.3.0-261130-3ef745b",
  commit,
  dirty: process.env.AIRDESK_DIRTY === "1",
  decision: "trial",
  samples,
  environment: {
    runtime: `node ${process.version}`,
    jspi: true,
    jspi_flagged: jspiFlagged,
    platform: `${os.platform()} ${os.arch()}`,
    host_model: process.env.AIRDESK_HOST_MODEL ?? os.type(),
    cpu: process.env.AIRDESK_HOST_CPU ?? os.cpus()[0]?.model ?? "unknown",
    cpu_count: os.cpus().length,
    memory_bytes: os.totalmem(),
    network: "none",
    distro: "base-shell (no distro image, no disk)",
  },
  metrics: {
    boot_first_output_ms: firstOutputMs === null ? null : Number(firstOutputMs.toFixed(3)),
    exec_rtt_ms: summarizeMs(execSamplesMs),
    busybox_loop_ms: Number(loopMs.toFixed(3)),
    busybox_loop_iterations: loopIterations,
    guest_memory_bytes: kernelStats?.memory?.used ?? null,
  },
  diagnostics: {
    kernel_release: uname.stdout.trim(),
    kernel_stats_keys: kernelStats ? Object.keys(kernelStats).sort() : [],
  },
  license_notes:
    "unkernel SDK is MIT; the kernel module is Linux (GPL-2.0). Research-only pinned dependency outside the product graph (research/unkernel-probe); App Store bundling is not evaluated.",
  observations:
    "Research measurement under ADR-003 Spike status; RF-05/S6 portable-tier candidate. Base shell without a distro image and without networking; no product adoption claim and no Wanix replacement claim.",
  failures,
  pass: failures.length === 0 && firstOutputMs !== null,
};

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(run, null, 2)}\n`);

const reportPath = outPath.replace(/run\.json$/, "report.md");
const report = `# unkernel baseline run — ${run.run_id}

- **Scenario:** S6 (portable-tier Linux CLI) — aarch64 Linux-ABI variant
- **Candidate:** unkernel-linux-abi (${run.build})
- **Host:** ${run.environment.platform}, ${run.environment.cpu}, Node ${process.version}
- **Network:** none (base shell, no distro image, no disk)

| Metric | Value |
| --- | --- |
| Boot to first kernel output | ${run.metrics.boot_first_output_ms} ms |
| exec RTT p50 / p95 / p99 | ${run.metrics.exec_rtt_ms.p50} / ${run.metrics.exec_rtt_ms.p95} / ${run.metrics.exec_rtt_ms.p99} ms |
| ${loopIterations}-iteration busybox sh loop | ${run.metrics.busybox_loop_ms} ms |
| Kernel release | ${run.diagnostics.kernel_release} |

## Pass

${run.pass ? "PASS — boot, exec and loop completed with recorded samples." : `FAIL — ${run.failures.join(", ")}`}

## Notes

- Research measurement under ADR-003 Spike status. No product adoption claim and no Wanix replacement claim.
- The measured guest is the unkernel base shell (busybox + unkernel tools); Alpine/Debian distro workloads are a follow-up scenario and are not measured here.
- JSPI gate: this probe fails typed with \`jspi-unavailable\` on runtimes without \`WebAssembly.Suspending\` (for example Node 22 and iOS WKWebView before Safari 27), which is itself recorded evidence for the RF-05 capability gate.
`;
writeFileSync(reportPath, report);

console.log(JSON.stringify({
  run_id: run.run_id,
  boot_first_output_ms: run.metrics.boot_first_output_ms,
  exec_rtt_p50_ms: run.metrics.exec_rtt_ms.p50,
  exec_rtt_p95_ms: run.metrics.exec_rtt_ms.p95,
  busybox_loop_ms: run.metrics.busybox_loop_ms,
  pass: run.pass,
}, null, 2));
