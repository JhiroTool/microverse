# Simulation model

Microverse is a sandbox with simplified, deterministic ecological rules. It is
not a scientific model and must not be used for ecological forecasting.

## Time

- One tick is ten simulated minutes.
- 144 ticks make one simulated day; 24 ticks make one simulated hour.
- Biology runs once per simulated hour, after that hour's environment update.
- A run at 1× advances one tick every 2.5 real seconds. Higher speeds run more
  ticks per real second; they do not change the rules.
- The simulation clock is stored as an integer tick count.

## Environment

- Temperature (°C) follows a daily sunlight curve, rain cooling and a bounded
  step toward the world baseline.
- Humidity (0–1) moves toward a target built from baseline, rain and
  evaporation.
- Rainfall adds surface water and soil moisture. Water evaporates and drains;
  soil moisture above field capacity drains. Substrate changes infiltration,
  retention and evaporation.
- Snow accumulates in cold conditions and melts above freezing; ice forms on
  cold water and thaws.
- Weather changes autonomously when enabled, or follows a manual override.
- Seasons advance with simulated time and tint light and conditions slightly.
- Environmental events are bounded and expire after their duration.

## Vegetation

Each plant has a species, tile, stage, growth, health, biomass and resource
state. Each simulated hour it:

- takes light, moisture, nutrients and temperature stress;
- grows toward its maximum biomass when conditions are suitable;
- consumes soil moisture and nutrients;
- can reproduce into a nearby compatible tile when healthy, mature and off
  cooldown;
- ages, loses health and dies; dead biomass decomposes into nutrients and
  organic matter.

Species define their own tolerances, growth rate, water and nutrient demand,
shade and reproduction settings. Biomass and nutrients are bounded.

## Animals

Each animal has species, needs (hunger, energy, hydration, health), position,
behaviour, target and cooldowns. It:

- seeks food, water, habitat or rest according to its needs;
- moves one tile at a time toward a local target (no global pathfinding);
- feeds on vegetation, flowers, organic matter, aquatic food or prey;
- pollinates mature flowers;
- reproduces when healthy and resourced;
- dies from age, starvation, dehydration, stress or predation; carcasses return
  organic matter.

Population counts, entity counts and event history are capped.

## Randomness

World generation, environmental weather/events, vegetation and organisms each
have their own seeded generator state. Simulation randomness is stored with the
world and restored with snapshots and archives. Presentation randomness (for
example terrain speckles) is derived from coordinates and never consumes a
simulation generator.

## Reproducibility

Two runs with the same starting state, rules version, random state, command
order and completed tick count produce the same ecological state, including
across foreground simulation, offline catch-up at different batch sizes, and
experiment execution. Floating-point values are compared exactly within one
rules version; archives with a different rules version are rejected rather than
silently reinterpreted.

## Limits

- Grids are 24 × 24, 48 × 48 or 64 × 64 tiles.
- Vegetation is limited to one plant per tile plus bounded transient entities.
- Animals are capped at 160 living entities per world.
- Active environmental events are capped.
- Offline catch-up applies a maximum elapsed-time cap and runs in batches.

Natural local extinction is a valid outcome. It is not treated as an engine
failure unless state validation fails or a process produces invalid numbers.
