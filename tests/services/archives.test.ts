import { describe, expect, it, vi } from 'vitest';

import { generateTerrain } from '@/engine/generation/generateTerrain';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { SIMULATION_RULES_VERSION, type WorldSimulation } from '@/domain/simulation/types';
import { createInitialVegetation } from '@/engine/vegetation/initialize';
import { createEmptyOrganisms } from '@/domain/organisms/types';
import {
  ArchiveError,
  buildWorldArchive,
  decodeWorldArchive,
  inspectLibraryArchive,
  inspectWorldArchive,
} from '@/services/worldArchiveService';
import { hashTerrainGrid } from '@/domain/terrain/grid';
import { integrityDigest } from '@/domain/archives/types';
import { encodeBase64, decodeBase64 } from '@/utils/base64';

vi.mock('@/database/client', () => ({
  getDatabase: async () => {
    throw new Error('Database is not used by archive validation tests.');
  },
}));

const SIZE = 24;

function buildArchive() {
  const { grid } = generateTerrain({
    seed: 42,
    width: SIZE,
    height: SIZE,
    biomeId: 'temperate_forest',
    waterCoveragePercent: 18,
    vegetationDensityPercent: 34,
    humidityPercent: 62,
    temperatureCelsius: 16,
  });
  const simulation = createInitialSimulation({
    seed: 42,
    initialTemperature: 16,
    initialHumidity: 62,
    biomeId: 'temperate_forest',
  });
  const vegetation = createInitialVegetation({
    grid,
    simulation,
    densityPercent: 34,
    seed: 42,
  });
  const organisms = createEmptyOrganisms(SIZE, SIZE, 99);
  organisms.initialized = true;
  organisms.revision = 1;
  const archive = buildWorldArchive(
    {
      name: 'Archive test',
      biomeId: 'temperate_forest',
      seed: 42,
      width: SIZE,
      height: SIZE,
      initialTemperature: 16,
      initialHumidity: 62,
      initialWaterCoverage: 18,
      initialVegetationDensity: 34,
      initialBiodiversity: 'none',
    },
    grid,
    simulation,
    vegetation,
    organisms,
    {
      generationVersion: 1,
      terrainRevision: 3,
      preview: null,
      previewRevision: 2,
      generatedAt: 1,
    },
  );
  return { archive, grid, vegetation, organisms };
}

describe('portable world archives', () => {
  it('round-trips binary planes without losing values', () => {
    const bytes = new Uint8Array([0, 1, 127, 128, 254, 255, 42]);
    expect(Array.from(decodeBase64(encodeBase64(bytes), bytes.length))).toEqual(
      Array.from(bytes),
    );
  });

  it('builds a manifest that matches the real payload', () => {
    const { archive, vegetation, organisms } = buildArchive();
    expect(archive.manifest.format).toBe('microverse-world');
    expect(archive.manifest.formatVersion).toBe(2);
    expect(archive.manifest.archiveType).toBe('world');
    expect(archive.manifest.worldName).toBe('Archive test');
    expect(archive.manifest.payloadSize).toBe(JSON.stringify(archive.payload).length);
    expect(archive.manifest.integrityDigest).toBe(
      integrityDigest(JSON.stringify(archive.payload)),
    );

    const preview = inspectWorldArchive(JSON.stringify(archive));
    expect(preview.name).toBe('Archive test');
    expect(preview.width).toBe(SIZE);
    expect(preview.height).toBe(SIZE);
    expect(preview.plants).toBe(vegetation.stats.living);
    expect(preview.organisms).toBe(organisms.stats.living);
    expect(preview.archiveType).toBe('world');
  });

  it('decodes the complete restorable state from an archive', () => {
    const { archive, grid, vegetation, organisms } = buildArchive();
    const decoded = decodeWorldArchive(JSON.stringify(archive));
    expect(decoded.config.name).toBe('Archive test');
    expect(decoded.grid.width).toBe(SIZE);
    expect(decoded.grid.height).toBe(SIZE);
    expect(hashTerrainGrid(decoded.grid)).toBe(hashTerrainGrid(grid));
    expect(decoded.simulation.tick).toBe(
      (archive.payload.simulation as { tick: number }).tick,
    );
    expect(decoded.vegetation.stats.living).toBe(vegetation.stats.living);
    expect(JSON.stringify(decoded.organisms.entities)).toBe(
      JSON.stringify(organisms.entities),
    );
  });

  it('rejects tampered payloads with an integrity failure', () => {
    const { archive } = buildArchive();
    const tampered = JSON.parse(JSON.stringify(archive)) as typeof archive;
    tampered.payload.world.name = 'Tampered name';
    expect(() => inspectWorldArchive(JSON.stringify(tampered))).toThrow(ArchiveError);
  });

  it('loads rules-1 archives into the current simulation without changing the saved terrain', () => {
    const { archive, grid } = buildArchive();
    archive.payload.rulesVersions.simulation = 1;
    archive.payload.simulation = { ...(archive.payload.simulation as WorldSimulation), rulesVersion: 1 };
    archive.manifest.simulationRulesVersions.simulation = 1;
    const payload = JSON.stringify(archive.payload);
    archive.manifest.payloadSize = payload.length;
    archive.manifest.integrityDigest = integrityDigest(payload);

    const restored = decodeWorldArchive(JSON.stringify(archive));
    expect(restored.simulation.rulesVersion).toBe(SIMULATION_RULES_VERSION);
    expect(hashTerrainGrid(restored.grid)).toBe(hashTerrainGrid(grid));
  });

  it('rejects unsupported archive versions before trusting the payload', () => {
    const { archive } = buildArchive();
    const newer = JSON.parse(JSON.stringify(archive)) as typeof archive;
    newer.manifest.formatVersion = 99;
    expect(() => inspectWorldArchive(JSON.stringify(newer))).toThrow(/unsupported/i);
  });

  it('rejects invalid JSON and non-archives safely', () => {
    expect(() => inspectWorldArchive('not json')).toThrow(/valid JSON/i);
    expect(() => inspectWorldArchive('{"exec": "process.exit()"}')).toThrow(ArchiveError);
  });

  it('rejects mismatched terrain dimensions before decoding', () => {
    const { archive } = buildArchive();
    const broken = JSON.parse(JSON.stringify(archive)) as typeof archive;
    broken.manifest.worldWidth = 99;
    expect(() => inspectWorldArchive(JSON.stringify(broken))).toThrow(/manifest/i);
  });

  it('validates every world in a library backup before restoration', () => {
    const { archive } = buildArchive();
    const worlds = [archive];
    const failed = 0;
    const payloadJson = JSON.stringify({ worlds, failed });
    const library = {
      manifest: {
        ...archive.manifest,
        archiveType: 'library' as const,
        payloadSize: payloadJson.length,
        integrityDigest: integrityDigest(payloadJson),
      },
      worlds,
      failed,
    };
    const preview = inspectLibraryArchive(JSON.stringify(library));
    expect(preview.worldCount).toBe(1);
    expect(preview.compatibleCount).toBe(1);
    expect(preview.failed).toBe(0);
  });

  it('rejects executable or unexpected content stored in an archive', () => {
    const { archive } = buildArchive();
    const payload = archive.payload as unknown as Record<string, unknown>;
    payload.exec = 'require("child_process").execSync("echo bad")';
    const payloadJson = JSON.stringify(archive.payload);
    archive.manifest.payloadSize = payloadJson.length;
    archive.manifest.integrityDigest = integrityDigest(payloadJson);
    expect(() => inspectWorldArchive(JSON.stringify(archive))).toThrow(/unexpected/i);
  });
});
