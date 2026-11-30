# ADR-007: Adopt WinBox for window mechanics and wterm for terminal emulation

- **Status:** Accepted — WinBox parity and wterm qualification gates required (owner promotion 2026-11-30; outstanding gates remain tracked as open follow-ups)
- **Date:** 2026-10-29
- **Updated:** 2026-11-03 — Shell and terminal boundaries made provider-neutral
- **Updated:** 2026-11-03 — peer review: Ghostty WASM zero-initialization invariant and PTY flow-control contract
- **Updated:** 2026-11-03 — peer review round 3: just-bash confined to offline/demo; PTY ack, timer fallback and stall timeout defined
- **Amended:** 2026-11-03 — no production execution tier is chosen by this ADR; tier selection belongs to ADR-004.
- **Scope:** DesktopShell window management, window chrome integration, terminal emulation, WKWebView/Cast/native parity
- **Supersedes:** ADR-002 decision to use `interact.js` for web window drag/resize/snapping and its rejection of `WinBox.js`. All other ADR-002 decisions remain in force.
- **Related:** ADR-002, ADR-003, ADR-004, ADR-005, ADR-008, ADR-009, ADR-017, ADR-019
- **Effective note:** This ADR is still Proposed because WinBox parity and wterm qualification are incomplete. Splitting the decision, spike evidence and native SSH transport into separate records is deferred until those gates close.

## Context

The current DesktopShell is a custom IIFE window manager in `desktop.js`. It now passes the P0 input-stability work, but it still owns window creation, z-order, focus, drag, resize, minimize, maximize, close, Dock coordination, pointer routing, and terminal lifecycle. That is a large surface to maintain commercially.

The terminal is currently a `wanix-term` custom element backed by an xterm-compatible implementation. The shell depends on both the element contract and xterm-specific DOM/CSS hooks.

The original terminal choice was Ghostty. After reviewing the integration surface, the product direction changed to **wterm** as the primary terminal stack. wterm provides native DOM text selection and accessibility, pluggable cores, and adapters for an offline just-bash shell and WebSocket transports. The built-in core retained only 1,000 scrollback lines, so the production shell now uses `@wterm/ghostty` as the wterm core while keeping the wterm renderer, input model, and adapter. A standalone GhosttyKit terminal is still not the default path.

ADR-002 selected `interact.js` for web drag/resize and rejected WinBox as too large a migration during an input regression fix. That was the correct decision for P0. The product direction has since changed: AirDesk will adopt tested third-party libraries where they reduce owned surface area, even when that requires a controlled compositor migration.

## Decision

Adopt a library-backed compositor and terminal stack, behind AirDesk-owned adapters:

1. **WinBox.js** owns window mechanics: creation, drag, resize, focus, z-order, minimize, maximize, close, and viewport constraints.
2. **AirDesk owns the chrome and shell**: title bars, traffic lights, menubar, Dock, Spotlight, desktop icons, context menus, wallpaper, and input routing remain AirDesk components.
3. **Full replacement, not a hybrid**: the custom window manager is replaced behind a `DesktopWindowManager` adapter after parity tests pass.
4. **wterm owns terminal emulation and rendering** by default in WKWebView and Cast. The DOM renderer (`@wterm/dom`) is the baseline and the production core is `@wterm/ghostty` with a 16 MiB scrollback budget; the built-in `@wterm/core` remains the lightweight preview/fallback core.
5. **wterm sits behind a `TerminalEngine` adapter** implementing the current `wanix-term` contract. Wanix is not forked.
6. **The terminal is a provider-backed application, not Wanix authority.** The `#task/shell/term` PTY is the default terminal provider in the current release. `@wterm/just-bash` remains an offline/local demo adapter only; it is not a fallback runtime for a failed PTY or Wanix session. The shell must use the application/runtime interfaces in ADR-017/019 so another terminal provider can be added without changing workspace or shell semantics.
7. **SSH uses a native transport, not the renderer.** Remote shells run through SwiftNIO SSH in the app process with a pinned OpenSSH host key; no SSH keys or credentials are bundled into or exposed to the web shell. The `airdeskTerminal` bridge carries only PTY input, output, resize, and lifecycle messages. A `wss` transport remains subject to the ADR-005 certificate and relay gates if it is ever added.
8. **`@wterm/ghostty` is the production core.** The built-in core failed the 5,000-line scrollback gate, so Ghostty is shipped locally with an explicit byte budget. The added 598 kB WASM asset is accepted pending the remaining conformance, memory, and Cast gates.
9. **`interact.js` is retained only for non-WinBox drag surfaces**, if any remain. It is no longer the window drag/resize layer.
10. **Thin upstream-first forks are allowed only for WinBox**, and only if AirDesk chrome cannot be preserved through supported extension points. wterm is not forked.

Exact versions must be pinned under ADR-003. The selected candidates are WinBox `0.2.82` (Apache-2.0), wterm `0.5.7` (Apache-2.0), `@wterm/ghostty` `0.5.7` (Apache-2.0) and `just-bash` `3.6.0` (Apache-2.0). All require release, checksum, license, and platform verification before Trial.

`just-bash` is **not a production execution tier**. It is an offline/demo terminal adapter only, is not admitted under ADR-003/ADR-004 as a runtime, and is never offered on an authenticated, remote or workspace-backed path. It is built from development dependencies and must be labeled as an offline sandbox wherever the debug preview exposes it.

## Architecture

### Provider-neutral shell boundary

- The shell presents applications and windows through ADR-019 interfaces.
- The terminal engine is an application/runtime provider detail, not a workspace authority.
- The shell must not read Wanix namespace internals to determine workspace state, application identity or recovery status.
- Wanix-specific hooks stay behind adapters selected by the runtime provider.
- A terminal or window provider failure is reported as observed application state; it does not delete the workspace definition.
- Window geometry is presentation state; workspace layout may persist preferences, but the shell is not the workspace store.

### Window manager

`DesktopWindowManager` is the only code allowed to call WinBox. The adapter exposes AirDesk-level operations:

- open, close, focus, minimize, maximize/restore;
- set bounds, title, icon, and app identity;
- query focus order and z-order;
- apply viewport insets for menubar and Dock;
- notify shell state when geometry, focus, or lifecycle changes;
- convert native normalized pointer coordinates into window-local coordinates;
- cancel drag/resize on display disconnect, rotation, or session teardown.

The shell must not reach into WinBox internals. If WinBox requires DOM ownership that conflicts with AirDesk chrome, the adapter injects AirDesk chrome through supported options or a thin patch. A fork must be pinned, documented, and kept upstream-first.

### Terminal

`TerminalEngine` preserves the existing terminal contract: `write`, `input`, `paste`, `fit`, `focus`, `connect`, scrollback, resize, and the `_term` compatibility shim used by `wanix-live.js`. The adapter owns DOM/CSS translation, key encoding, and reconnect behavior.

The wterm adapter maps terminal input to the Wanix PTY and PTY output back to `WTerm.write`. Remote controller input must go through the adapter's `input` path rather than synthesizing DOM keyboard events into wterm's textarea. WTerm's native textarea remains the accessible local input surface and must keep its label, selection, copy/paste, search, and focus behavior.

The just-bash adapter runs against its own virtual filesystem and must be visibly identified as an offline sandbox. It must not masquerade as the Wanix workspace or silently receive writes intended for the live PTY. SSH is a separate authenticated transport; the renderer alone does not provide remote access.

wterm and just-bash assets are bundled locally; no runtime CDN dependency is permitted inside WKWebView, Cast, or offline sessions.

#### Ghostty WASM page zero-initialization

Upstream `@wterm/ghostty` fixed an allocator defect where reused WASM linear-memory pages were not zero-initialized after terminal reset or scrollback reallocation, leaking stale glyphs and attributes across sessions ([vercel-labs/wterm#207](https://github.com/vercel-labs/wterm/issues/207)). The production core is pinned to `@wterm/ghostty` `0.5.7`, the first selected build that contains the fix.

- The production `terminal-core.wasm` must include that fix, pinned to the reviewed `0.5.7` build.
- `wterm-ghostty.test.ts` must reset and reallocate the terminal repeatedly and assert that new pages render blank with default attributes.
- A committed WASM binary is a release artifact. The chosen trust root is **byte-for-byte reproduction**: CI rebuilds it from the pinned Zig 0.15.2 source and fails if the binary differs byte-for-byte. Source review alone is not the gate, because a reviewed source tree can still produce a different binary; a reproducible build makes the committed artifact auditable.

#### PTY flow control

Terminal output must not stall the WebKit main thread or overrun the Cast channel. `TerminalBridge` and `wterm-engine` implement a token-bucket/credit contract:

| Parameter | Value | Rule |
| --- | --- | --- |
| In-flight window | 256 KiB | Unacknowledged bytes per terminal stream |
| Ack unit | `ack_bytes` control frame | Emitted after the terminal core consumes the write into scrollback, not merely after paint. A 16 ms timer fallback emits the ack if `requestAnimationFrame` is starved |
| Pause threshold | 256 KiB unacknowledged | `SSHPTYSession` and Wanix PTY reads pause |
| Resume threshold | 128 KiB unacknowledged | Reads resume with hysteresis |
| Cast pacing | Bounded JSON message size and rate | Fragmented payloads never exceed the receiver's documented limit |

- Output is delivered in bounded chunks; a single read cannot exceed the window.
- Dropping terminal output is not permitted: the producer pauses instead.
- The consumer acknowledges only after the terminal core has consumed the bytes into its scrollback model. Paint is not the acknowledgement point, so a slow renderer cannot cause the producer to overrun unread state.
- A 16 ms timer fallback emits the pending ack when `requestAnimationFrame` is starved (background tab, main-thread contention). If no ack arrives for 2 seconds, the stream enters a stall timeout: the producer pauses, the lease is released, and the PTY is closed or suspended deterministically with a typed diagnostic.
- A stalled or disconnected consumer releases the lease and the PTY is closed or suspended deterministically.

### Dependency evidence

| Package | Version | License | SHA-512 integrity |
| --- | --- | --- | --- |
| `winbox` | `0.2.82` | Apache-2.0 | `sha512-fMHaLnnuhyw1mLvzmCTWMpRKDfXUK/Z08VdbyBqDaITFFAd3Fx2BGDCF6rzGSkWrQgo8fHTFpFICofyM36FTnA==` |
| `@wterm/core` | `0.5.7` | Apache-2.0 | `sha512-Dc12KwlWaCrTLABYNqm2OIxlC8vFsTejcJb8uql9oNucn5hj/YVldNOuBDddtSXJCasLBTPJQxdCnhnGZRYHKg==` |
| `@wterm/dom` | `0.5.7` | Apache-2.0 | `sha512-yqnn43PnPdexno0ZHEC94iYIOBhximQBTVDr3qhRuhO3IQ69TjbFHNf7d5+ooRaXcEmPYz38bDNV7OXG+qzV/A==` |
| `@wterm/just-bash` | `0.5.7` | Apache-2.0 | `sha512-pis8+Lgv9egxgNyLc2y33msRJOb1yyJak2zRaSZCm0mpq15qPT0ftJlUywZOiT7R5MVwA+9AOowscVMu5L4XWw==` |
| `just-bash` | `3.6.0` | Apache-2.0 | `sha512-2COjEgcHdqKXeQSiNfPAHmpwQx4S8wATaIwog83g2t645U5tom6FED4CBBdr3M+0ioX4xZ26eODw3/nD6RQ6xw==` |
| `@wterm/ghostty` | `0.5.7` | Apache-2.0 | `sha512-shvpcqzIaz5QuLoTqZ0miotG9GU6/cWPm/7ntjwylhozDRX+wt7DYwvXQenJJ2WtaSSn+wmoMJYplHXDFLjHIQ==` |

## Migration plan

1. **Qualification spike:** WinBox with AirDesk chrome, native pointer input, safe areas, 1080p Cast, focus/z-order, and the P0 long-press/click regressions.
2. **Adapter build:** implement `DesktopWindowManager` and a parity harness against the current shell.
3. **Window cutover:** swap the custom window manager for the adapter, keep a rollback flag, then delete the replaced `desktop.js` window code.
4. **wterm spike:** implement `TerminalEngine` over the Wanix PTY; run VT conformance, complex-script, scrollback, resize, and reconnect tests. Add a just-bash smoke path only after the PTY path passes.
5. **Terminal cutover:** ship wterm web first, retain the xterm path as a fallback until release metrics pass, then remove it.
6. **Remote SSH transport:** implemented natively with SwiftNIO SSH, a pinned host key, and remote PTY/`window-change`; the default startup command attaches to `tmux new -A -s airdesk`.
7. **Native renderer follow-up:** a native terminal engine is a separate decision. GhosttyKit is not the default follow-up merely because an earlier draft selected Ghostty.

Each cutover is independently reversible until its fallback is removed.

## Qualification spike results — 2026-10-30

### WinBox

- Pinned `winbox@0.2.82` under ADR-003 with npm integrity `sha512-fMHaLnnuhyw1mLvzmCTWMpRKDfXUK/Z08VdbyBqDaITFFAd3Fx2BGDCF6rzGSkWrQgo8fHTFpFICofyM36FTnA==`.
- The upstream ESM source was exercised directly in JSDOM, not a mock. WinBox accepts an AirDesk `template` and preserves all resize handles and `.wb-drag` behavior.
- The custom template keeps AirDesk traffic lights, title icon/title, dialog semantics, and app identity while WinBox owns focus, z-order, minimize, maximize/restore, close, and geometry.
- Added the `WinBoxWindowManager` adapter with focus history, viewport insets, close vetoes, lifecycle callbacks, and client-to-window coordinate conversion.
- Four adapter tests pass against the real upstream implementation, including chrome preservation, focus/z-order, traffic-light routing, close vetoes, and duplicate-id focus behavior.
- A debug-only `-AirDeskWinBoxPreview` route loads a bundled three-window harness through the real `DesktopSurface` and WKWebView preview sheet. The harness uses the shipped `shell.css` and upstream WinBox assets.
- The simulator XCUITest covers focus/z-order, titlebar drag, minimize, maximize/restore, and close. It exposed a traffic-light bug where a second maximize tap did not restore; the adapter now toggles correctly and the regression is covered by both unit and UI tests.
- Added production integration and made WinBox the default. `index.html` loads `window-manager.js` and `window-manager.css`; `?windowManager=legacy` or `airdesk.window-manager=legacy` opts back into the legacy manager.
- The production path keeps `desktop.js` app, Dock, and menu state while delegating window creation, focus, z-order, drag, resize, minimize/maximize, and close to WinBox. Compatibility classes preserve the existing `.window` and `.window-body` app/CSS contracts.
- Native protocol pointer events are converted to synthetic pointer plus mouse-compatibility DOM events for WinBox, whose upstream drag path listens for mouse/touch input. The default production XCUITest now covers native drag; physical device drag and long-press still require verification.
- The debug `-AirDeskWinBoxDesktop` route loads the production `index.html` with an explicit WinBox override. The production XCUITest exercises the default path without an override and covers maximize, restore, close, and native drag.
- Hidden desktop WebViews can report `window.innerWidth` as `2` or `10` before the preview surface is attached. Initial windows use `window.screen` dimensions as a fallback viewport instead of opening at that zero-width layout, and the production resize path refreshes WinBox bounds once the real viewport is visible.
- WinBox can retain a stale internal root width after a hidden or late layout. Maximize now dispatches a viewport refresh, then explicitly reprojects the maximized bounds from the live viewport when WinBox's calculated size is smaller. The UI test polls through WinBox's 300 ms size transition instead of reading the frame immediately after the tap.
- Rotation and inset changes reproject non-maximized window origins back inside the visible area through `clampToViewport()`, covered by the window-manager unit test.
- P4-10 moves visual window placement onto compositor `translate3d` offsets while retaining WinBox's internal geometry mechanics, adds containment/isolation to window bodies, pauses inactive WTerm renderers, and adds deterministic BSP and four-edge ribbon tiling. Full web verification passes 306 tests across 46 files; iOS passes 556 tests with 1 skipped.
- The production adapter bundle is 32.8 kB JS with 8.1 kB CSS. No fork is required.
- Full local verification passes: 43 web tests across 8 files, 99 iOS unit tests, 11 iOS UI tests, 6 Rust tests, and `npm run check`.
- Upstream distribution sizes are 11.0 kB for minified JS and 4.8 kB for CSS; the bundled preview build is 16.0 kB.
- License text and attribution are recorded under `third_party/winbox/`.

Still pending before Trial: WKWebView/Cast 60 FPS measurement at 1080p, safe-area/rotation/external-display checks, physical native pointer and long-press regressions, VoiceOver/accessibility review, visual screenshots, signed-app network-disabled packaging, and the category-D parity harness (the simulator harness now covers the adapter lifecycle path).

### wterm

- Package metadata, licenses, and integrities were verified for wterm `0.5.7` and just-bash `3.6.0`.
- Wanix `0.4.0-rc2` is now vendored instead of loaded from jsDelivr. Runtime JS (`sha256 9c0c9f19806b578faf4f9fb15f63d1d1e4ee275a3f056b1a63df42093d1cd47b`), kernel WASM (`sha256 d84e0502d23fb97a45dedf1fd9501c5b58063d464e385679d49c3bd8611f7b86`), and rc shell WASM (`sha256 d37d17954d57267efa9e812b1b7b659c017a508828dddfcdf7ac5b9b60ad8cca`) live under `DesktopShell/wanix/`, with MIT attribution under `third_party/wanix/`. The production desktop and live-kernel route no longer require network access to start Wanix.
- All four desktop pages now carry a restrictive CSP: local scripts and WASM only, local styles, data/blob images, local/blob workers, and no object/form/base targets. `script-src` includes `'unsafe-eval'` because Wanix's Go runtime constructs functions dynamically. Wanix also injects its Go/TinyGo `wasm_exec` glue as an inline script, so the policy allows the two exact runtime hashes (`sha256-a5qOmWtV4zivHG9TzYCcBDIYXWtamE0rSi+b/aPFeYw=` and `sha256-vWvTHbd5URFC6ZXdJfBcriueY7hIyWP2o0+8ycL5u40=`) instead of `'unsafe-inline'`. The live-kernel bootstrap moved out of an inline script, and no remote origins are allowed.
- The documented architecture provides a DOM renderer with native selection, copy/paste, search, accessibility, OSC 8 links, pluggable cores, and an inlined approximately 26 kB Zig/WASM VT core.
- `@wterm/just-bash` depends on `just-bash ^3.4.2`; the selected peer pin is `3.6.0`.
- `@wterm/core`, `@wterm/dom`, and `@wterm/ghostty` are production dependencies. `@wterm/just-bash` and `just-bash` are development dependencies for the offline debug spike, not the production Wanix shell.
- Added a `TerminalEngine` contract and a `WTermEngine` adapter. The adapter queues output until initialization, maps user input to the transport, forwards applied resize dimensions, and keeps remote input out of synthesized DOM events.
- Three headless tests exercise the real `BashShell`: virtual-file `cat`, `cd`/`pwd`, and the `wterm-ok` self-test marker.
- Twelve headless conformance tests exercise both the real `WasmBridge` and real `GhosttyCore`: wide/CJK/emoji/combining/Devanagari/Arabic clusters, alternate-screen restore, scrollback retention/accounting, bracketed paste, mouse/SGR, focus events, application cursor keys, synchronized output, title OSC, palette and true-color SGR, and resize retention. Core-specific expectations cover palette representation and scrollback discard behavior.
- The built-in core retains 1,000 scrollback lines and reports discarded history. The production path no longer uses it for the Wanix terminal.
- `@wterm/ghostty@0.5.7` is now the production core with a 16 MiB `scrollbackLimit`. A 6,000-line headless test at 80 columns retains at least 5,000 lines with zero discarded, so the 5,000-line gate is met for the production core. The packaged WASM is 597,635 bytes and bundled locally as `terminal-core.wasm`.
- Ghostty runs the same parameterized VT matrix as the built-in core, plus a dedicated 5,000-line scrollback gate at 80 columns.
- A debug-only `-AirDeskWTermPreview` route loads a real `WTerm` with `BashShell` and just-bash in WKWebView. The preview auto-runs `echo wterm-ok` and verifies the rendered output through `readText()`.
- The simulator XCUITest passes the `-AirDeskWTermPreview` route and waits for the rendered self-test marker.
- The debug bundle is 2.1 MB unminified with a 57.4 kB CSS bundle. This is not a production size measurement; the preview includes the full just-bash environment.
- just-bash's browser bundle imports an unused `node:zlib` path. The build aliases it to a local shim; gzip is intentionally unavailable in the offline shell.
- Initializing the preview while its sheet is hidden produced a one-column auto-sized grid. The harness uses an explicit 80x24 grid until the surface is visible. The production adapter must initialize after the surface has a real size or re-fit on visibility.
- wterm is now the default production terminal. It lazily loads a 328.1 kB JS / 10.4 kB CSS bundle plus the 598 kB Ghostty WASM asset, waits for the Wanix task PTY, and opens `${task.term}/data` read/write streams. The explicit `?terminal=wterm` pin still selects it; `?terminal=legacy` or `airdesk.terminal=legacy` retains `wanix-term` as a rollback path.
- The WTerm adapter preserves the desktop's `_term` focus/input/paste compatibility hooks, and `desktop.js` now recognizes both `wanix-term` and `.wterm-term`.
- The production XCUITest exercises the default path without a terminal override and verifies engine selection, Ghostty core selection, live Wanix PTY attachment, and keyboard typing through the native bridge. A separate rollback XCUITest selects `-AirDeskLegacyTerminal`, verifies `wanix-term`, and types through the live PTY. The `-AirDeskWTermDesktop` debug flag remains available to pin wterm explicitly.
- The shell now forwards WTerm resize dimensions through the shared RAMFS file `tmp/airdesk-term-size` as `"<cols> <rows>\n"`. The patched `rc` loads that file at startup and polls it every 200 ms, overriding the exported `COLUMNS` and `LINES` values for subsequent commands. Writing `#task/shell/term/winch` from the task namespace fails with `permission denied`, so the signal filesystem is not used for this bridge. This is not a true PTY ioctl: a running full-screen program sees the new size only when it next reads its environment or is relaunched. Native `rc` tests cover size loading, environment override, and change detection. The iPad XCUITest `testLocalWindowSizeReachesShell` passes by maximizing the floating terminal window; device rotation alone does not resize that window.
- Wanix worker sources imported their bundled client library through a base64 `data:` module. The production CSP blocks `data:` scripts, so the Go-js shell worker failed before `rc` could emit output. The Blob bootstrap now inlines that module into the worker source and leaves the CSP unchanged; live `rc` output, keyboard input, and transcript capture now work without relaxing script policy.
- Terminal text now survives a reload or recovery within the same WKWebView session. Within 1.5 seconds of terminal output, the adapter captures retained history and the active screen with `readText()` into IndexedDB database `airdesk.terminal.v1`, store `transcripts`, key `airdesk.terminal.transcript.v1`, capped at 200,000 characters. Writes are async, failures retry, and whitespace-only captures remove the saved record instead of producing a false replay. On the next mount the adapter awaits the saved transcript and replays it with an explicit marker before starting the new shell. Storing plain text rather than raw control bytes prevents stale alternate-screen, cursor, or mouse modes from being replayed. The Wanix shell process still restarts, and byte-exact PTY reconnect plus live process resumption remain unimplemented.
- The web terminal cutover is complete with `wanix-term` retained as an explicit rollback.
- WKWebView/UI CPU was reduced by backing off zero-length terminal reads, coalescing and throttling probe-only terminal data, skipping probe-mode JS log printing, and replacing unbounded SwiftUI `repeatForever` animations with bounded `TimelineView` updates. Measured AirDesk idle CPU on the iPad fell from roughly 50% to 10–13%.
- The remote SSH terminal is implemented in the native app layer: `SSHPTYSession` connects with a pinned OpenSSH host key, allocates a PTY or exec request, forwards input and resize, and streams output through `RemoteTerminalController` and the `airdeskTerminal` bridge. Output flushes are chunked at 64 KiB to bound bridge messages. Settings store the password in the Keychain and default the startup command to `tmux new -A -s airdesk`; applying settings restarts an open Terminal window so local/remote mode switches immediately. In-process SSH server tests cover PTY shell input, resize, exec, host-key rejection, controller output relay, reconnect after transport loss, and large-output chunking; 116 unit tests pass. `scripts/real-ssh-smoke.sh` also passes a real OpenSSH 9.9p2 PTY/interoperability smoke test on the iOS simulator using a temporary Ed25519 key and a temporary remote tmux session over both loopback and a non-loopback Tailscale address. A separate Linux OpenSSH host over Tailscale also passed the same simulator test with a temporary authorized key and remote tmux session. The remaining hardware qualification gates are still pending, so the status remains **Proposed**.

## Acceptance gates

### WinBox

- 60 FPS drag/resize in WKWebView and Cast at 1080p.
- Native pointer coordinates remain correct; no `0,0` regression.
- Long-press, drag-mode, and pointer-capture behavior remain crash-free.
- Focus, z-order, minimize, maximize, close, and Dock coordination pass parity tests.
- Menubar/Dock insets, rotation, external-display changes, and safe areas are correct.
- AirDesk chrome is preserved without a fork; if forked, the patch is minimal and upstreamable.
- Keyboard focus, accessibility labels, and screen-reader order do not regress.
- Offline/CSP behavior is verified and the WinBox bundle stays within the agreed size budget.

### wterm

- VT conformance suite passes against the current terminal behavior.
- Devanagari, Arabic, CJK, emoji, combining marks, and wide characters render correctly.
- 5,000-line scrollback, alternate screen, mouse reporting, and bracketed paste pass.
- `fit`, resize, and focus preserve terminal state; reconnect replays bounded transcript text but does not resume the live process without byte loss.
- Key encoding matches native input, and remote controller input reaches the PTY without DOM event synthesis.
- The `wanix-term` contract and required `_term` compatibility hooks are preserved through the adapter.
- The live Wanix PTY remains the default shell; just-bash is clearly labeled, optional, and isolated from the Wanix filesystem.
- Remote SSH remains opt-in; the local Wanix shell is the default. Enabling it requires a pinned host key, and native PTY input, resize, reconnect, and host-key rejection tests must pass before release.
- WASM load time, memory, and offline bundle size meet the agreed budget.
- Text selection, copy/paste, find, focus order, and VoiceOver behavior pass in WKWebView.
- No runtime CDN is required for Wanix, wterm, just-bash, fonts, or cores.
- The adopted `@wterm/ghostty` core passes the same conformance matrix and keeps its measured size within the agreed bundle/memory budget.
- Terminal reset and scrollback reallocation render blank pages with default attributes; the zero-initialization regression test fails on the pre-fix WASM and passes on the pinned build.
- PTY output pauses at the 256 KiB in-flight window and resumes with hysteresis; no terminal output is silently dropped, and a stalled consumer cannot block input.

## Consequences

- AirDesk stops owning fragile window geometry and terminal parsing code.
- wterm remains the primary terminal stack; its production core is now Ghostty, while a standalone Ghostty terminal is still not the default path.
- just-bash provides an offline demo and test shell, but it is not a general POSIX environment, a Wanix replacement, or a network client.
- SSH remains a transport product, not a renderer feature; the native transport can ship independently of the web renderer while the local Wanix shell remains the default.
- Two mature libraries enter the production surface, with new pins, upgrades, and qualification work.
- The compositor migration temporarily carries both implementations and a rollback flag.
- WinBox’s DOM ownership may force a thin fork; that fork becomes a maintained asset and must be tracked as a supply-chain item.
- wterm is still pre-1.0; its xterm and Ghostty-core compatibility is not assumed, so the adapter and conformance suite are mandatory.
- ADR-002 remains valid for native trackpad gestures and TypeScript tooling, but its web window-manager decision is replaced once this ADR is accepted.
