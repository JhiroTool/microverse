import { describe, expect, it } from 'vitest';

import {
  SPECIES_LIST,
  getSpecies,
} from '@/domain/vegetation/species';
import {
  createEmptyVegetation,
  refreshVegetationDerived,
  type VegetationEntity,
} from '@/domain/vegetation/types';
import { decodeVegetation, encodeVegetation } from '@/engine/vegetation/codec';
import { validateVegetation } from '@/domain/vegetation/validation';

const SIZE = 24;

function plant(speciesId: string, index: number): VegetationEntity {
  const definition = getSpecies(speciesId as VegetationEntity['speciesId']);
  return {
    id: index + 1,
    speciesId: definition.id,
    x: index % SIZE,
    y: Math.floor(index / SIZE),
    birthTick: 0,
    ageTicks: 200,
    stage: 'mature',
    growth: 0.8,
    health: 0.9,
    biomass: Math.round(definition.maxBiomass * 0.8),
    reproCooldownTicks: 0,
    stressTicks: 0,
    lastReproTick: null,
    pollinated: false,
    dead: false,
  };
}

describe('vegetation codec biome coverage', () => {
  it('round-trips every defined species, not only the temperate set', () => {
    const state = createEmptyVegetation(SIZE, SIZE, 123);
    state.initialized = true;
    state.entities = SPECIES_LIST.map((species, index) => plant(species.id, index));
    state.nextEntityId = state.entities.length + 1;
    refreshVegetationDerived(state);
    expect(validateVegetation(state)).toBeNull();

    const decoded = decodeVegetation(encodeVegetation(state), SIZE, SIZE);
    expect(decoded.entities.map((entity) => entity.speciesId)).toEqual(
      SPECIES_LIST.map((species) => species.id),
    );
    expect(decoded.stats.living).toBe(SPECIES_LIST.length);
  });

  it('keeps the original seven species indices stable', () => {
    expect(SPECIES_LIST.slice(0, 7).map((species) => species.id)).toEqual([
      'grass',
      'moss',
      'fern',
      'shrub',
      'wildflower',
      'deciduous_tree',
      'aquatic_plant',
    ]);
  });
});
