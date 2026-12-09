import type { BiomeId } from '@/domain/biomes';
import {
  ENVIRONMENTAL_EVENTS,
  EVENT_FREQUENCIES,
  eventCompatibleWithBiome,
  eventsConflict,
  isEnvironmentalEventType,
  type EnvironmentalEventDefinition,
} from '@/domain/environment/events';
import {
  ENVIRONMENT_EVENT_LIMIT,
  cloneEnvironment,
  type ActiveEnvironmentalEvent,
  type EnvironmentalEventType,
  type EnvironmentState,
  type EventFrequency,
} from '@/domain/environment/types';
import type { TerrainGrid } from '@/domain/terrain/types';

export interface EventModifiers {
  temperatureC: number;
  humidityOffset: number;
  rainMultiplier: number;
  evaporationMultiplier: number;
  snowfallMultiplier: number;
  sunlightMultiplier: number;
}

const NEUTRAL_MODIFIERS: EventModifiers = {
  temperatureC: 0,
  humidityOffset: 0,
  rainMultiplier: 1,
  evaporationMultiplier: 1,
  snowfallMultiplier: 1,
  sunlightMultiplier: 1,
};

function nextEventRandom(environment: EnvironmentState): number {
  let state = (environment.eventRngState + 0x6d2b79f5) >>> 0;
  environment.eventRngState = state;
  state = Math.imul(state ^ (state >>> 15), state | 1) >>> 0;
  state ^= state + Math.imul(state ^ (state >>> 7), state | 61);
  return ((state ^ (state >>> 14)) >>> 0) / 4_294_967_296;
}

function waterCoverage(grid: TerrainGrid): number {
  const total = grid.width * grid.height;
  if (total <= 0) {
    return 0;
  }
  let wet = 0;
  for (const value of grid.water) {
    if (value > 0) {
      wet += 1;
    }
  }
  return wet / total;
}

function eligible(
  definition: EnvironmentalEventDefinition,
  biomeId: BiomeId,
  grid: TerrainGrid,
  temperature: number,
  tick: number,
  environment: EnvironmentState,
): boolean {
  if (!eventCompatibleWithBiome(definition.id, biomeId)) {
    return false;
  }
  const cooldown = environment.eventCooldowns[definition.id] ?? 0;
  if (tick < cooldown) {
    return false;
  }
  if (definition.id === 'flooding' && waterCoverage(grid) < 0.12) {
    return false;
  }
  if (definition.id === 'heavy_snowfall' && temperature > 3 && biomeId !== 'frozen_tundra') {
    return false;
  }
  return true;
}

/** Total bounded modifiers from every active event. */
export function activeEventModifiers(environment: EnvironmentState): EventModifiers {
  const result = { ...NEUTRAL_MODIFIERS };
  for (const event of environment.events) {
    if (event.status !== 'active') {
      continue;
    }
    const definition = ENVIRONMENTAL_EVENTS[event.type];
    if (!definition) {
      continue;
    }
    const intensity = Math.max(0, Math.min(1, event.intensity));
    result.temperatureC += definition.modifiers.temperatureC * intensity;
    result.humidityOffset += definition.modifiers.humidityOffset * intensity;
    result.rainMultiplier *= 1 + (definition.modifiers.rainMultiplier - 1) * intensity;
    result.evaporationMultiplier *=
      1 + (definition.modifiers.evaporationMultiplier - 1) * intensity;
    result.snowfallMultiplier *=
      1 + (definition.modifiers.snowfallMultiplier - 1) * intensity;
    result.sunlightMultiplier *=
      1 + (definition.modifiers.sunlightMultiplier - 1) * intensity;
  }
  return {
    temperatureC: Math.max(-18, Math.min(18, result.temperatureC)),
    humidityOffset: Math.max(-0.35, Math.min(0.35, result.humidityOffset)),
    rainMultiplier: Math.max(0, Math.min(4, result.rainMultiplier)),
    evaporationMultiplier: Math.max(0.2, Math.min(2.5, result.evaporationMultiplier)),
    snowfallMultiplier: Math.max(0, Math.min(3, result.snowfallMultiplier)),
    sunlightMultiplier: Math.max(0.2, Math.min(1, result.sunlightMultiplier)),
  };
}

export type StartEventResult =
  | { ok: true; environment: EnvironmentState }
  | { ok: false; reason: string };

export function startEnvironmentalEvent(input: {
  environment: EnvironmentState;
  type: EnvironmentalEventType;
  intensity: number;
  durationTicks: number;
  origin: 'manual' | 'autonomous';
  tick: number;
  biomeId: BiomeId;
}): StartEventResult {
  if (!isEnvironmentalEventType(input.type)) {
    return { ok: false, reason: 'That environmental event is not supported.' };
  }
  const definition = ENVIRONMENTAL_EVENTS[input.type];
  if (!eventCompatibleWithBiome(input.type, input.biomeId)) {
    return { ok: false, reason: `${definition.name} is not supported in this biome.` };
  }
  if (input.environment.events.length >= ENVIRONMENT_EVENT_LIMIT) {
    return { ok: false, reason: 'Too many environmental events are active.' };
  }
  for (const active of input.environment.events) {
    if (eventsConflict(active.type, input.type)) {
      return {
        ok: false,
        reason: `${definition.name} conflicts with the active ${ENVIRONMENTAL_EVENTS[active.type].name}.`,
      };
    }
  }
  const cooldown = input.environment.eventCooldowns[input.type] ?? 0;
  if (input.tick < cooldown) {
    return {
      ok: false,
      reason: `${definition.name} is recovering and cannot start again yet.`,
    };
  }
  const duration = Math.max(
    definition.minDurationTicks,
    Math.min(definition.maxDurationTicks, Math.round(input.durationTicks)),
  );
  const intensity = Math.max(
    definition.minIntensity,
    Math.min(definition.maxIntensity, input.intensity),
  );
  const environment = cloneEnvironment(input.environment);
  const event: ActiveEnvironmentalEvent = {
    instanceId: `event-${input.tick}-${input.type}`,
    type: input.type,
    startTick: input.tick,
    endTick: input.tick + duration,
    intensity,
    origin: input.origin,
    status: 'active',
  };
  environment.events.push(event);
  environment.revision += 1;
  return { ok: true, environment };
}

export function endEnvironmentalEvent(
  environment: EnvironmentState,
  instanceId: string,
  tick: number,
): EnvironmentState {
  const next = cloneEnvironment(environment);
  const ended = next.events.find((event) => event.instanceId === instanceId);
  if (!ended) {
    return environment;
  }
  next.events = next.events.filter((event) => event.instanceId !== instanceId);
  next.eventCooldowns[ended.type] = Math.max(
    next.eventCooldowns[ended.type] ?? 0,
    tick + ENVIRONMENTAL_EVENTS[ended.type].cooldownTicks,
  );
  next.revision += 1;
  return next;
}

export function setEventFrequency(
  environment: EnvironmentState,
  frequency: EventFrequency,
): EnvironmentState {
  return { ...environment, eventFrequency: frequency };
}

/**
 * Expires events, updates cooldowns, and evaluates at most one autonomous
 * event at the start of a simulated day. One major event at a time.
 */
export function advanceEnvironmentalEvents(input: {
  environment: EnvironmentState;
  biomeId: BiomeId;
  grid: TerrainGrid;
  temperature: number;
  tick: number;
}): EnvironmentState {
  let environment = cloneEnvironment(input.environment);
  const expired = environment.events.filter((event) => input.tick >= event.endTick);
  if (expired.length > 0) {
    const endedIds = new Set(expired.map((event) => event.instanceId));
    environment.events = environment.events.filter((event) => !endedIds.has(event.instanceId));
    for (const event of expired) {
      environment.eventCooldowns[event.type] = Math.max(
        environment.eventCooldowns[event.type] ?? 0,
        input.tick + ENVIRONMENTAL_EVENTS[event.type].cooldownTicks,
      );
    }
    environment.revision += 1;
  }

  if (
    environment.eventFrequency !== 'disabled' &&
    environment.events.length === 0 &&
    input.tick % 144 === 0
  ) {
    const chance = EVENT_FREQUENCIES[environment.eventFrequency].chancePerDay;
    if (nextEventRandom(environment) < chance) {
      const candidates = (Object.keys(ENVIRONMENTAL_EVENTS) as EnvironmentalEventType[]).filter(
        (type) =>
          eligible(
            ENVIRONMENTAL_EVENTS[type],
            input.biomeId,
            input.grid,
            input.temperature,
            input.tick,
            environment,
          ),
      );
      if (candidates.length > 0) {
        const type = candidates[Math.floor(nextEventRandom(environment) * candidates.length)];
        if (type) {
          const definition = ENVIRONMENTAL_EVENTS[type];
          const intensity =
            definition.minIntensity +
            nextEventRandom(environment) * (definition.maxIntensity - definition.minIntensity);
          const duration =
            definition.minDurationTicks +
            Math.floor(
              nextEventRandom(environment) *
                (definition.maxDurationTicks - definition.minDurationTicks),
            );
          const result = startEnvironmentalEvent({
            environment,
            type,
            intensity,
            durationTicks: duration,
            origin: 'autonomous',
            tick: input.tick,
            biomeId: input.biomeId,
          });
          if (result.ok) {
            environment = result.environment;
          }
        }
      }
    }
  }

  return environment;
}

export function eventTypeForFrequency(value: string): EventFrequency {
  return value === 'rare' || value === 'occasional' || value === 'frequent' ? value : 'disabled';
}
