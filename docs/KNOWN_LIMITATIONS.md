# Known limitations

This register covers Microverse 1.0.0. Items marked **unverified** were not
tested on a physical Android device in this environment.

## Scope

- Android only. No iOS, web or desktop release.
- Single-device, local-only data. No accounts, sync, cloud or multiplayer.
- Simplified ecological rules, not a scientific model.
- No continuous background simulation or background audio (by design).

## Verified behaviour limits

- Worlds are 24 × 24, 48 × 48 or 64 × 64. Other dimensions are rejected by
  creation and archive validation.
- Animals are capped at 160 living entities per world.
- Offline catch-up is bounded by the per-world maximum elapsed time.
- Experiment duration and replicate counts are bounded by the Laboratory UI.
- Active environmental events are capped.
- Archives are limited to 48 MB of JSON. A library larger than that is refused;
  export the largest worlds separately.
- Archive compatibility covers the current format (versions 1–2) and the current
  schema/rules versions. Older rules versions are rejected, not reinterpreted.

## Rendering and presentation

- The renderer is 2D isometric. Camera tilt and rotation are not supported.
- Plants do not sway. Animals use sprite movement, not skeletal animation.
- Water uses a depth and sheen treatment, not a fluid simulation.
- Photography captures the visible canvas only. It does not include the lighting
  tint or rain overlay, and offers one framing (no square or landscape crop).
- Captured photos are staged in app cache; there is no in-app photo gallery.
- There are no interface sounds. Ambience has three layers only.
- On low-end devices, large worlds at high speed can fall behind. The scheduler
  drops excess backlog and reports a lower effective speed; it does not skip
  reported ticks.
- Frame times, battery use and thermal behaviour were **not measured on a
  device**.

## Data and recovery

- Uninstalling the app or clearing app data deletes local worlds. Android cloud
  backup is disabled. Only exported `.microverse` archives can restore data.
- A corrupted archive is rejected; the app does not attempt partial recovery.
- Snapshot restore replaces the current world state. There is no automatic
  "undo restore".
- The storage screen reports database page size and estimated analytics bytes.
  It does not report exact filesystem usage for every cache file.

## QA status

- Type checks, lint, the full automated test suite, Android bundle export and
  dependency diagnostics ran on desktop. See the Phase 12 report for results.
- No physical Android device or emulator was available. Installation, startup,
  gestures, audio, photography, share sheet, file import and background/restore
  behaviour were **not verified on Android**.
- No APK was built in this environment: no Java, Android SDK or EAS login.
- The UI was not viewed during Phase 12. Layout and visual regressions are
  unverified.
- Dependency audit reports three moderate advisories in Expo's build-time
  `minimatch`/`@expo/fingerprint` chain. The suggested automatic fix downgrades
  Expo across a major version and was rejected. The affected code is a build
  tool, not runtime ecology.

## Ecology observations

- A small seeded 64 × 64 temperate world can lose all plants and animals within
  about 8–30 simulated days in the performance workload. This is a legitimate
  simulation outcome under the current balance, not a state-validation failure.
  Larger or better-resourced starting populations last longer.

## Deferred enhancements

- Photo framing options, photo gallery and richer capture overlays.
- Foliage sway and more animal animation.
- Interface sounds and spatial audio.
- Level-of-detail rendering for very large future world sizes.
- Cross-device sync or public sharing (out of scope for V1).
