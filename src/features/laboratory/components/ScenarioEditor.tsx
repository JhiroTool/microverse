import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/primitives/Button';
import { IconButton } from '@/components/primitives/IconButton';
import { SegmentedControl } from '@/components/primitives/SegmentedControl';
import { SwitchRow } from '@/components/primitives/SwitchRow';
import { AppText } from '@/components/primitives/Text';
import { TextField } from '@/components/primitives/TextField';
import { EXPERIMENT_VARIABLES, getExperimentVariable } from '@/domain/experiments/variables';
import { rebuildIntervention } from '@/domain/experiments/interventions';
import type {
  ExperimentIntervention,
  ExperimentVariableDefinition,
  ExperimentVariableId,
  ExperimentVariableValue,
  ScenarioDefinition,
} from '@/domain/experiments/types';
import { MAX_INTERVENTIONS_PER_SCENARIO } from '@/domain/experiments/types';
import { colors, radius, spacing } from '@/theme';
import { createLocalId } from '@/utils/random';

const MAX_VISIBLE_INTERVENTIONS = 6;

function defaultVariableValue(id: ExperimentVariableId): number | boolean | string {
  switch (id) {
    case 'baseline_temperature':
      return 20;
    case 'humidity_target':
      return 0.6;
    case 'rain_intensity':
      return 0.5;
    case 'sunlight_modifier':
      return 1;
    case 'autonomous_weather':
    case 'seasons_enabled':
      return true;
    case 'event_frequency':
      return 'occasional';
    default:
      return 0;
  }
}

function formatVariableValue(
  definition: ExperimentVariableDefinition,
  value: number | boolean | string,
): string {
  if (typeof value === 'boolean') {
    return value ? 'On' : 'Off';
  }
  if (typeof value === 'number') {
    return definition.unit === 'fraction' ? String(value) : `${value} ${definition.unit}`;
  }
  return String(value);
}

export function describeVariableValue(
  variableId: ExperimentVariableId,
  value: number | boolean | string,
): string {
  const definition = getExperimentVariable(variableId);
  return `${definition.label}: ${formatVariableValue(definition, value)}`;
}

interface ValueControlProps {
  definition: ExperimentVariableDefinition;
  value: number | boolean | string;
  onChange: (value: number | boolean | string) => void;
}

function ValueControl({ definition, value, onChange }: ValueControlProps) {
  if (definition.type === 'boolean') {
    return (
      <SegmentedControl
        accessibilityLabel={definition.label}
        value={value === true ? 'on' : 'off'}
        options={[
          { value: 'on', label: 'On' },
          { value: 'off', label: 'Off' },
        ]}
        onChange={(next) => onChange(next === 'on')}
      />
    );
  }
  if (definition.type === 'enum') {
    const options = definition.options ?? [];
    const current = typeof value === 'string' && options.includes(value) ? value : options[0] ?? '';
    return (
      <View style={styles.chips}>
        {options.map((option) => (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityLabel={option}
            accessibilityState={{ selected: option === current }}
            onPress={() => onChange(option)}
            style={[styles.chip, option === current && styles.chipSelected]}
          >
            <AppText variant="secondary" tone={option === current ? colors.textPrimary : colors.textSecondary}>
              {option}
            </AppText>
          </Pressable>
        ))}
      </View>
    );
  }
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : definition.min ?? 0;
  return (
    <TextField
      value={String(numeric)}
      onChangeText={(text) => {
        const parsed = Number(text.replace(',', '.'));
        onChange(Number.isFinite(parsed) ? parsed : numeric);
      }}
      keyboardType="numbers-and-punctuation"
      accessibilityLabel={definition.label}
      helper={`${definition.min ?? 0}–${definition.max ?? 0} ${definition.unit}`}
    />
  );
}

export interface ScenarioEditorProps {
  scenario: ScenarioDefinition;
  plannedTicks: number;
  onChange: (scenario: ScenarioDefinition) => void;
  onRemove?: () => void;
}

/**
 * Edits one branch: its name, the variables that define the treatment, and
 * optional scheduled changes measured in experiment days.
 */
export function ScenarioEditor({
  scenario,
  plannedTicks,
  onChange,
  onRemove,
}: ScenarioEditorProps) {
  const variableMap = new Map(scenario.variables.map((entry) => [entry.variableId, entry.value]));
  const days = Math.max(1, Math.round(plannedTicks / 144));
  const [interventionDraft, setInterventionDraft] = useState<{
    variableId: ExperimentVariableId;
    value: number | boolean | string;
    day: string;
  }>({
    variableId: 'humidity_target',
    value: 0.4,
    day: String(Math.max(1, Math.round(days / 2))),
  });

  const setVariables = (next: ExperimentVariableValue[]) => {
    onChange({ ...scenario, variables: next });
  };

  const toggleVariable = (definition: ExperimentVariableDefinition, include: boolean) => {
    setVariables(
      include
        ? [
            ...scenario.variables,
            { variableId: definition.id, value: defaultVariableValue(definition.id) },
          ]
        : scenario.variables.filter((entry) => entry.variableId !== definition.id),
    );
  };

  const updateVariable = (
    definition: ExperimentVariableDefinition,
    value: number | boolean | string,
  ) => {
    setVariables(
      scenario.variables.map((entry) =>
        entry.variableId === definition.id ? { ...entry, value } : entry,
      ),
    );
  };

  const addIntervention = () => {
    if (scenario.interventions.length >= MAX_INTERVENTIONS_PER_SCENARIO) {
      return;
    }
    const day = Math.min(days, Math.max(1, Math.round(Number(interventionDraft.day) || 1)));
    const definition = getExperimentVariable(interventionDraft.variableId);
    const intervention: ExperimentIntervention = rebuildIntervention(
      createLocalId(),
      day * 144,
      definition.toCommand(interventionDraft.value),
    );
    onChange({ ...scenario, interventions: [...scenario.interventions, intervention] });
  };

  const removeIntervention = (id: string) => {
    onChange({
      ...scenario,
      interventions: scenario.interventions.filter((entry) => entry.id !== id),
    });
  };

  return (
    <View style={styles.container}>
      <TextField
        label="Scenario name"
        value={scenario.name}
        onChangeText={(name) => onChange({ ...scenario, name })}
        maxLength={60}
        autoCapitalize="sentences"
      />
      <TextField
        label="Notes for this branch"
        value={scenario.description}
        onChangeText={(description) => onChange({ ...scenario, description })}
        maxLength={240}
        multiline
        numberOfLines={2}
      />

      <AppText variant="caption">Variables held at the start</AppText>
      {EXPERIMENT_VARIABLES.map((definition) => {
        const active = variableMap.has(definition.id);
        return (
          <View key={definition.id} style={styles.variable}>
            <SwitchRow
              title={definition.label}
              description={definition.description}
              value={active}
              onValueChange={(include) => toggleVariable(definition, include)}
            />
            {active ? (
              <ValueControl
                definition={definition}
                value={variableMap.get(definition.id) ?? defaultVariableValue(definition.id)}
                onChange={(value) => updateVariable(definition, value)}
              />
            ) : null}
          </View>
        );
      })}

      <View style={styles.block}>
        <AppText variant="caption">Scheduled interventions</AppText>
        {scenario.interventions.length === 0 ? (
          <AppText variant="secondary">
            No scheduled changes. This branch keeps its starting variables for the whole run.
          </AppText>
        ) : (
          scenario.interventions.map((intervention) => {
            const variable =
              intervention.command.type === 'SetBaselineTemperature'
                ? 'baseline_temperature'
                : intervention.command.type === 'SetHumidityTarget'
                  ? 'humidity_target'
                  : intervention.command.type === 'StartRain' ||
                      intervention.command.type === 'SetRainIntensity'
                    ? 'rain_intensity'
                    : intervention.command.type === 'SetSunlightModifier'
                      ? 'sunlight_modifier'
                      : intervention.command.type === 'SetAutonomousWeather'
                        ? 'autonomous_weather'
                        : intervention.command.type === 'SetSeasonsEnabled'
                          ? 'seasons_enabled'
                          : 'event_frequency';
            return (
              <View key={intervention.id} style={styles.intervention}>
                <View style={styles.interventionCopy}>
                  <AppText variant="secondary">
                    Day {Math.max(1, Math.round(intervention.tick / 144))} · {variable.replace(/_/g, ' ')}
                  </AppText>
                  <AppText variant="caption" tone={colors.textDisabled}>
                    {intervention.command.type}
                  </AppText>
                </View>
                <IconButton
                  icon="x"
                  accessibilityLabel="Remove scheduled change"
                  onPress={() => removeIntervention(intervention.id)}
                />
              </View>
            );
          })
        )}

        {scenario.interventions.length < MAX_VISIBLE_INTERVENTIONS ? (
          <View style={styles.interventionDraft}>
            <View style={styles.chips}>
              {EXPERIMENT_VARIABLES.map((definition) => {
                const selected = definition.id === interventionDraft.variableId;
                return (
                  <Pressable
                    key={definition.id}
                    accessibilityRole="radio"
                    accessibilityLabel={definition.label}
                    accessibilityState={{ selected }}
                    onPress={() =>
                      setInterventionDraft({
                        ...interventionDraft,
                        variableId: definition.id,
                        value: defaultVariableValue(definition.id),
                      })
                    }
                    style={[styles.chip, selected && styles.chipSelected]}
                  >
                    <AppText
                      variant="secondary"
                      tone={selected ? colors.textPrimary : colors.textSecondary}
                    >
                      {definition.label}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
            <ValueControl
              definition={getExperimentVariable(interventionDraft.variableId)}
              value={interventionDraft.value}
              onChange={(value) => setInterventionDraft({ ...interventionDraft, value })}
            />
            <TextField
              label="Day of change"
              value={interventionDraft.day}
              onChangeText={(day) => setInterventionDraft({ ...interventionDraft, day })}
              keyboardType="number-pad"
              helper={`Between 1 and ${days}`}
            />
            <Button
              label="Add scheduled change"
              icon="plus"
              variant="secondary"
              onPress={addIntervention}
            />
          </View>
        ) : null}
      </View>

      {onRemove ? (
        <Button label="Remove scenario" variant="ghost" icon="trash-2" onPress={onRemove} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.lg,
  },
  variable: {
    gap: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    paddingBottom: spacing.md,
  },
  block: {
    gap: spacing.md,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSunken,
  },
  chipSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentMuted,
  },
  intervention: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  interventionCopy: {
    flex: 1,
    gap: 2,
  },
  interventionDraft: {
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
  },
});
