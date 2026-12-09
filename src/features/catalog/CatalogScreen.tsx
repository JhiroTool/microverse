import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/layout/Screen';
import { AppText } from '@/components/primitives/Text';
import { BiomeSwatch } from '@/components/world/BiomeSwatch';
import { BIOME_LIST } from '@/domain/biomes';
import { ENVIRONMENTAL_EVENTS } from '@/domain/environment/events';
import { WEATHER_LABELS } from '@/domain/environment/types';
import { TERRAIN_LABELS } from '@/domain/terrain/types';
import { SPECIES_LIST } from '@/domain/vegetation/species';
import { ORGANISM_SPECIES_LIST } from '@/domain/organisms/species';
import { colors, spacing } from '@/theme';

/**
 * Reference only. The catalog describes bundled biome definitions; it is not a
 * progression system and implies no unlockable content.
 */
export function CatalogScreen() {
  return (
    <Screen scroll edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <AppText variant="title">Catalog</AppText>
        <AppText variant="secondary">
          Biome references for the worlds you can build. Definitions are bundled with the
          app and work offline.
        </AppText>
      </View>

      <View>
        {BIOME_LIST.map((biome, index) => (
          <View key={biome.id}>
            {index > 0 ? <View style={styles.separator} /> : null}
            <View style={styles.entry}>
              <View style={styles.entryHeader}>
                <BiomeSwatch palette={biome.palette} size={44} />
                <View style={styles.entryTitle}>
                  <AppText variant="worldName">{biome.name}</AppText>
                  <AppText variant="secondary">{biome.climate}</AppText>
                </View>
                <AppText
                  variant="caption"
                  tone={biome.availability === 'available' ? colors.accent : colors.textDisabled}
                >
                  {biome.availability === 'available' ? 'Available' : 'Planned'}
                </AppText>
              </View>
              <AppText variant="body" style={styles.description}>
                {biome.description}
              </AppText>
              <AppText variant="secondary">{biome.terrainMix.join(' · ')}</AppText>
              <AppText variant="secondary">
                Defaults: {biome.environment.climate.defaultTemperatureC} °C ·{' '}
                {biome.environment.climate.defaultHumidityPct}% humidity ·{' '}
                {biome.environment.climate.defaultWaterCoveragePct}% water ·{' '}
                {biome.environment.climate.defaultVegetationDensityPct}% vegetation
              </AppText>
              <AppText variant="secondary">
                Seasons: {biome.environment.seasons.map((season) => season.label).join(' · ')}
              </AppText>
              <AppText variant="secondary">
                Typical weather:{' '}
                {[
                  ...new Set(
                    Object.values(biome.environment.weatherBySeason)
                      .flat()
                      .map((entry) => WEATHER_LABELS[entry.condition]),
                  ),
                ].join(' · ')}
              </AppText>
              <AppText variant="caption" tone={colors.textSecondary}>
                These are Microverse simulation definitions, not an authoritative climate reference.
              </AppText>
            </View>
          </View>
        ))}
      </View>

      <View style={styles.vegetationHeader}>
        <AppText variant="title">Vegetation</AppText>
        <AppText variant="secondary">
          Bundled Microverse species. These are simplified sandbox characteristics, not
          real-world botanical care instructions.
        </AppText>
      </View>

      <View>
        {SPECIES_LIST.map((species, index) => (
          <View key={species.id}>
            {index > 0 ? <View style={styles.separator} /> : null}
            <View style={styles.entry}>
              <View style={styles.entryHeader}>
                <View style={[styles.speciesSwatch, { backgroundColor: species.visual.color }]} />
                <View style={styles.entryTitle}>
                  <AppText variant="worldName">{species.name}</AppText>
                  <AppText variant="secondary">{species.category}</AppText>
                </View>
                <AppText variant="caption" tone={colors.textSecondary}>
                  {species.aquatic ? 'Aquatic' : 'Terrestrial'}
                </AppText>
              </View>
              <AppText variant="body" style={styles.description}>
                {species.description}
              </AppText>
              <AppText variant="secondary">
                Terrain: {species.compatibleSubstrates.map((substrate) => TERRAIN_LABELS[substrate as keyof typeof TERRAIN_LABELS]).join(' · ')}
                {species.aquatic ? ' · shallow water' : ''}
              </AppText>
              <AppText variant="secondary">
                Moisture {species.preferredMoisture.min}–{species.preferredMoisture.max} · sunlight{' '}
                {Math.round(species.preferredSunlight.min * 100)}–
                {Math.round(species.preferredSunlight.max * 100)}% · temperature{' '}
                {species.temperatureRange.min}–{species.temperatureRange.max} °C
              </AppText>
              <AppText variant="secondary">
                Growth {species.growthPerHour >= 0.04 ? 'fast' : species.growthPerHour >= 0.02 ? 'moderate' : 'slow'} · maturity at{' '}
                {Math.round(species.matureGrowth * 100)}% growth · lifespan{' '}
                {Math.round(species.maxLifespanTicks / 144)} days
              </AppText>
              <AppText variant="secondary">
                Water use {species.waterUsePerHour.toFixed(1)} · nutrients{' '}
                {species.nutrientUsePerHour.toFixed(1)} · seeds every{' '}
                {Math.round(species.reproduction.cooldownTicks / 144)}–{Math.round(species.reproduction.cooldownTicks / 144) + 1} days · shade{' '}
                {species.shade.strength > 0 ? `${Math.round(species.shade.strength * 100)}%` : 'none'}
              </AppText>
            </View>
          </View>
        ))}
      </View>

      <View style={styles.vegetationHeader}>
        <AppText variant="title">Organisms</AppText>
        <AppText variant="secondary">
          Bundled Microverse species. Values are simplified simulation characteristics,
          not scientific wildlife guidance. Relationships below are the rules the
          simulation actually implements.
        </AppText>
      </View>

      <View>
        {ORGANISM_SPECIES_LIST.map((species, index) => (
          <View key={species.id}>
            {index > 0 ? <View style={styles.separator} /> : null}
            <View style={styles.entry}>
              <View style={styles.entryHeader}>
                <View
                  style={[styles.speciesSwatch, { backgroundColor: species.visual.color }]}
                />
                <View style={styles.entryTitle}>
                  <AppText variant="worldName">{species.name}</AppText>
                  <AppText variant="secondary">
                    {species.role} · {species.habitat}
                  </AppText>
                </View>
                <AppText variant="caption" tone={colors.textSecondary}>
                  {species.activity === 'day' ? 'Day active' : species.activity === 'night' ? 'Night active' : 'Any time'}
                </AppText>
              </View>
              <AppText variant="body" style={styles.description}>
                {species.description}
              </AppText>
              <AppText variant="secondary">
                Habitat: {species.habitat} · water depth {species.minWaterDepth}–
                {species.maxWaterDepth} · moisture {species.moistureRange.min}–
                {species.moistureRange.max} · temperature{' '}
                {species.temperatureRange.min}–{species.temperatureRange.max} °C
              </AppText>
              <AppText variant="secondary">
                Food:{' '}
                {[
                  species.foods.vegetation.length > 0
                    ? species.foods.vegetation.join(', ')
                    : null,
                  species.foods.nectar ? 'nectar' : null,
                  species.foods.organic ? 'organic matter' : null,
                  species.foods.aquaticFood ? 'aquatic food' : null,
                  species.foods.prey.length > 0 ? `prey ${species.foods.prey.join(', ')}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </AppText>
              <AppText variant="secondary">
                Movement {species.speed} tile · search radius {species.searchRadius} · energy{' '}
                {species.energyCost}/h · hunger {species.hungerRate}/h · lifespan{' '}
                {Math.round(species.maxLifespanTicks / 144)} days · maturity{' '}
                {Math.round(species.maturityTicks / 144)} days
              </AppText>
              <AppText variant="secondary">
                Reproduction: {Math.round(species.reproduction.probability * 100)}% chance
                after cooldown, {species.reproduction.offspring} offspring · needs{' '}
                {Math.round(species.reproduction.minHealth * 100)}% health and{' '}
                {Math.round(species.reproduction.minEnergy * 100)}% energy
              </AppText>
            </View>
          </View>
        ))}
      </View>

      <View style={styles.vegetationHeader}>
        <AppText variant="title">Weather and environmental events</AppText>
        <AppText variant="secondary">
          Simulated environmental vocabulary. Weather is generated deterministically from
          biome, season and temperature; no real-world weather service is used.
        </AppText>
      </View>
      <View style={styles.entry}>
        <AppText variant="secondary">
          Weather states: {Object.values(WEATHER_LABELS).join(' · ')}
        </AppText>
        {Object.values(ENVIRONMENTAL_EVENTS).map((event) => (
          <AppText key={event.id} variant="secondary">
            {event.name}: {event.description}
          </AppText>
        ))}
        <AppText variant="caption" tone={colors.textSecondary}>
          Autonomous events are disabled by default. These descriptions are Microverse
          simulation definitions.
        </AppText>
      </View>

      <View style={styles.vegetationHeader}>
        <AppText variant="title">Ecological relationships</AppText>
        <AppText variant="secondary">
          These are the implemented relationships, not a complete food web.
        </AppText>
      </View>
      <View style={styles.entry}>
        <AppText variant="secondary">
          Sunlight and water support vegetation growth; mature flowering plants store
          bounded nectar and supply living plant biomass.
        </AppText>
        <AppText variant="secondary">
          Bees and butterflies consume nectar, visit mature flowers and give a bounded
          reproduction benefit to compatible plants.
        </AppText>
        <AppText variant="secondary">
          Snails graze compatible vegetation; earthworms and ants consume organic
          matter; fish depend on simplified aquatic food.
        </AppText>
        <AppText variant="secondary">
          Frogs prey on compatible insects. Predation resolves once, leaves a bounded
          carcass share, and only unconsumed biomass becomes organic matter.
        </AppText>
        <AppText variant="secondary">
          Passive decomposition and organism-assisted decomposition both return bounded
          nutrients, and no quantity of matter is recovered twice.
        </AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    paddingTop: spacing.sm,
  },
  entry: {
    gap: spacing.md,
    paddingVertical: spacing.xxl,
  },
  entryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  entryTitle: {
    flex: 1,
    gap: 2,
  },
  description: {
    maxWidth: 560,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  vegetationHeader: {
    gap: spacing.xs,
    paddingTop: spacing.xxl,
  },
  speciesSwatch: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
});
