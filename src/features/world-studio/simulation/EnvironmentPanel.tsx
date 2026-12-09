import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/primitives/Button';
import { IconButton } from '@/components/primitives/IconButton';
import { SliderField } from '@/components/primitives/SliderField';
import { AppText } from '@/components/primitives/Text';
import {
  BASELINE_TEMPERATURE_RANGE,
  RAIN_INTENSITY_RANGE,
  SUNLIGHT_MODIFIER_RANGE,
} from '@/domain/simulation/constants';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { VegetationState } from '@/domain/vegetation/types';
import { getBiome, isBiomeId } from '@/domain/biomes';
import { positionalSeason } from '@/domain/environment/seasons';
import {
  ENVIRONMENTAL_EVENTS,
  EVENT_FREQUENCIES,
  eventCompatibleWithBiome,
} from '@/domain/environment/events';
import {
  WEATHER_LABELS,
  type EnvironmentalEventType,
  type EventFrequency,
  type WeatherCondition,
} from '@/domain/environment/types';
import { ORGANISM_SPECIES_LIST } from '@/domain/organisms/species';
import type {
  OrganismSpeciesId,
  OrganismState,
} from '@/domain/organisms/types';
import type { World } from '@/domain/world/types';
import type { SimulationCommand } from '@/engine/simulation/commands';
import {
  TERRAIN_OVERLAYS,
  type TerrainOverlayId,
} from '@/rendering/environment/overlay';
import { colors, radius, spacing } from '@/theme';

import { percentLabel, rainLabelOf, weatherLabelOf } from './labels';

const OVERLAY_LEGEND: Record<TerrainOverlayId, string> = {
  normal: 'Natural terrain colours.',
  moisture: 'Brown marks dry soil, blue marks saturated soil.',
  elevation: 'Dark green marks low ground, pale marks high ground.',
  water: 'Blue appears only where surface water is present.',
  vegetation: 'Each living plant is tinted with its species colour; brown marks dead vegetation.',
  health: 'Red marks low plant health, green marks healthy vegetation.',
  nutrients: 'Brown marks depleted available nutrients, green marks replenished soil.',
  shade: 'Dark blue marks ground shaded by nearby mature vegetation.',
  organisms: 'Each living organism is tinted with its species colour.',
  habitat: 'Green marks habitat compatible with the selected species; brown marks unsuitable tiles.',
  food: 'Yellow marks nectar, blue marks aquatic food, brown marks organic matter.',
  organic: 'Brown marks scarce organic matter, green marks accumulated organic matter.',
  population: 'Green marks sparse organism occupancy, red marks crowded tiles.',
};

export interface EnvironmentPanelProps {
  simulation: WorldSimulation;
  world: World;
  vegetation?: VegetationState | null;
  organisms?: OrganismState | null;
  organismSpecies: OrganismSpeciesId;
  onOrganismSpeciesChange: (species: OrganismSpeciesId) => void;
  overlay: TerrainOverlayId;
  onOverlayChange: (overlay: TerrainOverlayId) => void;
  onCommand: (command: SimulationCommand) => void;
  /** Optional best-effort safety snapshot before a major manual event. */
  onBeforeEvent?: () => Promise<void>;
  onClose: () => void;
}

/**
 * Environmental controls.
 *
 * Every slider changes a *target* or modifier; the current simulated values are
 * shown separately in the live section. Resetting controls never touches
 * terrain, simulated time or accumulated water.
 */
export function EnvironmentPanel({
  simulation,
  world,
  vegetation,
  organisms,
  organismSpecies,
  onOrganismSpeciesChange,
  overlay,
  onOverlayChange,
  onCommand,
  onBeforeEvent,
  onClose,
}: EnvironmentPanelProps) {
  const controls = simulation.controls;
  const rainActive = controls.rainActive && simulation.rainfallIntensity > 0;
  const biome = isBiomeId(world.biomeId) ? getBiome(world.biomeId) : null;
  const environment = simulation.environment;
  const [overrideIntensity, setOverrideIntensity] = useState(65);
  const [overrideTicks, setOverrideTicks] = useState(12);
  const [eventIntensity, setEventIntensity] = useState(60);
  const [eventDays, setEventDays] = useState(3);
  const season =
    biome && environment
      ? positionalSeason(
          { yearDays: biome.environment.yearDays, seasons: biome.environment.seasons },
          simulation.tick,
          environment.seasonsEnabled,
        )
      : null;
  const allWeatherChoices: WeatherCondition[] = [
    'clear',
    'cloudy',
    'light_rain',
    'moderate_rain',
    'heavy_rain',
    'fog',
    'light_snow',
    'heavy_snow',
  ];
  const weatherChoices = allWeatherChoices.filter((condition) =>
    condition === 'light_snow' || condition === 'heavy_snow'
      ? biome?.environment.climate.snowEligible === true
      : true,
  );

  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <AppText variant="heading">Environment</AppText>
        <IconButton
          icon="x"
          accessibilityLabel="Close environment controls"
          onPress={onClose}
        />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.section}>
          <AppText variant="caption" tone={colors.textSecondary}>
            CURRENT CONDITIONS
          </AppText>
          <View style={styles.valuesRow}>
            <Value label="TEMP" value={`${simulation.temperature.toFixed(1)} °C`} />
            <Value label="HUMIDITY" value={percentLabel(simulation.humidity)} />
            <Value label="SUNLIGHT" value={percentLabel(simulation.sunlight)} />
            <Value label="WEATHER" value={weatherLabelOf(simulation.weather)} />
          </View>
        </View>

        {vegetation ? (
          <View style={styles.section}>
            <AppText variant="caption" tone={colors.textSecondary}>
              ECOSYSTEM
            </AppText>
            <View style={styles.valuesRow}>
              <Value label="LIVING" value={`${vegetation.stats.living}`} />
              <Value label="COVER" value={percentLabel(vegetation.stats.coverage)} />
              <Value label="SPECIES" value={`${vegetation.stats.speciesCount}`} />
              <Value label="HEALTH" value={percentLabel(vegetation.stats.averageHealth)} />
            </View>
            <AppText variant="caption" tone={colors.textSecondary}>
              Natural reproduction is {vegetation.reproductionEnabled ? 'enabled' : 'disabled'}.
              Dead plants decompose and return part of their biomass to available nutrients.
            </AppText>
          </View>
        ) : null}

        {organisms ? (
          <View style={styles.section}>
            <AppText variant="caption" tone={colors.textSecondary}>
              ORGANISMS AND BIODIVERSITY
            </AppText>
            <View style={styles.valuesRow}>
              <Value label="LIVING" value={`${organisms.stats.living}`} />
              <Value label="SPECIES" value={`${organisms.stats.speciesCount}`} />
              <Value
                label="HEALTH"
                value={percentLabel(organisms.stats.averageHealth)}
              />
              <Value
                label="BIRTHS / DEATHS"
                value={`${organisms.stats.births} / ${organisms.stats.deaths}`}
              />
            </View>
            <AppText variant="caption" tone={colors.textSecondary}>
              Species richness counts distinct living species. Organism reproduction is{' '}
              {organisms.reproductionEnabled ? 'enabled' : 'disabled'}.
            </AppText>
          </View>
        ) : null}

        <View style={styles.section}>
          <AppText variant="caption" tone={colors.textSecondary}>
            VIEW
          </AppText>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.overlayRow}
            accessibilityLabel="World overlay"
          >
            {TERRAIN_OVERLAYS.map((option) => {
              const selected = option.id === overlay;
              return (
                <Pressable
                  key={option.id}
                  accessibilityRole="radio"
                  accessibilityLabel={`${option.label} overlay`}
                  accessibilityState={{ selected }}
                  onPress={() => onOverlayChange(option.id)}
                  style={[styles.overlayChip, selected && styles.overlayChipSelected]}
                >
                  <AppText
                    variant="caption"
                    tone={selected ? colors.accent : colors.textSecondary}
                    numberOfLines={1}
                  >
                    {option.label}
                  </AppText>
                </Pressable>
              );
            })}
          </ScrollView>
          {overlay === 'habitat' ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.overlayRow}
              accessibilityLabel="Species habitat overlay"
            >
              {ORGANISM_SPECIES_LIST.map((definition) => {
                const selected = definition.id === organismSpecies;
                return (
                  <Pressable
                    key={definition.id}
                    accessibilityRole="radio"
                    accessibilityLabel={`${definition.name} habitat overlay`}
                    accessibilityState={{ selected }}
                    onPress={() => onOrganismSpeciesChange(definition.id)}
                    style={[styles.overlayChip, selected && styles.overlayChipSelected]}
                  >
                    <View
                      style={[styles.speciesDot, { backgroundColor: definition.visual.color }]}
                    />
                    <AppText
                      variant="caption"
                      tone={selected ? colors.accent : colors.textSecondary}
                    >
                      {definition.name}
                    </AppText>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
          <AppText variant="caption" tone={colors.textSecondary}>
            {OVERLAY_LEGEND[overlay]}
          </AppText>
        </View>

        <View style={styles.section}>
          <AppText variant="caption" tone={colors.textSecondary}>
            CONTROLS · TARGETS
          </AppText>
          <SliderField
            label="Baseline temperature"
            value={controls.baselineTemperature}
            min={BASELINE_TEMPERATURE_RANGE.min}
            max={BASELINE_TEMPERATURE_RANGE.max}
            step={BASELINE_TEMPERATURE_RANGE.step}
            unit="°C"
            onChange={(celsius) =>
              onCommand({ type: 'SetBaselineTemperature', celsius })
            }
          />
          <SliderField
            label="Humidity target"
            value={Math.round(controls.humidityTarget * 100)}
            min={0}
            max={100}
            step={5}
            unit="%"
            onChange={(value) =>
              onCommand({ type: 'SetHumidityTarget', value: value / 100 })
            }
          />
          <SliderField
            label="Sunlight modifier"
            value={Math.round(controls.sunlightModifier * 100)}
            min={SUNLIGHT_MODIFIER_RANGE.min * 100}
            max={SUNLIGHT_MODIFIER_RANGE.max * 100}
            step={5}
            unit="%"
            onChange={(value) =>
              onCommand({ type: 'SetSunlightModifier', value: value / 100 })
            }
          />
          <AppText variant="caption" tone={colors.textSecondary}>
            Targets move the simulation gradually; they never replace the natural
            day-and-night cycle.
          </AppText>
        </View>

        <View style={styles.section}>
          <AppText variant="caption" tone={colors.textSecondary}>
            RAIN · {rainLabelOf(simulation.rainfallIntensity).toUpperCase()}
          </AppText>
          <SliderField
            label="Rain intensity"
            value={Math.round(controls.rainIntensity * 100)}
            min={RAIN_INTENSITY_RANGE.min * 100}
            max={RAIN_INTENSITY_RANGE.max * 100}
            step={5}
            unit="%"
            onChange={(value) => onCommand({ type: 'SetRainIntensity', value: value / 100 })}
          />
          <View style={styles.buttonRow}>
            <Button
              label={rainActive ? 'Raining' : 'Start rain'}
              icon="cloud-rain"
              variant="secondary"
              disabled={rainActive}
              onPress={() => onCommand({ type: 'StartRain' })}
              style={styles.button}
            />
            <Button
              label="Stop rain"
              icon="cloud-off"
              variant="secondary"
              disabled={!rainActive}
              onPress={() => onCommand({ type: 'StopRain' })}
              style={styles.button}
            />
          </View>
          <AppText variant="caption" tone={colors.textSecondary}>
            Rain adds soil moisture, then pools in low ground once the soil can no
            longer absorb it. Paused simulation does not accumulate rain.
          </AppText>
        </View>

        {environment ? (
          <View style={styles.section}>
            <AppText variant="caption" tone={colors.textSecondary}>
              SEASON · WEATHER · EVENTS
            </AppText>
            {season ? (
              <AppText variant="secondary">
                {season.season.label} · Year {season.year} ·{' '}
                {Math.round(season.progress * 100)}% through the season · next{' '}
                {season.upcoming.label}
              </AppText>
            ) : null}
            <View style={styles.valuesRow}>
              <Value label="SNOW" value={percentLabel(average(environment.snow))} />
              <Value label="ICE" value={percentLabel(average(environment.ice))} />
              <Value
                label="AUTONOMOUS"
                value={environment.autonomousWeather ? 'On' : 'Off'}
              />
              <Value
                label="SEASONS"
                value={environment.seasonsEnabled ? 'On' : 'Off'}
              />
            </View>
            <View style={styles.buttonRow}>
              <Button
                label={environment.autonomousWeather ? 'Autonomous weather on' : 'Autonomous weather off'}
                variant="secondary"
                onPress={() =>
                  onCommand({
                    type: 'SetAutonomousWeather',
                    enabled: !environment.autonomousWeather,
                  })
                }
                style={styles.button}
              />
              <Button
                label={environment.seasonsEnabled ? 'Seasons on' : 'Seasons off'}
                variant="secondary"
                onPress={() =>
                  onCommand({
                    type: 'SetSeasonsEnabled',
                    enabled: !environment.seasonsEnabled,
                  })
                }
                style={styles.button}
              />
            </View>

            <AppText variant="caption" tone={colors.textSecondary}>
              MANUAL WEATHER OVERRIDE
            </AppText>
            <SliderField
              label="Override intensity"
              value={overrideIntensity}
              min={0}
              max={100}
              step={5}
              unit="%"
              onChange={setOverrideIntensity}
            />
            <SliderField
              label="Override duration"
              value={overrideTicks}
              min={1}
              max={36}
              step={1}
              unit=" ticks"
              onChange={setOverrideTicks}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.overlayRow}
              accessibilityLabel="Manual weather condition"
            >
              {weatherChoices.map((condition) => (
                <Pressable
                  key={condition}
                  accessibilityRole="button"
                  accessibilityLabel={`Set ${WEATHER_LABELS[condition]} weather`}
                  onPress={() =>
                    onCommand({
                      type: 'SetWeatherOverride',
                      condition,
                      intensity: condition === 'clear' ? 0 : overrideIntensity / 100,
                      durationTicks: overrideTicks,
                    })
                  }
                  style={styles.overlayChip}
                >
                  <AppText variant="caption" tone={colors.textSecondary}>
                    {WEATHER_LABELS[condition]}
                  </AppText>
                </Pressable>
              ))}
            </ScrollView>
            <Button
              label="Return to natural weather"
              variant="ghost"
              onPress={() => onCommand({ type: 'ClearWeatherOverride' })}
            />
            <AppText variant="caption" tone={colors.textSecondary}>
              Weather changes actual rainfall, snowfall, cloud cover and effective
              sunlight. Manual overrides last 12 ticks and then release control.
            </AppText>

            <AppText variant="caption" tone={colors.textSecondary}>
              AUTONOMOUS EVENTS · {EVENT_FREQUENCIES[environment.eventFrequency].label.toUpperCase()}
            </AppText>
            <AppText variant="secondary">
              {EVENT_FREQUENCIES[environment.eventFrequency].description} At most one major
              autonomous event runs at a time.
            </AppText>
            <SliderField
              label="Manual event intensity"
              value={eventIntensity}
              min={30}
              max={100}
              step={5}
              unit="%"
              onChange={setEventIntensity}
            />
            <SliderField
              label="Manual event duration"
              value={eventDays}
              min={1}
              max={7}
              step={1}
              unit=" days"
              onChange={setEventDays}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.overlayRow}
              accessibilityLabel="Autonomous environmental event frequency"
            >
              {(['disabled', 'rare', 'occasional', 'frequent'] as EventFrequency[]).map(
                (frequency) => (
                  <Pressable
                    key={frequency}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: environment.eventFrequency === frequency }}
                    onPress={() => onCommand({ type: 'SetEventFrequency', frequency })}
                    style={[
                      styles.overlayChip,
                      environment.eventFrequency === frequency && styles.overlayChipSelected,
                    ]}
                  >
                    <AppText variant="caption" tone={colors.textSecondary}>
                      {EVENT_FREQUENCIES[frequency].label}
                    </AppText>
                  </Pressable>
                ),
              )}
            </ScrollView>

            {biome ? (
              <View style={styles.eventList}>
                {(Object.keys(ENVIRONMENTAL_EVENTS) as EnvironmentalEventType[])
                  .filter((type) => eventCompatibleWithBiome(type, biome.id))
                  .map((type) => {
                    const definition = ENVIRONMENTAL_EVENTS[type];
                    return (
                      <Pressable
                        key={type}
                        accessibilityRole="button"
                        accessibilityLabel={`Trigger ${definition.name}`}
                        onPress={() => {
                          void (async () => {
                            await onBeforeEvent?.();
                            onCommand({
                              type: 'TriggerEnvironmentalEvent',
                              eventType: type,
                              intensity: eventIntensity / 100,
                              durationTicks: eventDays * 144,
                            });
                          })();
                        }}
                        style={styles.eventRow}
                      >
                        <View style={styles.eventCopy}>
                          <AppText variant="body">{definition.name}</AppText>
                          <AppText variant="caption" tone={colors.textSecondary}>
                            {definition.description}
                          </AppText>
                        </View>
                        <Feather name="play" size={16} color={colors.textSecondary} />
                      </Pressable>
                    );
                  })}
              </View>
            ) : null}

            {environment.events.length > 0 ? (
              <View style={styles.eventList}>
                {environment.events.map((event) => (
                  <View key={event.instanceId} style={styles.eventRow}>
                    <View style={styles.eventCopy}>
                      <AppText variant="body">
                        {ENVIRONMENTAL_EVENTS[event.type].name} ·{' '}
                        {Math.round(event.intensity * 100)}%
                      </AppText>
                      <AppText variant="caption" tone={colors.textSecondary}>
                        {Math.max(0, event.endTick - simulation.tick)} ticks remaining ·{' '}
                        {event.origin}
                      </AppText>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`End ${ENVIRONMENTAL_EVENTS[event.type].name}`}
                      onPress={() =>
                        onCommand({
                          type: 'EndEnvironmentalEvent',
                          instanceId: event.instanceId,
                        })
                      }
                    >
                      <AppText variant="caption" tone={colors.accent}>
                        End
                      </AppText>
                    </Pressable>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={styles.section}>
          <Button
            label="Reset environment controls"
            icon="rotate-ccw"
            variant="ghost"
            onPress={() =>
              onCommand({
                type: 'ResetControls',
                baselineTemperature: world.initialTemperature,
                humidityTarget: world.initialHumidity / 100,
              })
            }
            accessibilityHint="Restores the starting targets. Terrain, time and water are kept."
          />
          <AppText variant="caption" tone={colors.textSecondary}>
            Reset restores this world’s starting targets only. Terrain, simulated time
            and accumulated water are kept.
          </AppText>
        </View>
      </ScrollView>
    </View>
  );
}

function average(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  let sum = 0;
  for (const value of values) {
    sum += value;
  }
  return sum / values.length / 255;
}

function Value({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.value}>
      <AppText variant="caption" tone={colors.textSecondary}>
        {label}
      </AppText>
      <AppText variant="mono">{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    left: spacing.sm,
    right: spacing.sm,
    bottom: spacing.sm,
    maxHeight: '82%',
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: spacing.lg,
    paddingRight: spacing.xs,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  scroll: {
    flexShrink: 1,
  },
  scrollContent: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  section: {
    gap: spacing.sm,
  },
  valuesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  value: {
    minWidth: 72,
    gap: 2,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  overlayRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  overlayChip: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  overlayChipSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentMuted,
  },
  speciesDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 4,
  },
  button: {
    flex: 1,
  },
  eventList: {
    gap: spacing.xs,
  },
  eventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
  },
  eventCopy: {
    flex: 1,
    gap: 2,
  },
});
