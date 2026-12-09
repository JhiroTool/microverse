import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

import { useAppStore } from '@/store/appStore';

/**
 * Motion is reduced when either the app preference or the platform setting
 * asks for it. Screens use this to drop springs and long transitions.
 */
export function useReducedMotion(): boolean {
  const pref = useAppStore((state) => state.settings.reducedMotion);
  const [systemReduced, setSystemReduced] = useState(false);

  useEffect(() => {
    let active = true;

    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) {
          setSystemReduced(enabled);
        }
      })
      .catch(() => {
        // Platform query unavailable; keep the preference-only behaviour.
      });

    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      setSystemReduced(enabled);
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  return pref || systemReduced;
}
