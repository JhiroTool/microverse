# Architecture

Microverse is an Expo / React Native Android app with a pure TypeScript
simulation and a local SQLite store. There is no backend.

## Layers

| Layer | Location | Responsibility |
| --- | --- | --- |
| Routes | `app/` | Expo Router entry, onboarding, tabs and detail routes |
| Features | `src/features/` | Screens, sheets and feature hooks |
| Presentation | `src/rendering/`, `src/theme/`, `src/components/` | Skia isometric drawing, tokens, primitives |
| Services | `src/services/` | Persistence orchestration, archives, offline run, audio, photography |
| Engine | `src/engine/` | Deterministic terrain generation, environment, vegetation and organisms |
| Domain | `src/domain/` | Types, constants, rules, validation, codecs, settings |
| Persistence | `src/database/` | Single SQLite connection, migrations, repositories, mappers |
| Stores | `src/store/` | App startup/settings and the world library cache |

Dependencies point downward. Domain modules do not import React, Skia or
SQLite. Engine modules do not import screens or the store.

## State ownership

- **Authoritative ecological state** is the in-memory `WorldSimulation`,
  `TerrainGrid`, `VegetationState`, `OrganismState` and `WorldProgressionState`
  held by `useStudioWorld`, plus the committed SQLite rows. Only the engine
  changes it.
- **Editing state** is the selected tool, brush size, selection, undo/redo
  history and pending inspector data. It never influences ecology.
- **Presentation state** is camera transform, graphics profile, reduced motion,
  overlays, audio volumes, immersive/photo chrome and render caches. Changes
  here must not change simulation results.
- **Historical observations** are sampled analytics rows. They are derived and
  can be cleared without changing a world.
- **Recovery data** is the recovery checkpoint, snapshots and offline
  progression accounting. Snapshots are immutable copies; recovery rows are
  separate from manual snapshots.

## Simulation scheduler

`SimulationScheduler` is the only timer that advances an open world. It uses a
monotonic clock, a fixed tick interval, a bounded accumulator and a maximum
number of steps per cycle. When the device cannot keep up, excess backlog is
dropped and the effective speed is reported. Pausing clears the timer. The
studio pauses and flushes when the app backgrounds; no tick runs in the
background.

Biology runs once per simulated hour, after that tick's environment update.
Analytics sampling runs on the documented interval and never drives ecology.

## Persistence

- One `expo-sqlite` connection with WAL, foreign keys and a busy timeout.
- Nine append-only migrations, each applied in a transaction with
  `PRAGMA user_version`.
- `saveWorldSnapshot` writes terrain chunks, simulation, vegetation, organisms,
  preview and progression in one transaction with revision checks.
- Autosave coalesces edits into one write per debounce window and is
  single-flight. Stale revisions are rejected.
- Terrain is stored in chunks; vegetation is a compact binary blob; organisms
  are a bounded JSON document.
- Snapshots duplicate the committed state into immutable rows.
- Interrupted migrations or saves keep the previous `user_version` or committed
  state; partial writes are not adopted.

## Offline progression

`progressionService` compares real elapsed time with the last accounted time,
applies the per-world policy and caps, then calls the production `processCatchUp`
engine in batches with checkpoints. It writes the new state and accounting in
one save, so the same interval cannot be applied twice. Catch-up is cancellable
and can keep or skip pending time.

## Archives

`.microverse` files are plain JSON with a manifest, payload digest, schema and
rules versions. Import validates size, format version, dimensions, every
terrain plane, simulation ranges (with the archived biome's rules), vegetation
and organisms before creating a world. Imported worlds start paused and are
never advanced by the archive's age.

## Rendering

A single Skia picture per revision draws terrain. Plant, organism, water and
environment pictures are cached and invalidated by revision, not by frame.
Reanimated shared values handle camera pan/zoom, follow and the water sheen
without React updates per frame. Presentation settings (graphics profile,
reduced motion, weather) only change drawing and animation.

## Trade-offs

- The simulation favours deterministic, readable rules and compact bounded
  state over physical accuracy.
- Snapshots and archives duplicate state instead of using a copy-on-write store;
  this is simple and safe at the supported world sizes.
- The renderer is a 2D isometric picture, not a 3D engine, which keeps memory and
  startup low but limits camera freedom.
