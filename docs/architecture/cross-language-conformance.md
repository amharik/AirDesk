# Cross-Language Conformance

AirDesk ships the same protocol logic in several programming languages: Rust in
`core/`, TypeScript in `web/`, Swift in `AirDesk/`, and Kotlin in `android/`.
The shared fixtures under `protocol/fixtures/` are the contract between those
implementations. Every implementation of a protocol must consume the same
fixture file, never a private copy of its vectors.

This document is the operating manual for that rule. See
[ADR-024](../adr/024-shared-core-and-ffi-boundary.md) for why a shared core
exists and where its boundary sits.

## Fixture consumption matrix

| Fixture | Rust (`core/`) | Web (`web/`) | iOS (`AirDeskTests/`) | Android (`android/`) |
| --- | --- | --- | --- | --- |
| `packed-frames.json` | `airdesk-protocol` tests | `protocol.test.ts` | — | — |
| `movement-v12.json` | `airdesk-protocol` tests | `movement.test.ts` | — | `PackedMovementFrameTest.kt` |
| `input/one-euro-v1.json` | `airdesk-protocol` tests | `movement.test.ts` | `OneEuroFilterTests.swift` | — |
| `adfp/envelope-v1.json` | `airdesk-protocol` tests, `airdesk-ffi`/`airdesk-wasm` codec-export tests | `adfp.test.ts` | `ADFPEnvelopeCodecTests.swift` | `AdfpEnvelopeFixtureTest.kt` |
| `resource-blob/blake3-handle-v1.json` | `airdesk-protocol` tests | `resource.test.ts` | `ResourceCompoundCodecTests.swift` | `ResourceCompoundCodecTest.kt` |
| `resource-compound/walk-open-read-clunk-v1.json` | `airdesk-protocol` tests | `resource.test.ts` | `ResourceCompoundCodecTests.swift` | `ResourceCompoundCodecTest.kt` |
| `spake2plus-p256-rfc9383.json` | `airdesk-pairing` tests, `airdesk-ffi` tests | `spake2plus.test.ts` | — | — |
| `sync/merge-snapshots-v1.json` | `airdesk-sync` tests | `sync-merge-conformance.test.ts` | — | — |
| `sync/operation-log-v1.json` | `airdesk-sync` tests | — | — | — |
| `sync/key-*.json` | — | `sync-key-rotation.test.ts` | — | — |
| `ad-pair-1.json` | `airdesk-pairing` tests | pairing suites | — | `AdPairTranscriptFixtureTest.kt` |
| `device-agent/contract-v1.json` | — | `device-agent.test.ts` | `DeviceAgentTests.swift` | `DeviceAgentTest.kt` |
| `host-abi/wit-v1.json` | `protocol/abi/check.sh` | — | — | — |

A dash means the platform has no implementation of that protocol yet. When one
lands, it must consume the existing fixture rather than duplicating vectors.
Platforms may also consume a protocol through the shared-core bindings instead
of re-implementing it; those bindings carry the fixture tests. Android's
workspace snapshot merge, for example, runs through the
`coreSyncMergeSnapshots` binding via `WorkspaceSyncRuntime`, so the sync merge
fixture is enforced in the Rust core suites rather than duplicated in Kotlin.

## Rules

1. **One vector, one file.** Protocol vectors live only in
   `protocol/fixtures/`. Test code references them by path; it never inlines a
   copy. The web's native SPAKE2+ implementation and the Rust core both run the
   RFC 9383 vector from the same JSON file, so a regression in either shows up
   in both suites.
2. **Expected values are part of the fixture.** Fixtures carry an `expected`
   (or `expectedFields`) object. Implementations assert against it instead of
   restating constants, so the file documents the cross-language contract on
   its own.
3. **Rust reads fixtures at compile time.** `include_str!` from crate tests
   keeps the fixture in the binary and fails the build if the file disappears:
   `include_str!("../../../protocol/fixtures/packed-frames.json")`.
4. **Web reads fixtures relative to the repo root.** Vitest runs with
   `process.cwd()` set to `web/`, so tests use
   `join(process.cwd(), '..', 'protocol', 'fixtures', ...)`.
5. **Native fallbacks are conformance-tested too.** Each platform keeps a
   native implementation that runs when the shared core binding is unavailable
   (cutover flags in `web/src/core/cutover.ts` and the platform equivalents).
   Availability is decided by probes that exercise the real binding
   (`CoreMovementSupport`, `CoreEnvelopeSupport`, `CoreSyncSupport` and their
   platform equivalents); the envelope path defaults to shared-core whenever
   its probe passes. A native implementation without a shared-fixture test is
   drift waiting to happen; adding the fixture test is part of landing the
   implementation.
6. **Sync conflict scenarios are corpus-driven.** Web-side conflict semantics
   have their own corpus in `web/test/fixtures/sync-conflicts/`; the shared
   `sync/merge-snapshots-v1.json` fixture pins the merge results that the Rust
   core and the web native merge must both reproduce, including
   forward/reverse merge symmetry.

## Adding a protocol or a platform

1. Put the vectors in `protocol/fixtures/<area>/<name>-v<n>.json` with an
   `expected` block, next to the existing fixtures for that area.
2. Wire it into every existing implementation of the protocol (see the matrix)
   and into the new implementation's test suite.
3. Add a row to the matrix above in the same change.
4. Run the per-language suites that consume it: `cargo test` in `core/`,
   `npm run check` in `web/`, and the Xcode/Gradle suites when working on
   iOS/Android.

## Test layout per language

- **Rust (`core/`):** unit tests live in the crate they exercise
  (`#[cfg(test)] mod tests`), fixtures via `include_str!`; run
  `cargo test --workspace --exclude airdeskd` for the shared core.
- **TypeScript (`web/`):** one vitest file per source module under `web/test/`,
  support helpers under `web/test/support/`, corpus fixtures under
  `web/test/fixtures/`; run `npm run check` for typecheck, lint, tests, build
  and license gates.
- **Swift (`AirDeskTests/`, `AirDeskUITests/`):** XCTest files per subsystem;
  fixture paths resolve from the repo root.
- **Kotlin (`android/app/src/test/`):** JUnit tests per package mirroring the
  main source set; fixture paths resolve from the repo root.
