import { describe, expect, it, vi } from 'vitest';

import { createEmptyOrganisms } from '@/domain/organisms/types';
import { getSimulationRules } from '@/domain/simulation/rules';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { createInitialVegetation } from '@/engine/vegetation/initialize';
import { generateTerrain } from '@/engine/generation/generateTerrain';
import {
  ArchiveError,
  buildWorldArchive,
  decodeWorldArchive,
} from '@/services/worldArchiveService';

vi.mock('@/database/client', () => ({
  getDatabase: async () => {
    throw new Error('Database is not used by archive validation tests.');
  },
}));

const SIZE = 24;

function desertArchive(temperature: number) {
  const { grid } = generateTerrain({
    seed: 7,
    width: SIZE,
    height: SIZE,
    biomeId: 'desert',
    waterCoveragePercent: 4,
    vegetationDensityPercent: 10,
    humidityPercent: 24,
    temperatureCelsius: 32,
  });
  const simulation = {
    ...createInitialSimulation({
      seed: 7,
      initialTemperature: 32,
      initialHumidity: 24,
      biomeId: 'desert',
    }),
    biomeId: 'desert' as const,
    temperature,
  };
  const vegetation = createInitialVegetation({
    grid,
    simulation,
    densityPercent: 10,
    seed: 7,
  });
  const organisms = createEmptyOrganisms(SIZE, SIZE, 7);
  organisms.initialized = true;
  organisms.revision = 1;
  return buildWorldArchive(
    {
      name: 'Desert rules',
      biomeId: 'desert',
      seed: 7,
      width: SIZE,
      height: SIZE,
      initialTemperature: 32,
      initialHumidity: 24,
      initialWaterCoverage: 4,
      initialVegetationDensity: 10,
      initialBiodiversity: 'none',
    },
    grid,
    simulation,
    vegetation,
    organisms,
    {
      generationVersion: 1,
      terrainRevision: 1,
      preview: null,
      previewRevision: 1,
      generatedAt: 1,
    },
  );
}

describe('archive validation uses the archived biome rules', () => {
  it('accepts a desert temperature inside the desert range', () => {
    const digest = JSON.stringify(desertArchive(47));
    const decoded = decodeWorldArchive(digest);
    expect(decoded.simulation.temperature).toBe(47);
  });

  it('rejects a desert temperature outside the desert range', () => {
    const rules = getSimulationRules('desert');
    expect(rules.maxTemperature).toBe(48);
    const archive = desertArchive(rules.maxTemperature + 0.5);
    expect(() => decodeWorldArchive(JSON.stringify(archive))).toThrow(ArchiveError);
  });
});
