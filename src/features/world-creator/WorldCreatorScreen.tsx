import Feather from '@expo/vector-icons/Feather';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { InlineError } from '@/components/feedback/InlineError';
import { useToast } from '@/components/feedback/Toast';
import { PageHeader } from '@/components/layout/PageHeader';
import { Screen } from '@/components/layout/Screen';
import { Button } from '@/components/primitives/Button';
import { IconButton } from '@/components/primitives/IconButton';
import { SectionHeading } from '@/components/primitives/SectionHeading';
import { SegmentedControl } from '@/components/primitives/SegmentedControl';
import { AppText } from '@/components/primitives/Text';
import { TextField } from '@/components/primitives/TextField';
import { BiomeSwatch } from '@/components/world/BiomeSwatch';
import { BIOME_LIST } from '@/domain/biomes';
import { GOALS } from '@/domain/challenges/goals';
import type { GoalId } from '@/domain/challenges/types';
import {
  INITIAL_HUMIDITY,
  INITIAL_TEMPERATURE,
  INITIAL_VEGETATION_DENSITY,
  INITIAL_WATER_COVERAGE,
  SEED_MAX,
  SEED_MIN,
  WORLD_NAME_MAX_LENGTH,
  WORLD_SIZE_IDS,
  WORLD_SIZES,
  findSizePreset,
  findSizePresetById,
  type WorldSizeId,
} from '@/domain/world/constants';
import { createInitialDraft } from '@/domain/world/draft';
import { suggestSeed, suggestWorldName } from '@/domain/world/naming';
import type { WorldDraft } from '@/domain/world/types';
import { findIssue, parseSeed, validateWorldConfig, validateWorldName } from '@/domain/world/validation';
import { SliderField } from '@/components/primitives/SliderField';
import { haptics } from '@/services/haptics';
import { useWorldsStore } from '@/store/worldsStore';
import { colors, layout, radius, spacing } from '@/theme';

export function WorldCreatorScreen() {
  const router = useRouter();
  const toast = useToast();
  const createWorld = useWorldsStore((state) => state.create);
  const generateWorld = useWorldsStore((state) => state.generate);

  const [goalId, setGoalId] = useState<GoalId | null>(null);
  const [initialSeed] = useState(() => suggestSeed());
  const [draft, setDraft] = useState<WorldDraft>(() => createInitialDraft(initialSeed));
  const [seedText, setSeedText] = useState(() => String(initialSeed));
  const [nameTouched, setNameTouched] = useState(false);
  const [seedTouched, setSeedTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [creating, setCreating] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const nameValidation = validateWorldName(draft.name);
  const seedValidation = parseSeed(seedText);
  const nameError = (nameTouched || submitted) && !nameValidation.ok
    ? findIssue(nameValidation.issues, 'name')
    : null;
  const seedError = (seedTouched || submitted) && !seedValidation.ok
    ? findIssue(seedValidation.issues, 'seed')
    : null;

  const selectedSizeId: WorldSizeId =
    findSizePreset(draft.width, draft.height)?.id ?? 'medium';

  function update<K extends keyof WorldDraft>(key: K, value: WorldDraft[K]) {
    setDraft((previous) => ({ ...previous, [key]: value }));
  }

  const handleRandomSeed = () => {
    const next = suggestSeed();
    setSeedText(String(next));
    update('seed', next);
    setSeedTouched(true);
    haptics.tap();
  };

  const handleResetSeed = () => {
    setSeedText(String(initialSeed));
    update('seed', initialSeed);
    setSeedTouched(true);
  };

  const handleCopySeed = async () => {
    if (!seedValidation.ok) {
      return;
    }
    try {
      await Clipboard.setStringAsync(String(seedValidation.value));
      toast.show('Seed copied');
    } catch {
      toast.show('The seed could not be copied.');
    }
  };

  const handleSizeChange = (sizeId: WorldSizeId) => {
    const preset = findSizePresetById(sizeId);
    update('width', preset.width);
    update('height', preset.height);
    haptics.select();
  };

  const handleCreate = async () => {
    if (creating) {
      return;
    }
    setSubmitted(true);
    setSubmitError(null);

    if (!nameValidation.ok || !seedValidation.ok) {
      setSubmitError('Check the highlighted fields before creating this world.');
      haptics.warn();
      return;
    }

    const validation = validateWorldConfig({ ...draft, seed: seedValidation.value });
    if (!validation.ok) {
      setSubmitError(validation.issues[0]?.message ?? 'This configuration is not valid.');
      haptics.warn();
      return;
    }

    setCreating(true);
    try {
      const world = await createWorld(validation.value, goalId);
      try {
        await generateWorld(world.id);
        haptics.success();
        toast.show('Terrain generated');
      } catch {
        // The world row exists, so the studio can explain the failure and offer
        // a retry instead of this screen creating a duplicate world.
        haptics.warn();
      }
      router.replace({ pathname: '/world/[worldId]', params: { worldId: world.id } });
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : 'This world could not be saved.',
      );
      haptics.warn();
    } finally {
      setCreating(false);
    }
  };

  return (
    <Screen
      scroll
      edges={['top', 'left', 'right', 'bottom']}
      footer={
        <View style={styles.footer}>
          {creating ? (
            <AppText variant="caption" tone={colors.textSecondary} style={styles.generatingNote}>
              Generating terrain from this seed…
            </AppText>
          ) : null}
          <Button
            label="Create world"
            onPress={() => void handleCreate()}
            loading={creating}
          />
        </View>
      }
    >
      <View>
        <PageHeader onBack={() => router.back()} />
        <View style={styles.titleBlock}>
          <AppText variant="title">New world</AppText>
          <AppText variant="secondary">
            The same seed and conditions always generate the same starting terrain. Generation
            runs on this device.
          </AppText>
        </View>
      </View>

      <View style={styles.section}>
        <SectionHeading eyebrow="Identity" title="Name" />
        <TextField
          label="World name"
          value={draft.name}
          onChangeText={(value) => update('name', value)}
          onBlur={() => setNameTouched(true)}
          error={nameError}
          helper={`${Array.from(draft.name).length}/${WORLD_NAME_MAX_LENGTH} characters`}
          maxLength={WORLD_NAME_MAX_LENGTH}
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="next"
          placeholder="Name this world"
          suffix={
            <IconButton
              icon="shuffle"
              accessibilityLabel="Suggest a name"
              onPress={() => {
                update('name', suggestWorldName());
                setNameTouched(true);
                haptics.tap();
              }}
            />
          }
        />
      </View>

      <View style={styles.section}>
        <SectionHeading
          eyebrow="Biome"
          title="Where this world begins"
          description="Five biomes share one deterministic simulation engine. Each has its own terrain, climate, species and seasonal calendar."
        />
        <View>
          {BIOME_LIST.map((biome) => {
            const available = biome.availability === 'available';
            const selected = draft.biomeId === biome.id;
            return (
              <Pressable
                key={biome.id}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: !available }}
                accessibilityLabel={
                  available ? biome.name : `${biome.name}, not available yet`
                }
                disabled={!available}
                onPress={() => {
                  const climate = biome.environment.climate;
                  setDraft((previous) => ({
                    ...previous,
                    biomeId: biome.id,
                    initialTemperature: Math.max(
                      INITIAL_TEMPERATURE.min,
                      Math.min(INITIAL_TEMPERATURE.max, climate.defaultTemperatureC),
                    ),
                    initialHumidity: climate.defaultHumidityPct,
                    initialWaterCoverage: climate.defaultWaterCoveragePct,
                    initialVegetationDensity: climate.defaultVegetationDensityPct,
                  }));
                  haptics.select();
                }}
                style={({ pressed }) => [
                  styles.biomeRow,
                  selected && styles.biomeRowSelected,
                  pressed && !selected && styles.biomeRowPressed,
                  !available && styles.biomeRowDisabled,
                ]}
              >
                <BiomeSwatch palette={biome.palette} size={40} />
                <View style={styles.biomeCopy}>
                  <AppText variant="heading" style={styles.biomeName}>
                    {biome.name}
                  </AppText>
                  <AppText variant="secondary" numberOfLines={2}>
                    {biome.climate}
                    {' · '}
                    {biome.environment.climate.defaultTemperatureC} °C ·{' '}
                    {biome.environment.climate.defaultHumidityPct}% humidity
                  </AppText>
                </View>
                {selected ? (
                  <Feather name="check" size={18} color={colors.accent} />
                ) : !available ? (
                  <AppText variant="caption">Planned</AppText>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <SectionHeading
          eyebrow="Extent"
          title="World size"
          description="Provisional presets. These limits will be revisited after rendering profiling."
        />
        <SegmentedControl
          accessibilityLabel="World size"
          value={selectedSizeId}
          onChange={handleSizeChange}
          options={WORLD_SIZE_IDS.map((sizeId) => ({
            value: sizeId,
            label: WORLD_SIZES[sizeId].label,
            caption: `${WORLD_SIZES[sizeId].width} × ${WORLD_SIZES[sizeId].height}`,
          }))}
        />
      </View>

      <View style={styles.section}>
        <SectionHeading
          eyebrow="Challenge"
          title="A reason to build"
          description="Pick a goal with a deadline, or keep a free sandbox. A goal never changes the simulation rules."
        />
        <View>
          {[
            { id: null, name: 'Sandbox', description: 'No goal and no deadline. Build and watch.' },
            ...GOALS.map((goal) => ({
              id: goal.id,
              name: goal.name,
              description: `${goal.description} Deadline: ${goal.durationDays} days.`,
            })),
          ].map((option) => {
            const selected = goalId === option.id;
            return (
              <Pressable
                key={option.id ?? 'sandbox'}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={option.name}
                onPress={() => {
                  setGoalId(option.id);
                  haptics.select();
                }}
                style={({ pressed }) => [
                  styles.biomeRow,
                  selected && styles.biomeRowSelected,
                  pressed && !selected && styles.biomeRowPressed,
                ]}
              >
                <View style={styles.biomeCopy}>
                  <AppText variant="heading" style={styles.biomeName}>
                    {option.name}
                  </AppText>
                  <AppText variant="secondary" numberOfLines={2}>
                    {option.description}
                  </AppText>
                </View>
                {selected ? <Feather name="check" size={18} color={colors.accent} /> : null}
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <SectionHeading
          eyebrow="Generation"
          title="Seed"
          description="The same seed and settings will always produce the same starting terrain."
        />
        <TextField
          label="Seed"
          value={seedText}
          onChangeText={(value) => {
            const digits = value.replace(/[^0-9]/g, '').slice(0, 10);
            setSeedText(digits);
            const parsed = parseSeed(digits);
            if (parsed.ok) {
              update('seed', parsed.value);
            }
          }}
          onBlur={() => setSeedTouched(true)}
          error={seedError}
          keyboardType="number-pad"
          returnKeyType="done"
          maxLength={10}
          suffix={
            <View style={styles.seedActions}>
              <IconButton
                icon="shuffle"
                accessibilityLabel="Generate a random seed"
                onPress={handleRandomSeed}
              />
              <IconButton
                icon="copy"
                accessibilityLabel="Copy seed"
                onPress={() => void handleCopySeed()}
                disabled={!seedValidation.ok}
              />
            </View>
          }
        />
        <View style={styles.seedMeta}>
          <AppText variant="secondary">
            {SEED_MIN} – {SEED_MAX}
          </AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reset seed to the original value"
            onPress={handleResetSeed}
            hitSlop={8}
          >
            <AppText variant="secondary" tone={colors.textSecondary}>
              Reset seed
            </AppText>
          </Pressable>
        </View>
      </View>

      <View style={styles.section}>
        <SectionHeading
          eyebrow="Initial conditions"
          title="Generation parameters"
          description="These values describe how the world should be generated. They are not live measurements."
        />
        <SliderField
          label="Temperature"
          value={draft.initialTemperature}
          min={INITIAL_TEMPERATURE.min}
          max={INITIAL_TEMPERATURE.max}
          step={INITIAL_TEMPERATURE.step}
          unit="°C"
          onChange={(value) => update('initialTemperature', value)}
        />
        <SliderField
          label="Humidity"
          value={draft.initialHumidity}
          min={INITIAL_HUMIDITY.min}
          max={INITIAL_HUMIDITY.max}
          step={INITIAL_HUMIDITY.step}
          unit="%"
          onChange={(value) => update('initialHumidity', value)}
        />
        <SliderField
          label="Water coverage"
          value={draft.initialWaterCoverage}
          min={INITIAL_WATER_COVERAGE.min}
          max={INITIAL_WATER_COVERAGE.max}
          step={INITIAL_WATER_COVERAGE.step}
          unit="%"
          onChange={(value) => update('initialWaterCoverage', value)}
        />
        <SliderField
          label="Vegetation density"
          value={draft.initialVegetationDensity}
          min={INITIAL_VEGETATION_DENSITY.min}
          max={INITIAL_VEGETATION_DENSITY.max}
          step={INITIAL_VEGETATION_DENSITY.step}
          unit="%"
          onChange={(value) => update('initialVegetationDensity', value)}
        />
        <SegmentedControl
          accessibilityLabel="Starting biodiversity"
          value={draft.initialBiodiversity}
          onChange={(value) => update('initialBiodiversity', value)}
          options={[
            { value: 'none', label: 'No organisms', caption: 'Migrated default' },
            { value: 'low', label: 'Low', caption: '2 per viable species' },
            { value: 'balanced', label: 'Balanced', caption: '4 per viable species' },
          ]}
        />
        <AppText variant="caption" tone={colors.textSecondary}>
          Starting organisms use this world’s seed and are placed only on compatible
          tiles with a real food source. Existing worlds stay at no organisms.
        </AppText>
      </View>

      {submitError ? <InlineError message={submitError} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  titleBlock: {
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  section: {
    gap: spacing.lg,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingHorizontal: layout.screenPadding,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  generatingNote: {
    textAlign: 'center',
  },
  biomeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: radius.md,
  },
  biomeRowSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentMuted,
  },
  biomeRowPressed: {
    backgroundColor: colors.pressed,
  },
  biomeRowDisabled: {
    opacity: 0.55,
  },
  biomeCopy: {
    flex: 1,
    gap: 2,
  },
  biomeName: {
    fontSize: 15,
  },
  seedActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  seedMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
