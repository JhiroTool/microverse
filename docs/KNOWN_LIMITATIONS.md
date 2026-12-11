# Known limitations

This register covers Microverse 1.1.0. Items marked **unverified** were not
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
- World archives and snapshots made with simulation rules 1 can be opened under
  rules 2. Their saved state carries forward and subsequent ticks use rules 2.
  Experiments created with rules 1 need a new run setup for comparisons under rules 2.

## Rendering and presentation

- The renderer is 2D isometric. Camera tilt and rotation are not supported.
- Plants do not sway. Animals use sprite movement, not skeletal animation.
- Water uses a depth and sheen treatment, not a fluid simulation.
- Photography captures the visible canvas with its lighting and weather. Full view,
  square, and landscape PNG frames share the same camera view.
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

## Goals and guidance

- A goal is scored only at its deadline, from living plants, plant species,
  healthy plants and living predators and prey. It does not measure soil,
  nutrients, water or biodiversity beyond the plant species count.
- Goal targets come from a scripted measurement (`tests/performance/goalBalance.perf.test.ts`),
  not from real play. They may still be too hard or too easy for a person.
- Balance and Rich Ground use a 3-day deadline because predators and extra
  plant species do not last longer under the current rules.
- An archive does not carry a goal. An imported world is always a Sandbox, and
  a duplicate of a challenge world is also a Sandbox.
- Restoring a snapshot keeps the current goal and its result; it does not
  rewind the goal clock.
- Guide state is stored in app settings, so clearing app data removes it.
- Recent events in the Studio cover the open session. Offline evolution has its
  own summary and Observatory reports.
- The guide, goal banner and result dialog were tested in code only. Their
  layout, the 2.6 second auto-hide and the haptics were not seen on a device.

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

- The measured temperate worlds can still go extinct without water care.
- Under rules 2, the watered 24 × 24 and 64 × 64 reference worlds retain
  multiple plant species at day 7 and animals at day 20. Some worlds still
  become a monoculture later, and predator survival varies by seed and size.
  These findings come from the scripted catch-up workload and seed runs.

## Deferred enhancements

- Photo gallery and additional capture overlays.
- Foliage sway and more animal animation.
- Interface sounds and spatial audio.
- Level-of-detail rendering for very large future world sizes.
- Cross-device sync or public sharing (out of scope for V1).

## Release signing

The 1.1.0 APK has a new signing key, because the 1.0.0 key was not available.
The key is at `%USERPROFILE%\.microverse\microverse-release.keystore`, alias
`microverse`, outside the repository. Keep it for all future updates. The new
APK cannot install over 1.0.0; remove the old app first.
