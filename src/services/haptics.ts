import * as Haptics from 'expo-haptics';

import { useAppStore } from '@/store/appStore';

/**
 * Haptic feedback is decorative: it is skipped when disabled, and a device
 * without a haptic engine must never surface an error because of it.
 */
async function guarded(action: () => Promise<void>): Promise<void> {
  if (!useAppStore.getState().settings.hapticsEnabled) {
    return;
  }
  try {
    await action();
  } catch {
    // Intentionally ignored.
  }
}

export const haptics = {
  /** Tool or option selection. */
  select: () => guarded(() => Haptics.selectionAsync()),
  /** Placing something, confirming a small action. */
  tap: () => guarded(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  /** A world was created, duplicated or saved. */
  success: () => guarded(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  /** Destructive confirmation. */
  warn: () => guarded(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
};
