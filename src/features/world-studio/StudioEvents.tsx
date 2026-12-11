import { ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/primitives/Button';
import { AppText } from '@/components/primitives/Text';
import { Dialog } from '@/components/feedback/Dialog';
import { formatSimulatedTime, simulatedTimeOf } from '@/engine/simulation/clock';
import { colors, spacing } from '@/theme';
import { TEMPERATE_FOREST_SIMULATION } from '@/domain/simulation/rules';
import type { WorldSimulation } from '@/domain/simulation/types';
import { eventDefinition } from '@/domain/environment/events';
import { isRainCondition, WEATHER_LABELS } from '@/domain/environment/types';

export interface StudioEvent {
  tick: number;
  message: string;
}

export function recordWeatherEvents(events: StudioEvent[], before: WorldSimulation, after: WorldSimulation) {
  if (after.weather !== before.weather && (after.weather === 'heavy_rain' || after.weather === 'heavy_snow' ||
      (isRainCondition(after.weather) && !isRainCondition(before.weather)))) {
    events.push({ tick: after.tick, message: `${WEATHER_LABELS[after.weather]} began.` });
  }
  for (const event of after.environment?.events ?? []) {
    if (!before.environment?.events.some((previous) => previous.instanceId === event.instanceId)) {
      events.push({ tick: after.tick, message: `${eventDefinition(event.type).name} began.` });
    }
  }
}

export function StudioEvents({ events, visible, onClose }: {
  events: readonly StudioEvent[];
  visible: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog visible={visible} onRequestClose={onClose}>
      <AppText variant="heading">Recent world events</AppText>
      {events.length > 0 ? (
        <ScrollView style={styles.list}>
          {events.map(({ tick, message }, index) => (
            <View key={`${tick}-${index}`} style={styles.event}>
              <AppText variant="caption" tone={colors.textSecondary}>
                {formatSimulatedTime(simulatedTimeOf(tick, TEMPERATE_FOREST_SIMULATION))}
              </AppText>
              <AppText variant="body">{message}</AppText>
            </View>
          ))}
        </ScrollView>
      ) : (
        <AppText variant="secondary">Weather changes, births, deaths, and local extinctions will appear here as your world runs.</AppText>
      )}
      <Button label="Close" onPress={onClose} />
    </Dialog>
  );
}

const styles = StyleSheet.create({
  list: { maxHeight: 280 },
  event: { gap: spacing.xxs, paddingVertical: spacing.sm },
});
