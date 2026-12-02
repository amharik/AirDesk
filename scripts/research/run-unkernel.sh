#!/bin/sh
# RF-05/S6 runner: boot the unkernel wasm Linux kernel and record a baseline run.
# Fails typed when the runtime lacks JSPI instead of writing a partial result.
set -eu

REPO_ROOT=$(cd "$(dirname "$0")/../.." && pwd)
NODE_BIN=${NODE_BIN:-node}
SAMPLES=${UNKERNEL_SAMPLES:-20}
LOOP_ITERS=${UNKERNEL_LOOP_ITERS:-10000}

if ! "$NODE_BIN" -e 'process.exit(typeof WebAssembly.Suspending === "function" && typeof WebAssembly.promising === "function" ? 0 : 1)' >/dev/null 2>&1; then
  echo "FAIL jspi-unavailable: unkernel requires WebAssembly JSPI (WebAssembly.Suspending/promising)." >&2
  echo "Set NODE_BIN to a JSPI-enabled runtime (Node >= 24) and retry. No result written." >&2
  exit 2
fi

cd "$REPO_ROOT/research/unkernel-probe"
if [ ! -d node_modules ]; then
  npm install --no-audit --no-fund
fi

TIMESTAMP=$(date -u +%Y-%m-%dT%H%M%SZ)
MODE_SUFFIX=${UNKERNEL_DISTRO:+-$UNKERNEL_DISTRO}
RUN_ID="${TIMESTAMP}-unkernel${MODE_SUFFIX}-baseline"
OUT_DIR="$REPO_ROOT/docs/research/runs/$RUN_ID"
mkdir -p "$OUT_DIR"

AIRDESK_RUN_ID="$RUN_ID" \
AIRDESK_COMMIT=$(git -C "$REPO_ROOT" rev-parse --short=12 HEAD) \
AIRDESK_DIRTY=$(git -C "$REPO_ROOT" diff --quiet 2>/dev/null && echo 0 || echo 1) \
UNKERNEL_VERSION=$(node -p "require('./node_modules/unkernel/package.json').version") \
UNKERNEL_DISTRO="${UNKERNEL_DISTRO:-}" \
UNKERNEL_SAMPLES="$SAMPLES" \
UNKERNEL_LOOP_ITERS="$LOOP_ITERS" \
"$NODE_BIN" probe.mjs "$OUT_DIR/run.json"

echo "run directory: $OUT_DIR"
