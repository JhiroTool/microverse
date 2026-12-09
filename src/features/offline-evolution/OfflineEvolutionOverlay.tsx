import { useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/primitives/Button';
import { AppText } from '@/components/primitives/Text';
import {
  MAX_SIMULATED_CATCH_UP_DAYS,
  OFFLINE_MAX_HOURS,
  OFFLINE_RATES,
  formatOfflineDuration,
  type OfflineMaxHours,
  type OfflinePolicy,
  type OfflineRateId,
  type WorldProgressionState,
} from '@/domain/progression/types';
import type { CatchUpProgress, EvolutionSummary } from '@/engine/offline/catchUp';
import {
  parseStoredSummary,
  summaryLines,
  type PendingProgression,
} from '@/services/progressionService';
import { colors, radius, spacing } from '@/theme';

interface Props {
  worldName: string;
  plan: PendingProgression | null;
  progress: CatchUpProgress | null;
  summary: EvolutionSummary | null;
  warning: string | null;
  catchingUp: boolean;
  onCancel: (behavior: 'keep' | 'skip') => void;
  onDismiss: () => void;
  onReviewSettings: () => void;
}

export function OfflineEvolutionOverlay({
  worldName,
  plan,
  progress,
  summary,
  warning,
  catchingUp,
  onCancel,
  onDismiss,
  onReviewSettings,
}: Props) {
  const [details, setDetails] = useState(false);
  if (!catchingUp && !summary && !warning) {
    return null;
  }

  const percent = catchingUp
    ? Math.max(0, Math.min(100, progress?.percent ?? 0))
    : 100;

  return (
    <Modal transparent animationType="fade" visible onRequestClose={() => undefined}>
      <View style={styles.backdrop}>
        <View style={styles.sheet} accessibilityViewIsModal>
          {catchingUp ? (
            <>
              <AppText variant="caption" tone={colors.accent}>
                OFFLINE EVOLUTION
              </AppText>
              <AppText variant="title">Your world has been evolving.</AppText>
              <AppText variant="secondary">
                {worldName} was closed for {formatOfflineDuration(plan?.elapsed.actualElapsedMs ?? 0)}.
                {' '}
                {formatOfflineDuration(plan?.elapsed.eligibleElapsedMs ?? 0)} is eligible under your
                limits.
              </AppText>
              <View style={styles.metrics}>
                <Metric
                  label="Planned"
                  value={`${(plan?.simulatedDays ?? 0).toFixed(1)} days`}
                />
                <Metric
                  label="Completed"
                  value={`${progress?.completedTicks ?? 0} steps`}
                />
                <Metric
                  label="Remaining"
                  value={`${progress?.remainingTicks ?? 0} steps`}
                />
              </View>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${percent}%` }]} />
              </View>
              <AppText variant="caption" tone={colors.textSecondary}>
                {percent.toFixed(0)}% · real simulation steps are running at your saved rate.
              </AppText>
              {plan?.elapsed.capped ? (
                <AppText variant="caption" tone={colors.sun}>
                  Your elapsed-time or workload limit reduced this catch-up. The rest of the
                  absence will not be applied later.
                </AppText>
              ) : null}
              <View style={styles.actions}>
                <Button
                  label="Stop and keep remaining time"
                  variant="secondary"
                  onPress={() => onCancel('keep')}
                />
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    Alert.alert(
                      'Skip remaining progression?',
                      'Completed steps are kept. The rest of this absence will be discarded and will not be applied when you open the world again.',
                      [
                        { text: 'Keep remaining time', style: 'cancel' },
                        {
                          text: 'Skip permanently',
                          style: 'destructive',
                          onPress: () => onCancel('skip'),
                        },
                      ],
                    )
                  }
                  style={styles.link}
                >
                  <AppText variant="caption" tone={colors.textSecondary}>
                    Skip remaining progression…
                  </AppText>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <AppText variant="caption" tone={colors.accent}>
                WELCOME BACK
              </AppText>
              <AppText variant="title">{worldName}</AppText>
              <AppText variant="secondary">While you were away:</AppText>
              {summary ? (
                <View style={styles.lines}>
                  {summaryLines(summary).map((line) => (
                    <AppText key={line} variant="body">
                      · {line}
                    </AppText>
                  ))}
                </View>
              ) : null}
              {warning ? (
                <AppText variant="secondary" tone={colors.sun}>
                  {warning}
                </AppText>
              ) : null}
              {summary ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setDetails((value) => !value)}
                  style={styles.link}
                >
                  <AppText variant="caption" tone={colors.accent}>
                    {details ? 'Hide details' : 'View details'}
                  </AppText>
                </Pressable>
              ) : null}
              {details && summary ? (
                <View style={styles.metrics}>
                  <Metric
                    label="water tiles"
                    value={`${summary.waterTilesBefore} → ${summary.waterTilesAfter}`}
                  />
                  <Metric
                    label="soil moisture"
                    value={`${Math.round(summary.averageMoistureBefore)} → ${Math.round(summary.averageMoistureAfter)}`}
                  />
                  <Metric
                    label="nutrients"
                    value={`${summary.averageNutrientsBefore.toFixed(0)} → ${summary.averageNutrientsAfter.toFixed(0)}`}
                  />
                  <Metric
                    label="mature plants"
                    value={`${summary.maturePlantsBefore} → ${summary.maturePlantsAfter}`}
                  />
                </View>
              ) : null}
              <View style={styles.actions}>
                <Button label="Continue to world" onPress={onDismiss} />
                <Pressable
                  accessibilityRole="button"
                  onPress={onReviewSettings}
                  style={styles.link}
                >
                  <AppText variant="caption" tone={colors.accent}>
                    Review evolution settings
                  </AppText>
                </Pressable>
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

export function WorldOfflinePanel({
  progression,
  onSave,
  onClose,
}: {
  progression: WorldProgressionState;
  onSave: (policy: OfflinePolicy) => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previousSummary = parseStoredSummary(progression.lastSummary);
  const save = async (policy: OfflinePolicy) => {
    setBusy(true);
    setError(null);
    try {
      await onSave(policy);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Settings could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal transparent animationType="slide" visible onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet} accessibilityViewIsModal>
          <View style={styles.panelHeader}>
            <AppText variant="heading">Offline evolution</AppText>
            <Pressable onPress={onClose} accessibilityRole="button">
              <AppText variant="caption" tone={colors.accent}>
                Close
              </AppText>
            </Pressable>
          </View>
          <AppText variant="secondary">
            Only this world’s closed time is considered. Evolution uses the same fixed-step engine
            and ecological rules as foreground simulation.
          </AppText>
          <PolicyRow
            label="Evolve while closed"
            value={progression.enabled}
            onChange={(enabled) => void save({ ...progression, enabled })}
          />
          <PolicyRow
            label="Allow while manually paused"
            value={progression.allowWhilePaused}
            onChange={(allowWhilePaused) => void save({ ...progression, allowWhilePaused })}
          />
          <AppText variant="caption" tone={colors.textSecondary}>
            Evolution rate
          </AppText>
          <View style={styles.chips}>
            {(Object.keys(OFFLINE_RATES) as OfflineRateId[]).map((rate) => (
              <Choice
                key={rate}
                label={OFFLINE_RATES[rate].label}
                detail={OFFLINE_RATES[rate].description}
                selected={progression.rate === rate}
                disabled={busy}
                onPress={() => void save({ ...progression, rate })}
              />
            ))}
          </View>
          <AppText variant="caption" tone={colors.textSecondary}>
            Maximum elapsed time
          </AppText>
          <View style={styles.chips}>
            {OFFLINE_MAX_HOURS.map((hours: OfflineMaxHours) => (
              <Choice
                key={hours}
                label={`${hours} h`}
                selected={progression.maxHours === hours}
                disabled={busy}
                onPress={() => void save({ ...progression, maxHours: hours })}
              />
            ))}
          </View>
          <AppText variant="caption" tone={colors.textSecondary}>
            Workload is also capped at {MAX_SIMULATED_CATCH_UP_DAYS} simulated days. Discarded time
            is not applied on a later reopen. Changing rate does not rewrite already-accounted
            intervals.
          </AppText>
          {previousSummary ? (
            <View style={styles.lastSummary}>
              <AppText variant="caption" tone={colors.textSecondary}>
                Last offline evolution
              </AppText>
              {summaryLines(previousSummary)
                .slice(0, 3)
                .map((line) => (
                  <AppText key={line} variant="caption" tone={colors.textPrimary}>
                    · {line}
                  </AppText>
                ))}
            </View>
          ) : null}
          {error ? (
            <AppText variant="caption" tone={colors.danger}>
              {error}
            </AppText>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

function Choice({
  label,
  detail,
  selected,
  disabled,
  onPress,
}: {
  label: string;
  detail?: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.choice, selected && styles.choiceSelected]}
    >
      <AppText variant="caption" tone={selected ? colors.textInverse : colors.textPrimary}>
        {label}
      </AppText>
      {detail ? (
        <AppText variant="caption" tone={selected ? colors.textInverse : colors.textSecondary}>
          {detail}
        </AppText>
      ) : null}
    </Pressable>
  );
}

export function OfflinePolicyPanel({
  policy,
  onSave,
  onClose,
}: {
  policy: OfflinePolicy;
  onSave: (policy: OfflinePolicy) => void;
  onClose: () => void;
}) {
  return (
    <View style={styles.policy}>
      <AppText variant="heading">Offline evolution</AppText>
      <AppText variant="secondary">
        Applies only while this world is closed. It uses the same simulation engine and ecological
        rules as foreground simulation.
      </AppText>
      <PolicyRow
        label="Evolve while closed"
        value={policy.enabled}
        onChange={(enabled) => onSave({ ...policy, enabled })}
      />
      <PolicyRow
        label="Allow while manually paused"
        value={policy.allowWhilePaused}
        onChange={(allowWhilePaused) => onSave({ ...policy, allowWhilePaused })}
      />
      <AppText variant="caption" tone={colors.textSecondary}>
        Set the rate and elapsed-time cap from the world menu’s Offline evolution panel.
      </AppText>
      <Pressable onPress={onClose} accessibilityRole="button" style={styles.link}>
        <AppText variant="caption" tone={colors.accent}>
          Close
        </AppText>
      </Pressable>
    </View>
  );
}

function PolicyRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={styles.policyRow}
    >
      <AppText variant="body" style={styles.policyLabel}>
        {label}
      </AppText>
      <View style={[styles.pill, value && styles.pillOn]}>
        <AppText variant="caption" tone={value ? colors.textInverse : colors.textSecondary}>
          {value ? 'On' : 'Off'}
        </AppText>
      </View>
    </Pressable>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <AppText variant="mono" tone={colors.textSecondary}>
        {value}
      </AppText>
      <AppText variant="caption" tone={colors.textSecondary}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  sheet: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  metrics: {
    flexDirection: 'row',
    gap: spacing.lg,
    paddingVertical: spacing.sm,
  },
  metric: {
    gap: 2,
  },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  fill: {
    height: 6,
    backgroundColor: colors.accent,
  },
  actions: {
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  lines: {
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  link: {
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  choice: {
    minHeight: 44,
    minWidth: 76,
    flexGrow: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    gap: 2,
    justifyContent: 'center',
  },
  choiceSelected: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  policy: {
    gap: spacing.sm,
  },
  lastSummary: {
    gap: 2,
    paddingTop: spacing.xs,
  },
  policyRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  policyLabel: {
    flex: 1,
  },
  pill: {
    minWidth: 44,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    alignItems: 'center',
  },
  pillOn: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
});
