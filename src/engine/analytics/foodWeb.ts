import type { WorldMetrics } from '@/domain/analytics/types';
import type {
  FoodWebEdge,
  FoodWebGraph,
  FoodWebNode,
  FoodWebRelationship,
  RelationshipActivity,
} from '@/domain/observations/types';
import { ORGANISM_SPECIES_LIST } from '@/domain/organisms/species';
import { producesNectar, SPECIES_LIST } from '@/domain/vegetation/species';

/** Deterministic food web derived from the same species definitions the engine uses. */

function value(value: number, unit: string, digits = 0): string {
  return `${value.toFixed(digits)} ${unit}`.trim();
}

export function buildFoodWeb(
  metrics: WorldMetrics,
  includeAbsent = false,
): FoodWebGraph {
  const nodes: FoodWebNode[] = [];
  const columns = { resources: [] as string[], vegetation: [] as string[], organisms: [] as string[] };

  const resource = (
    id: string,
    label: string,
    valueLabel: string,
    color: string,
  ) => {
    nodes.push({
      id: `resource:${id}`,
      label,
      kind: 'resource',
      role: 'resource',
      present: true,
      population: null,
      valueLabel,
      color,
    });
    columns.resources.push(`resource:${id}`);
  };

  resource('sunlight', 'Sunlight', value(metrics.environmental.sunlightPct, '%'), '#C9A75E');
  resource('moisture', 'Soil moisture', value(metrics.environmental.meanSoilMoisture, '/255'), '#6E9AA6');
  resource('nutrients', 'Soil nutrients', value(metrics.environmental.meanSoilNutrients, '/255'), '#8A7658');
  resource(
    'water',
    'Surface water',
    value(metrics.environmental.waterCoveragePct, '% cover', 1),
    '#5B8FA3',
  );
  resource('nectar', 'Nectar', value(metrics.resources.totalNectar, 'units'), '#D8C07A');
  resource(
    'aquaticFood',
    'Aquatic food',
    value(metrics.resources.totalAquaticFood, 'units'),
    '#6F9A8D',
  );
  resource(
    'organic',
    'Organic matter',
    value(metrics.resources.totalOrganicMatter, 'units'),
    '#9B7B62',
  );

  for (const definition of SPECIES_LIST) {
    const population = metrics.vegetation.populations[definition.id] ?? 0;
    const present = population > 0;
    if (!present && !includeAbsent) {
      continue;
    }
    const id = `plant:${definition.id}`;
    nodes.push({
      id,
      label: definition.name,
      kind: 'vegetation',
      role: definition.category,
      present,
      population,
      valueLabel: present ? `${population} living` : 'Absent',
      color: definition.visual.color,
    });
    columns.vegetation.push(id);
  }

  for (const definition of ORGANISM_SPECIES_LIST) {
    const population = metrics.organisms.populations[definition.id] ?? 0;
    const present = population > 0;
    if (!present && !includeAbsent) {
      continue;
    }
    const id = `organism:${definition.id}`;
    nodes.push({
      id,
      label: definition.name,
      kind: 'organism',
      role: definition.role,
      present,
      population: population,
      valueLabel: present ? `${population} living` : 'Absent',
      color: definition.visual.color,
    });
    columns.organisms.push(id);
  }

  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges: FoodWebEdge[] = [];
  const add = (
    from: string,
    to: string,
    relationship: FoodWebRelationship,
    label: string,
  ) => {
    if (!nodeIds.has(from) || !nodeIds.has(to)) {
      return;
    }
    edges.push({
      id: `${from}->${to}:${relationship}`,
      from,
      to,
      relationship,
      label,
      activity: null,
    });
  };

  for (const definition of SPECIES_LIST) {
    const plantId = `plant:${definition.id}`;
    if (!nodeIds.has(plantId)) {
      continue;
    }
    add('resource:sunlight', plantId, 'provides', 'light');
    add('resource:moisture', plantId, 'habitat', 'soil moisture');
    add('resource:nutrients', plantId, 'provides', 'nutrients');
    if (definition.aquatic) {
      add('resource:water', plantId, 'habitat', 'aquatic habitat');
      add(plantId, 'resource:aquaticFood', 'produces', 'aquatic food');
    }
    add(plantId, 'resource:organic', 'produces', 'litter');
    if (producesNectar(definition)) {
      add(plantId, 'resource:nectar', 'produces', 'nectar');
    }
  }

  add('resource:organic', 'resource:nutrients', 'recycles', 'decomposition');

  for (const definition of ORGANISM_SPECIES_LIST) {
    const organismId = `organism:${definition.id}`;
    if (!nodeIds.has(organismId)) {
      continue;
    }
    if (definition.foods.nectar) {
      add('resource:nectar', organismId, 'consumes', 'nectar');
      for (const flower of SPECIES_LIST.filter(producesNectar)) {
        add(
          `organism:${definition.id}`,
          `plant:${flower.id}`,
          'pollinates',
          'pollination visits',
        );
      }
    }
    if (definition.foods.organic) {
      add('resource:organic', organismId, 'consumes', 'organic matter');
    }
    if (definition.foods.aquaticFood) {
      add('resource:aquaticFood', organismId, 'consumes', 'aquatic food');
    }
    for (const plant of definition.foods.vegetation) {
      add(`plant:${plant}`, organismId, 'consumes', 'grazes');
    }
    for (const prey of definition.foods.prey) {
      add(`organism:${prey}`, organismId, 'consumes', 'prey');
    }
    if (definition.habitat === 'aquatic' || definition.habitat === 'amphibious') {
      add('resource:water', organismId, 'habitat', 'water habitat');
    }
  }

  return { nodes, edges, columns };
}

export function relationshipActivityNote(activity: RelationshipActivity): string {
  const parts: string[] = [];
  if (activity.pollination > 0) {
    parts.push(`${activity.pollination} pollination ${activity.pollination === 1 ? 'visit' : 'visits'}`);
  }
  if (activity.predation > 0) {
    parts.push(`${activity.predation} predation ${activity.predation === 1 ? 'event' : 'events'}`);
  }
  if (activity.vegetationDamage > 0) {
    parts.push(`${activity.vegetationDamage} grazing ${activity.vegetationDamage === 1 ? 'event' : 'events'}`);
  }
  return parts.length > 0
    ? `Recent recorded activity: ${parts.join(' · ')}.`
    : 'No relationship activity was recorded in the latest sample interval.';
}
