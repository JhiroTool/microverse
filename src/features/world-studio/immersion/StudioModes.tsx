import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/primitives/Text';
import { colors, radius, spacing } from '@/theme';

/**
 * Minimal chrome for the two observational modes. Both hide editing tools and
 * keep the camera gesture surface free; neither changes world state.
 */

export function ImmersiveChrome({
  worldName,
  timeLabel,
  showInfo,
  onExit,
}: {
  worldName: string;
  timeLabel: string | null;
  showInfo: boolean;
  onExit: () => void;
}) {
  return (
    <View pointerEvents="box-none" style={styles.overlay}>
      <View style={styles.topRow} pointerEvents="box-none">
        {showInfo ? (
          <View style={styles.plate}>
            <AppText variant="caption" tone={colors.textPrimary} numberOfLines={1}>
              {worldName}
            </AppText>
            {timeLabel ? (
              <AppText variant="caption" tone={colors.textSecondary} numberOfLines={1}>
                {timeLabel}
              </AppText>
            ) : null}
          </View>
        ) : (
          <View />
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Leave immersive observation"
          onPress={onExit}
          style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
        >
          <AppText variant="caption" tone={colors.textPrimary}>
            Exit
          </AppText>
        </Pressable>
      </View>
      <View style={styles.bottomHint} pointerEvents="none">
        <AppText variant="caption" tone={colors.textSecondary}>
          Drag to pan · pinch to zoom · tap a tile to inspect
        </AppText>
      </View>
    </View>
  );
}

export function PhotographyChrome({
  busy,
  onExit,
  onCapture,
}: {
  busy: boolean;
  onExit: () => void;
  onCapture: () => void;
}) {
  return (
    <View pointerEvents="box-none" style={styles.overlay}>
      <View style={styles.topRow} pointerEvents="box-none">
        <View style={styles.plate}>
          <AppText variant="caption" tone={colors.textPrimary}>
            Photography
          </AppText>
          <AppText variant="caption" tone={colors.textSecondary}>
            Current view · PNG
          </AppText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Leave photography mode"
          onPress={onExit}
          style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
        >
          <AppText variant="caption" tone={colors.textPrimary}>
            Exit
          </AppText>
        </Pressable>
      </View>
      <View style={styles.captureRow} pointerEvents="box-none">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Capture photo"
          accessibilityState={{ busy }}
          disabled={busy}
          onPress={onCapture}
          style={({ pressed }) => [
            styles.capture,
            pressed && styles.actionPressed,
            busy && styles.captureBusy,
          ]}
        >
          {busy ? (
            <ActivityIndicator color={colors.textInverse} size="small" />
          ) : (
            <AppText variant="heading" tone={colors.textInverse}>
              Capture
            </AppText>
          )}
        </Pressable>
        <AppText variant="caption" tone={colors.textSecondary} style={styles.captureHint}>
          The photo contains the rendered world only. Save or share it with your device.
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'space-between',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
    padding: spacing.md,
  },
  plate: {
    gap: 2,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.overlay,
    maxWidth: '72%',
  },
  action: {
    minHeight: 40,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionPressed: {
    opacity: 0.8,
  },
  bottomHint: {
    alignItems: 'center',
    padding: spacing.md,
  },
  captureRow: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  capture: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 2,
    borderColor: colors.textPrimary,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  captureBusy: {
    backgroundColor: colors.accentPressed,
  },
  captureHint: {
    maxWidth: 280,
    textAlign: 'center',
  },
});
