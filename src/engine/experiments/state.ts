import type { OrganismState } from '@/domain/organisms/types';
import { cloneOrganisms } from '@/domain/organisms/types';
import type { WorldSimulation } from '@/domain/simulation/types';
import { cloneSimulation } from '@/domain/simulation/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import { cloneTerrainGrid, createTerrainGrid } from '@/domain/terrain/grid';
import { validateTerrainGrid } from '@/domain/terrain/validation';
import type { VegetationState } from '@/domain/vegetation/types';
import { cloneVegetation } from '@/domain/vegetation/types';
import type { StoredExperimentState } from '@/domain/experiments/types';
import { MAX_SCENARIO_STATE_CHARS } from '@/domain/experiments/types';
import { decodeOrganisms, encodeOrganisms } from '@/engine/organisms/codec';
import { decodeVegetation, encodeVegetation } from '@/engine/vegetation/codec';
import { validateVegetation } from '@/domain/vegetation/validation';
import { validateOrganisms } from '@/domain/organisms/validation';
import { getSimulationRules, isSupportedRulesVersion } from '@/domain/simulation/rules';
import { validateSimulation } from '@/domain/simulation/validation';
import { decodeBase64, encodeBase64 } from '@/utils/base64';

export interface ExperimentState {
  grid: TerrainGrid;
  simulation: WorldSimulation;
  vegetation: VegetationState;
  organisms: OrganismState;
}

export class ExperimentStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExperimentStateError';
  }
}

export function cloneExperimentState(state: ExperimentState): ExperimentState {
  return {
    grid: cloneTerrainGrid(state.grid),
    simulation: cloneSimulation(state.simulation),
    vegetation: cloneVegetation(state.vegetation),
    organisms: cloneOrganisms(state.organisms),
  };
}

export function encodeExperimentState(state: ExperimentState): string {
  const document: StoredExperimentState = {
    grid: {
      width: state.grid.width,
      height: state.grid.height,
      substrate: encodeBase64(state.grid.substrate),
      elevation: encodeBase64(state.grid.elevation),
      water: encodeBase64(state.grid.water),
      moisture: encodeBase64(state.grid.moisture),
      fertility: encodeBase64(state.grid.fertility),
      vegetation: encodeBase64(state.grid.vegetation),
    },
    simulation: cloneSimulation(state.simulation),
    vegetationBytes: encodeBase64(encodeVegetation(state.vegetation)),
    organismsDocument: encodeOrganisms(state.organisms),
  };
  const text = JSON.stringify(document);
  if (text.length > MAX_SCENARIO_STATE_CHARS) {
    throw new ExperimentStateError('This scenario state is too large to retain.');
  }
  return text;
}

export function decodeExperimentState(
  text: string,
  rulesBiomeId: Parameters<typeof getSimulationRules>[0],
): ExperimentState {
  if (text.length > MAX_SCENARIO_STATE_CHARS) {
    throw new ExperimentStateError('This scenario state is too large to read.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ExperimentStateError('This scenario state is not valid JSON.');
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new ExperimentStateError('This scenario state has no payload.');
  }
  const document = parsed as StoredExperimentState;
  const width = document.grid?.width;
  const height = document.grid?.height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 8 || height < 8 || width > 512 || height > 512) {
    throw new ExperimentStateError('This scenario state has unsupported dimensions.');
  }
  const total = width * height;
  const planes = ['substrate', 'elevation', 'water', 'moisture', 'fertility', 'vegetation'] as const;
  const decoded: Uint8Array[] = [];
  for (const plane of planes) {
    try {
      decoded.push(decodeBase64(String(document.grid[plane]), total));
    } catch {
      throw new ExperimentStateError('This scenario terrain is malformed.');
    }
  }
  const [substrate, elevation, water, moisture, fertility, vegetationPlane] = decoded;
  if (!substrate || !elevation || !water || !moisture || !fertility || !vegetationPlane) {
    throw new ExperimentStateError('This scenario terrain is incomplete.');
  }
  const grid = createTerrainGrid(width, height);
  grid.substrate.set(substrate);
  grid.elevation.set(elevation);
  grid.water.set(water);
  grid.moisture.set(moisture);
  grid.fertility.set(fertility);
  grid.vegetation.set(vegetationPlane);
  const terrainIssue = validateTerrainGrid(grid);
  if (!terrainIssue.ok) {
    throw new ExperimentStateError(terrainIssue.reason);
  }
  let vegetation: VegetationState;
  try {
    vegetation = decodeVegetation(
      decodeBase64(String(document.vegetationBytes)),
      width,
      height,
    );
  } catch {
    throw new ExperimentStateError('This scenario vegetation is malformed.');
  }
  if (validateVegetation(vegetation) !== null) {
    throw new ExperimentStateError('This scenario vegetation is invalid.');
  }
  let organisms: OrganismState | null;
  try {
    organisms = decodeOrganisms(String(document.organismsDocument), width, height);
  } catch {
    throw new ExperimentStateError('This scenario organisms are malformed.');
  }
  if (!organisms || validateOrganisms(organisms) !== null) {
    throw new ExperimentStateError('This scenario organisms are invalid.');
  }
  const storedSimulation = document.simulation as WorldSimulation | null;
  if (!storedSimulation || !isSupportedRulesVersion(storedSimulation.rulesVersion)) {
    throw new ExperimentStateError('This scenario uses unsupported simulation rules.');
  }
  const simulation = { ...storedSimulation };
  if (!simulation || typeof simulation !== 'object') {
    throw new ExperimentStateError('This scenario has no simulation state.');
  }
  const rules = getSimulationRules(rulesBiomeId);
  simulation.rulesVersion = rules.version;
  const issue = validateSimulation(simulation, rules);
  if (issue) {
    throw new ExperimentStateError(issue);
  }
  return { grid, simulation, vegetation, organisms };
}
