import type { Migration } from './migration';

/**
 * Phase 08: bounded ecosystem observation history.
 *
 * Samples are aggregates, not restorable snapshots. Every row belongs to both a
 * world and a history segment so a snapshot restore can start a new timeline
 * without overwriting observations from the earlier one.
 */
export const migration008: Migration = {
  version: 8,
  name: 'ecosystem_analytics',
  async up(database): Promise<void> {
    await database.execAsync(`
      CREATE TABLE IF NOT EXISTS history_segments (
        id          TEXT PRIMARY KEY NOT NULL,
        world_id    TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        start_tick  INTEGER NOT NULL,
        end_tick    INTEGER,
        reason      TEXT NOT NULL,
        created_at  INTEGER NOT NULL,
        ended_at    INTEGER,
        is_active   INTEGER NOT NULL DEFAULT 1
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_history_segments_one_active
        ON history_segments (world_id) WHERE is_active = 1;
      CREATE INDEX IF NOT EXISTS idx_history_segments_world
        ON history_segments (world_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS analytics_samples (
        id                    INTEGER PRIMARY KEY AUTOINCREMENT,
        world_id              TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        segment_id            TEXT NOT NULL REFERENCES history_segments(id) ON DELETE CASCADE,
        tick                  INTEGER NOT NULL,
        simulated_day         INTEGER NOT NULL,
        world_revision        INTEGER NOT NULL,
        rules_version         INTEGER NOT NULL,
        schema_version        INTEGER NOT NULL,
        temperature_c         REAL NOT NULL,
        humidity_pct          REAL NOT NULL,
        sunlight_pct          REAL NOT NULL,
        rainfall_pct          REAL NOT NULL,
        water_coverage_pct    REAL NOT NULL,
        mean_water_level      REAL NOT NULL,
        mean_moisture         REAL NOT NULL,
        mean_nutrients        REAL NOT NULL,
        total_organic         REAL NOT NULL,
        plant_living          INTEGER NOT NULL,
        plant_dead            INTEGER NOT NULL,
        plant_coverage_pct    REAL NOT NULL,
        plant_species         INTEGER NOT NULL,
        plant_health_pct      REAL,
        plant_biomass         REAL NOT NULL,
        mature_plants         INTEGER NOT NULL,
        stressed_plants       INTEGER NOT NULL,
        organism_living       INTEGER NOT NULL,
        organism_species      INTEGER NOT NULL,
        organism_health_pct   REAL,
        organism_energy_pct   REAL,
        organism_hunger_pct   REAL,
        hungry_organisms      INTEGER NOT NULL,
        stressed_organisms    INTEGER NOT NULL,
        immature_organisms    INTEGER NOT NULL,
        plant_richness        INTEGER NOT NULL,
        organism_richness     INTEGER NOT NULL,
        combined_richness     INTEGER NOT NULL,
        shannon_plants        REAL NOT NULL,
        shannon_organisms     REAL NOT NULL,
        total_nectar          REAL NOT NULL,
        total_aquatic_food    REAL NOT NULL,
        aquatic_tiles         INTEGER NOT NULL,
        flowering_plants      INTEGER NOT NULL,
        metrics_json          TEXT NOT NULL,
        created_at            INTEGER NOT NULL,
        UNIQUE (world_id, segment_id, tick)
      );

      CREATE INDEX IF NOT EXISTS idx_analytics_samples_world_tick
        ON analytics_samples (world_id, segment_id, tick);
      CREATE INDEX IF NOT EXISTS idx_analytics_samples_day
        ON analytics_samples (world_id, segment_id, simulated_day);

      CREATE TABLE IF NOT EXISTS species_metric_samples (
        world_id          TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        segment_id        TEXT NOT NULL REFERENCES history_segments(id) ON DELETE CASCADE,
        tick              INTEGER NOT NULL,
        category          TEXT NOT NULL,
        species_id        TEXT NOT NULL,
        population        INTEGER NOT NULL,
        births            INTEGER NOT NULL DEFAULT 0,
        natural_deaths    INTEGER NOT NULL DEFAULT 0,
        predation_deaths  INTEGER NOT NULL DEFAULT 0,
        introductions    INTEGER NOT NULL DEFAULT 0,
        removals          INTEGER NOT NULL DEFAULT 0,
        average_health_pct REAL,
        total_biomass     REAL NOT NULL DEFAULT 0,
        dead_records      INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (segment_id, tick, category, species_id)
      );

      CREATE INDEX IF NOT EXISTS idx_species_samples_world
        ON species_metric_samples (world_id, segment_id, species_id, tick);

      CREATE TABLE IF NOT EXISTS analytics_events (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        world_id    TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        segment_id  TEXT NOT NULL REFERENCES history_segments(id) ON DELETE CASCADE,
        tick        INTEGER NOT NULL,
        category    TEXT NOT NULL,
        kind        TEXT NOT NULL,
        species_id  TEXT,
        count       INTEGER NOT NULL DEFAULT 1,
        x           INTEGER,
        y           INTEGER,
        detail      TEXT,
        created_at  INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_analytics_events_world_tick
        ON analytics_events (world_id, segment_id, tick);
      CREATE INDEX IF NOT EXISTS idx_analytics_events_category
        ON analytics_events (world_id, segment_id, category, tick);

      CREATE TABLE IF NOT EXISTS analytics_daily (
        world_id       TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        segment_id     TEXT NOT NULL REFERENCES history_segments(id) ON DELETE CASCADE,
        simulated_day  INTEGER NOT NULL,
        start_tick     INTEGER NOT NULL,
        end_tick       INTEGER NOT NULL,
        sample_count   INTEGER NOT NULL,
        metrics_json   TEXT NOT NULL,
        ranges_json    TEXT NOT NULL,
        species_json   TEXT NOT NULL,
        created_at     INTEGER NOT NULL,
        PRIMARY KEY (segment_id, simulated_day)
      );

      CREATE INDEX IF NOT EXISTS idx_analytics_daily_world
        ON analytics_daily (world_id, segment_id, simulated_day);

      CREATE TABLE IF NOT EXISTS offline_evolution_reports (
        id                   TEXT PRIMARY KEY NOT NULL,
        world_id             TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        real_elapsed_ms      INTEGER NOT NULL,
        eligible_elapsed_ms  INTEGER NOT NULL,
        simulated_ticks      INTEGER NOT NULL,
        start_tick           INTEGER NOT NULL,
        end_tick             INTEGER NOT NULL,
        status               TEXT NOT NULL,
        summary              TEXT NOT NULL,
        created_at           INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_offline_reports_world
        ON offline_evolution_reports (world_id, created_at DESC);
    `);
  },
};
