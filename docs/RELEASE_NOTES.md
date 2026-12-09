# Microverse 1.1.0

**A little world. Endless possibilities.**

This build adds the first-steps guide and goal worlds. It is intended for
private, offline Android use. The APK is attached to the GitHub release.

## Install

1. Export a `.microverse` backup from the old app first (Settings → Storage and
   backups).
2. Remove the old Microverse app.
3. Install `microverse-v1.1.0.apk`.

The 1.1.0 APK uses a new signing key, so it cannot install over 1.0.0. Removing
the old app deletes its local worlds.

## What is new in 1.1.0

### Learn the tools with a first-steps guide

The studio shows a small card with four steps: paint the ground, plant a seed,
add an animal, run one full day. Each step ticks off as you do it. When all four
are done the card stays for a moment, then hides. A world that was already
finished or hidden never shows the card again.

### Play a world with a goal

Choose a goal when you create a world, or keep a free Sandbox. A goal has a
deadline:

- **Green Again** — 20 living plants on day 20.
- **Balance** — 2 predators and 8 prey alive on day 3.
- **Rich Ground** — 3 plant species on day 3.
- **Deep Roots** — 12 healthy plants on day 15.

A banner shows progress and days left. At the deadline a dialog shows 0–3
stars, and the world library shows the result. The world keeps running after
the goal ends. Goals never change the simulation rules, and existing worlds
stay Sandbox.

### Balance findings

A new workload, `tests/performance/goalBalance.perf.test.ts`, shows that a
world loses all life by day 5–10 without water care. With care, plants grow but
one species takes over and all animals die by day 7–9. The goal targets were
set from these measurements. The food-web collapse is the next balance fix.

## Create miniature worlds

Choose one of five biomes and a 24 × 24, 48 × 48 or 64 × 64 world. Terrain is
generated locally from your seed. Set starting temperature, humidity, water and
vegetation, then name the world.

## Explore five biomes

Temperate Forest, Desert, Wetland, Tropical Island and Frozen Tundra each have
their own climate, terrain mix, plant species, animals, weather and seasonal
behaviour.

## Build living ecosystems

Paint terrain and water, plant nineteen species, and introduce animals. Plants
grow, reproduce, provide shade and decompose. Animals feed, drink, pollinate,
hunt, reproduce and die. Watch it all in the isometric studio.

## Observe biological relationships

The Observatory shows population history, environmental trends, species
metrics and a food web. Export observations as CSV or JSON.

## Experiment with environmental conditions

The Laboratory runs a baseline, control and treatment scenarios with scheduled
interventions and a fixed duration. Compare results and open a scenario as a
new world without changing the source.

## Protect and restore worlds

Use undo and redo for sandbox edits. Create named snapshots, restore them, or
duplicate a world from a snapshot. Recovery snapshots protect interrupted work.

## Watch worlds evolve while away

Enable offline evolution with a rate and cap. On return, Microverse replays the
elapsed time with the real engine, shows progress, then a summary. Time is
applied once only.

## Keep worlds local

Export a world or the whole library to a `.microverse` archive and import it
again on the same or another device. Archives are checked for size, format,
dimensions, state ranges and integrity before import. Android cloud backup is
disabled.

## Capture miniature ecosystems

Immersive Observation Mode hides the interface. Photography Mode captures the
rendered world as a PNG and shares it through Android. No camera permission is
requested.

## Customise graphics and audio

Choose Battery saver, Balanced or High quality. Adjust terrain detail, weather,
water, shadows and extra detail. Control ambient, rain and water volume. Reduced
motion stops decorative animation.

## Known limitations

- The guide, goal banner and goal summary were not checked on a physical
  Android device in this environment.
- A world with only rain care still loses its animal web by day 7–9.
- Photography uses the current framing and omits lighting/rain overlays.
- Plants do not sway; there are no interface sounds.
- Small seeded worlds can go locally extinct under the current balance.
- Android cloud backup is off. Export a backup before updates or uninstall.
- Archive and snapshot compatibility is limited to the current rules version.
- A world archive imports as Sandbox, even if the world had a goal.
- The 1.1.0 APK has a new signing key. You cannot install it over 1.0.0.

See [`KNOWN_LIMITATIONS.md`](KNOWN_LIMITATIONS.md) for the full register.
