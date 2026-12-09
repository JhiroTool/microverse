import { StyleSheet, View } from 'react-native';

import { IconButton } from '@/components/primitives/IconButton';
import { AppText } from '@/components/primitives/Text';
import type { WorldSimulation } from '@/domain/simulation/types';
import { colors, radius, spacing } from '@/theme';

import { rainLabelOf } from '../simulation/labels';
import type { TileInspection } from './describeTile';

export interface InspectionPanelProps {
  inspection: TileInspection | null;
  simulation?: WorldSimulation | null;
  onClose: () => void;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <AppText variant="caption" tone={colors.textSecondary}>
        {label}
      </AppText>
      <AppText variant="mono">{value}</AppText>
    </View>
  );
}

/**
 * Compact inspector for the selected tile. Tile values come from stored planes
 * at the current tick; world values are the live simulation snapshot, clearly
 * separated so the two are never confused.
 */
export function InspectionPanel({ inspection, simulation, onClose }: InspectionPanelProps) {
  if (!inspection) {
    return null;
  }

  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <View style={[styles.swatch, { backgroundColor: inspection.swatch }]} />
        <View style={styles.headerCopy}>
          <AppText variant="heading" numberOfLines={1}>
            {inspection.surfaceLabel}
          </AppText>
          <AppText variant="caption" tone={colors.textSecondary}>
            TILE {inspection.x}, {inspection.y} · {inspection.substrateLabel} substrate
          </AppText>
        </View>
        <IconButton icon="x" accessibilityLabel="Close tile inspector" onPress={onClose} />
      </View>

      {inspection.vegetation ? (
        <View style={styles.section}>
          <View style={styles.vegetationHeader}>
            <AppText variant="caption" tone={colors.accent}>
              VEGETATION
            </AppText>
            <AppText variant="caption" tone={colors.textSecondary}>
              {inspection.vegetation.category} · {inspection.vegetation.stageLabel}
            </AppText>
          </View>
          <Row label="SPECIES" value={inspection.vegetation.speciesName} />
          <Row label="AGE" value={`${inspection.vegetation.ageDays} days`} />
          <Row
            label="HEALTH"
            value={`${inspection.vegetation.healthPercent}% · ${inspection.vegetation.stressReasonLabels}`}
          />
          <Row
            label="GROWTH"
            value={`${inspection.vegetation.growthPercent}% · ${inspection.vegetation.biomass}/${inspection.vegetation.maxBiomass} biomass`}
          />
          <Row
            label="SUITABILITY"
            value={`water ${inspection.vegetation.suitability.waterPercent}% · sun ${inspection.vegetation.suitability.sunlightPercent}% · temp ${inspection.vegetation.suitability.temperaturePercent}%`}
          />
          <Row
            label="NUTRIENTS / SHADE"
            value={`${inspection.vegetation.suitability.nutrientPercent}% · ${inspection.vegetation.suitability.shadePercent}% shade`}
          />
          <Row
            label="SEED DISPERSAL"
            value={inspection.vegetation.reproductionEligible ? 'eligible now' : 'not yet eligible'}
          />
          <AppText variant="caption" tone={colors.textSecondary}>
            {inspection.vegetation.explanation}
          </AppText>
        </View>
      ) : null}

      {inspection.organisms.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.vegetationHeader}>
            <AppText variant="caption" tone={colors.accent}>
              ORGANISMS
            </AppText>
            <AppText variant="caption" tone={colors.textSecondary}>
              {inspection.organisms.length} on this tile
            </AppText>
          </View>
          {inspection.organisms.map((organism) => (
            <View key={organism.id} style={styles.organism}>
              <View style={styles.vegetationHeader}>
                <AppText variant="body">
                  {organism.speciesName} #{organism.id} · {organism.role}
                </AppText>
                <AppText variant="caption" tone={colors.sun}>
                  {organism.stressLabel}
                </AppText>
              </View>
              <Row
                label="BEHAVIOR"
                value={`${organism.behaviorLabel} · age ${organism.ageHours} h`}
              />
              <Row
                label="NEEDS"
                value={`health ${organism.healthPercent}% · hunger ${organism.hungerPercent}% · energy ${organism.energyPercent}% · hydration ${organism.hydrationPercent}%`}
              />
              <Row
                label="HABITAT"
                value={organism.habitatCompatible ? 'compatible' : 'unsuitable'}
              />
              {organism.targetLabel ? (
                <Row label="TARGET" value={organism.targetLabel} />
              ) : null}
              <Row
                label="REPRODUCTION"
                value={organism.reproductionEligible ? 'eligible now' : 'not eligible'}
              />
              <AppText variant="caption" tone={colors.textSecondary}>
                {organism.explanation}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.section}>
        <AppText variant="caption" tone={colors.textSecondary}>
          TILE
        </AppText>
        <Row label="ELEVATION" value={`${inspection.elevation} / ${inspection.maxElevation}`} />
        <Row label="SURFACE WATER" value={inspection.wet ? `${inspection.waterPercent}%` : 'dry'} />
        <Row
          label="SOIL MOISTURE"
          value={`${inspection.moisturePercent}% · ${inspection.moistureStateLabel}`}
        />
        <Row label="FERTILITY" value={`${inspection.fertilityPercent}%`} />
        <Row label="VEGETATION POTENTIAL" value={`${inspection.vegetationPercent}%`} />
      </View>

      {simulation ? (
        <View style={styles.section}>
          <AppText variant="caption" tone={colors.textSecondary}>
            WORLD
          </AppText>
          <Row label="TEMPERATURE" value={`${simulation.temperature.toFixed(1)} °C`} />
          <Row label="HUMIDITY" value={`${Math.round(simulation.humidity * 100)}%`} />
          <Row label="SUNLIGHT" value={`${Math.round(simulation.sunlight * 100)}%`} />
          <Row label="RAIN" value={rainLabelOf(simulation.rainfallIntensity)} />
        </View>
      ) : null}

      <AppText variant="caption" tone={colors.textSecondary}>
        {inspection.explanation}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderStrong,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  headerCopy: {
    flex: 1,
    gap: 2,
  },
  swatch: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  section: {
    gap: spacing.xxs,
  },
  vegetationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  organism: {
    gap: spacing.xxs,
    paddingVertical: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
});
