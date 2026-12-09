import {
  ANALYTICS_DAILY_RETENTION_DAYS,
  ANALYTICS_RETENTION_DAYS,
  ANALYTICS_SAMPLE_INTERVAL_TICKS,
  METRIC_DEFINITIONS,
  type AnalyticsEvent,
  type AnalyticsSample,
  type DailyAggregate,
  type HistorySegment,
  type MetricId,
  type SpeciesSample,
} from '@/domain/analytics/types';
import { ORGANISM_SPECIES_LIST } from '@/domain/organisms/species';
import { TICKS_PER_DAY, TICKS_PER_HOUR } from '@/domain/simulation/constants';
import { SPECIES_LIST } from '@/domain/vegetation/species';
import type { World } from '@/domain/world/types';

/** Pure, database-free observation report formatting. */

export interface ExportData {
  world: World;
  segment: HistorySegment;
  fromTick: number;
  toTick: number;
  samples: AnalyticsSample[];
  daily: DailyAggregate[];
  species: (SpeciesSample & { tick: number })[];
  events: AnalyticsEvent[];
}

function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvRow(values: (string | number | null | undefined)[]): string {
  return values.map(csvCell).join(',');
}

const SPECIES_COLUMNS = [
  ...SPECIES_LIST.map((species) => ({ id: species.id, label: `plant_${species.id}` })),
  ...ORGANISM_SPECIES_LIST.map((species) => ({ id: species.id, label: `organism_${species.id}` })),
];

export function buildObservationCsv(data: ExportData): string {
  const header = csvRow([
    'record_type',
    'simulated_tick',
    'simulated_day',
    'tick_minutes',
    'aggregation',
    'temperature_c',
    'humidity_pct',
    'sunlight_pct',
    'rainfall_pct',
    'water_coverage_pct',
    'mean_water_level',
    'mean_soil_moisture',
    'mean_soil_nutrients',
    'total_organic_matter',
    'living_plants',
    'plant_coverage_pct',
    'plant_species_richness',
    'plant_health_pct',
    'plant_biomass',
    'living_organisms',
    'organism_species_richness',
    'organism_health_pct',
    'organism_energy_pct',
    'organism_hunger_pct',
    'combined_species_richness',
    'total_nectar',
    'total_aquatic_food',
    ...SPECIES_COLUMNS.map((species) => species.label),
    'recorded_plant_births',
    'recorded_plant_deaths',
    'recorded_organism_births',
    'recorded_natural_deaths',
    'recorded_predation_deaths',
    'recorded_introductions',
    'recorded_removals',
  ]);
  const lines = [header];
  const speciesByTick = new Map<number, (SpeciesSample & { tick: number })[]>();
  for (const entry of data.species) {
    const list = speciesByTick.get(entry.tick);
    if (list) {
      list.push(entry);
    } else {
      speciesByTick.set(entry.tick, [entry]);
    }
  }

  const speciesValues = (metrics: AnalyticsSample['metrics']) =>
    SPECIES_COLUMNS.map((species) => {
      const plant = metrics.vegetation.populations[
        species.id as keyof typeof metrics.vegetation.populations
      ];
      const organism = metrics.organisms.populations[
        species.id as keyof typeof metrics.organisms.populations
      ];
      return typeof plant === 'number' ? plant : typeof organism === 'number' ? organism : 0;
    });

  for (const sample of data.samples) {
    const entries = speciesByTick.get(sample.tick) ?? [];
    const totals = entries.reduce(
      (accumulator, entry) => ({
        plantBirths: accumulator.plantBirths + (entry.category === 'vegetation' ? entry.births : 0),
        plantDeaths:
          accumulator.plantDeaths +
          (entry.category === 'vegetation' ? entry.naturalDeaths : 0),
        organismBirths:
          accumulator.organismBirths + (entry.category === 'organism' ? entry.births : 0),
        naturalDeaths:
          accumulator.naturalDeaths +
          (entry.category === 'organism' ? entry.naturalDeaths : 0),
        predationDeaths:
          accumulator.predationDeaths +
          (entry.category === 'organism' ? entry.predationDeaths : 0),
        introductions: accumulator.introductions + entry.introductions,
        removals: accumulator.removals + entry.removals,
      }),
      {
        plantBirths: 0,
        plantDeaths: 0,
        organismBirths: 0,
        naturalDeaths: 0,
        predationDeaths: 0,
        introductions: 0,
        removals: 0,
      },
    );
    const metrics = sample.metrics;
    lines.push(
      csvRow([
        'sample',
        sample.tick,
        sample.simulatedDay,
        TICKS_PER_HOUR * 6 * 10,
        'six_hour_sample',
        metrics.environmental.temperatureC,
        metrics.environmental.humidityPct,
        metrics.environmental.sunlightPct,
        metrics.environmental.rainfallPct,
        metrics.environmental.waterCoveragePct,
        metrics.environmental.meanWaterLevel,
        metrics.environmental.meanSoilMoisture,
        metrics.environmental.meanSoilNutrients,
        metrics.resources.totalOrganicMatter,
        metrics.vegetation.living,
        metrics.vegetation.coveragePct,
        metrics.vegetation.speciesRichness,
        metrics.vegetation.averageHealthPct,
        metrics.vegetation.totalBiomass,
        metrics.organisms.living,
        metrics.organisms.speciesRichness,
        metrics.organisms.averageHealthPct,
        metrics.organisms.averageEnergyPct,
        metrics.organisms.averageHungerPct,
        metrics.combinedSpeciesRichness,
        metrics.resources.totalNectar,
        metrics.resources.totalAquaticFood,
        ...speciesValues(metrics),
        totals.plantBirths,
        totals.plantDeaths,
        totals.organismBirths,
        totals.naturalDeaths,
        totals.predationDeaths,
        totals.introductions,
        totals.removals,
      ]),
    );
  }

  for (const aggregate of data.daily) {
    const means = aggregate.ranges;
    const valueOf = (metric: MetricId) => means[metric]?.mean ?? null;
    const metrics = aggregate.metrics;
    lines.push(
      csvRow([
        'daily_aggregate',
        aggregate.endTick,
        aggregate.simulatedDay,
        TICKS_PER_DAY * 10,
        'daily_mean_population_end',
        valueOf('temperature'),
        valueOf('humidity'),
        valueOf('sunlight'),
        valueOf('rainfall'),
        valueOf('waterCoverage'),
        valueOf('waterLevel'),
        valueOf('soilMoisture'),
        valueOf('soilNutrients'),
        valueOf('organicMatter'),
        metrics.vegetation.living,
        metrics.vegetation.coveragePct,
        metrics.vegetation.speciesRichness,
        metrics.vegetation.averageHealthPct,
        metrics.vegetation.totalBiomass,
        metrics.organisms.living,
        metrics.organisms.speciesRichness,
        metrics.organisms.averageHealthPct,
        metrics.organisms.averageEnergyPct,
        metrics.organisms.averageHungerPct,
        metrics.combinedSpeciesRichness,
        metrics.resources.totalNectar,
        metrics.resources.totalAquaticFood,
        ...speciesValues(metrics),
        '',
        '',
        '',
        '',
        '',
        '',
        '',
      ]),
    );
  }
  return `${lines.join('\n')}\n`;
}

export function buildObservationJson(data: ExportData): string {
  return JSON.stringify(
    {
      format: 'microverse-observations',
      version: 1,
      exportedAt: new Date().toISOString(),
      world: {
        id: data.world.id,
        name: data.world.name,
        biomeId: data.world.biomeId,
        width: data.world.width,
        height: data.world.height,
      },
      historySegment: {
        id: data.segment.id,
        startTick: data.segment.startTick,
        endTick: data.segment.endTick,
        reason: data.segment.reason,
      },
      range: {
        fromTick: data.fromTick,
        toTick: data.toTick,
        tickMinutes: 10,
        sampleIntervalTicks: ANALYTICS_SAMPLE_INTERVAL_TICKS,
        highResolutionDays: ANALYTICS_RETENTION_DAYS,
        dailyDays: ANALYTICS_DAILY_RETENTION_DAYS,
      },
      metricDefinitions: METRIC_DEFINITIONS,
      samples: data.samples.map((sample) => ({
        tick: sample.tick,
        simulatedDay: sample.simulatedDay,
        worldRevision: sample.worldRevision,
        capturedAt: sample.capturedAt,
        metrics: sample.metrics,
      })),
      dailyAggregates: data.daily,
      speciesSamples: data.species,
      events: data.events,
      notes: [
        'Samples are aggregates of actual Microverse simulation state.',
        'Daily records store ending metrics and per-metric min/max/mean/start/end ranges.',
        'Missing intervals are not interpolated.',
      ],
    },
    null,
    2,
  );
}
