import type { WorldMetrics } from '@/domain/analytics/types';
import type {
  ConditionDimension,
  StressObservation,
  TrendObservation,
} from '@/domain/observations/types';
import { getOrganismSpecies } from '@/domain/organisms/species';
import type { OrganismSpeciesId, OrganismState } from '@/domain/organisms/types';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import { getSpecies as getPlantSpecies } from '@/domain/vegetation/species';
import type { VegetationSpeciesId, VegetationState } from '@/domain/vegetation/types';
import { evaluateSuitability } from '@/engine/vegetation/suitability';
import { evaluateOrganismHabitat } from '@/engine/organisms/habitat';

function fixed(value: number, digits = 0): string {
  return value.toFixed(digits);
}

function plural(count: number, singular: string, pluralWord = `${singular}s`): string {
  return count === 1 ? singular : pluralWord;
}

function severityForAffected(affected: number, population: number): StressObservation['severity'] {
  if (population > 0 && affected >= population && population >= 5) {
    return 'critical';
  }
  if (population > 0 && affected / population >= 0.5) {
    return 'significant';
  }
  if (population > 0 && affected / population >= 0.2) {
    return 'emerging';
  }
  return 'informational';
}

interface StressGroup {
  count: number;
  species: Map<string, number>;
  x: number;
  y: number;
}

const PLANT_REASON_TEXT: Record<string, { label: string; overlay: StressObservation['overlay'] }> = {
  water: { label: 'low soil moisture', overlay: 'moisture' },
  flooding: { label: 'excess surface water', overlay: 'water' },
  cold: { label: 'temperatures below their modeled range', overlay: 'vegetation_health' },
  heat: { label: 'temperatures above their modeled range', overlay: 'vegetation_health' },
  sunlight: { label: 'insufficient effective sunlight', overlay: 'vegetation_health' },
  nutrients: { label: 'low available soil nutrients', overlay: 'nutrients' },
  terrain: { label: 'unsuitable terrain', overlay: 'vegetation_health' },
};

const ORGANISM_REASON_TEXT: Record<string, { label: string; overlay: StressObservation['overlay'] }> = {
  water: { label: 'low habitat moisture', overlay: 'moisture' },
  depth: { label: 'insufficient water depth', overlay: 'water' },
  flooding: { label: 'excess surface water', overlay: 'water' },
  cold: { label: 'temperatures below their modeled range', overlay: 'habitat' },
  heat: { label: 'temperatures above their modeled range', overlay: 'habitat' },
  habitat: { label: 'unsuitable habitat', overlay: 'habitat' },
};

function plantStress(
  grid: TerrainGrid,
  simulation: WorldSimulation,
  vegetation: VegetationState,
): StressObservation[] {
  const groups = new Map<string, StressGroup>();
  for (const entity of vegetation.entities) {
    if (entity.dead) {
      continue;
    }
    const definition = getPlantSpecies(entity.speciesId);
    const suitability = evaluateSuitability(entity, vegetation, grid, simulation, definition);
    for (const reason of suitability.reasons) {
      if (reason === 'aging') {
        continue;
      }
      let group = groups.get(reason);
      if (!group) {
        group = { count: 0, species: new Map(), x: entity.x, y: entity.y };
        groups.set(reason, group);
      }
      group.count += 1;
      group.species.set(entity.speciesId, (group.species.get(entity.speciesId) ?? 0) + 1);
    }
  }

  const observations: StressObservation[] = [];
  for (const [reason, group] of groups) {
    const text = PLANT_REASON_TEXT[reason];
    if (!text || group.count === 0) {
      continue;
    }
    const speciesList = [...group.species.keys()];
    const speciesText = speciesList
      .map((speciesId) => {
        const count = group.species.get(speciesId) ?? 0;
        return `${count} ${plural(count, getPlantSpecies(speciesId as VegetationSpeciesId).name.toLowerCase())}`;
      })
      .join(', ');
    observations.push({
      id: `plant-stress:${reason}`,
      severity: severityForAffected(group.count, vegetation.stats.living),
      category: 'vegetation',
      title: `${group.count} ${plural(group.count, 'plant')} ${group.count === 1 ? 'is' : 'are'} affected by ${text.label}`,
      detail: `${speciesText}. Calculated from current plant suitability rules.`,
      affectedCount: group.count,
      affectedSpecies: speciesList as VegetationSpeciesId[],
      metric: reason === 'nutrients' ? 'soilNutrients' : reason === 'water' ? 'soilMoisture' : undefined,
      x: group.x,
      y: group.y,
      overlay: text.overlay,
    });
  }
  return observations.sort((left, right) => right.affectedCount - left.affectedCount);
}

function organismStress(
  grid: TerrainGrid,
  simulation: WorldSimulation,
  organisms: OrganismState,
): StressObservation[] {
  const groups = new Map<string, StressGroup>();
  for (const entity of organisms.entities) {
    if (entity.dead) {
      continue;
    }
    const definition = getOrganismSpecies(entity.speciesId);
    const suitability = evaluateOrganismHabitat(
      definition,
      grid,
      entity.x,
      entity.y,
      simulation.temperature,
    );
    for (const reason of suitability.reasons) {
      let group = groups.get(reason);
      if (!group) {
        group = { count: 0, species: new Map(), x: entity.x, y: entity.y };
        groups.set(reason, group);
      }
      group.count += 1;
      group.species.set(entity.speciesId, (group.species.get(entity.speciesId) ?? 0) + 1);
    }
  }

  const observations: StressObservation[] = [];
  for (const [reason, group] of groups) {
    const text = ORGANISM_REASON_TEXT[reason];
    if (!text || group.count === 0) {
      continue;
    }
    const speciesList = [...group.species.keys()];
    const speciesText = speciesList
      .map((speciesId) => {
        const count = group.species.get(speciesId) ?? 0;
        const name = getOrganismSpecies(speciesId as OrganismSpeciesId).name.toLowerCase();
        return `${count} ${plural(count, name, name.endsWith('fish') ? name : `${name}s`)}`;
      })
      .join(', ');
    observations.push({
      id: `organism-stress:${reason}`,
      severity: severityForAffected(group.count, organisms.stats.living),
      category: 'organisms',
      title: `${group.count} ${plural(group.count, 'organism')} ${group.count === 1 ? 'is' : 'are'} affected by ${text.label}`,
      detail: `${speciesText}. Calculated from current habitat suitability rules.`,
      affectedCount: group.count,
      affectedSpecies: speciesList as OrganismSpeciesId[],
      metric: reason === 'depth' ? 'waterCoverage' : reason === 'water' ? 'soilMoisture' : undefined,
      x: group.x,
      y: group.y,
      overlay: text.overlay,
    });
  }
  return observations.sort((left, right) => right.affectedCount - left.affectedCount);
}

function resourceStress(metrics: WorldMetrics): StressObservation[] {
  const observations: StressObservation[] = [];
  const plants = metrics.vegetation.living;
  const aquaticOrganisms = metrics.organisms.populations.fish ?? 0;

  if (plants > 0 && metrics.environmental.meanSoilMoisture < 60) {
    observations.push({
      id: 'resource:very-dry',
      severity: 'significant',
      category: 'water',
      title: 'Mean soil moisture is in the very-dry range',
      detail: `The world average is ${fixed(metrics.environmental.meanSoilMoisture)} of 255; the very-dry threshold is 60. This is a world-average observation, not a count of individually stressed plants.`,
      affectedCount: 0,
      affectedSpecies: [],
      metric: 'soilMoisture',
      overlay: 'moisture',
    });
  } else if (plants > 0 && metrics.environmental.meanSoilMoisture < 105) {
    observations.push({
      id: 'resource:dry',
      severity: 'emerging',
      category: 'water',
      title: 'Mean soil moisture is in the dry range',
      detail: `The world average is ${fixed(metrics.environmental.meanSoilMoisture)} of 255; the dry threshold is 105. This is a world-average observation, not a count of individually stressed plants.`,
      affectedCount: 0,
      affectedSpecies: [],
      metric: 'soilMoisture',
      overlay: 'moisture',
    });
  }

  if (plants > 0 && metrics.environmental.meanSoilNutrients < 35) {
    observations.push({
      id: 'resource:nutrients',
      severity: 'significant',
      category: 'nutrients',
      title: 'Available soil nutrients are low',
      detail: `The world average is ${fixed(metrics.environmental.meanSoilNutrients)} of 255. This is a world-average observation, not a count of individually stressed plants.`,
      affectedCount: 0,
      affectedSpecies: [],
      metric: 'soilNutrients',
      overlay: 'nutrients',
    });
  }

  if (aquaticOrganisms > 0 && metrics.environmental.waterCoveragePct < 1) {
    observations.push({
      id: 'resource:no-water',
      severity: 'critical',
      category: 'water',
      title: 'Aquatic organisms have no surface water',
      detail: `${aquaticOrganisms} aquatic ${plural(aquaticOrganisms, 'organism')} remain in a world with less than 1% water coverage.`,
      affectedCount: aquaticOrganisms,
      affectedSpecies: ['fish'],
      metric: 'waterCoverage',
      overlay: 'water',
    });
  }

  if (metrics.organisms.living > 0 && metrics.organisms.criticallyHungry > 0) {
    observations.push({
      id: 'resource:hunger',
      severity:
        metrics.organisms.criticallyHungry >= metrics.organisms.living * 0.5
          ? 'significant'
          : 'emerging',
      category: 'resources',
      title: `${metrics.organisms.criticallyHungry} ${plural(metrics.organisms.criticallyHungry, 'organism')} critically hungry`,
      detail: 'Critical hunger means hunger is at or above 75% of the modeled maximum.',
      affectedCount: metrics.organisms.criticallyHungry,
      affectedSpecies: [],
    });
  }

  if (plants === 0 && metrics.organisms.living === 0) {
    observations.push({
      id: 'state:empty',
      severity: 'informational',
      category: 'biodiversity',
      title: 'This world currently has no living organisms',
      detail: 'An empty or intentionally minimal world is a valid sandbox state; no condition penalty is applied.',
      affectedCount: 0,
      affectedSpecies: [],
    });
  }

  return observations;
}

export function buildStressObservations(input: {
  grid: TerrainGrid;
  simulation: WorldSimulation;
  vegetation: VegetationState;
  organisms: OrganismState;
  metrics: WorldMetrics;
}): StressObservation[] {
  const all = [
    ...resourceStress(input.metrics),
    ...plantStress(input.grid, input.simulation, input.vegetation),
    ...organismStress(input.grid, input.simulation, input.organisms),
  ];
  const rank: Record<StressObservation['severity'], number> = {
    critical: 4,
    significant: 3,
    emerging: 2,
    informational: 1,
  };
  return all
    .sort((left, right) => rank[right.severity] - rank[left.severity] || right.affectedCount - left.affectedCount)
    .slice(0, 8);
}

function trendWord(start: number, end: number, epsilon: number): string {
  if (Math.abs(end - start) <= epsilon) {
    return 'stable';
  }
  return end > start ? 'increasing' : 'decreasing';
}

export function buildTrendObservations(
  previous: WorldMetrics | null,
  current: WorldMetrics,
): TrendObservation[] {
  if (!previous) {
    return [];
  }
  const observations: TrendObservation[] = [];
  const plantDelta = current.vegetation.living - previous.vegetation.living;
  if (Math.abs(plantDelta) >= 3) {
    observations.push({
      id: 'trend:plants',
      severity:
        Math.abs(plantDelta) >= Math.max(10, previous.vegetation.living * 0.3)
          ? 'significant'
          : 'emerging',
      title: `Vegetation is ${trendWord(previous.vegetation.living, current.vegetation.living, 0)}`,
      detail: `Living plants changed from ${previous.vegetation.living} to ${current.vegetation.living} (${plantDelta > 0 ? '+' : ''}${plantDelta}).`,
      metric: 'plantPopulation',
    });
  }
  const organismDelta = current.organisms.living - previous.organisms.living;
  if (Math.abs(organismDelta) >= 2) {
    observations.push({
      id: 'trend:organisms',
      severity:
        Math.abs(organismDelta) >= Math.max(5, previous.organisms.living * 0.3)
          ? 'significant'
          : 'emerging',
      title: `Organism population is ${trendWord(previous.organisms.living, current.organisms.living, 0)}`,
      detail: `Living organisms changed from ${previous.organisms.living} to ${current.organisms.living} (${organismDelta > 0 ? '+' : ''}${organismDelta}).`,
      metric: 'organismPopulation',
    });
  }
  const waterDelta =
    current.environmental.waterCoveragePct - previous.environmental.waterCoveragePct;
  if (Math.abs(waterDelta) >= 2) {
    observations.push({
      id: 'trend:water',
      severity: Math.abs(waterDelta) >= 8 ? 'significant' : 'emerging',
      title: `Surface-water coverage is ${trendWord(previous.environmental.waterCoveragePct, current.environmental.waterCoveragePct, 0)}`,
      detail: `Coverage changed from ${fixed(previous.environmental.waterCoveragePct, 1)}% to ${fixed(current.environmental.waterCoveragePct, 1)}% of all tiles.`,
      metric: 'waterCoverage',
    });
  }
  const temperatureDelta =
    current.environmental.temperatureC - previous.environmental.temperatureC;
  if (Math.abs(temperatureDelta) >= 3) {
    observations.push({
      id: 'trend:temperature',
      severity: Math.abs(temperatureDelta) >= 6 ? 'significant' : 'emerging',
      title: `Ambient temperature is ${trendWord(previous.environmental.temperatureC, current.environmental.temperatureC, 0)}`,
      detail: `The sampled value changed from ${fixed(previous.environmental.temperatureC, 1)} °C to ${fixed(current.environmental.temperatureC, 1)} °C.`,
      metric: 'temperature',
    });
  }
  const snowDelta =
    (current.environmental.snowCoveragePct ?? 0) - (previous.environmental.snowCoveragePct ?? 0);
  if (Math.abs(snowDelta) >= 3) {
    observations.push({
      id: 'trend:snow',
      severity: Math.abs(snowDelta) >= 15 ? 'significant' : 'emerging',
      title: `Snow coverage is ${trendWord(previous.environmental.snowCoveragePct ?? 0, current.environmental.snowCoveragePct ?? 0, 0)}`,
      detail: `Snow-covered tiles changed from ${fixed(previous.environmental.snowCoveragePct ?? 0, 1)}% to ${fixed(current.environmental.snowCoveragePct ?? 0, 1)}% of the world while the sampled temperature was ${fixed(current.environmental.temperatureC, 1)} °C. Accumulation and melt follow the modeled temperature and snowfall rules.`,
      metric: 'snowCoverage',
    });
  }
  const liquidDelta =
    (current.environmental.availableLiquidHabitatPct ?? 0) -
    (previous.environmental.availableLiquidHabitatPct ?? 0);
  if (liquidDelta <= -2 && (current.environmental.frozenWaterCoveragePct ?? 0) > 0) {
    observations.push({
      id: 'trend:liquid-habitat',
      severity: liquidDelta <= -8 ? 'significant' : 'emerging',
      title: 'Available liquid-water habitat decreased as surface water froze',
      detail: `Liquid habitat changed from ${fixed(previous.environmental.availableLiquidHabitatPct ?? 0, 1)}% to ${fixed(current.environmental.availableLiquidHabitatPct ?? 0, 1)}% of tiles while frozen-water coverage reached ${fixed(current.environmental.frozenWaterCoveragePct ?? 0, 1)}%.`,
      metric: 'liquidHabitat',
    });
  }
  const nutrientDelta =
    current.environmental.meanSoilNutrients - previous.environmental.meanSoilNutrients;
  const biomassDelta = current.vegetation.totalBiomass - previous.vegetation.totalBiomass;
  if (nutrientDelta < -3 && biomassDelta > 0) {
    observations.push({
      id: 'trend:nutrient-biomass',
      severity: 'informational',
      title: 'Nutrients declined while plant biomass increased',
      detail: `Mean available nutrients changed by ${fixed(nutrientDelta, 1)} while total plant biomass changed by +${fixed(biomassDelta, 0)}. These are observed together over the interval; the samples alone do not establish the amount attributable to plant uptake.`,
      metric: 'soilNutrients',
    });
  }
  return observations;
}

export function buildConditionDimensions(metrics: WorldMetrics): ConditionDimension[] {
  const dimensions: ConditionDimension[] = [];
  const moisture = metrics.environmental.meanSoilMoisture;
  const nutrients = metrics.environmental.meanSoilNutrients;
  const water = metrics.environmental.waterCoveragePct;
  const resourceDetails = [
    `Surface water: ${fixed(water, 1)}% of tiles`,
    `Mean soil moisture: ${fixed(moisture)} / 255`,
    `Mean available nutrients: ${fixed(nutrients)} / 255`,
  ];
  let resourceStatus: ConditionDimension['status'] = 'good';
  if (metrics.vegetation.living > 0 && (moisture < 60 || nutrients < 35)) {
    resourceStatus = 'stress';
  } else if (metrics.vegetation.living > 0 && (moisture < 105 || nutrients < 70)) {
    resourceStatus = 'watch';
  } else if (metrics.organisms.living === 0 && metrics.vegetation.living === 0) {
    resourceStatus = 'neutral';
  }
  dimensions.push({
    id: 'resources',
    label: 'Resource availability',
    status: resourceStatus,
    summary:
      resourceStatus === 'stress'
        ? 'At least one measured resource is below its modeled stress threshold.'
        : resourceStatus === 'watch'
          ? 'At least one measured resource is in the reduced range.'
          : resourceStatus === 'neutral'
            ? 'Resources are measured; no living organisms are currently consuming them.'
            : 'Measured water, moisture and nutrient values are above their reduced thresholds.',
    details: resourceDetails,
  });

  if (metrics.vegetation.living === 0) {
    dimensions.push({
      id: 'vegetation',
      label: 'Vegetation condition',
      status: 'not_applicable',
      summary: 'No living vegetation is present.',
      details: ['Average plant health is not applicable without living plants.'],
    });
  } else {
    const health = metrics.vegetation.averageHealthPct ?? 0;
    const stressedShare = metrics.vegetation.stressed / metrics.vegetation.living;
    dimensions.push({
      id: 'vegetation',
      label: 'Vegetation condition',
      status:
        health < 50 || stressedShare >= 0.5
          ? 'stress'
          : health < 70 || stressedShare >= 0.2
            ? 'watch'
            : 'good',
      summary: `${fixed(health)}% average health across ${metrics.vegetation.living} living ${plural(metrics.vegetation.living, 'plant')}.`,
      details: [
        `${metrics.vegetation.stressed} living plants currently have a positive stress counter`,
        `${metrics.vegetation.mature} of ${metrics.vegetation.living} are at or beyond mature growth`,
        `${fixed(metrics.vegetation.coveragePct, 1)}% of all world tiles contain a living plant`,
      ],
    });
  }

  if (metrics.organisms.living === 0) {
    dimensions.push({
      id: 'organisms',
      label: 'Organism condition',
      status: 'not_applicable',
      summary: 'No living organisms are present.',
      details: ['Average organism health is not applicable without living organisms.'],
    });
  } else {
    const health = metrics.organisms.averageHealthPct ?? 0;
    const hungryShare = metrics.organisms.criticallyHungry / metrics.organisms.living;
    dimensions.push({
      id: 'organisms',
      label: 'Organism condition',
      status:
        health < 50 || hungryShare >= 0.4
          ? 'stress'
          : health < 70 || hungryShare >= 0.15 || metrics.organisms.stressed > 0
            ? 'watch'
            : 'good',
      summary: `${fixed(health)}% average health across ${metrics.organisms.living} living ${plural(metrics.organisms.living, 'organism')}.`,
      details: [
        `${fixed(metrics.organisms.averageEnergyPct ?? 0)}% average energy`,
        `${metrics.organisms.criticallyHungry} critically hungry`,
        `${metrics.organisms.immature} immature`,
      ],
    });
  }

  const season = metrics.environmental.seasonId;
  const weather = metrics.environmental.weather;
  const snow = metrics.environmental.snowCoveragePct ?? 0;
  const frozen = metrics.environmental.frozenWaterCoveragePct ?? 0;
  const liquidHabitat = metrics.environmental.availableLiquidHabitatPct;
  dimensions.push({
    id: 'environment',
    label: 'Environmental conditions',
    status:
      snow > 0 || frozen > 0
        ? 'watch'
        : season || weather
          ? 'neutral'
          : 'not_applicable',
    summary:
      season || weather
        ? `${season ? `Season ${season}` : 'Season not recorded'}${weather ? `, weather ${weather.replace(/_/g, ' ')}` : ''}.`
        : 'This world has no recorded environmental simulation state.',
    details: [
      `Snow coverage: ${fixed(snow, 1)}% of tiles`,
      `Frozen-water coverage: ${fixed(frozen, 1)}% of tiles`,
      liquidHabitat === undefined
        ? 'Available liquid-water habitat was not recorded in this sample.'
        : `Available liquid-water habitat: ${fixed(liquidHabitat, 1)}% of tiles`,
      'These are observations of the current modeled state, not proof that a single event caused any population change.',
    ],
  });

  const richness = metrics.combinedSpeciesRichness;
  dimensions.push({
    id: 'biodiversity',
    label: 'Biodiversity',
    status: richness === 0 ? 'not_applicable' : 'neutral',
    summary:
      richness === 0
        ? 'No species are currently represented.'
        : `${richness} species represented: ${metrics.vegetationSpeciesRichness} plant and ${metrics.organismSpeciesRichness} organism.`,
    details: [
      `Shannon index (natural log), plants: ${fixed(metrics.shannonVegetation, 2)}`,
      `Shannon index (natural log), organisms: ${fixed(metrics.shannonOrganisms, 2)}`,
      'Richness counts distinct living species, not individuals. A low-richness creative world is not treated as a failure.',
    ],
  });

  return dimensions;
}
