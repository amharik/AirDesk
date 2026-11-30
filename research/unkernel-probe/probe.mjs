#!/usr/bin/env node
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import os from "node:os";
import { createKernel, fetchDistro, directBackend } from "unkernel";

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

const distroName = process.env.UNKERNEL_DISTRO ?? "";
const samples = Math.max(1, Number(process.env.UNKERNEL_SAMPLES ?? 20));
const loopIterations = Math.max(1, Number(process.env.UNKERNEL_LOOP_ITERS ?? 10000));
const sortLines = Math.max(1, Number(process.env.UNKERNEL_SORT_LINES ?? 200000));
const commit = process.env.AIRDESK_COMMIT ?? "unknown";
const jspiFlagged = process.env.NODE_OPTIONS?.includes("jspi") ?? false;

let distroPath = null;
let distroFetchMs = null;
if (distroName !== "") {
  const fetchStarted = performance.now();
  distroPath = await fetchDistro(distroName);
  distroFetchMs = performance.now() - fetchStarted;
}

const bootStartMs = performance.now();
const vm = await createKernel(
  distroName === ""
    ? {}
    : { distro: distroPath, net: directBackend() },
);
let firstOutputMs = null;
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

let packageInstallMs = null;
let packageInstallOk = null;
let packageCliMs = null;
let packageCliVersion = null;
let sortMs = null;
let sortVerified = null;
if (distroName !== "") {
  const installStarted = performance.now();
  const install = await vm.exec("sh", ["-c", `sudo apk add --no-cache jq 2>&1 | tail -1`]);
  packageInstallMs = performance.now() - installStarted;
  packageInstallOk = install.stdout.trim().startsWith("OK:");
  if (!packageInstallOk) {
    failTyped("apk-install-failed", `apk add jq failed: ${JSON.stringify(install.stdout.trim())}`);
  }
  const cliStarted = performance.now();
  const cli = await vm.exec("jq", ["--version"]);
  packageCliMs = performance.now() - cliStarted;
  packageCliVersion = cli.stdout.trim();
  if (cli.exitCode !== 0) {
    failTyped("package-cli-failed", `jq --version exited ${cli.exitCode}`);
  }
  const sortStarted = performance.now();
  const sortResult = await vm.exec("sh", ["-c", `seq 1 ${sortLines} | shuf | sort -n | tail -1`]);
  sortMs = performance.now() - sortStarted;
  sortVerified = sortResult.stdout.trim() === String(sortLines);
  if (!sortVerified) {
    failTyped("sort-failed", `sort pipeline returned ${JSON.stringify(sortResult.stdout.trim())}`);
  }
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
const mode = distroName === "" ? "base-shell" : `distro-${distroName}`;
const run = {
  schema_version: 1,
  run_id: process.env.AIRDESK_RUN_ID ?? `unkernel-${mode}-baseline`,
  date: new Date().toISOString(),
  scenario: "S6",
  scenario_name: distroName === "" ? "unkernel-baseline" : "unkernel-distro-baseline",
  candidate: "unkernel-linux-abi",
  evidence_scope: "portable-tier-baseline",
  build: process.env.UNKERNEL_VERSION ?? "unkernel@unknown",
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
    network: distroName === "" ? "none" : "host-sockets (directBackend)",
    distro: distroName === "" ? "base-shell (no distro image, no disk)" : distroName,
  },
  metrics: {
    boot_first_output_ms: firstOutputMs === null ? null : Number(firstOutputMs.toFixed(3)),
    distro_fetch_ms: distroFetchMs === null ? null : Number(distroFetchMs.toFixed(3)),
    exec_rtt_ms: summarizeMs(execSamplesMs),
    busybox_loop_ms: Number(loopMs.toFixed(3)),
    busybox_loop_iterations: loopIterations,
    package_install_ms: packageInstallMs,
    package_cli_rtt_ms: packageCliMs,
    sort_pipeline_ms: sortMs,
    sort_lines: distroName === "" ? null : sortLines,
    guest_memory_bytes: kernelStats?.memory?.used ?? null,
  },
  diagnostics: {
    kernel_release: uname.stdout.trim(),
    package_cli_version: packageCliVersion,
    sort_verified: sortVerified,
    kernel_stats_keys: kernelStats ? Object.keys(kernelStats).sort() : [],
  },
  license_notes:
    "unkernel SDK is MIT; the kernel module is Linux (GPL-2.0); the Alpine distro image is fetched from the unkernel GitHub release with SHA-256 verification. Research-only pinned dependency outside the product graph (research/unkernel-probe); App Store bundling is not evaluated.",
  observations:
    "Research measurement under ADR-003 Spike status; RF-05/S6 portable-tier candidate. Distro mode runs unmodified aarch64 Alpine binaries with guest networking over host sockets. No product adoption claim and no Wanix replacement claim.",
  failures,
  pass: failures.length === 0 && firstOutputMs !== null,
};

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(run, null, 2)}\n`);

const reportPath = outPath.replace(/run\.json$/, "report.md");
const metricRows = [
  `| Boot to first kernel output | ${run.metrics.boot_first_output_ms} ms |`,
  `| exec RTT p50 / p95 / p99 | ${run.metrics.exec_rtt_ms.p50} / ${run.metrics.exec_rtt_ms.p95} / ${run.metrics.exec_rtt_ms.p99} ms |`,
  `| ${loopIterations}-iteration shell loop | ${run.metrics.busybox_loop_ms} ms |`,
];
if (distroName !== "") {
  metricRows.push(
    `| Distro fetch (cached run) | ${run.metrics.distro_fetch_ms} ms |`,
    `| sudo apk add jq | ${run.metrics.package_install_ms} ms (${run.diagnostics.package_cli_version}) |`,
    `| jq --version RTT | ${run.metrics.package_cli_rtt_ms} ms |`,
    `| sort ${sortLines} lines | ${run.metrics.sort_pipeline_ms} ms |`,
  );
}
const report = `# unkernel baseline run — ${run.run_id}

- **Scenario:** S6 (portable-tier Linux CLI) — aarch64 Linux-ABI variant, mode: ${mode}
- **Candidate:** unkernel-linux-abi (${run.build})
- **Host:** ${run.environment.platform}, ${run.environment.cpu}, Node ${process.version}
- **Network:** ${run.environment.network}

| Metric | Value |
| --- | --- |
${metricRows.join("\n")}
| Kernel release | ${run.diagnostics.kernel_release} |

## Pass

${run.pass ? "PASS — boot, exec and workload steps completed with recorded samples." : `FAIL — ${run.failures.join(", ")}`}

## Notes

- Research measurement under ADR-003 Spike status. No product adoption claim and no Wanix replacement claim.
- Base-shell mode boots the bundled busybox system with no distro image and no networking; distro mode boots unmodified aarch64 Alpine with guest TCP/IP over host sockets.
- JSPI gate: this probe fails typed with \`jspi-unavailable\` on runtimes without \`WebAssembly.Suspending\` (for example Node 22 and iOS WKWebView before Safari 27), which is itself recorded evidence for the RF-05 capability gate.
- CPU-bound guest code runs on the kwemu aarch64 interpreter/JIT and is well behind native; kernel-path latency (boot, fork/exec RTT) is the strong dimension.
`;
writeFileSync(reportPath, report);

console.log(JSON.stringify({
  run_id: run.run_id,
  mode,
  boot_first_output_ms: run.metrics.boot_first_output_ms,
  exec_rtt_p50_ms: run.metrics.exec_rtt_ms.p50,
  exec_rtt_p95_ms: run.metrics.exec_rtt_ms.p95,
  busybox_loop_ms: run.metrics.busybox_loop_ms,
  package_install_ms: run.metrics.package_install_ms,
  sort_pipeline_ms: run.metrics.sort_pipeline_ms,
  pass: run.pass,
}, null, 2));
