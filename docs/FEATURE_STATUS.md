# Feature and verification inventory

Status reflects the repository at 1.0.0 after the Phase 12 audit.

| Phase | Approved feature | Implementation | Verification | Remaining limitation |
| --- | --- | --- | --- | --- |
| 01 | App shell, navigation, settings, SQLite, onboarding | Complete | Typecheck, tests, bundle export | Device navigation unverified |
| 02 | Procedural terrain, isometric rendering, camera, persistence | Complete | Generation, codec, repository tests; export | Visual review on device not done |
| 03 | Simulation clock, environment, water, day/night | Complete | Simulation, scheduler, persistence tests | Device frame timing unmeasured |
| 04 | Vegetation growth, health, reproduction, decomposition | Complete | Biology, codec (all 19 species), long-run tests | Balance allows local extinction |
| 05 | Organisms: movement, needs, feeding, pollination, predation | Complete | Organism, ecosystem, phase tests | Device pathfinding load unmeasured |
| 06 | Brushes, selection, bulk editing, undo/redo, snapshots | Complete | Engine, snapshot transaction tests | Restore unverified on device |
| 07 | Offline evolution, catch-up recovery, archives, backups | Complete | Catch-up equivalence, archive validation, performance workloads | No physical airplane-mode run |
| 08 | Historical sampling, analytics, food web, exports | Complete | Aggregation, determinism, query tests | Chart accessibility unverified |
| 09 | Five biomes, weather, seasons, snow, ice, events | Complete | Phase 09 tests and all-biome workloads | Non-temperate save bug fixed in 12 |
| 10 | Experiment baselines, scenarios, interventions, results | Complete | Executor, repository, reproducibility tests | Device run unverified |
| 11 | Refined rendering, audio, animation, profiles, photography, immersive | Implemented with limitations | Settings/presentation tests, asset bundling | No audio or capture run on device; no UI review |
| 12 | Performance, QA, security, release configuration | Implemented with limitations | 285 tests, typecheck, lint, doctor 20/20, export, audit | APK and device installation blocked by environment |

## Status definitions

- **Complete**: end-to-end path exists and automated evidence covers the core
  logic.
- **Implemented with limitations**: works in code and tests, but a required
  environment check (device, audio, camera-free capture) is missing.
- **Blocked**: cannot be completed in this environment.

## Phase 12 fixes

1. Vegetation codec now encodes and decodes every defined species. Before the
   fix, the twelve non-temperate species mapped to an invalid index, so
   snapshots, archives and reloads of Desert, Wetland, Tropical Island and
   Frozen Tundra worlds failed with "Vegetation entity has an unsupported
   species or stage."
2. Archive simulation validation uses the archived biome's climate limits
   instead of temperate limits.
3. Library export refuses to build an archive larger than the import limit.
4. Ambience players pause after a silent fade instead of looping at zero volume.
5. Release identity: version 1.0.0, version code 1, `allowBackup: false`,
   EAS APK profiles, signing/key guidance.
6. New regression tests: biome vegetation codec, biome archive ranges, release
   configuration, 30-day performance workload.

## Unverified before release

- APK generation, signing, installation and update over an existing install.
- Startup, gestures, audio, photography, share sheet and file import on Android.
- Background/foreground, process death, screen lock and interrupted save.
- Accessibility settings, screen reader and font scaling.
- Frame times, memory and battery on a device.
