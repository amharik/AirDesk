#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
found=0
while IFS= read -r -d '' file; do
  if output=$(grep -nE '(^|[^[:alnum:]_])print[[:space:]]*\(' "$file"); then
    printf '%s:%s\n' "$file" "$output" >&2
    found=1
  else
    status=$?
    if [ "$status" -ne 1 ]; then
      exit "$status"
    fi
  fi
done < <(find "$ROOT/AirDesk" -type f -name '*.swift' -print0)

if [ "$found" -ne 0 ]; then
  echo "Found print() in shipped Swift sources; use privacy-safe diagnostics instead." >&2
  exit 1
fi
