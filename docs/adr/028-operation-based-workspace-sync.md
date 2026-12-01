# ADR-028: Operation-based workspace sync

- **Status:** Accepted — core operation log and snapshot facade implemented; iOS/web cutover landed; Android merges snapshots through the shared-core `coreSyncMergeSnapshots` binding via `WorkspaceSyncRuntime` with availability-gated cutover; Android gained the sealed sync-envelope codec, persistent outbox, fabric SYNC-channel transport and coordinator (`WorkspaceSyncCoordinator`) validated against `protocol/fixtures/sync/envelope-v1.json`
- **Date:** 2026-11-13
- **Deciders:** Workspace and shared-core engineering
- **Related:** ADR-009, ADR-016, ADR-020, ADR-024, P3-03, P4-11

## Context

On 2026-11-30 the Android transport layer landed: `SyncEnvelopeCodec` mirrors
the web/iOS AES-256-GCM + HKDF-SHA256 sealed-envelope wire contract (12-byte
nonce, 128-bit tag, canonical AAD JSON array, standard padded base64),
`WorkspaceSyncOutbox` persists the pending envelopes and per-sender replay
guards on `KeyValueStore`, `FabricSyncTransport` binds the reliable
`SYNC(5)` fabric channel, and `WorkspaceSyncCoordinator` orchestrates
publish/flush/receive with a core-first snapshot merge through
`WorkspaceSyncRuntime` (graceful skip when the binding is unavailable).
App-level wiring onto live fabric connections remains pending.

The current workspace sync path carries field patches with `revision` and
`deviceId`, then applies `lww`, `append-log` or `manual` merge classes at the
receiver. That model is covered by a deterministic conflict corpus, but the
authoritative order is still the host's receive order. Offline peers and
multiple writers therefore depend on rebasing and retry logic rather than a
single convergent history.

P4-11 requires an operation log with Lamport/actor ordering, deterministic
offline and multi-writer convergence, and preservation or migration of the
existing merge fixtures. P3-03 and P1-02 are complete, and ADR-024 makes the
additive Rust core the place for platform-neutral deterministic logic.

## Decision

1. **Operations are the synchronization unit.** An operation has a globally
   unique `id`, an `actor`, a positive `lamport` timestamp and one of two
   intents:
   - `set-field { path, value }`;
   - `append-entry { path, key, value }`.
2. **The total order is `(lamport, actor, id)`.** Lamport values order causally
   related edits; the actor id breaks equal-timestamp ties; the operation id
   breaks any remaining duplicate-actor tie. Projection always sorts by this
   order, independent of network or log-arrival order.
3. **Each actor owns a persistent Lamport clock.** A local operation ticks the
   clock. Observing a remote operation advances the clock to at least that
   timestamp. The clock is not global and does not require a coordinating host.
4. **Logs merge by operation identity.** Merging two logs is a union keyed by
   `id`. Exact replays are idempotent. Reusing an `id` for different content is
   rejected instead of silently choosing a history.
5. **Field metadata still chooses the projection rule.** `lww` takes the last
   operation in total order; `append-log` unions entries by key, sorts keys
   lexicographically and resolves duplicate keys by maximum canonical JSON
   value with total order as the tie-breaker, matching the existing field
   merge; unregistered or `manual` fields take the last operation but report a
   conflict when concurrent values differ.
6. **Conflicts are explicit and convergent.** Both peers choose the same
   deterministic winner — the highest-order operation, or the highest-order
   operation carrying the maximum canonical append value — and report the same
   losing operation ids. A manual conflict is never silently resolved as if it
   had been merged.
7. **The existing field-merge corpus is preserved.** No `lww`, `append-log` or
   `manual` fixture is rewritten or deleted. The new operation-log fixture is
   additive and proves convergence in forward, reverse and flattened merge
   order.
8. **No CRDT or vector-clock adoption follows from this ADR.** The operation
   log is sufficient for the current field model. A different convergence
   model, rich-text collaboration or tombstone scheme requires a new ADR and a
   migration corpus.

## Implementation note (2026-11-13)

`core/airdesk-sync/src/merge.rs` adds the temporary snapshot-to-operation
facade required by the platform flag cutover. It validates workspace/epoch
coordinates, preserves the existing field metadata and empty-field behavior,
translates `lww`/`append-log` values into operations, and emits the existing
platform-shaped apply result. Manual fields remain explicit conflicts.

UniFFI exposes `coreSyncMergeSnapshots` and WASM exposes
`core_sync_merge_snapshots`. iOS `WorkspaceSyncMerge.mergeSnapshots` is
core-only as of P3-09 (2026-12-01, owner-approved rollback tag
`mvp-p4-11-2026-11-13`): the native merge engine, registry, apply hooks and
offline queue were deleted, and a core binding failure now surfaces as a thrown
error instead of a native fallback. Web exposes an optional
`WorkspaceSyncCoreBridge` with the same fallback and keeps its native merge
until its product loaders wire the WASM bridge. Android has no workspace sync
runtime, so only its generated binding changes.

## Consequences

### Positive

- Offline peers can merge logs without a host receive order.
- Replaying a log, or receiving the same operation twice, is harmless.
- Multi-writer conflicts are reproducible and visible.
- The convergence rules live in one shared crate instead of platform-specific
  merge code.

### Negative

- Logs grow with editing history and need compaction or checkpointing before
  production use.
- Every actor must persist its Lamport clock; losing it can produce ties or
  ordering anomalies.
- `manual` fields still require UI resolution even though the projected winner
  is deterministic.
- The current `revision`/`deviceId` patch format is not yet replaced, so a
  temporary translation layer will exist during cutover.

## Acceptance gates

- The operation-log fixture converges to identical fields and conflicts for
  every tested log-merge order.
- Exact operation replay is idempotent and conflicting duplicate ids fail
  closed.
- Operation kinds must match their registered merge class.
- Existing workspace sync fixtures and platform tests remain green.
- Core `fmt`, `clippy -D warnings` and locked tests pass.
- Platform cutover additionally requires UniFFI/WASM sync exports,
  cross-language fixture parity and a rollback path. The exports, shared
  snapshot facade and fixture exist, and the iOS native merge was removed under
  the owner-approved P3-09 gates (2026-12-01). Android has no workspace sync
  runtime, the translation layer is still temporary, and web retains native
  fallback until its product loaders wire the WASM bridge.

## Out of scope

- Replacing the current Swift, TypeScript or Kotlin sync runtime.
- Encrypted transport, key distribution or envelope changes.
- Tombstones, log compaction and checkpoint persistence.
- Multi-user membership or CRDT-based rich-document collaboration.
