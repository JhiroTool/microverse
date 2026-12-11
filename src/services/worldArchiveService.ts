import type {
  ArchiveManifest,
  ArchivedWorldPayload,
  LibraryArchiveDocument,
  MicroverseArchive,
  WorldArchiveDocument,
} from '@/domain/archives/types';
import {
  APPLICATION_VERSION,
  ARCHIVE_FORMAT,
  ARCHIVE_FORMAT_VERSION,
  MIN_ARCHIVE_FORMAT_VERSION,
  MAX_ARCHIVE_CHARS,
  MAX_ARCHIVE_WORLDS,
  integrityDigest,
  isLibraryArchive,
} from '@/domain/archives/types';
import { ORGANISM_RULES_VERSION, ORGANISM_SCHEMA_VERSION, type OrganismState } from '@/domain/organisms/types';
import { SIMULATION_RULES_VERSION, SIMULATION_SCHEMA_VERSION, type WorldSimulation } from '@/domain/simulation/types';
import { cloneSimulation } from '@/domain/simulation/types';
import { validateSimulation } from '@/domain/simulation/validation';
import type { TerrainGrid } from '@/domain/terrain/types';
import { createTerrainGrid } from '@/domain/terrain/grid';
import { validateTerrainGrid } from '@/domain/terrain/validation';
import type { VegetationState } from '@/domain/vegetation/types';
import {
  VEGETATION_RULES_VERSION,
  VEGETATION_SCHEMA_VERSION,
} from '@/domain/vegetation/types';
import { validateVegetation } from '@/domain/vegetation/validation';
import { validateOrganisms } from '@/domain/organisms/validation';
import { validateWorldConfig } from '@/domain/world/validation';
import { defaultGoalState } from '@/domain/challenges/types';
import {
  WORLD_SCHEMA_VERSION, type World, type WorldConfig } from '@/domain/world/types';
import { defaultProgressionState } from '@/domain/progression/types';
import { getSimulationRules, isSupportedRulesVersion } from '@/domain/simulation/rules';
import { loadWorldOrganisms } from '@/database/repositories/organismRepository';
import { loadWorldTerrain } from '@/database/repositories/terrainRepository';
import { loadWorldSimulation, saveWorldSnapshot } from '@/database/repositories/simulationRepository';
import { loadWorldVegetation } from '@/database/repositories/vegetationRepository';
import { readSnapshotState } from '@/database/repositories/snapshotRepository';
import { deleteWorld, getWorld, insertWorld, listWorlds } from '@/database/repositories/worldsRepository';
import { decodeOrganisms, encodeOrganisms } from '@/engine/organisms/codec';
import { encodeVegetation, decodeVegetation } from '@/engine/vegetation/codec';
import { buildPreviewCells, serializePreview } from '@/engine/generation/preview';
import { createLocalId } from '@/utils/random';
import { decodeBase64, encodeBase64 } from '@/utils/base64';

export class ArchiveError extends Error {
  readonly code: 'invalid' | 'unsupported' | 'too_large' | 'incompatible';

  constructor(code: ArchiveError['code'], message: string) {
    super(message);
    this.name = 'ArchiveError';
    this.code = code;
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function integer(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function buildManifest(
  archiveType: ArchiveManifest['archiveType'],
  payload: ArchivedWorldPayload,
  payloadJson: string,
  exportedAt: number,
  name: string,
): ArchiveManifest {
  return {
    format: ARCHIVE_FORMAT,
    formatVersion: ARCHIVE_FORMAT_VERSION,
    archiveType,
    applicationVersion: APPLICATION_VERSION,
    exportedAt,
    worldName: name,
    biomeId: payload.world.biomeId,
    worldWidth: payload.world.width,
    worldHeight: payload.world.height,
    simulatedTick: Math.round(payload.simulation && typeof payload.simulation === 'object'
      ? Number((payload.simulation as { tick?: unknown }).tick ?? 0)
      : 0),
    speciesDefinitionVersions: {
      vegetation: VEGETATION_RULES_VERSION,
      organism: ORGANISM_RULES_VERSION,
    },
    simulationRulesVersions: { simulation: SIMULATION_RULES_VERSION },
    payloadSize: payloadJson.length,
    integrityDigest: integrityDigest(payloadJson),
    environment: (() => {
      const simulation = record(payload.simulation);
      const environment = simulation ? record(simulation.environment) : null;
      if (!environment) {
        return undefined;
      }
      const snow = Array.isArray(environment.snow) ? environment.snow : [];
      const ice = Array.isArray(environment.ice) ? environment.ice : [];
      const events = Array.isArray(environment.events) ? environment.events : [];
      return {
        schemaVersion: integer(environment.schemaVersion) ?? 0,
        biomeDefinitionVersion: integer(environment.biomeDefinitionVersion) ?? 0,
        seasonId: text(environment.seasonId) ?? '',
        simulatedYear: integer(environment.simulatedYear) ?? 1,
        weather: text((record(environment.weather) ?? {}).condition) ?? 'clear',
        activeEvents: events.length,
        snowTiles: snow.filter((value) => typeof value === 'number' && value > 0).length,
        iceTiles: ice.filter((value) => typeof value === 'number' && value > 0).length,
      };
    })(),
  };
}

function payloadOf(
  config: WorldConfig,
  grid: TerrainGrid,
  simulation: WorldSimulation,
  vegetation: VegetationState,
  organisms: OrganismState,
  generation: { generationVersion: number; terrainRevision: number; preview: string | null; previewRevision: number; generatedAt: number | null },
): ArchivedWorldPayload {
  return {
    world: {
      name: config.name,
      biomeId: config.biomeId,
      seed: config.seed,
      width: config.width,
      height: config.height,
      initialTemperature: config.initialTemperature,
      initialHumidity: config.initialHumidity,
      initialWaterCoverage: config.initialWaterCoverage,
      initialVegetationDensity: config.initialVegetationDensity,
      initialBiodiversity: config.initialBiodiversity,
    },
    schemaVersions: {
      world: WORLD_SCHEMA_VERSION,
      simulation: SIMULATION_SCHEMA_VERSION,
      vegetation: VEGETATION_SCHEMA_VERSION,
      organism: ORGANISM_SCHEMA_VERSION,
    },
    rulesVersions: {
      simulation: SIMULATION_RULES_VERSION,
      vegetation: VEGETATION_RULES_VERSION,
      organism: ORGANISM_RULES_VERSION,
    },
    generation,
    simulation: cloneSimulation(simulation),
    terrain: {
      width: grid.width,
      height: grid.height,
      substrate: encodeBase64(grid.substrate),
      elevation: encodeBase64(grid.elevation),
      water: encodeBase64(grid.water),
      moisture: encodeBase64(grid.moisture),
      fertility: encodeBase64(grid.fertility),
      vegetation: encodeBase64(grid.vegetation),
    },
    vegetation: {
      schemaVersion: vegetation.schemaVersion,
      rulesVersion: vegetation.rulesVersion,
      revision: vegetation.revision,
      bytes: encodeBase64(encodeVegetation(vegetation)),
    },
    organisms: {
      schemaVersion: organisms.schemaVersion,
      rulesVersion: organisms.rulesVersion,
      revision: organisms.revision,
      document: encodeOrganisms(organisms),
    },
  };
}

function archiveFromPayload(
  config: WorldConfig,
  grid: TerrainGrid,
  simulation: WorldSimulation,
  vegetation: VegetationState,
  organisms: OrganismState,
  generation: ArchivedWorldPayload['generation'],
  type: ArchiveManifest['archiveType'],
  now: number,
): WorldArchiveDocument {
  const payload = payloadOf(config, grid, simulation, vegetation, organisms, generation);
  const payloadJson = JSON.stringify(payload);
  return {
    manifest: buildManifest(type, payload, payloadJson, now, config.name),
    payload,
  };
}

export function buildWorldArchive(
  config: WorldConfig,
  grid: TerrainGrid,
  simulation: WorldSimulation,
  vegetation: VegetationState,
  organisms: OrganismState,
  generation: ArchivedWorldPayload['generation'],
  type: ArchiveManifest['archiveType'] = 'world',
): WorldArchiveDocument {
  return archiveFromPayload(
    config,
    grid,
    simulation,
    vegetation,
    organisms,
    generation,
    type,
    Date.now(),
  );
}

export async function exportWorldArchive(worldId: string): Promise<WorldArchiveDocument> {
  const world = await getWorld(worldId);
  if (!world) {
    throw new ArchiveError('invalid', 'That world no longer exists.');
  }
  if (world.schemaVersion > WORLD_SCHEMA_VERSION) {
    throw new ArchiveError('unsupported', 'This world was saved by a newer app version.');
  }
  const stored = await loadWorldTerrain(world);
  if (!stored) {
    throw new ArchiveError('invalid', 'This world has no terrain to export.');
  }
  const simulation = await loadWorldSimulation(world);
  if (!simulation) {
    throw new ArchiveError('invalid', 'This world has no simulation state to export.');
  }
  const vegetation = await loadWorldVegetation(world);
  const organisms = await loadWorldOrganisms(world);
  if (!vegetation || !organisms) {
    throw new ArchiveError('invalid', 'This world is not fully initialized yet.');
  }
  return archiveFromPayload(
    world,
    stored.grid,
    simulation,
    vegetation.state,
    organisms.state,
    {
      generationVersion: world.generationVersion,
      terrainRevision: stored.terrainRevision,
      preview: world.preview,
      previewRevision: world.previewRevision,
      generatedAt: world.generatedAt,
    },
    'world',
    Date.now(),
  );
}

export async function exportSnapshotArchive(snapshotId: string): Promise<WorldArchiveDocument> {
  const source = await readSnapshotState(snapshotId);
  const configValue = source.config;
  const config: WorldConfig = {
    name: text(configValue.name) ?? source.metadata.name,
    biomeId: (text(configValue.biomeId) ?? 'temperate_forest') as WorldConfig['biomeId'],
    seed: integer(configValue.seed) ?? 1,
    width: source.grid.width,
    height: source.grid.height,
    initialTemperature: finite(configValue.initialTemperature) ?? 18,
    initialHumidity: finite(configValue.initialHumidity) ?? 60,
    initialWaterCoverage: finite(configValue.initialWaterCoverage) ?? 30,
    initialVegetationDensity: finite(configValue.initialVegetationDensity) ?? 34,
    initialBiodiversity:
      configValue.initialBiodiversity === 'low' || configValue.initialBiodiversity === 'balanced'
        ? configValue.initialBiodiversity
        : 'none',
  };
  return archiveFromPayload(
    config,
    source.grid,
    { ...source.simulation, biomeId: config.biomeId },
    source.vegetation,
    source.organisms,
    {
      generationVersion: 1,
      terrainRevision: source.metadata.terrainRevision,
      preview: source.metadata.preview,
      previewRevision: source.metadata.previewRevision,
      generatedAt: null,
    },
    'snapshot',
    Date.now(),
  );
}

export async function exportLibraryArchive(): Promise<LibraryArchiveDocument> {
  const worlds = await listWorlds();
  const archiveWorlds: WorldArchiveDocument[] = [];
  let failed = 0;
  let estimatedChars = 0;
  for (const world of worlds) {
    if (world.lifecycleStatus !== 'ready') {
      failed += 1;
      continue;
    }
    try {
      const archiveWorld = await exportWorldArchive(world.id);
      const worldChars = JSON.stringify(archiveWorld).length;
      // The whole library becomes one JSON string in memory. Stop before the
      // documented import limit instead of building an archive the app itself
      // would refuse to read back.
      if (estimatedChars + worldChars > MAX_ARCHIVE_CHARS) {
        throw new ArchiveError(
          'too_large',
          'This library is too large for one backup. Export the largest worlds separately.',
        );
      }
      estimatedChars += worldChars;
      archiveWorlds.push(archiveWorld);
    } catch (error) {
      if (error instanceof ArchiveError && error.code === 'too_large') {
        throw error;
      }
      failed += 1;
    }
  }
  const exportedAt = Date.now();
  const payload = { worlds: archiveWorlds, failed };
  const payloadJson = JSON.stringify(payload);
  const library: LibraryArchiveDocument = {
    manifest: {
      format: ARCHIVE_FORMAT,
      formatVersion: ARCHIVE_FORMAT_VERSION,
      archiveType: 'library',
      applicationVersion: APPLICATION_VERSION,
      exportedAt,
      worldName: 'Microverse library',
      biomeId: 'mixed',
      worldWidth: 0,
      worldHeight: 0,
      simulatedTick: 0,
      speciesDefinitionVersions: {
        vegetation: VEGETATION_RULES_VERSION,
        organism: ORGANISM_RULES_VERSION,
      },
      simulationRulesVersions: { simulation: SIMULATION_RULES_VERSION },
      payloadSize: payloadJson.length,
      integrityDigest: integrityDigest(payloadJson),
    },
    worlds: archiveWorlds,
    failed,
  };
  return library;
}

export function serializeArchive(archive: MicroverseArchive): string {
  const json = JSON.stringify(archive);
  if (json.length > MAX_ARCHIVE_CHARS) {
    throw new ArchiveError('too_large', 'This archive is larger than the supported import size.');
  }
  return json;
}

export interface ValidatedWorld {
  config: WorldConfig;
  grid: TerrainGrid;
  simulation: WorldSimulation;
  vegetation: VegetationState;
  organisms: OrganismState;
  payload: ArchivedWorldPayload;
}

export function decodeWorldArchive(textValue: string): ValidatedWorld {
  const parsed = readArchiveDocument(textValue);
  const document = asWorldDocument(parsed);
  if (!document || document.manifest.archiveType === 'library') {
    throw new ArchiveError('invalid', 'This file is not a single-world archive.');
  }
  return validatePayload(document);
}

function validatePayload(document: WorldArchiveDocument): ValidatedWorld {
  const manifest = record(document.manifest);
  const payload = record(document.payload);
  if (!manifest || !payload) {
    throw new ArchiveError('invalid', 'This file is not a Microverse archive.');
  }
  if (manifest.format !== ARCHIVE_FORMAT) {
    throw new ArchiveError('invalid', 'This file is not a Microverse archive.');
  }
  if (
    !Number.isInteger(manifest.formatVersion) ||
    (manifest.formatVersion as number) < MIN_ARCHIVE_FORMAT_VERSION ||
    (manifest.formatVersion as number) > ARCHIVE_FORMAT_VERSION
  ) {
    throw new ArchiveError('unsupported', 'This archive uses an unsupported format version.');
  }
  const world = record(payload.world);
  const terrain = record(payload.terrain);
  const schemaVersions = record(payload.schemaVersions);
  const rulesVersions = record(payload.rulesVersions);
  if (!world || !terrain || !schemaVersions || !rulesVersions) {
    throw new ArchiveError('invalid', 'The archive is missing required world state.');
  }
  const width = integer(world.width);
  const height = integer(world.height);
  if (width === null || height === null || width < 8 || height < 8 || width > 512 || height > 512) {
    throw new ArchiveError('invalid', 'This archive has unsupported world dimensions.');
  }
  const worldSchema = integer(schemaVersions.world);
  if (worldSchema === null || worldSchema < 6 || worldSchema > WORLD_SCHEMA_VERSION) {
    throw new ArchiveError('unsupported', 'This world archive version is not supported.');
  }
  if (
    integer(schemaVersions.simulation) !== SIMULATION_SCHEMA_VERSION ||
    integer(schemaVersions.vegetation) !== VEGETATION_SCHEMA_VERSION ||
    integer(schemaVersions.organism) !== ORGANISM_SCHEMA_VERSION ||
    !isSupportedRulesVersion(rulesVersions.simulation) ||
    integer(rulesVersions.vegetation) !== VEGETATION_RULES_VERSION ||
    integer(rulesVersions.organism) !== ORGANISM_RULES_VERSION
  ) {
    throw new ArchiveError('incompatible', 'This archive was created with incompatible simulation rules.');
  }

  const configValidation = validateWorldConfig(world as unknown as WorldConfig);
  if (!configValidation.ok) {
    throw new ArchiveError(
      'invalid',
      configValidation.issues[0]?.message ?? 'The archive contains an invalid world configuration.',
    );
  }
  const config = configValidation.value;

  const total = width * height;
  const planes = ['substrate', 'elevation', 'water', 'moisture', 'fertility', 'vegetation'] as const;
  const decoded: Uint8Array[] = [];
  for (const plane of planes) {
    const encoded = text(terrain[plane]);
    if (encoded === null) {
      throw new ArchiveError('invalid', 'The archive is missing terrain data.');
    }
    try {
      decoded.push(decodeBase64(encoded, total));
    } catch {
      throw new ArchiveError('invalid', 'The archive terrain is malformed.');
    }
  }
  const [substrate, elevation, water, moisture, fertility, vegetationPlane] = decoded;
  if (
    !substrate ||
    !elevation ||
    !water ||
    !moisture ||
    !fertility ||
    !vegetationPlane
  ) {
    throw new ArchiveError('invalid', 'The archive is missing terrain data.');
  }
  const grid = createTerrainGrid(width, height);
  grid.substrate.set(substrate);
  grid.elevation.set(elevation);
  grid.water.set(water);
  grid.moisture.set(moisture);
  grid.fertility.set(fertility);
  grid.vegetation.set(vegetationPlane);
  const terrainValidation = validateTerrainGrid(grid);
  if (!terrainValidation.ok) {
    throw new ArchiveError('invalid', 'The archive terrain is invalid.');
  }

  const simulationRecord = record(payload.simulation);
  if (!simulationRecord) {
    throw new ArchiveError('invalid', 'The archive has no simulation state.');
  }
  if (simulationRecord.rulesVersion !== rulesVersions.simulation) {
    throw new ArchiveError('invalid', 'The simulation rules do not match the archive manifest.');
  }
  const simulation: WorldSimulation = {
    ...(simulationRecord as unknown as WorldSimulation),
    biomeId: config.biomeId,
    rulesVersion: SIMULATION_RULES_VERSION,
  };
  let simulationIssue: string | null;
  try {
    // Climate limits are biome-specific. Validating a desert archive with
    // temperate limits would reject valid hot or dry states and accept states
    // that this world's own rules could never produce.
    simulationIssue = validateSimulation(simulation, getSimulationRules(config.biomeId));
  } catch {
    simulationIssue = 'Simulation state could not be read.';
  }
  if (simulationIssue) {
    throw new ArchiveError('invalid', `Invalid simulation state: ${simulationIssue}`);
  }

  const vegetationRecord = record(payload.vegetation);
  const organismRecord = record(payload.organisms);
  if (!vegetationRecord || !organismRecord) {
    throw new ArchiveError('invalid', 'The archive is missing living state.');
  }
  let vegetation: VegetationState;
  try {
    vegetation = decodeVegetation(
      decodeBase64(text(vegetationRecord.bytes) ?? ''),
      width,
      height,
    );
  } catch {
    throw new ArchiveError('invalid', 'The archive vegetation is malformed.');
  }
  if (validateVegetation(vegetation) !== null) {
    throw new ArchiveError('invalid', 'The archive vegetation is invalid.');
  }
  let organisms: OrganismState | null;
  try {
    organisms = decodeOrganisms(text(organismRecord.document), width, height);
  } catch {
    throw new ArchiveError('invalid', 'The archive organism state is malformed.');
  }
  if (!organisms || validateOrganisms(organisms) !== null) {
    throw new ArchiveError('invalid', 'The archive organism state is invalid.');
  }

  const payloadJson = JSON.stringify(payload);
  if (text(manifest.integrityDigest) !== integrityDigest(payloadJson)) {
    throw new ArchiveError('invalid', 'The archive integrity check failed.');
  }
  if (manifest.worldWidth !== width || manifest.worldHeight !== height) {
    throw new ArchiveError('invalid', 'The archive manifest does not match its terrain.');
  }
  if (manifest.payloadSize !== payloadJson.length) {
    throw new ArchiveError('invalid', 'The archive manifest payload size is invalid.');
  }
  const allowedPayloadKeys = new Set([
    'world',
    'schemaVersions',
    'rulesVersions',
    'generation',
    'terrain',
    'simulation',
    'vegetation',
    'organisms',
  ]);
  const unexpectedKeys = Object.keys(payload).filter((key) => !allowedPayloadKeys.has(key));
  if (unexpectedKeys.length > 0) {
    throw new ArchiveError('invalid', 'The archive contains unexpected payload fields.');
  }
  if (integer(manifest.simulatedTick) !== simulation.tick) {
    throw new ArchiveError('invalid', 'The archive manifest does not match its simulation time.');
  }

  return { config, grid, simulation, vegetation, organisms, payload: payload as unknown as ArchivedWorldPayload };
}

function readArchiveDocument(textValue: string): unknown {
  if (textValue.length > MAX_ARCHIVE_CHARS) {
    throw new ArchiveError('too_large', 'This file is too large to import.');
  }
  try {
    return JSON.parse(textValue) as unknown;
  } catch {
    throw new ArchiveError('invalid', 'This file is not valid JSON.');
  }
}

function asWorldDocument(value: unknown): WorldArchiveDocument | null {
  const document = record(value);
  if (!document || !record(document.manifest) || !record(document.payload)) {
    return null;
  }
  return document as unknown as WorldArchiveDocument;
}

export interface ImportPreview {
  name: string;
  biomeId: string;
  width: number;
  height: number;
  simulatedTick: number;
  plants: number;
  organisms: number;
  species: number;
  exportedAt: number;
  formatVersion: number;
  includesSnapshots: boolean;
  archiveType: ArchiveManifest['archiveType'];
  payloadSize: number;
}

function previewOf(document: WorldArchiveDocument, validated: ValidatedWorld): ImportPreview {
  const species = new Set<string>();
  for (const plant of validated.vegetation.entities) {
    if (!plant.dead) {
      species.add(`plant:${plant.speciesId}`);
    }
  }
  for (const organism of validated.organisms.entities) {
    if (!organism.dead) {
      species.add(`organism:${organism.speciesId}`);
    }
  }
  return {
    name: validated.config.name,
    biomeId: validated.config.biomeId,
    width: validated.grid.width,
    height: validated.grid.height,
    simulatedTick: validated.simulation.tick,
    plants: validated.vegetation.stats.living,
    organisms: validated.organisms.stats.living,
    species: species.size,
    exportedAt: document.manifest.exportedAt,
    formatVersion: document.manifest.formatVersion,
    includesSnapshots: false,
    archiveType: document.manifest.archiveType,
    payloadSize: document.manifest.payloadSize,
  };
}

export function inspectWorldArchive(textValue: string): ImportPreview {
  const parsed = readArchiveDocument(textValue);
  const document = asWorldDocument(parsed);
  if (!document || isLibraryArchive(parsed as MicroverseArchive)) {
    throw new ArchiveError('invalid', 'This is a library backup, not a single world.');
  }
  const validated = validatePayload(document);
  return previewOf(document, validated);
}

async function importValidatedWorld(validated: ValidatedWorld): Promise<World> {
  const now = Date.now();
  const world: World = {
    ...validated.config,
    ...defaultProgressionState(now),
    id: createLocalId(),
    lifecycleStatus: 'ready',
    schemaVersion: WORLD_SCHEMA_VERSION,
    generationVersion: Math.max(1, validated.payload.generation.generationVersion),
    terrainRevision: Math.max(0, validated.payload.generation.terrainRevision),
    generatedAt: now,
    previewRevision: Math.max(0, validated.payload.generation.previewRevision),
    preview: validated.payload.generation.preview,
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: null,
    simulationSchemaVersion: SIMULATION_SCHEMA_VERSION,
    simulation: cloneSimulation(validated.simulation),
    simulationLoadState: 'ok',
    progression: defaultProgressionState(now),
    // Archives carry ecology, not goals. An imported world is a sandbox.
    goal: defaultGoalState(),
  };

  await insertWorld(world);
  try {
    const preview = serializePreview(buildPreviewCells(validated.grid));
    const applied = await saveWorldSnapshot({
      worldId: world.id,
      grid: validated.grid,
      terrainRevision: world.terrainRevision + 1,
      simulation: {
        ...validated.simulation,
        biomeId: validated.config.biomeId,
        status: 'paused',
      },
      vegetation: validated.vegetation,
      organisms: validated.organisms,
      updatedAt: now,
      preview,
      previewRevision: world.previewRevision + 1,
      progression: world.progression,
    });
    if (!applied) {
      throw new ArchiveError('invalid', 'The imported world could not be committed.');
    }
    return {
      ...world,
      terrainRevision: world.terrainRevision + 1,
      previewRevision: world.previewRevision + 1,
      preview,
      simulation: { ...validated.simulation, status: 'paused' },
    };
  } catch (error) {
    await deleteWorld(world.id).catch(() => undefined);
    throw error;
  }
}

export async function importWorldArchive(textValue: string): Promise<World> {
  return importValidatedWorld(decodeWorldArchive(textValue));
}

export interface LibraryRestoreResult {
  imported: World[];
  failed: number;
  skipped: ArchiveManifest['archiveType'][];
}

export interface LibraryArchivePreview {
  worldCount: number;
  compatibleCount: number;
  failed: number;
  bytes: number;
}

/** Validates a complete backup before the user confirms restoration. */
export function inspectLibraryArchive(textValue: string): LibraryArchivePreview {
  const parsed = readArchiveDocument(textValue);
  const document = record(parsed);
  const manifest = document ? record(document.manifest) : null;
  if (!document || !manifest) {
    throw new ArchiveError('invalid', 'This file is not a Microverse backup.');
  }
  if (manifest.format !== ARCHIVE_FORMAT) {
    throw new ArchiveError('invalid', 'This file is not a Microverse backup.');
  }
  if (
    !Number.isInteger(manifest.formatVersion) ||
    (manifest.formatVersion as number) < MIN_ARCHIVE_FORMAT_VERSION ||
    (manifest.formatVersion as number) > ARCHIVE_FORMAT_VERSION
  ) {
    throw new ArchiveError('unsupported', 'This backup uses an unsupported format version.');
  }
  if (manifest.archiveType !== 'library') {
    throw new ArchiveError('invalid', 'This file is not a library backup.');
  }
  if (!Array.isArray(document.worlds)) {
    throw new ArchiveError('invalid', 'The backup has no world list.');
  }
  if (document.worlds.length > MAX_ARCHIVE_WORLDS) {
    throw new ArchiveError('too_large', 'This backup contains too many worlds.');
  }
  const libraryPayload = JSON.stringify({
    worlds: document.worlds,
    failed: typeof document.failed === 'number' ? document.failed : 0,
  });
  if (manifest.integrityDigest !== integrityDigest(libraryPayload)) {
    throw new ArchiveError('invalid', 'The backup integrity check failed.');
  }
  let compatibleCount = 0;
  for (const entry of document.worlds) {
    const worldDocument = asWorldDocument(entry);
    if (!worldDocument || worldDocument.manifest.archiveType === 'library') {
      continue;
    }
    try {
      validatePayload(worldDocument);
      compatibleCount += 1;
    } catch {
      // Counted as skipped in the confirmation summary.
    }
  }
  if (compatibleCount === 0) {
    throw new ArchiveError('unsupported', 'This backup has no compatible worlds.');
  }
  return {
    worldCount: document.worlds.length,
    compatibleCount,
    failed: typeof document.failed === 'number' ? document.failed : 0,
    bytes: textValue.length,
  };
}

export async function restoreLibraryArchive(textValue: string): Promise<LibraryRestoreResult> {
  const parsed = readArchiveDocument(textValue);
  const document = record(parsed);
  const manifest = document ? record(document.manifest) : null;
  if (!document || !manifest) {
    throw new ArchiveError('invalid', 'This file is not a Microverse backup.');
  }
  if (manifest.format !== ARCHIVE_FORMAT) {
    throw new ArchiveError('invalid', 'This file is not a Microverse backup.');
  }
  if (
    !Number.isInteger(manifest.formatVersion) ||
    (manifest.formatVersion as number) < MIN_ARCHIVE_FORMAT_VERSION ||
    (manifest.formatVersion as number) > ARCHIVE_FORMAT_VERSION
  ) {
    throw new ArchiveError('unsupported', 'This backup uses an unsupported format version.');
  }
  if (manifest.archiveType !== 'library') {
    throw new ArchiveError('invalid', 'This file is not a library backup.');
  }
  if (!Array.isArray(document.worlds)) {
    throw new ArchiveError('invalid', 'The backup has no world list.');
  }
  if (document.worlds.length > MAX_ARCHIVE_WORLDS) {
    throw new ArchiveError('too_large', 'This backup contains too many worlds.');
  }
  const libraryPayload = JSON.stringify({
    worlds: document.worlds,
    failed: typeof document.failed === 'number' ? document.failed : 0,
  });
  if (manifest.integrityDigest !== integrityDigest(libraryPayload)) {
    throw new ArchiveError('invalid', 'The backup integrity check failed.');
  }
  const imported: World[] = [];
  let failed = 0;
  for (const entry of document.worlds) {
    const worldDocument = asWorldDocument(entry);
    if (!worldDocument || worldDocument.manifest.archiveType === 'library') {
      failed += 1;
      continue;
    }
    try {
      const validated = validatePayload(worldDocument);
      imported.push(await importValidatedWorld(validated));
    } catch {
      failed += 1;
    }
  }
  return { imported, failed, skipped: [] };
}
