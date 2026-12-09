import type { SimulationCommand } from '@/engine/simulation/commands';
import {
  EXPERIMENT_VARIABLES,
  getExperimentVariable,
} from './variables';
import type {
  ExperimentIntervention,
  ScenarioDefinition,
} from './types';

export const ALLOWED_INTERVENTION_COMMANDS = new Set<SimulationCommand['type']>([
  'SetBaselineTemperature',
  'SetHumidityTarget',
  'SetRainIntensity',
  'StartRain',
  'StopRain',
  'SetSunlightModifier',
  'SetAutonomousWeather',
  'SetSeasonsEnabled',
  'SetWeatherOverride',
  'ClearWeatherOverride',
  'SetEventFrequency',
  'TriggerEnvironmentalEvent',
  'EndEnvironmentalEvent',
]);

export function validateInterventionCommand(command: SimulationCommand): string | null {
  if (!command || typeof command !== 'object' || !ALLOWED_INTERVENTION_COMMANDS.has(command.type)) {
    return 'This intervention uses an unsupported command.';
  }
  const record = command as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(record)) {
    if (key === 'type' || key === 'condition' || key === 'frequency' || key === 'eventType') {
      continue;
    }
    if (typeof value === 'number' && !Number.isFinite(value)) {
      return 'This intervention has a non-finite value.';
    }
  }
  return null;
}

/** Variables are applied in registry order, independent of UI insertion order. */
export function buildTreatmentCommands(scenario: ScenarioDefinition): SimulationCommand[] {
  const values = new Map(scenario.variables.map((variable) => [variable.variableId, variable.value]));
  const commands: SimulationCommand[] = [];
  for (const definition of EXPERIMENT_VARIABLES) {
    const value = values.get(definition.id);
    if (value !== undefined) {
      commands.push(definition.toCommand(value));
    }
  }
  return commands;
}

/** Stable same-tick ordering: original array position, then identifier. */
export function orderedInterventions(
  interventions: readonly ExperimentIntervention[],
): ExperimentIntervention[] {
  return interventions
    .map((intervention, index) => ({ intervention, index }))
    .sort(
      (left, right) =>
        left.intervention.tick - right.intervention.tick ||
        left.index - right.index ||
        left.intervention.id.localeCompare(right.intervention.id),
    )
    .map((entry) => entry.intervention);
}

export function rebuildIntervention(
  id: string,
  tick: number,
  command: SimulationCommand,
): ExperimentIntervention {
  return { id, tick, command, status: 'pending', outcome: null };
}

export function variableLabel(id: string): string {
  try {
    return getExperimentVariable(id as Parameters<typeof getExperimentVariable>[0]).label;
  } catch {
    return id;
  }
}
