import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/primitives/Text';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { colors, radius, spacing } from '@/theme';

interface ToastContextValue {
  show: (message: string) => void;
}

const ToastContext = createContext<ToastContextValue>({ show: () => undefined });

const VISIBLE_MS = 2400;

/** Short confirmation messages. One at a time, never blocking. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  const [opacity] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();

  const hide = useCallback(() => {
    Animated.timing(opacity, {
      toValue: 0,
      duration: reducedMotion ? 0 : 160,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        setMessage(null);
      }
    });
  }, [opacity, reducedMotion]);

  const show = useCallback(
    (next: string) => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
      }
      setMessage(next);
      opacity.setValue(reducedMotion ? 1 : 0);
      Animated.timing(opacity, {
        toValue: 1,
        duration: reducedMotion ? 0 : 160,
        useNativeDriver: true,
      }).start();
      timer.current = setTimeout(hide, VISIBLE_MS);
    },
    [hide, opacity, reducedMotion],
  );

  useEffect(
    () => () => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
      }
    },
    [],
  );

  const value = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={value}>
      <View style={styles.container}>
        {children}
        {message !== null ? (
          <Animated.View
            pointerEvents="none"
            accessibilityLiveRegion="polite"
            style={[styles.toast, { opacity, bottom: insets.bottom + 88 }]}
          >
            <AppText variant="secondary" tone={colors.textPrimary}>
              {message}
            </AppText>
          </Animated.View>
        ) : null}
      </View>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: 320,
    backgroundColor: colors.surfaceRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
});
