# Design

## Context

See proposal.md — Why. Current state that shapes the approach:

- Tauri 2 with `crate-type = ["staticlib", "cdylib", "rlib"]` is already
  Android-capable; the Rust core (bundled SQLite, `zip`/`roxmltree` EPUB
  parsing) is pure and platform-neutral.
- Plugin platform support (verified from the locked plugin sources):
  `tauri-plugin-dialog` = partial on Android (file picker yes, folder
  picker no — unused here), `tauri-plugin-opener` = partial (URLs only —
  exactly what the external search needs), `tauri-plugin-updater` and
  `tauri-plugin-process` = **none** on Android.
- The Android file picker of `tauri-plugin-dialog` (Kotlin `DialogPlugin`,
  `ACTION_GET_CONTENT`) returns **raw `content://` URI strings**, not
  filesystem paths; its `getPathFromUri` helper is dead code. `std::fs`
  cannot read such URIs.
- The UI already has the compact layout (bottom navigation <600 px,
  44-px touch targets, safe-area insets) — no new layout work needed.
- Toolchain is present: JDK 17 (`/usr/lib/jvm/java-17-temurin-jdk`),
  Android SDK + NDK (`~/Android/Sdk`, platforms 36/37), rustup target
  `aarch64-linux-android`, adb (platform-tools), Tauri CLI 2.13, and the
  Pixel 4a is connected via USB debugging.
- `isTauri()` only distinguishes browser vs. Tauri webview — it is true
  on Android too, so existing import guards stay valid.

## Goals / Non-Goals

**Goals:**

- A signed APK that installs over itself (stable personal key) and runs
  all core features on the Pixel 4a.
- File access on Android via one small bridge used by both import (read)
  and backup export (write), kept out of the desktop code path.
- Deterministic platform detection for the frontend (no user-agent
  sniffing), so tests stay deterministic.

**Non-Goals:**

- No Google Play / AAB distribution, no CI APK builds (local builds for
  personal use; a CI release asset can come later — see Open Questions).
- No iOS/Mac work (separate changes), no folder picker.
- No changes to the desktop update flow, data format, or release pipeline.
  (Android updates are added separately in `address-feedback-round-3`.)

## Decisions

### 1. Gradle project via `tauri android init`, committed

`npm run tauri android init` generates `src-tauri/gen/android` (Gradle +
MainActivity + Kotlin plugin directory) using the existing identifier
`de.trstnjmn.biblestudynotes`. The generated project is committed, like
Tauri documents, so builds are reproducible. Environment: `JAVA_HOME`
→ JDK 17, `ANDROID_HOME` → `~/Android/Sdk`; the Tauri CLI drives the
cross-build (it wires the NDK linker for `aarch64-linux-android`).

*Alternative:* manual Gradle setup — rejected, the CLI generator keeps
version updates to Tauri trivial.

### 2. Desktop plugins gated with `#[cfg(desktop)]`

`tauri-build` sets `desktop`/`mobile` cfg flags per target. Plugin
registration in `lib.rs` becomes: opener + dialog + uri-bridge always,
updater + process only under `#[cfg(desktop)]`. This is required, not
cosmetic: both plugins declare Android support "none" and would not be
meaningful (updater) or compilable/usable (process relaunch). Android gets
its own update flow via GitHub releases and the system installer in
`address-feedback-round-3` (`android-updates`), not via these plugins.

*Alternative:* platform config overlays (`tauri.android.conf.json`) —
rejected, plugin registration lives in code, not config. The
`plugins.updater` block in `tauri.conf.json` stays: an unregistered
plugin's config is inert.

### 3. One local URI-bridge plugin for content URIs

New Tauri Android plugin (`uri_bridge`): a Kotlin class in
`gen/android` registered via `register_android_plugin`, plus a thin Rust
module. Two mobile methods:

- `copyToCache(uri) → path`: `ContentResolver.openInputStream` →
  app-private cache (`cacheDir/imports/<uuid>.epub`), returns the path.
- `writeFromCache(srcPath, uri)`: streams a cache file to a
  `content://` target (save dialog result).

Rust-side integration keeps the frontend unchanged:

- A `resolve_input_path(app, picked) → PathBuf` helper at the top of the
  EPUB commands (`nwt/mwb/generic_import_preview` + commits) and the
  backup import: `content://…` → bridge copy, anything else → unchanged
  (desktop behavior identical).
- `backup_export` detects a `content://` target and writes through
  `writeFromCache` instead of `std::fs`.
- Cache hygiene: `imports/` is cleaned at app start and after a
  successful commit; originals are never touched.

*Alternatives:* JNI/`jni` crate directly from Rust — rejected (bypasses
the Tauri plugin lifecycle, more fragile); `tauri-plugin-fs` — rejected
(it is app-scoped and cannot read arbitrary content URIs either).

### 4. Frontend platform detection via a Rust command

New command `platform_kind() → "desktop" | "android"` from a
`#[cfg]`-gated constant. `App.svelte` registers the desktop
`tauriUpdatesAdapter()` only on `"desktop"`; the Android adapter and update
section visibility are specified in `address-feedback-round-3`.
Rust-returned values keep tests deterministic (mock the command in
vitest, as with every other invoke).

*Alternative:* `navigator.userAgent` check — rejected (environment-
dependent, brittle under jsdom).

### 5. Personal signing key outside the repo

`keytool` generates `~/.config/bible-study-notes/android-release.keystore`
(same directory as the Tauri update signing key). The committed Gradle
signing config reads path/passwords from environment variables
(`BIBLE_ANDROID_KEYSTORE`, `BIBLE_ANDROID_KEY_ALIAS`, `BIBLE_ANDROID_KEY_PASSWORD`)
and falls back to debug signing when unset — no secrets in the repo, and
`tauri android build` works unchanged for the developer loop.

*Alternative:* Play/AAB + store updates — rejected for v1 (personal
sideloading; the updater plugin has no Android support anyway; in-app
Android updates arrive separately via GitHub release APK + system installer).

### 6. Install and test loop

Dev: `npm run tauri android dev` (debug key, hot reload). Release:
`npm run tauri android build` → `adb install -r <apk>`
(`~/Android/Sdk/platform-tools/adb`, device serial `09241JEC229713`,
unlock PIN known to the user only — never committed). Same key for dev-
and release-adjacent installs is NOT required; the *release* key is
stable across releases so updates install over each other.

### 7. Back button: in-app back chain (user feedback)

Originally back was left at the Android default (exit the app) as a
known limitation. User feedback changed that: back must first close
what is open and only exit when nothing is left to go back to.

The generated `TauriActivity` sets `handleBackNavigation = false`, so
`WryActivity` registers no back callback and a press finishes the
activity. The non-generated `MainActivity` now registers its own
`OnBackPressedCallback`: every press runs `evaluateJavascript` against
a synchronous JS entry (`window.__androidBackPressed`, registered in
`App.svelte` when `platform_kind()` is `android`) and calls `finish()`
only when it answers `"exit"`. The chain
(`src/lib/androidBack.svelte.ts`) walks the visible layers top-down:
component back handlers (inline confirmations in settings, backup
summary/replace), global dialogs (save guard with "cancel" semantics,
delete confirmation, tag manager, import dialog — no-op while a commit
runs), reading surface (only when visible in the notes area), compact
editor (guarded: unsaved changes open the save guard instead of being
lost), other areas → back to notes. Each press advances exactly one
layer; every step is a synchronous state read, so a double press never
skips a layer. Unit tests cover the order and the guard loop.

*Alternative:* WebView history back (`canGoBack`) — rejected: the app
is a single-page UI without meaningful history entries, and the Tauri
template already disables it.

### 8. System bars: immersive mode (user decision)

History: `enableEdgeToEdge()` (already in the generated `MainActivity`)
extends the window under status and navigation bars, but nothing
reclaimed that space: the WebView filled the whole window and content
drew under the bars — the editor's "back to list" button hid behind the
status bar (Pixel 4a screenshot). CSS `env(safe-area-inset-*)` is not
an option here: the viewport meta has no `viewport-fit=cover`, so the
WebView viewport never extends into the safe area and `env()` reports 0.

First fix attempt applied the `systemBars()` + `displayCutout()` insets
as WebView padding. Rejected on device: **WebView ignores `setPadding`
for its web content**, so no strip was ever inset (second Pixel 4a
screenshot). The user then chose, of the two remaining options, the
media-app style: hide the bars entirely instead of keeping them visible
and shifting the content between them.

Current behavior (`MainActivity.applyImmersive()`):
`WindowInsetsController.hide(systemBars())` with
`BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE` — bars hidden by default,
reappearing only transiently on an edge swipe. Icon appearance follows
the system night mode (dark icons on light mode) so the transient bars
stay readable; it is re-applied in `onWindowFocusChanged` after
permission dialogs. Content occupies the full screen in every
orientation; no insets or cutout strips are needed anywhere.

The theme `windowBackground` (pinned to the app's panel colors in
`themes.xml`, light/dark via `values`/`values-night`) is kept as the
launch background only; the transparent WebView background avoids a
white flash while loading. `BottomNav`'s `env(safe-area-inset-bottom)`
was removed: `env()` reports 0 without `viewport-fit=cover`, and
immersive mode reserves no strip at all.

Trade-off: clock, battery and the 3-button navigation keys are hidden
while reading; transient bars float over the content when they appear.
Accepted per user decision (Dez 2026).

Implementation note: AAPT rejects `--` inside XML comments (build error
`Zeichenfolge "--" ist in Kommentaren nicht zulässig`), so the comments
in `values*/themes.xml` and `values*/colors.xml` must not quote the CSS
variable name `--panel` verbatim; they say "the panel color" instead.

### 9. Nav button: one level up in the active area (user feedback)

History: every nav button called `setActiveArea` directly, so tapping the
button of the already active area did nothing visible while a sub-level
(open note editor, Bible chapter, settings submenu) was on screen — the
user expected the same tap to go back up, like an "up" affordance, and
explicitly asked for the Bible case: with a chapter open, tapping "Bibel"
must return to the books overview.

`requestNavUp()` in `state.svelte.ts` encodes the levels the store owns
(notes: reading surface → compact editor behind the save guard → list).
Bible and settings keep their sub-state inside the component
(`view`/`searchResults` in `BibleArea`, `phoneGroup`/`phoneSearchOpen` in
`SettingsSection`), so they register a handler through
`registerNavUpHandler(area, fn)` — the same registry pattern as
`registerBackHandler` in `androidBack.svelte.ts`. The handler returns
`true` when it consumed the tap; the cleanup function unregisters.
`NavItems.svelte` routes every layout's buttons: active area →
`requestNavUp()`, other area → `setActiveArea()` (state survives, the
open note comes back on return — that part already worked and is now
covered by a test).

The bottom bar shows icons only per user request (Dez 2026):
`.bottom-nav :global(.nav-label) { display: none }`; `aria-label` and
`title` keep the area names for screen readers and tooltips. Tab strip and
sidebar keep their labels.

## Risks / Trade-offs

- [Bundled `rusqlite` must cross-compile for aarch64] → The `cc`-based
  bundled build uses the NDK clang; verify with a debug build before any
  feature work (first task), not at the end.
- [`content://` URIs from cloud providers may not resolve to readable
  data] → German error message, no import, existing data untouched
  (scenario in the spec); local/Downloads files — the actual use case —
  work through the content resolver.
- [Read permission from `ACTION_GET_CONTENT` is temporary (dies with the
  process)] → Import completes right after picking; the cache copy
  survives restarts until cleanup, and cleanup only removes copies,
  never originals.
- [Gradle/JDK version drift] → JDK 17 is installed and pinned via
  `JAVA_HOME`; Tauri 2 requires 17+.
- [Soft keyboard could cover the editor] → Tauri's activity uses
  `adjustResize`; verify in the device acceptance pass (spec scenario).
- [Window background vs. manually overridden app theme] → the thin
  strip under the system bars follows the system day/night mode; the
  default theme mode is `system`, so a mismatch needs a manual override
  (section 8).

## Migration Plan

Additive change: no data-format migration, no desktop behavior change.
Desktop builds and the release pipeline are untouched. Rollback = stop
installing Android APKs; the desktop app is unaffected. The generated
`gen/android` directory can be removed without touching the core.

## Open Questions

- Should the APK later be published as a GitHub release asset (convenient
  phone download)? Deferrable: local `adb install` meets the v1 need and
  the spec/tasks do not depend on it.