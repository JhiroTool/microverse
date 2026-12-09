import type { OrganismSpeciesId } from '@/domain/organisms/types';
import type { VegetationSpeciesId } from '@/domain/vegetation/types';

/**
 * Phase 08 analytics vocabulary.
 *
 * Every historical value in Microverse comes from one of these records. Units
 * are fixed here so charts, exports and summaries cannot silently disagree.
 */

export const ANALYTICS_SCHEMA_VERSION = 1;
export const ANALYTICS_RULES_VERSION = 1;

/** One observation every six simulated hours (36 ten-minute ticks). */
export const ANALYTICS_SAMPLE_INTERVAL_TICKS = 36;
export const ANALYTICS_SAMPLE_INTERVAL_HOURS = 6;

/** High-resolution samples cover the last 30 simulated days. */
export const ANALYTICS_RETENTION_DAYS = 30;
/** Daily aggregates cover 365 simulated days; older aggregates are pruned. */
export const ANALYTICS_DAILY_RETENTION_DAYS = 365;

export const ANALYTICS_EXPORT_MAX_BYTES = 5 * 1024 * 1024;
export const ANALYTICS_IMPORT_MAX_SAMPLES = 50_000;

export type SpeciesCategory = 'vegetation' | 'organism';

export type AnalyticsEventCategory = 'biological' | 'environment' | 'user' | 'world' | 'offline';

export type AnalyticsEventKind =
  | 'plant_birth'
  | 'plant_death'
  | 'plant_introduced'
  | 'plant_removed'
  | 'organism_birth'
  | 'organism_death'
  | 'organism_introduced'
  | 'organism_removed'
  | 'predation'
  | 'pollination'
  | 'vegetation_damage'
  | 'species_extinct'
  | 'rain_change'
  | 'weather_change'
  | 'season_change'
  | 'environmental_event_started'
  | 'environmental_event_ended'
  | 'temperature_change'
  | 'snapshot_created'
  | 'snapshot_restored'
  | 'offline_completed'
  | 'offline_interrupted'
  | 'offline_skipped'
  | 'history_purged';

export interface EnvironmentalMetrics {
  /** Simulated ambient temperature in °C. */
  temperatureC: number;
  /** Atmospheric humidity, 0–100 %. */
  humidityPct: number;
  /** Effective sunlight, 0–100 %. */
  sunlightPct: number;
  /** Rainfall intensity, 0–100 %. */
  rainfallPct: number;
  /** Tiles with water depth > 0 divided by all world tiles, 0–100 %. */
  waterCoveragePct: number;
  /** Mean water depth over all world tiles, 0–255 units. */
  meanWaterLevel: number;
  /** Mean soil moisture over all world tiles, 0–255 units. */
  meanSoilMoisture: number;
  /** Mean available soil nutrients over all world tiles, 0–255 units. */
  meanSoilNutrients: number;
  /** Mean organic matter over all world tiles, 0–255 units. */
  meanOrganicMatter: number;
  /** Optional Phase 09 observations; absent on older archives. */
  snowCoveragePct?: number;
  meanSnowLevel?: number;
  frozenWaterCoveragePct?: number;
  availableLiquidHabitatPct?: number;
  seasonId?: string;
  weather?: string;
  activeEvents?: number;
}

export interface VegetationMetrics {
  living: number;
  deadRecords: number;
  /** Living plants divided by all world tiles, 0–100 %. */
  coveragePct: number;
  speciesRichness: number;
  /** Mean living-plant health, 0–100 %; null when no plants are living. */
  averageHealthPct: number | null;
  /** Sum of living-plant biomass in plant biomass units. */
  totalBiomass: number;
  mature: number;
  /** Living plants with a positive consecutive stress counter. */
  stressed: number;
  populations: Partial<Record<VegetationSpeciesId, number>>;
}

export interface OrganismMetrics {
  living: number;
  speciesRichness: number;
  /** Mean living-organism health, 0–100 %; null when empty. */
  averageHealthPct: number | null;
  /** Mean energy, 0–100 %; null when empty. */
  averageEnergyPct: number | null;
  /** Mean hunger, 0–100 %; null when empty. */
  averageHungerPct: number | null;
  /** Organisms with hunger >= 75 %. */
  criticallyHungry: number;
  /** Organisms with a positive consecutive stress counter. */
  stressed: number;
  /** Living organisms younger than their species maturity age. */
  immature: number;
  populations: Partial<Record<OrganismSpeciesId, number>>;
}

export interface ResourceMetrics {
  /** Sum of per-tile floral nectar, 0–255 units per tile. */
  totalNectar: number;
  /** Sum of per-tile aquatic food, 0–255 units per tile. */
  totalAquaticFood: number;
  /** Sum of per-tile organic matter, 0–255 units per tile. */
  totalOrganicMatter: number;
  aquaticTiles: number;
  floweringPlants: number;
}

export interface WorldMetrics {
  tick: number;
  simulatedDay: number;
  simulatedHour: number;
  worldRevision: number;
  simulationRulesVersion: number;
  environmental: EnvironmentalMetrics;
  vegetation: VegetationMetrics;
  organisms: OrganismMetrics;
  resources: ResourceMetrics;
  vegetationSpeciesRichness: number;
  organismSpeciesRichness: number;
  combinedSpeciesRichness: number;
  /** Shannon index (natural logarithm) over living plant individuals. */
  shannonVegetation: number;
  /** Shannon index (natural logarithm) over living organism individuals. */
  shannonOrganisms: number;
}

export type EcologicalEventType =
  | 'organism_introduced'
  | 'organism_born'
  | 'organism_died'
  | 'species_extinct'
  | 'pollination'
  | 'vegetation_damage'
  | 'predation'
  | 'population_limit';

export interface SpeciesMetricValues {
  category: SpeciesCategory;
  speciesId: VegetationSpeciesId | OrganismSpeciesId;
  population: number;
  births: number;
  naturalDeaths: number;
  predationDeaths: number;
  introductions: number;
  removals: number;
  averageHealthPct: number | null;
  totalBiomass: number;
  /** Current dead records of this plant species; used for interval death deltas. */
  deadRecords: number;
}

export interface EventCountDraft {
  kind: AnalyticsEventKind;
  category: AnalyticsEventCategory;
  speciesId?: VegetationSpeciesId | OrganismSpeciesId;
  count: number;
  x?: number;
  y?: number;
  detail?: string;
}

export interface AnalyticsSampleDraft {
  tick: number;
  simulatedDay: number;
  worldRevision: number;
  metrics: WorldMetrics;
  species: SpeciesMetricValues[];
  events: EventCountDraft[];
}

export interface HistorySegment {
  id: string;
  worldId: string;
  startTick: number;
  endTick: number | null;
  reason: 'initial' | 'snapshot_restore' | 'rules_change' | 'manual_reset';
  createdAt: number;
  endedAt: number | null;
  isActive: boolean;
}

export interface AnalyticsSample {
  id: number;
  worldId: string;
  segmentId: string;
  tick: number;
  simulatedDay: number;
  worldRevision: number;
  capturedAt: number;
  metrics: WorldMetrics;
  species: SpeciesMetricValues[];
}

export interface SpeciesSample {
  segmentId: string;
  tick: number;
  category: SpeciesCategory;
  speciesId: VegetationSpeciesId | OrganismSpeciesId;
  population: number;
  births: number;
  naturalDeaths: number;
  predationDeaths: number;
  introductions: number;
  removals: number;
  averageHealthPct: number | null;
  totalBiomass: number;
  deadRecords: number;
}

export interface AnalyticsEvent {
  id: number;
  worldId: string;
  segmentId: string;
  tick: number;
  category: AnalyticsEventCategory;
  kind: AnalyticsEventKind;
  speciesId: string | null;
  count: number;
  x: number | null;
  y: number | null;
  detail: string | null;
  createdAt: number;
}

export interface MetricRange {
  min: number;
  max: number;
  mean: number;
  start: number;
  end: number;
  count: number;
}

export interface DailySpeciesAggregate {
  category: SpeciesCategory;
  speciesId: VegetationSpeciesId | OrganismSpeciesId;
  startPopulation: number;
  endPopulation: number;
  minPopulation: number;
  maxPopulation: number;
  births: number;
  naturalDeaths: number;
  predationDeaths: number;
  introductions: number;
  removals: number;
}

export interface DailyAggregate {
  worldId: string;
  segmentId: string;
  simulatedDay: number;
  startTick: number;
  endTick: number;
  sampleCount: number;
  metrics: WorldMetrics;
  ranges: Partial<Record<MetricId, MetricRange>>;
  species: DailySpeciesAggregate[];
  createdAt: number;
}

export type ProgressionStatus = 'completed' | 'partial' | 'interrupted' | 'skipped';

export interface OfflineEvolutionReport {
  id: string;
  worldId: string;
  realElapsedMs: number;
  eligibleElapsedMs: number;
  simulatedTicks: number;
  startTick: number;
  endTick: number;
  status: ProgressionStatus;
  summary: string;
  createdAt: number;
}

export interface MetricPoint {
  /** Simulated tick. */
  tick: number;
  /** Decimal simulated day, convenient for labels. */
  day: number;
  value: number;
}

export interface HistorySeries {
  points: MetricPoint[];
  /** True when the requested range starts before the earliest retained record. */
  truncated: boolean;
  source: 'samples' | 'daily' | 'mixed' | 'none';
}

export type MetricId =
  | 'temperature'
  | 'humidity'
  | 'sunlight'
  | 'rainfall'
  | 'waterCoverage'
  | 'waterLevel'
  | 'soilMoisture'
  | 'soilNutrients'
  | 'organicMatter'
  | 'plantPopulation'
  | 'organismPopulation'
  | 'plantHealth'
  | 'organismHealth'
  | 'plantBiomass'
  | 'nectar'
  | 'aquaticFood'
  | 'snowCoverage'
  | 'frozenWater'
  | 'liquidHabitat';

export interface MetricDefinition {
  id: MetricId;
  label: string;
  shortLabel: string;
  unit: string;
  group: 'environment' | 'life' | 'resources';
  /** Whether a bar chart can use a zero baseline. */
  zeroBased: boolean;
  description: string;
}

export const METRIC_DEFINITIONS: readonly MetricDefinition[] = [
  {
    id: 'temperature',
    label: 'Ambient temperature',
    shortLabel: 'Temperature',
    unit: '°C',
    group: 'environment',
    zeroBased: false,
    description: 'Simulated air temperature after daylight, rainfall and thermal inertia.',
  },
  {
    id: 'humidity',
    label: 'Atmospheric humidity',
    shortLabel: 'Humidity',
    unit: '%',
    group: 'environment',
    zeroBased: true,
    description: 'Normalized atmospheric humidity recorded after each completed tick.',
  },
  {
    id: 'sunlight',
    label: 'Effective sunlight',
    shortLabel: 'Sunlight',
    unit: '%',
    group: 'environment',
    zeroBased: true,
    description: 'Daylight intensity after the world sunlight modifier.',
  },
  {
    id: 'rainfall',
    label: 'Rainfall intensity',
    shortLabel: 'Rainfall',
    unit: '%',
    group: 'environment',
    zeroBased: true,
    description: 'Current rainfall intensity, not accumulated rainfall over the interval.',
  },
  {
    id: 'waterCoverage',
    label: 'Surface-water coverage',
    shortLabel: 'Water cover',
    unit: '%',
    group: 'environment',
    zeroBased: true,
    description: 'Share of all world tiles with water depth above zero.',
  },
  {
    id: 'waterLevel',
    label: 'Mean surface-water depth',
    shortLabel: 'Water depth',
    unit: 'depth units',
    group: 'environment',
    zeroBased: true,
    description: 'Water depth summed over every world tile and divided by all tiles.',
  },
  {
    id: 'soilMoisture',
    label: 'Mean soil moisture',
    shortLabel: 'Moisture',
    unit: '0–255',
    group: 'environment',
    zeroBased: true,
    description: 'Soil-moisture plane averaged over all world tiles.',
  },
  {
    id: 'soilNutrients',
    label: 'Mean available nutrients',
    shortLabel: 'Nutrients',
    unit: '0–255',
    group: 'resources',
    zeroBased: true,
    description: 'Available nutrient plane averaged over all world tiles.',
  },
  {
    id: 'organicMatter',
    label: 'Total organic matter',
    shortLabel: 'Organic matter',
    unit: 'tile units',
    group: 'resources',
    zeroBased: true,
    description: 'Organic-matter plane summed across all world tiles.',
  },
  {
    id: 'plantPopulation',
    label: 'Living vegetation',
    shortLabel: 'Plants',
    unit: 'plants',
    group: 'life',
    zeroBased: true,
    description: 'Living plant entities at the sample boundary.',
  },
  {
    id: 'organismPopulation',
    label: 'Living organisms',
    shortLabel: 'Organisms',
    unit: 'organisms',
    group: 'life',
    zeroBased: true,
    description: 'Living organism entities at the sample boundary.',
  },
  {
    id: 'plantHealth',
    label: 'Average plant health',
    shortLabel: 'Plant health',
    unit: '%',
    group: 'life',
    zeroBased: true,
    description: 'Mean health of living plants; unavailable when no plant is alive.',
  },
  {
    id: 'organismHealth',
    label: 'Average organism health',
    shortLabel: 'Organism health',
    unit: '%',
    group: 'life',
    zeroBased: true,
    description: 'Mean health of living organisms; unavailable when none is alive.',
  },
  {
    id: 'plantBiomass',
    label: 'Total plant biomass',
    shortLabel: 'Biomass',
    unit: 'biomass',
    group: 'life',
    zeroBased: true,
    description: 'Sum of living-plant biomass.',
  },
  {
    id: 'nectar',
    label: 'Available nectar',
    shortLabel: 'Nectar',
    unit: 'tile units',
    group: 'resources',
    zeroBased: true,
    description: 'Floral nectar summed across all world tiles.',
  },
  {
    id: 'aquaticFood',
    label: 'Aquatic food',
    shortLabel: 'Aquatic food',
    unit: 'tile units',
    group: 'resources',
    zeroBased: true,
    description: 'Simplified aquatic food summed across all world tiles.',
  },
  {
    id: 'snowCoverage',
    label: 'Snow coverage',
    shortLabel: 'Snow',
    unit: '%',
    group: 'environment',
    zeroBased: true,
    description: 'Share of tiles with accumulated snow; not applicable before snowfall.',
  },
  {
    id: 'frozenWater',
    label: 'Frozen-water coverage',
    shortLabel: 'Frozen water',
    unit: '%',
    group: 'environment',
    zeroBased: true,
    description: 'Share of tiles with frozen surface water. Liquid water is tracked separately.',
  },
  {
    id: 'liquidHabitat',
    label: 'Available liquid-water habitat',
    shortLabel: 'Liquid habitat',
    unit: '%',
    group: 'environment',
    zeroBased: true,
    description: 'Share of tiles with liquid water deep enough for simplified aquatic habitat.',
  },
] as const;

const METRIC_BY_ID = new Map<MetricId, MetricDefinition>(
  METRIC_DEFINITIONS.map((definition) => [definition.id, definition]),
);

export function getMetricDefinition(id: MetricId): MetricDefinition {
  const definition = METRIC_BY_ID.get(id);
  if (!definition) {
    throw new Error(`Unknown analytics metric: ${id}`);
  }
  return definition;
}

export function isMetricId(value: unknown): value is MetricId {
  return typeof value === 'string' && METRIC_BY_ID.has(value as MetricId);
}
